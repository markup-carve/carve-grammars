// Edits at the edges of an inline extension (`:cite[a]`): its content is an argument, so text typed beside it
// stays outside, and no edit may leave a letter or digit right before its sigil, which no source can spell.
import * as History from '@tiptap/pm/history';
import { Transform } from '@tiptap/pm/transform';
import { proseMirrorToTree } from './tree.js';

const isHistoryTransaction = Reflect.get(History, 'isHistoryTransaction') ?? ((tr) => Boolean(tr.getMeta('history$')));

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
        // A host mark the kit cannot read without the host's mapping: judged on the editor nodes.
        return gluedInBlock(block);
    }
    const glued = (children) => {
        let previous;
        for (const node of children ?? []) {
            if (node.type === 'inline_extension' && previous?.type === 'text' && WORD.test(previous.value)) return true;
            if (glued(node.children)) return true;
            if (!isBracedComment(node)) previous = node;
        }
        return false;
    };
    return glued(tree.children);
}

const isBracedComment = (node) => node?.type === 'comment' && node.form === 'braced';

/** `gluedInTree` on the editor nodes of `block`: an extension that opens right behind word text that no mark closes after. */
function gluedInBlock(block) {
    let previous = null;
    let glued = false;
    block.forEach((node) => {
        if (glued || (node.type.name === 'carveInline' && isBracedComment(node.attrs.carve))) return;
        const extension = extensionOf(node);
        const opens = (node.type.name === 'carveInline' && node.attrs.carve?.type === 'inline_extension') || (extension !== undefined && !extension.isInSet(previous?.marks ?? []));
        // Any other mark that ends or opens here may write a delimiter between them; only a bare run is surely glued.
        const bare = previous?.isText === true && previous.marks.length === node.marks.filter((mark) => mark !== extension).length
            && previous.marks.every((mark) => mark.isInSet(node.marks));
        glued = opens && bare && WORD.test(previous.text);
        previous = node;
    });
    return glued;
}

/** Whether `tr` glues a word to the sigil of an inline extension in a textblock it changed. */
export function gluesToExtension(tr) {
    // Judged on the marks the edge repair gives the edit, which keeps a replacement inside its extension.
    const doc = isHistoryTransaction(tr) ? tr.doc : repairEdges([tr], new Transform(tr.doc)).doc;
    const start = tr.before.content.findDiffStart(doc.content);
    if (start === null) return false;
    const end = Math.max(start, tr.before.content.findDiffEnd(doc.content)?.b ?? start);
    let glued = false;
    doc.nodesBetween(Math.max(0, start - 1), Math.min(doc.content.size, end + 1), (node) => {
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
    // Equal marks, not one instance: formatting inside an extension splits its text into nodes with marks of their own.
    const kept = replaced.length > 0 && replaced[0] !== undefined && replaced.every((mark) => mark?.eq(replaced[0])) ? replaced[0] : null;
    const $from = doc.resolve(from.now);
    const $to = doc.resolve(to.now);
    const outside = [$from.nodeBefore, $to.nodeAfter];
    const inside = outside.filter((node) => extensionOf(node) !== undefined);
    // A mark on both sides encloses the edge, and one on the plain side is the text's own: neither is the extension's.
    const shared = (mark) => outside.every((node) => node !== null && mark.isInSet(node.marks));
    const plain = (mark) => outside.some((node) => node !== null && extensionOf(node) === undefined && mark.isInSet(node.marks));
    return { kept, nested: (mark) => inside.some((node) => mark.isInSet(node.marks)) && !shared(mark) && !plain(mark) };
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
    // Undo and redo restore marks as they were.
    const tr = repairEdges(transactions.filter((done) => !isHistoryTransaction(done)), state.tr);
    return tr.docChanged ? tr : null;
}

/** `tr` with the repairs of `transactions`, which led to its document. */
function repairEdges(transactions, tr) {
    transactions.forEach((done, at) => {
        done.steps.forEach((step, index) => {
            if (step.slice === undefined || step.slice.size === 0 || !Number.isInteger(step.from)) return;
            // Typing and inline pastes within one line; a replaced document or block is no edge.
            const previous = done.docs[index];
            if (!step.slice.content.content.every((node) => node.isInline) || !previous.resolve(step.from).sameParent(previous.resolve(step.to))) return;
            const after = done.docs[index + 1] ?? done.doc;
            if (!touchesExtension(step, after, previous)) return;
            // Only a step beside an extension is mapped on to the final document.
            const later = done.mapping.slice(index + 1);
            for (const next of transactions.slice(at + 1)) later.appendMapping(next.mapping);
            const start = later.map(step.from, 1);
            const end = later.map(step.from + step.slice.size, -1);
            if (end > start) repairRange(tr, { old: step.from, now: start }, { old: step.to, now: end }, previous);
        });
    });
    return tr;
}

function repairRange(tr, from, to, before) {
    const { kept, nested } = repairedMarks(tr.doc, from, to, before);
    tr.doc.nodesBetween(from.now, to.now, (node, pos) => {
        if (!node.isText || extensionOf(node) !== undefined) return;
        const start = Math.max(pos, from.now);
        const end = Math.min(pos + node.nodeSize, to.now);
        if (kept === null) for (const mark of node.marks) if (nested(mark)) tr.removeMark(start, end, mark);
    });
    // Text and atoms that stay inside the extension keep the formatting they took there; pasted content with an extension of its own keeps that.
    if (kept !== null) {
        tr.doc.nodesBetween(from.now, to.now, (node, pos) => {
            if (node.isInline && extensionOf(node) === undefined) tr.addMark(Math.max(pos, from.now), Math.min(pos + node.nodeSize, to.now), kept);
        });
    }
}
