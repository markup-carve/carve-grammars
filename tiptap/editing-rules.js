import { Extension, extensions, getExtensionField, isiOS, isMacOS } from '@tiptap/core';
import * as History from '@tiptap/pm/history';
import * as View from '@tiptap/pm/view';
import Link from '@tiptap/extension-link';
import { Plugin, Selection, TextSelection } from '@tiptap/pm/state';
import { ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform';
import { enterLine, lineDepth, copiedText, holdsCells, isHidden, pasteIntoCells, pasteLine, transformPasted, validLine, exposesHidden, hidden } from './one-line.js';
import { besideFigure, figureDepth, invalidMedia, isPaste, nestedGroup, pasteAcrossFigure, pasteFigure, repairFigures, repairNumbers } from './figure-edits.js';
import { displayedCaptionNumbers } from './reference-labels.js';
import { Fragment, Slice } from '@tiptap/pm/model';
import { anchorPlugin, withoutId } from './anchor-rules.js';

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

function hasContent(content) {
    let found = false;
    content.descendants((node) => { found ||= node.isInline || node.isLeaf; return !found; });
    return found;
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
    // Only what a step replacing the whole selection, or deleting a part of it, removed was the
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
        const covers = (step instanceof ReplaceStep || step instanceof ReplaceAroundStep) && step.from <= from && step.to >= to;
        // A deletion of some selected blocks, the rest going in other steps. It may fill in the
        // empty caption a figure needs.
        const cuts = step instanceof ReplaceStep && step.from < to && step.to > from && !hasContent(step.slice.content);
        if (!converted && from < to && (covers || cuts)) deleted += atoms(tr.docs[index], Math.max(from, step.from), Math.min(to, step.to));
        const map = tr.mapping.maps[index];
        from = map.map(from, 1);
        to = map.map(to, -1);
    });
    return atoms(tr.doc) < atoms(tr.before) - deleted;
}

function hiddenSize(fragment, from, to) {
    let size = 0;
    fragment.nodesBetween(from, to, (node, pos) => {
        if (hidden.has(node.type.name)) size += Math.min(to, pos + node.nodeSize - 1) - Math.max(from, pos + 1);
        return !node.isTextblock;
    });
    return size;
}

// A join can rebuild its range in one step, which maps the moved text as deleted:
// the same text with more of it in a hidden block.
const rebuildsHidden = (step, doc) => step instanceof ReplaceStep && step.slice.content.firstChild?.isBlock === true
    && hiddenSize(step.slice.content, 0, step.slice.content.size) > hiddenSize(doc, step.from, step.to)
    && step.slice.content.textBetween(0, step.slice.content.size) === doc.textBetween(step.from, step.to);

// A comment, raw output or frontmatter is not shown: no surviving character of
// visible text may end up inside one (a join from the next paragraph, a pasted
// comment absorbing the rest of a line). Typing or pasting inside one, and
// replacing one whole, move no visible text and stay allowed (#1140).
function hidesText(tr) {
    // Every hidden block of the result, found in one pass over the blocks (their inline
    // content is skipped): one that kept its place maps back onto itself and costs nothing.
    const ranges = [];
    tr.doc.descendants((node, pos) => {
        if (hidden.has(node.type.name)) ranges.push([pos + 1, pos + node.nodeSize - 1]);
        return !node.isTextblock;
    });
    if (!ranges.length) return false;
    if (!isPaste(tr) && tr.steps.some((step, index) => rebuildsHidden(step, tr.docs[index]))) return true;
    // Only text that maps back into one of them can have moved in. The ranges it maps
    // back to are merged, so a paste of many comments over one selection reads it once.
    const back = tr.mapping.invert();
    const sources = ranges.map(([from, to]) => [back.map(from, -1), Math.min(tr.before.content.size, back.map(to, 1))])
        .sort((left, right) => left[0] - right[0])
        .reduce((merged, range) => {
            const last = merged[merged.length - 1];
            if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
            else merged.push([...range]);
            return merged;
        }, []);
    // One pass over the original document that only descends into nodes overlapping a
    // source range; mapped positions grow with the original ones, so pointers walk both lists.
    let moved = false;
    let source = 0;
    let index = 0;
    tr.before.descendants((node, pos) => {
        if (moved) return false;
        const end = pos + node.nodeSize;
        while (source < sources.length && sources[source][1] <= pos) source++;
        if (source === sources.length || end <= sources[source][0] || hidden.has(node.type.name)) return false;
        if (!node.isText) return true;
        for (let offset = 0; offset < node.nodeSize && !moved; offset++) {
            const char = tr.mapping.mapResult(pos + offset, 1);
            // deleted, not deletedAfter: older prosemirror-transform marks the character after an insertion.
            if (char.deleted) continue;
            while (index < ranges.length && ranges[index][1] <= char.pos) index++;
            if (index < ranges.length && char.pos >= ranges[index][0]) moved = true;
        }
        return false;
    });
    return moved;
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
    if (hidesText(tr)) return false;
    const back = tr.mapping.invert();
    let valid = true;
    tr.doc.nodesBetween(start, Math.max(start, end.b), (node, pos) => {
        const previous = tr.before.nodeAt(back.map(pos));
        if (!validLine(node, previous) || invalidMedia(node, previous)) valid = false;
        if (node.type.name === 'carveFigureGroup' && !isPaste(tr) && nestedGroup(tr.doc.resolve(pos))) valid = false;
        return valid && !node.isTextblock;
    });
    return valid;
}

