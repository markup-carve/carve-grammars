import { Extension } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { AttrStep, Mapping, ReplaceAroundStep, ReplaceStep, Transform, canSplit } from '@tiptap/pm/transform';
import { anchorable } from './anchor-rules.js';

const families = new Map([
    ['blockquote', 'quote'], ['bulletList', 'list'], ['orderedList', 'list'], ['taskList', 'list'],
    ['listItem', 'item'], ['taskItem', 'item'],
]);
const family = node => families.get(node.type.name);
// The containers besides lists and quotes that Carve writes an attribute line for.
const attributed = new Set(['carveAdmonition', 'carveDiv', 'carveDirective', 'carveCaptioned', 'carveDefinitionList', 'carveFigureGroup', 'carveLineBlock', 'table']);
const authored = node => node.attrs.carve?.attrs;
const container = node => node.isBlock && !node.isTextblock && !node.isLeaf;

export function merge(own = {}, incoming) {
    const attrs = { ...incoming, ...own };
    const classes = new Set([...(own.classes ?? []), ...(incoming.classes ?? [])]);
    if (classes.size) attrs.classes = [...classes];
    const keys = new Set((own.keyValues ?? []).map(([key]) => key));
    const extra = (incoming.keyValues ?? []).filter(([key]) => !keys.has(key));
    if (extra.length) attrs.keyValues = [...(own.keyValues ?? []), ...extra];
    return attrs;
}

function setFields(change, pos, fields) {
    const node = change.doc.nodeAt(pos);
    const carve = Object.keys(fields).length ? fields : null;
    change.setNodeMarkup(pos, undefined, { ...node.attrs, carve });
}

function transfer(change, pos, attrs) {
    const node = change.doc.nodeAt(pos);
    const own = authored(node);
    if (own?.id && attrs.id && own.id !== attrs.id) return false;
    setFields(change, pos, { ...node.attrs.carve, attrs: merge(own, attrs) });
    return true;
}

// Gives a vanished wrapper's attributes to the block at `pos`. False when that block has an id
// of its own, null when a joined list leaves no slot at all.
function relocate(change, pos, wrapper, attrs) {
    let at = change.doc.resolve(pos);
    // A caption has no attributes; its figure's body carries them.
    if (at.parent.type.name === 'carveCaption') {
        pos = at.before(-1);
        at = change.doc.resolve(pos);
    }
    for (let depth = at.depth; family(wrapper) && depth > 0; depth--) {
        const host = at.node(depth);
        if (family(host) !== family(wrapper)) continue;
        // The second list's anchor belongs at the first item it contributed to the join.
        if (transfer(change, at.before(depth), attrs)) return true;
        // A quote joined into a quote with an id of its own: its first block takes the id.
        if (family(host) === 'quote') break;
        if (family(host) !== 'list' || depth === at.depth) return null;
        const { id, ...rest } = attrs;
        return (transfer(change, at.before(depth + 1), { id }) && transfer(change, at.before(depth), rest)) || null;
    }
    const body = change.doc.nodeAt(pos).type.name === 'carveCaptioned' ? pos + 1 : pos;
    // A block in a list may have attributes of its own: the quote's then belong to the list
    // it alone makes up, or to its item.
    if (family(wrapper) === 'quote' && authored(change.doc.nodeAt(body)) && at.index() === 0 && family(at.parent) === 'item') {
        if (at.node(-1).childCount === 1 && transfer(change, at.before(-1), attrs)) return true;
        if (transfer(change, at.before(), attrs)) return true;
    }
    return transfer(change, body, attrs);
}

function removeCopiedId(change, pos) {
    const { attrs = {}, generatedId, ...fields } = change.doc.nodeAt(pos).attrs.carve;
    const { id, ...rest } = attrs;
    if (Object.keys(rest).length) fields.attrs = rest;
    setFields(change, pos, fields);
}

