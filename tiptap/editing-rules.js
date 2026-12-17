import { CellSelection } from '@tiptap/pm/tables';
import { Extension } from '@tiptap/core';
import * as History from '@tiptap/pm/history';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform';
import { enterLine, lineDepth, pasteLine, transformPasted, validLine } from './one-line.js';
import { asParagraph, besideFigure, figureDepth, holdsOther, isPaste, nestedGroup, pasteAcrossFigure, pasteFigure, repairFigures, repairNumbers } from './figure-edits.js';
import { displayedCaptionNumbers } from './reference-labels.js';
import { DOMParser, Fragment, Slice } from '@tiptap/pm/model';
import { anchorPlugin } from './anchor-rules.js';
import { pasteBehindSource, roomBehindSource, sourceSelected, writeBehindSource } from './source-view.js';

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
    const depth = figureDepth($from);
    // ProseMirror fits what is left behind a selection that starts after the image into the figure's caption.
    if (depth && $from.parentOffset > 0 && $to.pos > $from.after(depth)) {
        const rest = tr.doc.resolve(tr.mapping.map($to.pos, 1));
        for (let at = rest.depth; at > 0; at--) {
            if (rest.node(at).type.name === 'carveCaption' && rest.before(at - 1) === tr.mapping.map($from.before(depth), -1)) return false;
        }
    }
    if (depth && $from.sameParent($to)) {
        const left = tr.doc.resolve(tr.mapping.map($from.start(), -1));
        const right = tr.doc.resolve(tr.mapping.map($from.end(), 1));
        if (figureDepth(left) && !left.sameParent(right)) return false;
        const owner = tr.doc.nodeAt(tr.mapping.map($from.before(figureDepth($from))));
        if (owner?.type.name === 'carveCaptioned' && !['paragraph', 'carveMedia'].includes(owner.firstChild.type.name)) return false;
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

// A code block made from, or joined with, a block holding such content would drop it silently. Content the selection covered is the author's to delete.
function losesAtomsToCode(tr, state, start, end) {
    // A join that leaves the code block itself unchanged ends right beside it.
    // A code block the edit changed, or one whose closing boundary it removed (a join from either side); not one that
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

// ProseMirror fits each pasted piece to the caret's context. In a figure the second piece of a line would become
// its caption, so a pasted line arrives there as one paragraph.
function clipboardParser(schema) {
    const parser = DOMParser.fromSchema(schema);
    return Object.assign(Object.create(parser), {
        parseSlice(dom, options) {
            const slice = parser.parseSlice(dom, options);
            const { content } = slice;
            return options?.context && figureDepth(options.context) && content.childCount > 1 && schema.nodes.paragraph.validContent(content)
                ? new Slice(Fragment.from(schema.nodes.paragraph.create(null, content)), 1, 1) : slice;
        },
    });
}

function allowed(tr, state) {
    // The kit's own repairs follow an edit that was allowed.
    if (!tr.docChanged || isHistoryTransaction(tr) || tr.getMeta('carveWrapperRepair') || tr.getMeta('carveFigureRepair')) return true;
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
        if (!validLine(node, previous) || (node.type.name === 'carveMedia' && holdsOther(node))) valid = false;
        if (node.type.name === 'carveFigureGroup' && !isPaste(tr) && nestedGroup(tr.doc.resolve(pos))) valid = false;
        return valid && !node.isTextblock;
    });
    return valid;
}

// Enter over a selection that ends where the next block starts: that block is already the new
// line, so it stays as it is, with its task mark and attributes.
function splitBefore(editor, { $from, $to }) {
    if ($to.parentOffset > 0 || !$to.parent.content.size) return false;
    const depth = figureDepth($from);
    if (lineDepth($to) || figureDepth($to) || (depth && $to.pos < $from.end(depth))) return false;
    const { tr } = editor.state;
    const start = depth ? $from.after(depth) : $from.end();
    const between = [];
    tr.doc.nodesBetween(start, $to.pos, (node, pos) => {
        if (pos < start || pos + node.nodeSize > $to.pos) return true;
        between.push([pos, pos + node.nodeSize]);
        return false;
    });
    for (const [from, to] of between.reverse()) tr.delete(from, to);
    // A figure keeps its image or formula when the selection starts behind it.
    if (!depth) tr.delete($from.pos, $from.end());
    else if ($from.parentOffset) tr.replaceWith($from.before(depth), start, asParagraph($from.parent.cut(0, $from.parentOffset)));
    else tr.delete($from.before(depth), start);
    tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map($to.pos)));
    editor.view.dispatch(tr.scrollIntoView());
    return true;
}

