import { isPaste } from './figure-edits.js';
import * as History from '@tiptap/pm/history';
import { AttrStep, Mapping, ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform';
import { Plugin } from '@tiptap/pm/state';
import { merge } from './wrapper-rules.js';

// An explicit id outlives an edit that keeps its block's text: Backspace or
// Delete joining two headings, or a selection across them deleted or typed
// over. The id moves to the block the text ended up in; when that block has
// an id of its own, the edit is refused, since one anchor would be lost.

const isHistoryTransaction = Reflect.get(History, 'isHistoryTransaction') ?? (tr => Boolean(tr.getMeta('history$')));
const exempt = tr => isHistoryTransaction(tr) || tr.getMeta('carveSetContent');

const idOf = node => node.attrs.carve?.attrs?.id;
// Carve writes no empty paragraph, heading or item. An empty code block, quote or table is written.
const unwritten = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem']);
function vacant(node) {
    let found = !unwritten.has(node.type.name);
    node.descendants(child => { found ||= child.isInline || !unwritten.has(child.type.name); });
    return !found;
}

// An empty block is not saved, so an id on one is not held.
function authoredIds(doc) {
    const ids = new Set();
    doc.descendants((node) => {
        if (idOf(node) && !vacant(node)) ids.add(idOf(node));
    });
    return ids;
}

// Joining into a quote or list deletes a block and inserts its text, and nothing else, behind the block before it.
function reinserted(node, pos, transactions) {
    const steps = transactions.flatMap(tr => tr.steps);
    const mapping = new Mapping(steps.map(step => step.getMap()));
    let found = null;
    steps.forEach((step, index) => {
        const start = mapping.slice(0, index).map(pos + 1);
        if (found !== null || !(step instanceof ReplaceStep) || !step.slice.openStart
            || step.from >= start || step.to !== start + node.content.size + 1) return;
        let joined = null;
        let blocks = 0;
        step.slice.content.descendants((block, offset) => {
            if (!block.isTextblock) return true;
            blocks++;
            if (block.content.eq(node.content)) joined = step.from - step.slice.openStart + offset + 1 + block.content.size;
            return false;
        });
        if (joined !== null && blocks === 1) found = mapping.slice(index + 1).map(joined, -1);
    });
    return found;
}

// Where the block's last surviving character is now (a trailing break may have been replaced).
function survivor(node, pos, mapping) {
    for (let offset = node.content.size - 1; offset >= 0; offset--) {
        const char = mapping.mapResult(pos + 1 + offset, 1);
        if (!char.deletedAfter) return char.pos;
    }
    return null;
}

export const markupStep = step => step instanceof ReplaceAroundStep && step.structure && step.insert === 1
    && step.gapFrom === step.from + 1 && step.gapTo === step.to - 1;

// Positions, in the first document, of nodes whose attributes a step set while
// keeping the type: an id changed there is the author's edit. A step that gives a
// cleared block its id back is not.
function editedMarkup(transactions, before) {
    const maps = [];
    const edited = new Set();
    for (const tr of transactions) {
        tr.steps.forEach((step, index) => {
            let pos = null;
            let carve = null;
            if (step instanceof AttrStep && step.attr === 'carve') [pos, carve] = [step.pos, step.value];
            else if (markupStep(step) && tr.docs[index].nodeAt(step.from)?.type === step.slice.content.firstChild?.type) {
                [pos, carve] = [step.from, step.slice.content.firstChild.attrs.carve];
            }
            if (pos !== null) {
                pos = new Mapping(maps).invert().map(pos, 1);
                if (carve?.attrs?.id && carve.attrs.id === idOf(before.nodeAt(pos) ?? before)) edited.delete(pos);
                else edited.add(pos);
            }
            maps.push(tr.mapping.maps[index]);
        });
    }
    return edited;
}

const unanchored = new Set(['tableCell', 'tableHeader', 'carveCaption', 'carveTitle', 'carveDefinitionTerm',
    'carveComment', 'carveLine', 'carveRawBlock', 'carveFrontmatter']);
export function anchorable($pos) {
    for (let depth = $pos.depth; depth > 0; depth--) if (unanchored.has($pos.node(depth).type.name)) return false;
    return true;
}

function droppedIds(before, doc, mapping, transactions, selection) {
    const edited = editedMarkup(transactions, before);
    const now = authoredIds(doc);
    const moves = [];
    const targets = new Map();
    let refused = false;
    before.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        const attrs = node.attrs.carve?.attrs;
        if (!attrs?.id || now.has(attrs.id) || node.content.size === 0) return false;
        if (edited.has(pos)) return false;
        const end = survivor(node, pos, mapping)
            ?? (selection.empty || selection.from > pos + 1 || selection.to < pos + 1 + node.content.size ? reinserted(node, pos, transactions) : null);
        if (end === null) return false;
        const $at = doc.resolve(end);
        if (!$at.parent.isTextblock) return false;
        // Text in a cell, caption, title, term, comment, line or raw block carries no block attributes.
        if (!anchorable($at)) {
            refused = true;
            return false;
        }
        const target = $at.before();
        // Two ids bound for one block (three headings joined at once) would lose one as well.
        const own = targets.get(target) ?? $at.parent.attrs.carve?.attrs?.id;
        if (own && own !== attrs.id) refused = true;
        else {
            targets.set(target, attrs.id);
            moves.push({ pos: target, attrs });
        }
        return false;
    });
    return { refused, moves };
}

