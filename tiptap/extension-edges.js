// Edits at the edges of an inline extension (`:cite[a]`): its content is an argument, so text typed beside it
// stays outside, and no edit may leave a letter or digit right before its sigil, which no source can spell.
import { proseMirrorToTree } from './tree.js';

const WORD = /[\p{L}\p{N}]$/u;

/** Whether `block` holds an inline extension, as a mark on its text or as an atom. */
function holdsExtension(block) {
    let found = false;
    block.descendants((node) => {
        found ||= node.marks.some((mark) => mark.type.name === 'carveInlineExtension') || (node.type.name === 'carveInline' && node.attrs.carve?.type === 'inline_extension');
        return !found;
    });
    return found;
}

/**
 * Whether an inline extension in the tree of `block` follows text that ends in a letter or digit. A braced
 * comment between them counts as nothing (C2-I-026), and a sigil there starts no form (C2-I-090).
 */
function gluedInTree(block) {
    let tree;
    try {
        tree = proseMirrorToTree({ type: 'doc', content: [block.toJSON()] });
    } catch {
        return false;
    }
    const glued = (children) => {
        let previous;
        for (const node of children ?? []) {
            if (node.type === 'inline_extension' && previous?.type === 'text' && WORD.test(previous.value)) return true;
            if (glued(node.children)) return true;
            if (!(node.type === 'comment' && node.form === 'braced')) previous = node;
        }
        return false;
    };
    return glued(tree.children);
}

/** Whether `tr` glues a word to the sigil of an inline extension in a textblock it changed. */
export function gluesToExtension(tr) {
    const start = tr.before.content.findDiffStart(tr.doc.content);
    if (start === null) return false;
    const end = Math.max(start, tr.before.content.findDiffEnd(tr.doc.content)?.b ?? start);
    let glued = false;
    tr.doc.nodesBetween(Math.max(0, start - 1), Math.min(tr.doc.content.size, end + 1), (node) => {
        if (glued || !node.isTextblock) return !glued;
        glued = holdsExtension(node) && gluedInTree(node);
        return false;
    });
    return glued;
}

const extensionOf = (node) => node?.marks.find((mark) => mark.type.name === 'carveInlineExtension');

/**
 * The marks of text typed beside an extension. Text that replaced a part of one extension's content stays in it;
 * text typed at its edge takes none of the marks nested inside it, which would split it on save.
 */
function repairedMarks(doc, from, to, before) {
    const replaced = [];
    before?.nodesBetween(from.old, to.old, (node) => {
        if (node.isInline) replaced.push(extensionOf(node));
    });
    const kept = replaced.length > 0 && replaced[0] !== undefined && replaced.every((mark) => mark === replaced[0]) ? replaced[0] : null;
    const $from = doc.resolve(from.now);
    const $to = doc.resolve(to.now);
    const outside = [$from.nodeBefore, $to.nodeAfter];
    const inside = outside.filter((node) => extensionOf(node) !== undefined);
    return { kept, nested: (mark) => inside.some((node) => mark.isInSet(node.marks)) && !outside.some((node) => node !== null && extensionOf(node) === undefined && mark.isInSet(node.marks)) };
}

/** Whether the content `step` inserted into `doc`, the document after it, borders an inline extension or replaced part of one. */
function touchesExtension(step, doc, before) {
    const $from = doc.resolve(step.from);
    const $to = doc.resolve(step.from + step.slice.size);
    let replaced = false;
    before.nodesBetween(step.from, step.to, (node) => {
        replaced ||= extensionOf(node) !== undefined;
    });
    return replaced || extensionOf($from.nodeBefore) !== undefined || extensionOf($to.nodeAfter) !== undefined;
}

/** Repairs the marks of text that an edit inserted at the edge of, or into a selection inside, an inline extension. */
export function repairExtensionEdges(transactions, _old, state) {
    let tr = null;
    transactions.forEach((done, at) => {
        done.steps.forEach((step, index) => {
            if (step.slice === undefined || step.slice.size === 0 || !Number.isInteger(step.from)) return;
            // Typing and inline pastes within one line; a replaced document or block is no edge.
            const previous = done.docs[index];
            if (!step.slice.content.content.every((node) => node.isInline) || !previous.resolve(step.from).sameParent(previous.resolve(step.to))) return;
            const after = done.docs[index + 1] ?? done.doc;
            if (!touchesExtension(step, after, done.docs[index])) return;
            // Only a step beside an extension is mapped on to the final document.
            const later = done.mapping.slice(index + 1);
            for (const next of transactions.slice(at + 1)) later.appendMapping(next.mapping);
            const start = later.map(step.from, 1);
            const end = later.map(step.from + step.slice.size, -1);
            if (end > start) tr = repairRange(tr ?? state.tr, { old: step.from, now: start }, { old: step.to, now: end }, done.docs[index]);
        });
    });
    return tr?.docChanged ? tr : null;
}

function repairRange(tr, from, to, before) {
    const { kept, nested } = repairedMarks(tr.doc, from, to, before);
    tr.doc.nodesBetween(from.now, to.now, (node, pos) => {
        if (!node.isText || extensionOf(node) !== undefined) return;
        const start = Math.max(pos, from.now);
        const end = Math.min(pos + node.nodeSize, to.now);
        for (const mark of node.marks) if (nested(mark)) tr.removeMark(start, end, mark);
        if (kept !== null) tr.addMark(start, end, kept);
    });
    return tr;
}
