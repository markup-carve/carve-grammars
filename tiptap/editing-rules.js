import { Extension } from '@tiptap/core';
import * as History from '@tiptap/pm/history';
import { Plugin } from '@tiptap/pm/state';
import { ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform';
import { enterLine, lineDepth, pasteLine, transformPasted, validLine } from './one-line.js';
import { besideFigure, figureDepth, invalidMedia, pasteFigure, repairFigures } from './figure-edits.js';
import { anchorPlugin } from './anchor-rules.js';

// Tiptap 2 also supports prosemirror-history before the public predicate.
const isHistoryTransaction = Reflect.get(History, 'isHistoryTransaction') ?? (tr => Boolean(tr.getMeta('history$')));

function staysInContext(tr, state) {
    const { $from, $to } = state.selection;
    // A block insertion can split a title into a shorter title and a body
    // without violating the schema. Keep edits inside the original line.
    if (['carveTitle', 'carveDefinitionTerm'].includes($from.parent.type.name) && $from.sameParent($to)) {
        // Panel reordering deletes and reinserts the whole title's owner.
        if (tr.mapping.mapResult($from.before()).deletedAcross) return true;
        const mapped = tr.doc.resolve(tr.mapping.map($from.start(), -1));
        if (mapped.depth !== $from.depth || mapped.parent.type !== $from.parent.type) return false;
        if (!mapped.sameParent(tr.doc.resolve(tr.mapping.map($from.end(), 1)))) return false;
    }
    if (figureDepth($from) && $from.sameParent($to)) {
        const left = tr.doc.resolve(tr.mapping.map($from.start(), -1));
        const right = tr.doc.resolve(tr.mapping.map($from.end(), 1));
        if (figureDepth(left) && !left.sameParent(right)) return false;
        const owner = tr.doc.nodeAt(tr.mapping.map($from.before(figureDepth($from))));
        if (owner?.type.name === 'carveCaptioned' && owner.firstChild.type.name !== 'paragraph') return false;
    }
    return true;
}

// Inline content a code block cannot hold: atoms (images, math, references)
// and text carrying a Carve inline mark (an inline footnote).
// A hard break becomes a newline in a code block, so it is not counted; a soft
// break (a source line break) is not converted and counts. Marked text counts per
// character, so a partly selected note is weighed exactly.
const breaks = new Set(['hardBreak']);
function atoms(doc, from = 0, to = doc.content.size) {
    let count = 0;
    doc.nodesBetween(from, to, (node, pos) => {
        // A caption number written as text when its caption goes is not lost either.
        if (!node.isInline || breaks.has(node.type.name) || node.attrs.carve?.type === 'caption_number') return;
        if (!node.isText) {
            if (pos >= from && pos + node.nodeSize <= to) count++;
        } else if (node.marks.some(mark => mark.type.name.startsWith('carveInline'))) {
            count += Math.min(to, pos + node.nodeSize) - Math.max(from, pos);
        }
    });
    return count;
}

// A code block (or a comment, raw or frontmatter block) made from, or joined with, a block holding such content would
// drop it silently. Content the selection covered is the author's to delete.
function losesAtomsToCode(tr, state, start, end) {
    // A join that leaves the code block itself unchanged ends right beside it.
    // A source block (code, a comment, raw output, frontmatter) the edit changed, or
    // one whose closing boundary it removed (a join from either side); not one that
    // merely stands beside the change.
    let code = false;
    const back = tr.mapping.invert();
    tr.doc.nodesBetween(Math.max(0, start - 1), Math.min(tr.doc.content.size, Math.max(start, end) + 1), (node, pos) => {
        if (node.type.spec.code && !tr.before.nodeAt(back.map(pos))?.eq(node)) code = true;
        return !code;
    });
    if (!code) {
        tr.before.descendants((node, pos) => {
            if (code) return false;
            if (!node.type.spec.code) return true;
            // A join keeps the block's start; deleting the block (or its container) whole does not.
            if (tr.mapping.mapResult(pos + node.nodeSize - 1, 1).deletedAfter && !tr.mapping.mapResult(pos, 1).deleted) code = true;
            return false;
        });
    }
    if (!code) return false;
    // Only what a step replacing the whole selection removed from inside it was the
    // author's to delete (typing or pasting over it). In a transaction that also converts a block
    // such a step is what the conversion does to incompatible content (a selected
    // image), so it counts as a loss; a host chaining deleteSelection() before
    // toggleCodeBlock() runs them as two transactions instead.
    // A conversion changes a block's type in place; a ReplaceAroundStep that keeps the
    // unselected rest of a deletion across blocks is no conversion.
    const converted = tr.steps.some((step, index) => step instanceof ReplaceAroundStep && step.insert === 1
        && step.gapFrom === step.from + 1 && step.gapTo === step.to - 1
        && tr.docs[index].nodeAt(step.from)?.type !== step.slice.content.firstChild?.type);
    let { from, to } = state.selection;
    let deleted = 0;
    tr.steps.forEach((step, index) => {
        if (!converted && from < to && (step instanceof ReplaceStep || step instanceof ReplaceAroundStep) && step.from <= from && step.to >= to) {
            deleted += atoms(tr.docs[index], from, to);
        }
        const map = tr.mapping.maps[index];
        from = map.map(from, 1);
        to = map.map(to, -1);
    });
    return atoms(tr.doc) < atoms(tr.before) - deleted;
}

function allowed(tr, state) {
    if (!tr.docChanged || isHistoryTransaction(tr)) return true;
    const start = tr.before.content.findDiffStart(tr.doc.content);
    if (start === null) return true;
    const end = tr.before.content.findDiffEnd(tr.doc.content);
    // A document replacement (setContent) is independent of the old cursor.
    if (tr.getMeta('carveSetContent')) return true;
    if (tr.getMeta('preventUpdate') !== undefined && tr.steps[0]?.from === 0 && tr.steps[0].to === tr.before.content.size) return true;
    if (!staysInContext(tr, state)) return false;
    if (losesAtomsToCode(tr, state, start, end.b)) return false;
    const back = tr.mapping.invert();
    let valid = true;
    tr.doc.nodesBetween(start, Math.max(start, end.b), (node, pos) => {
        const previous = tr.before.nodeAt(back.map(pos));
        if (!validLine(node, previous) || invalidMedia(node, previous)) valid = false;
        return valid && !node.isTextblock;
    });
    return valid;
}

export const CarveEditingRules = Extension.create({
    name: 'carveEditingRules',
    priority: 1100,
    addKeyboardShortcuts() {
        const guarded = () => {
            const { $from } = this.editor.state.selection;
            return Boolean(lineDepth($from) || figureDepth($from));
        };
        return {
            'Shift-Enter': guarded,
            'Mod-Enter': guarded,
            Enter: () => {
                const depth = lineDepth(this.editor.state.selection.$from);
                return depth ? enterLine(this.editor, depth) : besideFigure(this.editor.view, '');
            },
        };
    },
    addProseMirrorPlugins() {
        return [new Plugin({
            filterTransaction: allowed,
            appendTransaction: repairFigures,
            props: {
                transformPasted,
                handlePaste: (view, event, slice) => pasteLine(view, slice) || pasteFigure(view, slice),
                handleTextInput(view, from, to, text) {
                    if (from === to && besideFigure(view, text)) return true;
                    if (!lineDepth(view.state.doc.resolve(from)) || !/^\s$/.test(text)) return false;
                    view.dispatch(view.state.tr.insertText(text, from, to));
                    return true;
                },
            },
        }), anchorPlugin()];
    },
});