// A paste or drop can bring an id the document already has. The block that was
// there before keeps it and the pasted copies drop it. When the paste left the
// original empty, or every holder is new, the first holder with text keeps it.
function pastedDuplicates(transactions, before, doc, mapping) {
    const strip = new Map();
    if (!transactions.some(isPaste)) return strip;
    const rebuilt = new Set(transactions.flatMap(tr => tr.getMeta('carveOriginal') ?? []));
    const originals = new Map();
    before.descendants((node, pos) => {
        const id = idOf(node);
        if (!id) return;
        if (node.isLeaf) {
            const at = mapping.mapResult(pos, 1);
            if (!at.deletedAfter) originals.set(id, [...(originals.get(id) ?? []), at.pos]);
            return;
        }
        const end = node.isTextblock ? survivor(node, pos, mapping) : null;
        const inside = mapping.mapResult(pos + 1, 1);
        if (end === null && inside.deletedAcross) return;
        originals.set(id, [...(originals.get(id) ?? []), doc.resolve(end ?? inside.pos).before()]);
    });
    const holders = new Map();
    doc.descendants((node, pos) => {
        const id = idOf(node);
        if (id) holders.set(id, [...(holders.get(id) ?? []), { node, pos }]);
    });
    for (const [id, entries] of holders) {
        const pasted = entries.filter(({ node, pos }) => !rebuilt.has(node) && (vacant(node) || !originals.get(id)?.includes(pos)));
        if (pasted.length === entries.length) pasted.splice(Math.max(0, pasted.findIndex(({ node }) => !vacant(node))), 1);
        for (const { node, pos } of pasted) strip.set(pos, node);
    }
    return strip;
}

/** The attributes of a node or mark without its id. */
export function withoutId(node) {
    const { id, ...rest } = node.attrs.carve.attrs;
    const { attrs: _, ...carve } = node.attrs.carve;
    if (Object.keys(rest).length) carve.attrs = rest;
    return { ...node.attrs, carve: Object.keys(carve).length ? carve : null };
}

export function anchorPlugin() {
    return new Plugin({
        filterTransaction: (tr, state) => !tr.docChanged || exempt(tr) || !droppedIds(state.doc, tr.doc, tr.mapping, [tr], state.selection).refused,
        appendTransaction(transactions, old, state) {
            if (!transactions.some((tr) => tr.docChanged) || transactions.some(exempt)) return null;
            const mapping = new Mapping();
            transactions.forEach((tr) => mapping.appendMapping(tr.mapping));
            const strip = pastedDuplicates(transactions, old.doc, state.doc, mapping);
            const { moves } = droppedIds(old.doc, state.doc, mapping, transactions, old.selection);
            // The empty half a split left behind gives the id up.
            state.doc.descendants((node, pos) => {
                if (vacant(node) && moves.some(({ attrs }) => attrs.id === idOf(node))) strip.set(pos, node);
            });
            if (!moves.length && !strip.size) return null;
            const tr = state.tr;
            for (const [pos, node] of strip) tr.setNodeMarkup(pos, undefined, withoutId(node));
            for (const { pos, attrs } of moves) {
                const node = tr.doc.nodeAt(pos);
                if (!node?.isTextblock) continue;
                const carve = { ...(node.attrs.carve ?? {}), attrs: merge(node.attrs.carve?.attrs, attrs) };
                tr.setNodeMarkup(pos, undefined, { ...node.attrs, carve });
            }
            return tr;
        },
    });
}
