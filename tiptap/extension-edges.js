// Edits at the start of an inline extension (`:cite[a]`). At the start of a line ProseMirror gives typed text the
// marks of the text after it, so a word typed before a citation would join its key; and no edit may leave a letter,
// a digit or a symbol's colon right before the sigil, which no source can spell. Typing may not put a letter or
// a digit before a symbol, a mention or a tag either.
import * as History from '@tiptap/pm/history';
import { Mark } from '@tiptap/pm/model';
import { Transform } from '@tiptap/pm/transform';
import { ENDS_IN_WORD, proseMirrorToTree } from './tree.js';

const isHistoryTransaction = Reflect.get(History, 'isHistoryTransaction') ?? ((tr) => Boolean(tr.getMeta('history$')));

const extensionOf = (node) => node?.marks.find((mark) => mark.type.name === 'carveInlineExtension');
const isExtensionAtom = (node) => node.type.name === 'carveInline' && node.attrs.carve?.type === 'inline_extension';
const isSigilAtom = (node) => node.type.name === 'carveInline' && ['symbol', 'mention', 'tag'].includes(node.attrs.carve?.type);
const isBracedComment = (node) => node?.type === 'comment' && node.form === 'braced';

/** Whether the source of the tree node `node` ends in a character that a sigil cannot follow (C2-I-090, C2-I-129). */
function endsInWord(node) {
    if (node?.type === 'text') return ENDS_IN_WORD.test(node.value);
    // Attributes end in a brace.
    if (node?.attrs !== undefined || node?.lang !== undefined) return false;
    return node?.type === 'symbol' || (node?.type === 'mention' && ENDS_IN_WORD.test(node.target)) || (node?.type === 'tag' && ENDS_IN_WORD.test(node.name));
}

/**
 * `tr` with the text that `transactions` inserted at the start of a textblock, right before an extension, taken out
 * of that extension and of the marks on it: the text was typed before the citation, not into its key.
 */
function repairLineStarts(transactions, tr) {
    transactions.forEach((done, at) => {
        // Typing inserts; a transaction that also deletes replaces content, which stays where it was put.
        // A structure step, such as a new block type, only moves the block's edges.
        if (done.steps.some((step) => step.slice !== undefined && step.from !== step.to && !step.structure)) return;
        // Where repaired text ends, in the coordinates of the step at hand: a chained insertion there joins it.
        let edges = [];
        done.steps.forEach((step, index) => {
            const previous = done.docs[index];
            const map = step.getMap();
            const typedText = step.slice !== undefined && step.from === step.to && step.slice.size > 0 && step.slice.content.content.every((node) => node.isText);
            const $at = typedText ? previous.resolve(step.from) : null;
            const extension = extensionOf($at?.nodeAfter);
            if ($at === null || !$at.parent.inlineContent || extension === undefined || ($at.parentOffset !== 0 && !edges.includes(step.from))) {
                edges = edges.map((edge) => map.map(edge, 1));
                return;
            }
            const later = done.mapping.slice(index + 1);
            for (const next of transactions.slice(at + 1)) later.appendMapping(next.mapping);
            const start = later.map(step.from, -1);
            const end = later.map(step.from + step.slice.size, -1);
            let inherited = end > start;
            tr.doc.nodesBetween(start, end, (node) => {
                if (node.isInline) inherited &&= extension.isInSet(node.marks);
            });
            if (inherited) for (const mark of $at.nodeAfter.marks) tr.removeMark(start, end, mark);
            edges = [...edges.map((edge) => map.map(edge, 1)), step.from + step.slice.size];
        });
    });
    return tr;
}

// Undo and redo restore marks as they were, and pasted or dropped content brings its own.
const typed = (tr) => !isHistoryTransaction(tr) && !tr.getMeta('paste') && tr.getMeta('uiEvent') !== 'paste' && tr.getMeta('uiEvent') !== 'drop';

/** The ProseMirror plugin hook. */
export function repairExtensionStarts(transactions, _old, state) {
    const tr = repairLineStarts(transactions.filter(typed), state.tr);
    return tr.docChanged ? tr : null;
}

/** Whether `tr`, with the line-start repair applied, glues a word or a symbol to the sigil of an inline extension. */
export function gluesToExtension(tr) {
    const doc = typed(tr) ? repairLineStarts([tr], new Transform(tr.doc)).doc : tr.doc;
    const start = tr.before.content.findDiffStart(doc.content);
    if (start === null) return false;
    const end = Math.max(start, tr.before.content.findDiffEnd(doc.content)?.b ?? start);
    // Deleting the space before a symbol, a mention or a tag stays the author's choice: it is saved as text.
    const types = typed(tr) && tr.steps.some((step) => step.slice?.size > 0 && step.slice.content.content.every((node) => node.isText));
    // A join that was there before does not block the edit.
    const back = tr.mapping.invert();
    const joinedBefore = (at) => {
        const old = back.mapResult(at);
        // An atom that this transaction inserted.
        if (old.deleted) return false;
        const $old = tr.before.resolve(old.pos);
        return joinedAtoms($old.parent).some(({ offset }) => offset === $old.parentOffset);
    };
    let glued = false;
    doc.nodesBetween(Math.max(0, start - 1), Math.min(doc.content.size, end + 1), (node, pos) => {
        if (glued || !node.isTextblock) return !glued;
        glued = (types && joinedAtoms(node).some(({ after, offset }) => pos + 1 + offset >= start && pos + 1 + after <= end && !joinedBefore(pos + 1 + offset))) || holdsExtension(node) && gluedInBlock(node, Math.max(start, pos + 1) - pos - 1, Math.min(end, pos + node.nodeSize - 1) - pos - 1);
        return false;
    });
    return glued;
}