// After the wrapper rules (priority 110), whose repairs these check and complete.
export const CarveEditRepairs = Extension.create({
    name: 'carveEditRepairs',
    priority: 105,
    addProseMirrorPlugins: () => [
        new Plugin({ appendTransaction: repairFigures }),
        new Plugin({ appendTransaction: repairNumbers }),
        anchorPlugin(),
    ],
});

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
                const { selection } = this.editor.state;
                // Tiptap splits across blocks at stale positions and drops text behind the selection.
                // In a chain each split reads the document after the deletion.
                if (selection instanceof TextSelection && !selection.$from.sameParent(selection.$to)) {
                    if (splitBefore(this.editor, selection)) return true;
                    this.editor.chain().deleteSelection().command(({ state, commands }) => {
                        const { $from } = state.selection;
                        if (lineDepth($from) || figureDepth($from)) return true;
                        return commands.first([
                            () => commands.newlineInCode(),
                            () => commands.splitListItem('listItem'),
                            () => commands.splitListItem('taskItem'),
                            () => commands.createParagraphNear(),
                            () => commands.liftEmptyBlock(),
                            () => commands.splitBlock(),
                        ]);
                    }).scrollIntoView().run();
                    return true;
                }
                const depth = lineDepth(this.editor.state.selection.$from);
                return depth ? enterLine(this.editor, depth) : besideFigure(this.editor.view, '');
            },
        };
    },
    addProseMirrorPlugins() {
        return [new Plugin({
            filterTransaction: allowed,
            props: {
                clipboardParser: clipboardParser(this.editor.schema),
                transformPasted,
                // A copied caption number carries the number it shows now, for a paste that writes it as text.
                transformCopied(slice, view) {
                    const numbers = displayedCaptionNumbers(view.state.doc);
                    const live = (fragment) => {
                        const out = [];
                        fragment.forEach((node) => {
                            if (numbers.has(node)) {
                                const { n, ...carve } = node.attrs.carve;
                                const number = numbers.get(node);
                                out.push(node.type.create({ ...node.attrs, carve: number === '#' ? carve : { ...carve, n: number } }, node.content, node.marks));
                            } else out.push(node.isLeaf ? node : node.copy(live(node.content)));
                        });
                        return Fragment.from(out);
                    };
                    return new Slice(live(slice.content), slice.openStart, slice.openEnd);
                },
                handlePaste: (view, event, slice) => pasteBehindSource(view, slice) || (view.state.selection instanceof CellSelection && !slice.size) || pasteAcrossFigure(view, slice) || pasteLine(view, slice) || pasteFigure(view, slice),
                // A figure's line holds no text, so what the browser writes there would be dropped. It goes beside the
                // figure before that: letters as they come, an input method into an empty paragraph.
                handleDOMEvents: {
                    beforeinput(view, event) {
                        if (event.inputType !== 'insertText' || !event.data || !view.editable) return false;
                        if (!writeBehindSource(view, event.data) && !besideFigure(view, event.data)) return false;
                        event.preventDefault();
                        return true;
                    },
                    compositionstart(view) {
                        if (!view.editable) return false;
                        // Without room for it, the input would land in the text beside the block.
                        if (sourceSelected(view.state) && !roomBehindSource(view.state)) view.dom.blur();
                        else if (!writeBehindSource(view, '')) besideFigure(view, '', true);
                        return false;
                    },
                },
                handleTextInput(view, from, to, text) {
                    if (writeBehindSource(view, text)) return true;
                    const { selection: { $from, $to }, schema, storedMarks } = view.state;
                    if ((from === to || $from.pos === from) && besideFigure(view, text)) return true;
                    // Over a selection that leaves the figure, text follows the rules of a paste.
                    if (figureDepth($from) && $to.pos > $from.after(figureDepth($from)) && pasteAcrossFigure(view, new Slice(Fragment.from(schema.text(text, storedMarks)), 0, 0))) return true;
                    if (!lineDepth(view.state.doc.resolve(from)) || !/^\s$/.test(text)) return false;
                    view.dispatch(view.state.tr.insertText(text, from, to));
                    return true;
                },
            },
        })];
    },
});
