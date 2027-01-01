import { Extension, extensions, getExtensionField, isiOS, isMacOS } from '@tiptap/core';
import * as History from '@tiptap/pm/history';
import * as View from '@tiptap/pm/view';
import Link from '@tiptap/extension-link';
import { Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state';
import { ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform';
import { cutKey, cutText, enterLine, fitRowBreaks, inCell, lineDepth, copiedText, copySerializer, holdsCells, overfillsRow, pasteIntoCells, pasteLine, plainCellBreaks, transformPasted, validLine } from './one-line.js';
import { asParagraph, besideFigure, figureDepth, holdsOther, isPaste, lineComment, media, nestedGroup, pasteAcrossFigure, pasteFigure, repairFigures, repairNumbers } from './figure-edits.js';
import { displayedCaptionNumbers } from './reference-labels.js';
import { DOMParser, Fragment, Slice } from '@tiptap/pm/model';
import { anchorPlugin } from './anchor-rules.js';
import { pasteForm } from './mark-rules.js';
import { panelKind } from './panel-bar.js';
import { updatedLink } from './link-command.js';
import { gluesToExtension, repairExtensionStarts } from './extension-edges.js';
import { insertionPoint, pasteBehindSource, sourceSelected, writeBehindSource } from './source-view.js';

// Tiptap 2 also supports prosemirror-history before the public predicate.
const isHistoryTransaction = Reflect.get(History, 'isHistoryTransaction') ?? (tr => Boolean(tr.getMeta('history$')));

// ProseMirror fits what is left behind a range that starts after a figure's image into the figure's caption.
function restInCaption(tr, $from, to, mapping) {
    const depth = figureDepth($from);
    if (!depth || !$from.parentOffset || to <= $from.after(depth)) return false;
    const rest = tr.doc.resolve(mapping.map(to, 1));
    const figure = mapping.map($from.before(depth), -1);
    for (let at = rest.depth; at > 0; at--) {
        if (rest.node(at).type.name === 'carveCaption' && rest.before(at - 1) === figure) return true;
    }
    return false;
}

function staysInContext(tr, state) {
    // ProseMirror deletes the selection for a paste without content.
    if (sourceSelected(state) && tr.getMeta('paste') && tr.mapping.mapResult(state.selection.from).deletedAfter) return false;
    // A command names the range it replaces where that is not the selection.
    const range = tr.getMeta('carveRange');
    const { $from, $to } = range ? { $from: state.doc.resolve(range.from), $to: state.doc.resolve(range.to) } : state.selection;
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
    if (restInCaption(tr, $from, $to.pos, tr.mapping)) return false;
    // A command can replace another range than the one that was selected.
    const spilled = tr.steps.some((step, index) => {
        let found = false;
        step.getMap().forEach((from, to) => { found ||= restInCaption(tr, tr.docs[index].resolve(from), to, tr.mapping.slice(index)); });
        return found;
    });
    if (spilled) return false;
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

function hasContent(content) {
    let found = false;
    content.descendants((node) => { found ||= node.isInline || node.isLeaf; return !found; });
    return found;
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
    // A command can name the range instead.
    let { from, to } = tr.getMeta('carveRange') ?? state.selection;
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

// ProseMirror fits each pasted piece to the caret's context. In a figure the second piece of a line would become
// its caption, so a pasted line arrives there as one paragraph.
function clipboardParser(editor) {
    const own = {
        parseSlice(dom, options) {
            const { schema, view } = editor;
            const parser = view.someProp('clipboardParser', (other) => (other === own ? undefined : other)) ?? view.someProp('domParser') ?? DOMParser.fromSchema(schema);
            // ProseMirror drops the last `<br>` of a block, which HTML does not show. In a copy out of an editor it is a break.
            const copied = dom.querySelector?.('[data-pm-slice]') && options?.ruleFromNode;
            const slice = parser.parseSlice(dom, copied ? { ...options, ruleFromNode: (node) => (node.nodeName === 'BR' ? null : options.ruleFromNode(node)) } : options);
            const { content } = slice;
            return options?.context && figureDepth(options.context) && content.childCount > 1 && schema.nodes.paragraph.validContent(content)
                ? new Slice(Fragment.from(schema.nodes.paragraph.create(null, content)), 1, 1) : slice;
        },
    };
    return own;
}

/** Whether all an edit does is delete the line break before a figure's comment, which the repair would put back as an undo step. */
function onlyBreak(tr) {
    const [step] = tr.steps;
    if (tr.steps.length !== 1 || !(step instanceof ReplaceStep) || step.slice.size || step.to - step.from !== 1) return false;
    const $at = tr.before.resolve(step.from);
    if ($at.parent.type.name !== 'carveMedia' || $at.nodeAfter?.type.name !== 'carveSoftBreak') return false;
    const next = $at.parent.maybeChild($at.index() + 1);
    return Boolean(next) && next.type.name !== 'carveSoftBreak';
}

// A loaded figure can have a comment in braces behind its image. An edit keeps that one, but brings no new one.
const spelled = (previous) => (node) => lineComment(node) || Boolean(previous?.content.content.some((other) => other.eq(node)));

/** The document as it was loaded, whose blocks a save can give back with their source. */
const loadedKey = new PluginKey('carveLoaded');

// A document replacement (setContent) is independent of the old cursor.
const loads = (tr) => Boolean(tr.getMeta('carveSetContent')) || (tr.getMeta('preventUpdate') !== undefined && tr.steps[0]?.from === 0 && tr.steps[0].to === tr.before.content.size);

function allowed(tr, state) {
    // The kit's own repairs follow an edit that was allowed.
    if (!tr.docChanged || isHistoryTransaction(tr) || tr.getMeta('carveWrapperRepair') || tr.getMeta('carveFigureRepair')) return true;
    const start = tr.before.content.findDiffStart(tr.doc.content);
    if (start === null) return true;
    const end = tr.before.content.findDiffEnd(tr.doc.content);
    if (loads(tr)) return true;
    if (onlyBreak(tr) || !staysInContext(tr, state) || gluesToExtension(tr)) return false;
    if (losesAtomsToCode(tr, state, start, end.b)) return false;
    const back = tr.mapping.invert();
    let valid = true;
    tr.doc.nodesBetween(start, Math.max(start, end.b), (node, pos, parent, index) => {
        const previous = tr.before.nodeAt(back.map(pos));
        if (node.type.spec.tableRole === 'row' && overfillsRow(tr, parent, index)) valid = false;
        if (!validLine(node, previous) || (node.type.name === 'carveMedia' && holdsOther(node, spelled(previous)))) valid = false;
        // A formula over several lines cannot have a caption.
        if (node.type.name === 'carveCaptioned' && previous?.type === node.type) {
            const lines = ({ firstChild }) => (firstChild.firstChild?.type.name === 'carveMath' ? firstChild.firstChild.attrs.value : '')?.includes('\n');
            if (lines(node) && !lines(previous)) valid = false;
        }
        // A command can make the image's line a paragraph before it writes into it.
        if (node.type.name === 'carveCaptioned' && previous?.type === node.type && previous.firstChild.type.name === 'carveMedia' && node.firstChild.type.name === 'paragraph') {
            const { content } = node.firstChild;
            if (content.content.some(media) && (!previous.firstChild.type.validContent(content) || holdsOther(node.firstChild, spelled(previous.firstChild)))) valid = false;
        }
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
        tr.replaceWith($from.before(depth), $from.after(depth), asParagraph(line));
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
        new Plugin({ appendTransaction: repairExtensionStarts }),
        new Plugin({ appendTransaction: plainCellBreaks }),
        // A loaded table can have such a row, which saves with its source. Undo brings it back.
        new Plugin({
            key: loadedKey,
            state: { init: (_, { doc }) => doc, apply: (tr, loaded) => (loads(tr) ? tr.doc : loaded) },
            appendTransaction: (transactions, old, state) => (transactions.some((tr) => loads(tr) || isHistoryTransaction(tr)) ? null : fitRowBreaks(transactions, old, state, loadedKey.getState(state))),
        }),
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

/** The paragraphs opened for an input method, with the state before. */
const opened = new WeakMap();
/** The views whose paragraph was opened when the input had already begun. Another input ends that. */
const late = new WeakSet();
/** The views whose input ended since. */
const ended = new WeakSet();
const forget = (view) => { if (!view.composing) late.delete(view); };

/** Opens a paragraph for an input method beside a selected block or a figure, whose line holds no text. */
function openForInput(view) {
    const { state } = view;
    if (view.editable && (writeBehindSource(view, '') || besideFigure(view, '', true))) opened.set(view, state);
    return false;
}

function openLate(view) {
    const before = opened.get(view);
    openForInput(view);
    if (opened.get(view) !== before) late.add(view);
    // A later input in that paragraph writes there in full.
    else if (ended.has(view)) late.delete(view);
    ended.delete(view);
    return false;
}

/** Takes out what the browser left of the input in a paragraph opened late: there it can lose track of its first letters. */
function dropLeftovers(view, text, before) {
    const { selection: { empty, $from }, tr } = view.state;
    const left = $from.parent.textContent.length - text.length;
    if (!empty || !$from.depth || left <= 0 || !$from.parent.textContent.endsWith(text)) return;
    // The caret can have moved to another paragraph since.
    if (!view.state.tr.delete($from.before(), $from.after()).doc.eq(before.doc)) return;
    view.dispatch(tr.delete($from.start(), $from.start() + left).setMeta('composition', view.input?.compositionID));
}

/** Removes that paragraph again when nothing was written, as after a canceled input. The view reads the last input a moment later. */
function closeUnused(view, { data } = {}) {
    if (typeof data === 'string') ended.add(view);
    const before = opened.get(view);
    if (before) setTimeout(() => {
        if (view.isDestroyed || opened.get(view) !== before) return;
        // Another input began in the paragraph: what is in it now can be written already.
        if (view.composing) return void late.delete(view);
        opened.delete(view);
        if (late.delete(view) && typeof data === 'string') dropLeftovers(view, data, before);
        const { selection: { empty, $from }, tr } = view.state;
        if (empty && $from.depth && !$from.parent.content.size) tr.delete($from.before(), $from.after());
        // Something was written, perhaps without an input method. What one writes elsewhere later is a step of its own.
        if (!tr.docChanged || !tr.doc.eq(before.doc)) return view.dispatch(History.closeHistory(view.state.tr));
        // With the document of before, its steps to undo and redo fit again.
        const history = view.state.plugins.find(({ key }) => key === 'history$');
        if (history) tr.setMeta(history, { historyState: history.getState(before) });
        view.dispatch(tr.setSelection(Selection.fromJSON(tr.doc, before.selection.toJSON())));
    }, 50);
    return false;
}

const stock = extensions.Commands.config.addCommands();

/** The address that Tiptap's own link paste would set for `slice`, and whether the host allows it. */
function linkPaste(editor, view, event, slice) {
    const link = editor.extensionManager.extensions.find(({ name }) => name === 'link');
    if (!link) return { address: null, allowed: false };
    let address = null;
    // Stands in for the editor, so the handler changes nothing.
    const recorder = { commands: { setMark: (_type, { href }) => { address = href; return true; } } };
    const { name, options, storage } = link;
    const plugins = getExtensionField(link, 'addProseMirrorPlugins', { name, options, storage, editor: recorder, type: view.state.schema.marks.link })?.() ?? [];
    const plugin = plugins.find(({ key }) => key.startsWith('handlePasteLink$'));
    plugin?.props.handlePaste?.call(plugin, view, event, slice);
    const { isAllowedUri: allows, protocols, defaultProtocol } = options;
    // Older versions of Tiptap 2 have no such option, or do not export the check it starts with.
    if (!address || !allows) return { address, allowed: address !== null };
    const defaultValidate = (url) => Boolean(Link.config.addOptions().isAllowedUri(url, { protocols }));
    return { address, allowed: Boolean(allows(address, { defaultValidate, protocols, defaultProtocol })) };
}

function pastedAddress(...paste) {
    const { address, allowed } = linkPaste(...paste);
    return allowed ? address : null;
}

/** Whether two addresses are the same for a browser, which adds the slash of an empty path. */
function sameAddress(one, other) {
    try {
        return one === other || new URL(one).href === new URL(other).href;
    } catch {
        return false;
    }
}

/** Bold or italic without an id, classes or other attributes. */
const plainMark = ({ type, attrs }) => ['bold', 'italic'].includes(type.name) && !attrs.carve?.attrs;

/** `mark` without its id, which only one of the parts of a split link can keep. */
function withoutId(mark) {
    const { id: _id, ...attrs } = mark.attrs.carve?.attrs ?? {};
    const { attrs: _attrs, ...carve } = mark.attrs.carve ?? {};
    return mark.type.create({ ...mark.attrs, carve: Object.keys(attrs).length ? { ...carve, attrs } : carve });
}

/** Links the selection to `href` where it cuts through the links `cut`, which have an id: the first part outside keeps that. */
function splitLinks({ selection: { $from, $to }, doc, schema, tr }, cut, href) {
    const { link } = schema.marks;
    doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
        if (!node.isInline) return;
        const mark = link.isInSet(node.marks);
        if (mark && sameAddress(mark.attrs.href, href)) return;
        const given = mark ? updatedLink(mark, { href }) : link.create({ href });
        tr.addMark(Math.max(pos, $from.pos), Math.min(pos + node.nodeSize, $to.pos), cut.some((whole) => mark?.eq(whole)) ? withoutId(given) : given);
    });
    for (const whole of cut) {
        if (!$from.nodeBefore || !whole.isInSet($from.nodeBefore.marks) || sameAddress(whole.attrs.href, href)) continue;
        let end = $to.pos;
        const rest = [$to.nodeAfter, ...$to.parent.children.slice($to.index() + 1)];
        for (const node of rest) {
            if (!node || !whole.isInSet(node.marks)) break;
            end += node.nodeSize;
        }
        if (end > $to.pos) tr.addMark($to.pos, end, withoutId(whole));
    }
    return tr;
}

/**
 * Tiptap links selected text to an address pasted over it. Handled here instead: a copied link that leads elsewhere
 * than its text says and an address the host does not allow, which are pasted as they are, and a part of a link with an id.
 */
function pasteOtherLink(editor, view, event, slice) {
    const { selection, tr } = view.state;
    const { $from, $to } = selection;
    if (!(selection instanceof TextSelection) || selection.empty || lineDepth($from) || !$from.sameParent($to)) return false;
    let { content } = slice;
    while (content.childCount === 1 && !content.firstChild.isLeaf) content = content.firstChild.content;
    if (!content.content.every((node) => node.isText)) return false;
    const text = content.textBetween(0, content.size);
    // Without `uiEvent` Tiptap's paste rules do not link the text after all.
    const pasted = (change) => view.dispatch(change.scrollIntoView().setMeta('paste', true));
    // Plain text comes with the marks of the selection, its link among them.
    if (pasteForm(view) !== 'text' && content.content.some(({ marks }) => marks.some(({ type, attrs }) => type.name === 'link' && !sameAddress(attrs.href, text)))) {
        pasted(tr.replaceSelection(slice));
        return true;
    }
    const { address, allowed } = linkPaste(editor, view, event, slice);
    if (!address) return false;
    if (!allowed) {
        pasted(tr.replaceSelection(slice));
        return true;
    }
    const inside = $from.parent.childAfter($from.parentOffset).node?.marks ?? [];
    const last = $to.parent.childBefore($to.parentOffset).node?.marks ?? [];
    const cut = [[inside, $from.nodeBefore], [last, $to.nodeAfter]].flatMap(([marks, beside]) => marks.filter((mark) =>
        mark.type.name === 'link' && typeof mark.attrs.carve?.attrs?.id === 'string' && beside && mark.isInSet(beside.marks)));
    if (!cut.length) return false;
    pasted(splitLinks(view.state, cut, address));
    return true;
}

/** Whether `node`, a child of `parent`, is a note or a panel: joined with the next one, it would be gone. */
const standsAlone = (node, parent) => node.type.name === 'carveFootnote' || (parent.type.name === 'carveDiv' && panelKind(parent) !== null && node.type.name !== 'carveTitle');

function holdsContent(node) {
    let found = false;
    node.descendants((child) => { found ||= child.isLeaf && !child.isTextblock && child.type.name !== 'hardBreak'; });
    return found;
}

/** Whether a deletion from the cursor in direction `dir` would join two notes or two panels. */
function joinsNeighbors({ $from, empty }, dir) {
    if (!empty || !$from.parent.isTextblock || $from.parentOffset !== (dir < 0 ? 0 : $from.parent.content.size)) return false;
    for (let depth = $from.depth; depth > 0; depth--) {
        const node = $from.node(depth);
        const parent = $from.node(depth - 1);
        const index = $from.index(depth - 1);
        const neighbor = parent.maybeChild(index + dir);
        if (standsAlone(node, parent)) return Boolean(neighbor && holdsContent(node) && standsAlone(neighbor, parent));
        if (neighbor) return false;
    }
    return false;
}

/** An address pasted over selected text links that text. Tiptap's own handler for it comes after the rules for a cell, caption or title. */
function pasteLink(editor, view, event, slice) {
    const { selection, selection: { from, to }, doc, schema, tr } = view.state;
    if (!(selection instanceof TextSelection) || selection.empty || holdsCells(slice) || !lineDepth(selection.$from) || !selection.$from.sameParent(selection.$to)) return false;
    // Only over plain, bold or italic text: a link does not fit everything else (a footnote), or would split it (an id, another link).
    let plain = true;
    doc.nodesBetween(from, to, (node) => {
        if (node.isInline) plain &&= node.isText && node.marks.every(plainMark);
    });
    if (!plain) return false;
    // Tiptap reads lines as one text.
    let { content } = slice;
    while (content.childCount === 1 && !content.firstChild.isLeaf) content = content.firstChild.content;
    if (!content.childCount || !content.content.every((node) => node.isText)) return false;
    const href = pastedAddress(editor, view, event, slice);
    // A copied link can lead elsewhere than its text says, and a footnote is more than an address. Plain text comes with the bold or italic of the selection.
    const { link } = schema.marks;
    if (!content.content.every(({ marks }) => marks.every((mark) => plainMark(mark) || (mark.type === link && !mark.attrs.carve?.attrs && sameAddress(mark.attrs.href, href))))) return false;
    if (!href || !stock.setMark(link, { href })({ editor, view, state: view.state, tr, dispatch: () => undefined })) return false;
    view.dispatch(tr);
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
        const remove = (dir) => () => {
            const { state, view } = this.editor;
            if (joinsNeighbors(state.selection, dir)) return true;
            if (!endsAtFigure(state.selection)) return false;
            view.dispatch(clearBefore(state.tr, true).scrollIntoView());
            return true;
        };
        return {
            Backspace: remove(-1),
            'Mod-Backspace': remove(-1),
            'Shift-Backspace': remove(-1),
            Delete: remove(1),
            'Mod-Delete': remove(1),
            // The other deletion keys of Tiptap's keymap there.
            ...(isMacOS() || isiOS() ? Object.fromEntries([['Ctrl-h', -1], ['Alt-Backspace', -1], ['Ctrl-d', 1], ['Ctrl-Alt-Backspace', 1], ['Alt-Delete', 1], ['Alt-d', 1]].map(([key, dir]) => [key, remove(dir)])) : {}),
            // In a table cell Tiptap's own key adds the line break.
            'Shift-Enter': () => guarded() && !inCell(this.editor.state),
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
        const { serializer, noteCopy } = copySerializer(this.editor);
        return [new Plugin({
            key: cutKey,
            state: cutText,
            filterTransaction: allowed,
            props: {
                clipboardParser: clipboardParser(this.editor),
                transformPasted,
                clipboardSerializer: serializer,
                clipboardTextSerializer: (slice) => copiedText(slice, this.editor),
                decorations: insertionPoint,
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
                    const copied = new Slice(live(slice.content), slice.openStart, slice.openEnd);
                    noteCopy(copied, view.state);
                    return copied;
                },
                handlePaste: (view, event, slice) => pasteLink(this.editor, view, event, slice) || pasteOtherLink(this.editor, view, event, slice) || pasteBehindSource(view, slice) || pasteIntoCells(view, slice) || pasteAcrossFigure(view, slice)
                        || pasteLine(view, slice, clearSelection) || pasteFigure(view, slice),
                // A figure's line holds no text, so what the browser writes there would be dropped. It goes beside the
                // figure before that: letters as they come, an input method into an empty paragraph.
                handleDOMEvents: {
                    cut: cutToFigure,
                    beforeinput(view, event) {
                        forget(view);
                        // Some write the result of an input as plain text, without ending it.
                        if (view.composing && event.inputType === 'insertText') ended.add(view);
                        if (event.inputType !== 'insertText' || !event.data || !view.editable) return false;
                        if (!writeBehindSource(view, event.data) && !besideFigure(view, event.data)) return false;
                        event.preventDefault();
                        return true;
                    },
                    // Most browsers announce an input method with this key before it starts, when the caret can still move.
                    keydown(view, event) {
                        forget(view);
                        return event.keyCode === 229 && !view.composing && openForInput(view);
                    },
                    keyup: (view) => !view.composing && closeUnused(view),
                    compositionstart: openLate,
                    compositionend: closeUnused,
                },
                handleTextInput(view, from, to, text) {
                    if (writeBehindSource(view, text)) return true;
                    if (from !== to && endsAtFigure(view.state.selection)) {
                        const { $from, $to } = view.state.selection;
                        const tr = clearBefore(view.state.tr).ensureMarks($from.marksAcross($to) ?? []);
                        view.dispatch(tr.insertText(text).scrollIntoView());
                        return true;
                    }
                    const { selection: { $from, $to }, schema, storedMarks } = view.state;
                    if ((from === to || $from.pos === from) && besideFigure(view, text)) return true;
                    // Over a selection that leaves the figure, text goes where a paste does. It is none to the host's paste rules.
                    const typed = { state: view.state, dispatch: (tr) => view.dispatch(tr.setMeta('paste', undefined).setMeta('uiEvent', undefined)) };
                    if (figureDepth($from) && $to.pos > $from.after(figureDepth($from)) && pasteAcrossFigure(typed, new Slice(Fragment.from(schema.text(text, storedMarks)), 0, 0), true)) return true;
                    if (!lineDepth(view.state.doc.resolve(from)) || !/^\s$/.test(text)) return false;
                    view.dispatch(view.state.tr.insertText(text, from, to));
                    return true;
                },
            },
        })];
    },
});