/**
 * The symbols, mentions and tags in `block` by `offset`, each with the end `after` of the node before it, that stand right behind a letter or a digit, which makes them text
 * (C2-I-090). The editor nodes decide: the kit's tree of the block holds the text already. A mark that opens or closes
 * between them stands there with its delimiter.
 */
function joinedAtoms(block) {
    let previous = null;
    let after = 0;
    const joined = [];
    block.forEach((node, offset) => {
        const data = node.attrs.carve;
        if (node.type.name === 'carveInline' && isBracedComment(data)) return;
        if (isSigilAtom(node) && previous !== null && Mark.sameSet(previous.marks, node.marks)
            && (previous.isText ? ENDS_IN_WORD.test(previous.text) : previous.type.name === 'carveInline' && previous.attrs.carve?.type !== 'symbol' && endsInWord(previous.attrs.carve))) joined.push({ after, offset });
        previous = node;
        after = offset + node.nodeSize;
    });
    return joined;
}

/** Whether `block` holds an inline extension, as a mark on its text or as an atom. */
function holdsExtension(block) {
    let found = false;
    block.descendants((node) => {
        found ||= extensionOf(node) !== undefined || isExtensionAtom(node);
        return !found;
    });
    return found;
}

/**
 * Whether an inline extension in `block` follows a node whose source ends in a letter, a digit or a symbol's colon. A braced comment between
 * them counts as nothing (C2-I-026), and a sigil there starts no form (C2-I-090). The kit's tree of the block
 * decides; a block it cannot read without the host's mark mapping is judged on the editor nodes from `from` to `to`.
 */
function gluedInBlock(block, from, to) {
    let tree;
    try {
        tree = proseMirrorToTree({ type: 'doc', content: [block.toJSON()] });
    } catch {
        return gluedAtEdges(block, from, to);
    }
    const glued = (children) => {
        let previous;
        for (const node of children ?? []) {
            if (node.type === 'inline_extension' && endsInWord(previous)) return true;
            if (glued(node.children)) return true;
            if (!isBracedComment(node)) previous = node;
        }
        return false;
    };
    return glued(tree.children);
}

/**
 * Whether an extension opens behind a word or a symbol at an edge between `from` and `to` of `block`, a braced comment between
 * them included. Without the tree, the nesting depth the kit keeps on each mark tells a mark around the extension,
 * whose opener stands between them, from one inside it, as does a mark that runs on past the extension.
 */
function gluedAtEdges(block, from, to) {
    let previous = null;
    let previousEnd = 0;
    // The marks of the comments passed over since `previous`.
    let passed = [];
    let glued = false;
    const nodes = [];
    block.forEach((node) => nodes.push(node));
    // A mark that also covers the node after the extension's run opened before the extension: it stands around it.
    const outlasts = (mark, extension, index) => {
        let next = index + 1;
        while (next < nodes.length && extension?.isInSet(nodes[next].marks)) next++;
        return next < nodes.length && mark.isInSet(nodes[next].marks);
    };
    block.forEach((node, offset, index) => {
        if (glued) return;
        // A comment counts as nothing (C2-I-026), unless it is where an extension opens.
        if (node.type.name === 'carveInline' && isBracedComment(node.attrs.carve) && (extensionOf(node) === undefined || extensionOf(node).isInSet(previous?.marks ?? []))) {
            passed.push(...node.marks);
            return;
        }
        const extension = extensionOf(node);
        const opens = isExtensionAtom(node) || (extension !== undefined && !extension.isInSet(previous?.marks ?? []));
        const depth = extension?.attrs.carve?.$depth;
        // Every mark on an extension atom stands around it, unless an extension mark opens there too: then the depth decides.
        const atom = isExtensionAtom(node) && (extension === undefined || extension.isInSet(previous?.marks ?? []));
        const around = (mark) => mark !== extension && !mark.isInSet(previous?.marks ?? [])
            && (atom || outlasts(mark, extension, index) || (Number.isInteger(mark.attrs.carve?.$depth) && Number.isInteger(depth) && mark.attrs.carve.$depth < depth));
        // A mark that holds only a comment still closes before the extension.
        const closes = previous === null || [...previous.marks, ...passed].some((mark) => !mark.isInSet(node.marks));
        const touched = from <= offset && to >= previousEnd;
        glued = touched && opens && !closes && !node.marks.some(around) && endsInWord(previous.isText ? { type: 'text', value: previous.text } : previous.attrs.carve);
        previous = node;
        passed = [];
        previousEnd = offset + node.nodeSize;
    });
    return glued;
}
