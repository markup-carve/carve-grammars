import { Extension } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { Mapping, ReplaceAroundStep, ReplaceStep, Transform, canSplit } from '@tiptap/pm/transform';

const families = new Map([
    ['blockquote', 'quote'], ['bulletList', 'list'], ['orderedList', 'list'], ['taskList', 'list'],
    ['listItem', 'item'], ['taskItem', 'item'],
]);
const family = node => families.get(node.type.name);
const authored = node => node.attrs.carve?.attrs;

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

// The second list's anchor belongs at the first item it contributed to the join.
// A taken item id leaves no writable slot. Refuse the whole edit in that case.
function relocate(change, pos, wrapper, attrs) {
    const at = change.doc.resolve(pos);
    for (let depth = at.depth; depth > 0; depth--) {
        const host = at.node(depth);
        if (family(host) !== family(wrapper)) continue;
        if (transfer(change, at.before(depth), attrs)) return true;
        if (family(host) !== 'list' || depth === at.depth) return false;
        const { id, ...rest } = attrs;
        return transfer(change, at.before(depth + 1), { id }) && transfer(change, at.before(depth), rest);
    }
    // A list toggle can lift several quotes and reset their text block in one
    // transaction. Leave the paragraph to the anchor rules. A joined list's
    // other items must not acquire the new item's anchor. An ordinary quote
    // lift follows the existing item's required opening paragraph.
    if (family(wrapper) === 'quote' && at.index() === 0 && family(at.parent) === 'item' && family(at.node(-1)) === 'list') {
        if (at.node(-1).childCount === 1 && transfer(change, at.before(-1), attrs)) return true;
        return transfer(change, at.before(), attrs);
    }
    const body = change.doc.nodeAt(pos).type.name === 'carveCaptioned' ? pos + 1 : pos;
    return transfer(change, body, attrs);
}

function removeCopiedId(change, pos) {
    const { attrs = {}, generatedId, ...fields } = change.doc.nodeAt(pos).attrs.carve;
    const { id, ...rest } = attrs;
    if (Object.keys(rest).length) fields.attrs = rest;
    setFields(change, pos, fields);
}

// A list conversion rebuilds wrappers but reuses their children. Lifting a middle
// block instead reuses the wrapper fields on both remaining halves.
function retainedBlock(tr, positions, wrapper, start) {
    let child = wrapper.firstChild;
    let pos = start + 1;
    while (child && family(child)) {
        child = child.firstChild;
        pos++;
    }
    if (positions.has(child)) return positions.get(child);
    // Retyping or editing the lifted block in the same chain replaces its node.
    if (!child?.isTextblock) return undefined;
    const mapped = tr.mapping.mapResult(pos + 1);
    if (mapped.deletedAcross) return undefined;
    const at = tr.doc.resolve(mapped.pos);
    return at.parent.isTextblock ? at.before() : undefined;
}

function updatedFields(attrs, edited) {
    const visited = new Set();
    while (attrs && edited.has(attrs) && !visited.has(attrs)) {
        visited.add(attrs);
        attrs = edited.get(attrs);
    }
    return attrs;
}

function repairs(tr, edited) {
    const surviving = new Set();
    const { before, doc } = tr;
    const change = new Transform(doc);
    const wrappers = [];
    const originals = new Map();
    before.descendants((node, start) => {
        if (!node.isBlock) return false;
        const attrs = authored(node);
        if (attrs?.id) originals.set(attrs.id, originals.has(attrs.id) ? null : node);
        if (family(node) && attrs) wrappers.push({ wrapper: node, start });
        return !node.isTextblock;
    });
    if (!wrappers.length && !originals.size) return change;

    const positions = new Map();
    const seen = new Map();
    doc.descendants((node, pos) => {
        if (!node.isBlock) return false;
        const attrs = authored(node);
        if (family(node) && attrs) surviving.add(attrs);
        if (wrappers.length) positions.set(node, pos);
        const original = originals.get(attrs?.id);
        if (original && seen.has(attrs)) {
            // A copied block may precede the original. Only splits lose both node identities.
            removeCopiedId(change, node === original ? seen.get(attrs) : pos);
        }
        if (original && (!seen.has(attrs) || node === original)) seen.set(attrs, pos);
        return !node.isTextblock;
    });
    for (const { wrapper, start } of wrappers) {
        const attrs = updatedFields(authored(wrapper), edited);
        if (!attrs || surviving.has(attrs)) continue;
        const pos = retainedBlock(tr, positions, wrapper, start);
        if (pos !== undefined && !relocate(change, pos, wrapper, attrs)) return null;
    }
    return change;
}

function structural(step, doc, edited) {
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
        filterTransaction(tr) {
            if (!tr.docChanged || tr.getMeta('carveWrapperRepair')) return true;
            // Inline typing and mark changes cannot split or remove a wrapper.
            const edited = new Map();
            let changed = false;
            tr.steps.forEach((step, index) => {
                if (structural(step, tr.docs[index], edited)) changed = true;
            });
            if (!changed) return true;
            const change = repairs(tr, edited);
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
    const { $from } = selection;
    const block = $from.parent;
    if (!selection.empty || !['heading', 'paragraph'].includes(block.type.name) || !block.content.size) return false;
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
