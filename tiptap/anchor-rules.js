import * as History from '@tiptap/pm/history';
import { AttrStep, Mapping, ReplaceAroundStep } from '@tiptap/pm/transform';
import { Plugin } from '@tiptap/pm/state';
import { merge } from './wrapper-rules.js';

// An explicit id outlives an edit that keeps its block's text: Backspace or
// Delete joining two headings, or a selection across them deleted or typed
// over. The id moves to the block the text ended up in; when that block has
// an id of its own, the edit is refused, since one anchor would be lost.

const isHistoryTransaction = Reflect.get(History, 'isHistoryTransaction') ?? (tr => Boolean(tr.getMeta('history$')));
const exempt = tr => isHistoryTransaction(tr) || tr.getMeta('carveSetContent');

function authoredIds(doc) {
    const ids = new Set();
    doc.descendants((node) => {
        const id = node.attrs?.carve?.attrs?.id;
        if (id) ids.add(id);
    });
    return ids;
}

// Positions, in the first document, of nodes whose attributes a step set on
// purpose (setNodeMarkup keeping the type, setNodeAttribute): an id changed
// there is the author's edit. A type change (a heading cleared to a paragraph
// before a list wraps it) is not.
const markupStep = step => step instanceof ReplaceAroundStep && step.structure && step.insert === 1
    && step.gapFrom === step.from + 1 && step.gapTo === step.to - 1;

function editedMarkup(transactions) {
    const maps = [];
    const edited = new Set();
    const headings = new Map();
    for (const tr of transactions) {
        // A list or quote toggle first resets the blocks it wraps (clearNodes): those resets
        // come with wrapping or lifting steps and are not the author's edit.
        const restructures = tr.steps.some(step => step instanceof ReplaceAroundStep && !markupStep(step));
        tr.steps.forEach((step, index) => {
            let pos = null;
            // Read the heading at the conversion step, after any explicit
            // attribute changes earlier in the host's command chain.
            if (markupStep(step) && step.slice.content.firstChild?.type.name === 'paragraph') {
                const from = tr.docs[index].nodeAt(step.from);
                if (from?.type.name === 'heading') {
                    headings.set(new Mapping(maps).invert().map(step.from, 1), from.attrs.carve?.attrs);
                }
            }
            const setsId = Boolean(step.slice?.content.firstChild?.attrs.carve?.attrs?.id ?? step.value?.attrs?.id);
            // In a restructuring transaction only a markup step that sets an id is the author's.
            if (restructures && !setsId) pos = null;
            else if (step instanceof AttrStep) pos = step.pos;
            else if (markupStep(step) && tr.docs[index].nodeAt(step.from)?.type === step.slice.content.firstChild?.type) pos = step.from;
            if (pos !== null) edited.add(new Mapping(maps).invert().map(pos, 1));
            maps.push(tr.mapping.maps[index]);
        });
    }
    return { edited, headings };
}

const unanchored = new Set(['tableCell', 'tableHeader', 'carveCaption', 'carveTitle', 'carveDefinitionTerm',
    'carveComment', 'carveLine', 'carveRawBlock', 'carveFrontmatter']);
function anchorable($pos) {
    for (let depth = $pos.depth; depth > 0; depth--) if (unanchored.has($pos.node(depth).type.name)) return false;
    return true;
}

function droppedIds(before, doc, mapping, { edited, headings }) {
    const now = authoredIds(doc);
    const moves = [];
    const targets = new Map();
    let refused = false;
    before.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        const attrs = headings.has(pos) ? headings.get(pos) : node.attrs.carve?.attrs;
        if (!attrs || now.has(attrs.id) || node.content.size === 0) return false;
        if (edited.has(pos)) return false;
        // Its last surviving character (a trailing break may have been replaced).
        let end = null;
        for (let offset = node.content.size - 1; offset >= 0 && end === null; offset--) {
            const char = mapping.mapResult(pos + 1 + offset, 1);
            if (!char.deletedAfter) end = char;
        }
        if (end === null) return false;
        const $at = doc.resolve(end.pos);
        if (!$at.parent.isTextblock) return false;
        // Clearing a heading to wrap it in a list also clears classes and
        // key-value pairs, even when the heading had no explicit id.
        if (!attrs.id) {
            if (headings.has(pos) && $at.parent.type.name === 'paragraph' &&
                ['listItem', 'taskItem'].includes($at.node(-1).type.name) && anchorable($at)) {
                moves.push({ pos: $at.before(), attrs });
            }
            return false;
        }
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

export function anchorPlugin() {
    return new Plugin({
        filterTransaction: (tr, state) => !tr.docChanged || exempt(tr) || !droppedIds(state.doc, tr.doc, tr.mapping, editedMarkup([tr])).refused,
        appendTransaction(transactions, old, state) {
            if (!transactions.some((tr) => tr.docChanged) || transactions.some(exempt)) return null;
            const mapping = new Mapping();
            transactions.forEach((tr) => mapping.appendMapping(tr.mapping));
            const { moves } = droppedIds(old.doc, state.doc, mapping, editedMarkup(transactions));
            if (!moves.length) return null;
            const tr = state.tr;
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