// Where the blocks of a vanished wrapper are now, in order, as far as they can carry attributes.
// Lists and quotes pass theirs on to their content; other containers come before it.
function retainedBlocks(tr, positions, wrapper, start, taken) {
    const found = [];
    let empty = null;
    let unheld = false;
    const add = (pos) => {
        const node = tr.doc.nodeAt(pos);
        const $inside = tr.doc.resolve(pos + 1);
        if (container(node) && !attributed.has(node.type.name)) return;
        if (['carveComment', 'carveFrontmatter'].includes(node.type.name)) {
            unheld = true;
            return;
        }
        if (!node.isLeaf && $inside.node(-1).type.name !== 'carveCaption' && !anchorable($inside)) {
            unheld ||= holdsContent(node);
            return;
        }
        if (node.isLeaf || holdsContent(node)) found.push(pos);
        else empty ??= pos;
    };
    wrapper.descendants((node, offset) => {
        if (family(node)) return true;
        if (node.isLeaf && !['horizontalRule', 'carveComment', 'carveRawBlock', 'carveFrontmatter'].includes(node.type.name)) return false;
        const pos = start + 1 + offset;
        let now = positions.get(node);
        if (now === undefined && !node.isLeaf) {
            // Retyping or editing the block in the same chain replaces its node.
            const mapped = tr.mapping.mapResult(pos + 1);
            const at = mapped.deletedAcross ? null : tr.doc.resolve(mapped.pos);
            if (at && (node.isTextblock ? at.parent.isTextblock : at.parent.type === node.type)) now = at.before();
        }
        if (now === undefined && node.isLeaf) {
            // So does changing the text of a raw block; one behind a deleted block is another block.
            const at = tr.mapping.map(pos);
            const candidate = tr.doc.nodeAt(at);
            if (candidate?.type === node.type && !holds(tr.before, candidate)) now = at;
        }
        // The anchor rules give this block its own id back.
        if (now !== undefined && node.isTextblock && authored(node)?.id && !authored(tr.doc.nodeAt(now))?.id) taken.add(now);
        if (now !== undefined) add(now);
        return !node.isTextblock;
    });
    // An empty block is not saved, so it stands for the wrapper only when there is no other.
    if (found.length) return found;
    if (unheld) return null;
    return empty === null ? [] : [empty];
}

function holds(doc, node) {
    let found = false;
    doc.descendants(child => { found ||= child === node; });
    return found;
}

// Carve writes these also without content. An empty list or definition list is not written.
const writtenEmpty = new Set(['blockquote', 'carveAdmonition', 'carveDiv', 'carveDirective', 'carveFigureGroup', 'table']);

function updatedFields(attrs, edited) {
    const visited = new Set();
    while (attrs && edited.has(attrs) && !visited.has(attrs)) {
        visited.add(attrs);
        attrs = edited.get(attrs);
    }
    return attrs;
}

function holdsContent(node) {
    let found = false;
    node.descendants(child => { found ||= child.isLeaf || child.isInline; });
    return found;
}

// Deleting from before a wrapper into its last block joins what is left of that block to the
// text before it: the wrapper itself was deleted.
function removedWithSelection(tr, positions, selection, wrapper, start) {
    const { from, to, $to, empty } = selection;
    const [step] = tr.steps;
    if (empty || from > start || to <= start || to >= start + wrapper.nodeSize || !$to.parent.isTextblock) return false;
    if (!(step instanceof ReplaceStep || step instanceof ReplaceAroundStep) || step.from > from || (step.gapFrom ?? step.to) < to) return false;
    let kept = false;
    wrapper.descendants((node, offset) => {
        kept ||= (node.isLeaf || node.isInline) && start + 1 + offset >= $to.end();
        // A conversion replaces the same range but keeps its blocks.
        kept ||= (node.isLeaf || (node.isTextblock && node.content.size > 0)) && positions.has(node);
    });
    return !kept;
}