// Deletes the blocks from `start` up to the block the selection ends at.
function deleteBetween(tr, start, end) {
    const between = [];
    tr.doc.nodesBetween(start, end, (node, pos) => {
        const after = pos + node.nodeSize;
        if (pos < start || after > end) return true;
        // Neighbors go in one step: each step keeps a document of its own.
        const last = between[between.length - 1];
        if (last?.[1] === pos) last[1] = after;
        else between.push([pos, after]);
        return false;
    });
    for (const [from, to] of between.reverse()) tr.delete(from, to);
}

// Enter over a selection that ends where the next block starts: that block is already the new
// line, so it stays as it is, with its task mark and attributes.
function splitBefore(editor, { $from, $to }) {
    if ($to.parentOffset > 0 || !$to.parent.content.size) return false;
    const depth = figureDepth($from);
    if (lineDepth($to) || (depth && $to.pos < $from.end(depth))) return false;
    const tr = clearBefore(editor.state.tr, depth > 0);
    tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map($to.pos)));
    editor.view.dispatch(tr.scrollIntoView());
    return true;
}

// Whether the selection ends right before the image or formula of a figure. Deleting it as it is
// would join that image to the text before and leave the caption without a figure.
function endsAtFigure(selection) {
    const { $from, $to } = selection;
    return selection instanceof TextSelection && !$from.sameParent($to) && $to.parentOffset === 0 && figureDepth($to) > 0;
}

// Deletes a selection up to the block it ends at, which stays as it is, and leaves the caret where the
// text was. `whole`: a block that was selected from its start goes too, with the wrappers it opens.
function clearBefore(tr, whole = false) {
    const { $from, $to } = tr.selection;
    const shared = $from.sharedDepth($to.pos);
    const depth = figureDepth($from);
    let caret = $from.pos;
    // From the back, without overlaps: Tiptap maps each step again when a command presses a key.
    if (whole && $from.parentOffset === 0) {
        let top = depth || $from.depth;
        while (top - 1 > shared && $from.index(top - 1) === 0) top--;
        caret = $from.before(top);
        deleteBetween(tr, $from.after(top), $to.pos);
        tr.delete(caret, $from.after(top));
    } else if (depth) {
        deleteBetween(tr, $from.after(depth), $to.pos);
        // A figure keeps its image or formula when the selection starts behind it.
        const line = $from.parentOffset ? $from.parent.cut(0, $from.parentOffset) : $from.parent.type.create();
        tr.replaceWith($from.before(depth), $from.after(depth), line);
        caret = $from.before(depth) + 1 + $from.parentOffset;
    } else {
        deleteBetween(tr, $from.end(), $to.pos);
        tr.delete($from.pos, $from.end());
    }
    return tr.setSelection(Selection.near(tr.doc.resolve(Math.min(caret, tr.doc.content.size)), $from.parentOffset ? -1 : 1));
}

