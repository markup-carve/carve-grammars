import { Extension } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { ReplaceAroundStep, ReplaceStep, Transform, canSplit } from '@tiptap/pm/transform';

const families = new Map([
    ['blockquote', 'quote'], ['bulletList', 'list'], ['orderedList', 'list'], ['taskList', 'list'],
    ['listItem', 'item'], ['taskItem', 'item'],
]);
const family = node => families.get(node.type.name);
const authored = node => node.attrs.carve?.attrs;

function merge(own = {}, incoming) {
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
function relocate(change, pos, wrapper) {
    const attrs = authored(wrapper);
    const at = change.doc.resolve(pos);
    for (let depth = at.depth; depth > 0; depth--) {
        const host = at.node(depth);
        if (family(host) !== family(wrapper)) continue;
        if (transfer(change, at.before(depth), attrs)) return true;
        if (family(host) !== 'list' || depth === at.depth) return false;
        const { id, ...rest } = attrs;
        return transfer(change, at.before(depth + 1), { id }) && transfer(change, at.before(depth), rest);
    }
    return transfer(change, pos, attrs);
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

function repairs(tr, surviving) {
    const { before, doc } = tr;
    const change = new Transform(doc);
    const wrappers = [];
    const counts = new Map();
    before.descendants((node, start) => {
        if (!node.isBlock) return false;
        const attrs = authored(node);
        if (attrs?.id) counts.set(attrs.id, (counts.get(attrs.id) ?? 0) + 1);
        if (family(node) && attrs) wrappers.push({ wrapper: node, start });
        return !node.isTextblock;
    });
    if (!wrappers.length && !counts.size) return change;

    const positions = new Map();
    const seen = new Set();
    doc.descendants((node, pos) => {
        if (!node.isBlock) return false;
        const attrs = authored(node);
        if (family(node) && attrs) surviving.add(attrs);
        if (wrappers.length) positions.set(node, pos);
        if (counts.get(attrs?.id) === 1 && seen.has(attrs)) removeCopiedId(change, pos);
        if (attrs?.id) seen.add(attrs);
        return !node.isTextblock;
    });
    for (const { wrapper, start } of wrappers) {
        if (surviving.has(authored(wrapper))) continue;
        const pos = retainedBlock(tr, positions, wrapper, start);
        if (pos !== undefined && !relocate(change, pos, wrapper)) return null;
    }
    return change;
}

function structural(step, doc, edited) {
    if (step instanceof ReplaceAroundStep) {
        // setNodeMarkup replaces only the shell. Respect an intentional rename or reset.
        const sameShell = step.gapFrom === step.from + 1 && step.gapTo === step.to - 1 &&
            step.slice.size === 2 && step.slice.content.firstChild?.type === doc.nodeAt(step.from)?.type;
        if (sameShell) edited.add(authored(doc.nodeAt(step.from)));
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
            const edited = new Set();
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
        appendTransaction(transactions, oldState, state) {
            const steps = pending.get(transactions[transactions.length - 1]);
            if (!steps) return null;
            const tr = state.tr.setMeta('carveWrapperRepair', true);
            for (const step of steps) tr.step(step);
            return tr;
        },
    });
}

function enter(editor) {
    const { selection, schema, tr } = editor.state;
    const { $from } = selection;
    const block = $from.parent;
    if (!selection.empty || !['heading', 'paragraph'].includes(block.type.name) || !block.content.size) return false;
    const holder = $from.node(-1);
    const item = family(holder) === 'item';
    const text = block.content.textBetween(0, block.content.size, '', '\ufffc');
    const start = $from.start() + text.slice(0, $from.parentOffset).trimEnd().length;
    const end = $from.end() - text.slice($from.parentOffset).trimStart().length;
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