function repairs(tr, edited, selection) {
    const surviving = new Set();
    const hollow = new Map();
    const { before, doc } = tr;
    const change = new Transform(doc);
    const wrappers = [];
    const originals = new Map();
    before.descendants((node, start) => {
        if (!node.isBlock) return false;
        const attrs = authored(node);
        if (attrs?.id) originals.set(attrs.id, originals.has(attrs.id) ? null : { node, start });
        if (container(node) && attrs) wrappers.push({ wrapper: node, start });
        return !node.isTextblock;
    });
    if (!wrappers.length && !originals.size) return change;

    const positions = new Map();
    const ids = new Set();
    const seen = new Map();
    doc.descendants((node, pos) => {
        if (!node.isBlock) return false;
        const attrs = authored(node);
        if (container(node) && attrs) {
            if (holdsContent(node)) surviving.add(attrs);
            else hollow.set(attrs, pos);
        }
        if (wrappers.length) positions.set(node, pos);
        if (attrs?.id) ids.add(attrs.id);
        const original = originals.get(attrs?.id);
        if (original) {
            const kept = seen.get(attrs);
            // A copied block may precede the original. Only splits lose both node identities;
            // then the first half with content keeps the id.
            // A dragged copy of a rule is the same node, so the original's position decides there.
            const at = tr.mapping.mapResult(original.start, 1);
            const rank = node !== original.node ? 0 : !at.deletedAfter && at.pos === pos ? 2 : 1;
            const better = kept && (rank > kept.rank || (!rank && !kept.rank && !holdsContent(kept.node) && holdsContent(node)));
            if (kept) removeCopiedId(change, better ? kept.pos : pos);
            if (!kept || better) seen.set(attrs, { node, pos, rank });
        }
        return !node.isTextblock;
    });
    for (const { wrapper, start } of wrappers) {
        const attrs = updatedFields(authored(wrapper), edited);
        // A wrapper that was empty before (an extension with its content in slots) keeps what it has.
        if (!attrs || surviving.has(attrs) || (hollow.has(attrs) && !holdsContent(wrapper))) continue;
        // One of two holders of the id is gone (an opened copy): the other one keeps it.
        if (originals.get(attrs.id) === null && ids.has(attrs.id)) continue;
        if (removedWithSelection(tr, positions, selection, wrapper, start)) continue;
        const taken = new Set();
        const blocks = retainedBlocks(tr, positions, wrapper, start, taken);
        // Only a comment is left, which holds no attributes.
        if (!blocks && attrs.id) return null;
        if (!blocks?.length) continue;
        // Emptied in place, so it keeps its attributes. They follow only content that went elsewhere.
        if (hollow.has(attrs) && writtenEmpty.has(doc.nodeAt(hollow.get(attrs)).type.name)
            && blocks.every(pos => !doc.nodeAt(pos).isLeaf && !holdsContent(doc.nodeAt(pos)))) continue;
        // What is left of the wrapper is empty and not saved.
        if (hollow.has(attrs) && attrs.id) removeCopiedId(change, hollow.get(attrs));
        let placed = false;
        for (const pos of blocks) {
            placed = !(attrs.id && taken.has(pos)) && relocate(change, pos, wrapper, attrs);
            if (placed !== false) break;
        }
        if (!placed) return null;
    }
    return change;
}

function structural(step, doc, edited) {
    if (step instanceof AttrStep && step.attr === 'carve') {
        const previous = authored(doc.nodeAt(step.pos));
        if (previous && previous !== step.value?.attrs) edited.set(previous, step.value?.attrs);
        return false;
    }
    if (step instanceof ReplaceAroundStep) {
        // setNodeMarkup replaces only the shell. Respect an intentional rename or reset.
        const sameShell = step.gapFrom === step.from + 1 && step.gapTo === step.to - 1 &&
            step.slice.size === 2 && step.slice.content.firstChild?.type === doc.nodeAt(step.from)?.type;
        if (sameShell) {
            const previous = authored(doc.nodeAt(step.from));
            const next = authored(step.slice.content.firstChild);
            if (previous && previous !== next) edited.set(previous, next);
        }
        return !sameShell;
    }
    if (!(step instanceof ReplaceStep)) return false;
    return step.slice.content.firstChild?.isBlock || !doc.resolve(step.from).sameParent(doc.resolve(step.to));
}