const clearSelection = (tr) => (endsAtFigure(tr.selection) ? clearBefore(tr) : tr.deleteSelection());

function pasteToFigure(view, slice) {
    if (!endsAtFigure(view.state.selection)) return false;
    if (slice.size) view.dispatch(clearBefore(view.state.tr).replaceSelection(slice).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
    return true;
}

// The browser's own cut deletes the selection as it is.
function cutToFigure(view, event) {
    const { selection, tr } = view.state;
    if (!view.editable || !endsAtFigure(selection) || !event.clipboardData) return false;
    const content = selection.content();
    // The method exists since prosemirror-view 1.38; Tiptap 2 runs on older ones.
    const { dom, text } = view.serializeForClipboard?.(content) ?? Reflect.get(View, '__serializeForClipboard')(view, content);
    event.preventDefault();
    event.clipboardData.clearData();
    event.clipboardData.setData('text/html', dom.innerHTML);
    event.clipboardData.setData('text/plain', text);
    view.dispatch(clearBefore(tr, true).scrollIntoView().setMeta('uiEvent', 'cut'));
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

// A command that presses a key keeps its steps but not its selection, which would still reach to the figure.
function collapseAtFigure(transactions, old, state) {
    const filled = ({ selection, doc }) => hasContent(doc.slice(selection.from, selection.to).content);
    if (!transactions.some((tr) => tr.docChanged) || !endsAtFigure(old.selection) || !endsAtFigure(state.selection)) return null;
    return filled(old) && !filled(state) ? state.tr.setSelection(TextSelection.create(state.doc, state.selection.from)) : null;
}

// After every other paste handler: a link pasted over text, or code from an editor, has its own.
export const CarvePasteFallback = Extension.create({
    name: 'carvePasteFallback',
    priority: 1,
    addProseMirrorPlugins: () => [new Plugin({ props: { handlePaste: (view, event, slice) => pasteToFigure(view, slice) }, appendTransaction: collapseAtFigure })],
});

const stock = extensions.Commands.config.addCommands();

/** The address that Tiptap's own link paste would set for `slice`, if the host allows it. */
function pastedAddress(editor, view, event, slice) {
    const link = editor.extensionManager.extensions.find(({ name }) => name === 'link');
    if (!link) return null;
    let address = null;
    // Stands in for the editor, so the handler changes nothing.
    const recorder = { commands: { setMark: (_type, { href }) => { address = href; return true; } } };
    const { name, options, storage } = link;
    const plugins = getExtensionField(link, 'addProseMirrorPlugins', { name, options, storage, editor: recorder, type: view.state.schema.marks.link })?.() ?? [];
    const plugin = plugins.find(({ key }) => key.startsWith('handlePasteLink$'));
    plugin?.props.handlePaste?.call(plugin, view, event, slice);
    const { isAllowedUri: allows, protocols, defaultProtocol } = options;
    // Older versions of Tiptap 2 have no such option, or do not export the check it starts with.
    if (!address || !allows) return address;
    const defaultValidate = (url) => Boolean(Link.config.addOptions().isAllowedUri(url, { protocols }));
    return allows(address, { defaultValidate, protocols, defaultProtocol }) ? address : null;
}

/** A link over a part of another link or of formatted text splits it. The id stays with the part outside. */
function keepMarkIds(tr, from, to) {
    const $from = tr.doc.resolve(from);
    const [inside, outside] = [[], []];
    $from.parent.forEach((node, offset) => {
        const pos = $from.start() + offset;
        (pos >= from && pos < to ? inside : outside).push({ node, pos });
    });
    const idOf = ({ attrs }) => attrs.carve?.attrs?.id;
    const same = (mark) => ({ node }) => node.marks.some((other) => other.type === mark.type && idOf(other) === idOf(mark));
    for (const { node, pos } of inside) {
        for (const mark of node.marks) {
            // Formatting around the whole link stays in one piece.
            if (!idOf(mark) || !outside.some(same(mark)) || (mark.type.name !== 'link' && inside.every(same(mark)))) continue;
            tr.addMark(pos, pos + node.nodeSize, mark.type.create(withoutId(mark)));
        }
    }
    return tr;
}

/** An address pasted over selected text links that text. Tiptap's own handler for it comes after the rules for a cell, caption or title. */
function pasteLink(editor, view, event, slice) {
    const { selection, selection: { from, to }, doc, schema, tr } = view.state;
    if (!(selection instanceof TextSelection) || selection.empty || holdsCells(slice) || !lineDepth(selection.$from) || !selection.$from.sameParent(selection.$to)) return false;
    // A link cannot hold a footnote, for one, but can stand in an inline footnote.
    let plain = true;
    const notes = new Set();
    doc.nodesBetween(from, to, (node) => {
        if (!node.isInline) return;
        plain &&= node.isText || ['image', 'hardBreak', 'carveSoftBreak'].includes(node.type.name);
        notes.add(node.marks.some(({ type }) => type.name === 'carveInlineFootnote'));
    });
    if (!plain || notes.size > 1) return false;
    // Tiptap reads lines as one text.
    let { content } = slice;
    for (let depth = 0; content.childCount === 1 && !content.firstChild.isLeaf; depth++) {
        // A comment copied as a whole is no text.
        if (isHidden(content.firstChild) && depth >= slice.openStart) return false;
        content = content.firstChild.content;
    }
    if (!content.childCount || !content.content.every((node) => node.isText)) return false;
    const href = pastedAddress(editor, view, event, slice);
    if (!href || !stock.setMark(schema.marks.link, { href })({ editor, view, state: view.state, tr, dispatch: () => undefined })) return false;
    view.dispatch(keepMarkIds(tr, from, to));
    return true;
}

export const CarveEditingRules = Extension.create({
    name: 'carveEditingRules',
    priority: 1100,
    addKeyboardShortcuts() {
        const guarded = () => {
            const { $from } = this.editor.state.selection;
            return Boolean(lineDepth($from) || figureDepth($from));
        };
        const remove = () => {
            const { state, view } = this.editor;
            if (!endsAtFigure(state.selection)) return false;
            view.dispatch(clearBefore(state.tr, true).scrollIntoView());
            return true;
        };
        return {
            Backspace: remove,
            'Mod-Backspace': remove,
            'Shift-Backspace': remove,
            Delete: remove,
            'Mod-Delete': remove,
            // The other deletion keys of Tiptap's keymap there.
            ...(isMacOS() || isiOS() ? Object.fromEntries(['Ctrl-h', 'Alt-Backspace', 'Ctrl-d', 'Ctrl-Alt-Backspace', 'Alt-Delete', 'Alt-d'].map((key) => [key, remove])) : {}),
            'Shift-Enter': guarded,
            'Mod-Enter': guarded,
            Enter: () => {
                const { selection } = this.editor.state;
                // Tiptap splits across blocks at stale positions and drops text behind the selection.
                // In a chain each split reads the document after the deletion.
                if (selection instanceof TextSelection && !selection.$from.sameParent(selection.$to)) {
                    if (splitBefore(this.editor, selection)) return true;
                    if (exposesHidden(selection.$to)) return true;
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
                transformPasted,
                clipboardTextSerializer: (slice) => copiedText(slice, this.editor),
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
                handlePaste: (view, event, slice) => pasteLink(this.editor, view, event, slice) || pasteIntoCells(view, slice) || pasteAcrossFigure(view, slice)
                        || pasteLine(view, slice, clearSelection) || pasteFigure(view, slice),
                handleDOMEvents: { cut: cutToFigure },
                handleTextInput(view, from, to, text) {
                    if (from !== to && endsAtFigure(view.state.selection)) {
                        const { $from, $to } = view.state.selection;
                        const tr = clearBefore(view.state.tr).ensureMarks($from.marksAcross($to) ?? []);
                        view.dispatch(tr.insertText(text).scrollIntoView());
                        return true;
                    }
                    if (from === to && besideFigure(view, text)) return true;
                    if (!lineDepth(view.state.doc.resolve(from)) || !/^\s$/.test(text)) return false;
                    view.dispatch(view.state.tr.insertText(text, from, to));
                    return true;
                },
            },
        })];
    },
});