function wrapperPlugin() {
    const pending = new WeakMap();
    return new Plugin({
        filterTransaction(tr, state) {
            if (!tr.docChanged || tr.getMeta('carveWrapperRepair') || tr.getMeta('carveSetContent')) return true;
            // Inline typing and mark changes cannot split or remove a wrapper.
            const edited = new Map();
            let changed = false;
            tr.steps.forEach((step, index) => {
                if (structural(step, tr.docs[index], edited)) changed = true;
            });
            if (!changed) return true;
            const change = repairs(tr, edited, state.selection);
            if (!change) return false;
            if (change.steps.length) pending.set(tr, change.steps);
            return true;
        },
        // Another plugin (the anchor rules) may have appended a transaction after the edit:
        // the repair is found on the edit and mapped through what came after it.
        appendTransaction(transactions, oldState, state) {
            let index = transactions.length - 1;
            while (index >= 0 && !pending.has(transactions[index])) index--;
            if (index < 0) return null;
            const later = new Mapping();
            transactions.slice(index + 1).forEach(tr => later.appendMapping(tr.mapping));
            const tr = state.tr.setMeta('carveWrapperRepair', true);
            for (const step of pending.get(transactions[index])) {
                const mapped = step.map(later);
                if (mapped) tr.maybeStep(mapped);
            }
            return tr.steps.length ? tr : null;
        },
    });
}

function proseSpaces(node, pattern) {
    if (!node?.isText || node.marks.some(mark => mark.type.spec.code)) return 0;
    return node.text.match(pattern)?.[0].length ?? 0;
}

function enter(editor) {
    const { selection, schema, tr } = editor.state;
    if (!selection.empty) {
        // Enter over the first words of a block splits what is left of it.
        if (!selection.$from.sameParent(selection.$to) || selection.$from.parentOffset > 0) return false;
        tr.deleteSelection();
    }
    const { $from } = tr.selection;
    const block = $from.parent;
    if (!['heading', 'paragraph'].includes(block.type.name) || !block.content.size) return false;
    const holder = $from.node(-1);
    const item = family(holder) === 'item';
    const start = $from.pos - proseSpaces($from.nodeBefore, /[ \t]+$/);
    const end = $from.pos + proseSpaces($from.nodeAfter, /^[ \t]+/);
    if (start === $from.start() && (authored(block) || item && authored(holder))) {
        const paragraph = schema.nodes.paragraph.create();
        const depth = item && $from.index(-1) === 0 ? $from.depth - 1 : $from.depth;
        const empty = depth === $from.depth ? paragraph : holder.type.create(null, paragraph);
        if (!$from.node(depth - 1).canReplaceWith($from.index(depth - 1), $from.index(depth - 1), empty.type)) return false;
        editor.view.dispatch(tr.insert($from.before(depth), empty).scrollIntoView());
        return true;
    }
    if (start === $from.start() || end === $from.end()) return false;
    if (item) {
        if (start === end) return false;
        return editor.chain().deleteRange({ from: start, to: end }).splitListItem(holder.type.name).run();
    }
    if (start === end && !authored(block) && !block.attrs.carve?.generatedId) return false;
    if (!canSplit(tr.doc, start)) return false;
    tr.delete(start, end).split(start);
    if (block.attrs.carve?.generatedId) removeCopiedId(tr, start + 1);
    tr.setSelection(TextSelection.create(tr.doc, start + 2));
    editor.view.dispatch(tr.scrollIntoView());
    return true;
}

function backspace(editor) {
    const { empty, $from } = editor.state.selection;
    if (!empty || $from.parentOffset) return false;
    for (let depth = $from.depth - 1; depth > 0 && !$from.index(depth); depth--) {
        const node = $from.node(depth);
        if (!family(node) || !authored(node)) continue;
        if (family(node) === 'quote') return editor.commands.lift('blockquote');
        const listDepth = family(node) === 'list' ? depth : depth - 1;
        if ($from.index(listDepth)) return editor.commands.joinBackward();
        return editor.commands.liftListItem($from.node(listDepth + 1).type.name);
    }
    return false;
}

export const CarveWrapperRules = Extension.create({
    name: 'carveWrapperRules',
    priority: 110,
    addProseMirrorPlugins: () => [wrapperPlugin()],
    addKeyboardShortcuts() {
        return { Enter: () => enter(this.editor), Backspace: () => backspace(this.editor) };
    },
});
