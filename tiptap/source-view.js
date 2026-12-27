import { Extension } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection, Plugin, Selection, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { opensInput } from './figure-edits.js';

/*
 * The text field of a block that readers do not see (a comment, raw output, frontmatter). The text is the
 * node's `value` attribute, so no edit of the document around it can reach into it.
 */

const SOURCES = new Set(['carveComment', 'carveRawBlock', 'carveFrontmatter']);

/** The block's text. Tiptap 2 lets a host store another type there. */
export const sourceText = ({ attrs: { value } }) => (typeof value === 'string' ? value.replace(/\r\n/g, '\n') : '');

/** `text` as a text field has it, where each CR ends a line. */
const asLines = (text) => text.replace(/\r\n?/g, '\n');

/** The stored text after an edit in the field. A CR that the field does not have stays where the edit does not reach. */
function withEdit(stored, value) {
    if (typeof stored !== 'string' || !stored.includes('\r')) return value;
    const old = stored.match(/\r\n|[^]/g);
    const text = asLines(value);
    const shorter = Math.min(old.length, text.length);
    let start = 0;
    while (start < shorter && asLines(old[start]) === text[start]) start++;
    let end = 0;
    while (end < shorter - start && asLines(old.at(-1 - end)) === text.at(-1 - end)) end++;
    const rest = text.slice(start, text.length - end) + old.slice(old.length - end).join('');
    const kept = old.slice(0, start).join('');
    // Before a line feed, a CR of its own would become a part of that line ending.
    return (rest.startsWith('\n') ? kept.replace(/\r$/, '\n') : kept) + rest;
}

/** Whether a comment, raw block or frontmatter is selected as a whole. */
export const sourceSelected = ({ selection }) => selection instanceof NodeSelection && SOURCES.has(selection.node.type.name);

/** Where a paragraph fits behind the selected block: right there, or behind a definition list, which holds none. */
export function behindSource({ doc, selection: { $to } }) {
    const { paragraph } = doc.type.schema.nodes;
    for (let $pos = $to; ; $pos = doc.resolve($pos.after())) {
        if (!$pos.depth || $pos.parent.canReplaceWith($pos.index(), $pos.index(), paragraph)) return $pos.pos;
    }
}

/** Starts a paragraph with the text behind a selected block, so that what comes next does not replace it. */
export function openBehindSource(tr, text = '') {
    if (!sourceSelected(tr)) return false;
    const { schema } = tr.doc.type;
    const to = behindSource(tr);
    tr.insert(to, schema.nodes.paragraph.create(null, text ? schema.text(text) : null));
    tr.setSelection(TextSelection.create(tr.doc, to + 1 + text.length));
    return true;
}

export function writeBehindSource(view, text) {
    const { tr } = view.state;
    if (!openBehindSource(tr, text)) return false;
    if (!text) opensInput(view, tr);
    view.dispatch(tr.scrollIntoView());
    return true;
}

/** An unseen line behind a selected block with no text next to it. Without one the browser drops what an input method writes. */
export function insertionPoint({ doc, selection }) {
    if (!sourceSelected({ selection }) || selection.$to.nodeAfter?.isTextblock) return null;
    return DecorationSet.create(doc, [Decoration.widget(selection.to, () => {
        const line = document.createElement('span');
        line.className = 'carve-insertion-point';
        Object.assign(line.style, { position: 'absolute', width: '1px', overflow: 'hidden', opacity: '0', pointerEvents: 'none' });
        line.appendChild(document.createElement('br'));
        return line;
    }, { side: -1, raw: true, ignoreSelection: true, key: 'carve-insertion-point' })]);
}

/** Pastes behind a selected block instead of over it. */
export function pasteBehindSource(view, slice) {
    const { state } = view;
    if (!sourceSelected(state) || !slice.size) return false;
    const to = behindSource(state);
    const tr = state.tr.replaceRange(to, to, slice);
    const end = tr.mapping.map(to);
    view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(end), -1)).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
    return true;
}

/** Puts the caret into the field of the selected block. */
export function focusSource({ view, state }) {
    const { selection } = state;
    const field = selection instanceof NodeSelection ? view.nodeDOM(selection.from)?.querySelector?.('textarea.carve-source') : null;
    if (!field) return false;
    field.focus();
    return true;
}

// The elements with a field, which tell the host about their focus.
const watched = new WeakSet();

/** Whether `target` is the text of the editor or a control of a field in it. */
export function inEditor(view, target) {
    if (target === view.dom) return true;
    for (let at = target; at && at !== view.dom; at = at.parentNode) if (watched.has(at)) return view.dom.contains(at);
    return false;
}

// The last focus or blur each editor told its host.
const told = new WeakMap();

/** The field with the last change of an editor's document. */
const typed = new WeakMap();

// Tiptap tells the host about each focus of the text. A move between the text and a field is none to it.
function quietFocus(editor, tr) {
    for (const name of ['focus', 'blur']) {
        const event = tr.getMeta(name)?.event;
        if (!event) continue;
        const inside = event.target === editor.view.dom && event.relatedTarget && inEditor(editor.view, event.relatedTarget);
        if (inside || told.get(editor) === name) {
            tr.setMeta(name, undefined);
            editor.isFocused = inside || name === 'focus';
        } else told.set(editor, name);
    }
    return true;
}

/**
 * Takes over the caret a click set in the text. The view reads it a moment later, and until then a key would act on the
 * block whose field had the focus.
 */
function readCaret(view) {
    const { selection, doc, tr } = view.state;
    if (!sourceSelected(view.state)) return false;
    const { anchorNode, anchorOffset, focusNode, focusOffset } = (view.root.getSelection ? view.root : view.dom.ownerDocument).getSelection() ?? {};
    if (!anchorNode || !view.dom.contains(anchorNode) || !view.dom.contains(focusNode)) return false;
    const [anchor, head] = [view.posAtDOM(anchorNode, anchorOffset), view.posAtDOM(focusNode, focusOffset)];
    if ([anchor, head].some((at) => at >= selection.from && at <= selection.to)) return false;
    view.dispatch(tr.setSelection(TextSelection.between(doc.resolve(anchor), doc.resolve(head))));
    return false;
}

export const CarveFieldFocus = Extension.create({
    name: 'carveFieldFocus',
    // Before the handlers of keys and input.
    priority: 1200,
    addProseMirrorPlugins() {
        const read = (view, event) => event.target === view.dom && readCaret(view);
        return [new Plugin({
            filterTransaction: (tr) => {
                // Edits of a field and what a command does right after them are two undo steps.
                if (tr.docChanged && !tr.getMeta('appendedTransaction') && tr.getMeta('carveField') !== typed.get(this.editor)) {
                    if (typed.get(this.editor)) closeHistory(tr);
                    typed.delete(this.editor);
                }
                return quietFocus(this.editor, tr);
            },
            // Tells the node views about a switch between read-only and editable, also one without an `update` event.
            view: () => {
                let { isEditable } = this.editor;
                return {
                    update: () => {
                        if (isEditable === this.editor.isEditable) return;
                        ({ isEditable } = this.editor);
                        this.editor.emit('carveEditable');
                    },
                };
            },
            props: { handleDOMEvents: { keydown: read, beforeinput: read, compositionstart: read, paste: read, cut: read, copy: read } },
        })];
    },
});

export function sourceField({ node, editor, getPos }, label) {
    let current = node;
    let entered = false;
    let edited = false;
    let composition = null;
    const field = document.createElement('textarea');
    field.className = 'carve-source';
    field.spellcheck = false;
    field.setAttribute('aria-label', label);
    // Looks like the text of its block. Where the browser cannot size it by its content, `rows` does.
    Object.assign(field.style, {
        display: 'block', width: '100%', boxSizing: 'border-box', padding: '0', border: '0', background: 'transparent',
        color: 'inherit', font: 'inherit', resize: 'none',
    });
    field.style.setProperty('field-sizing', 'content');

    const position = () => {
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        return typeof pos === 'number' ? pos : null;
    };
    const commit = (text, separate = entered) => {
        const pos = position();
        const value = withEdit(current.attrs.value, text);
        if (!editor.isEditable || pos === null || value === current.attrs.value) return;
        // As a replacement, not an attribute step, so the history joins what is typed in one go.
        const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, value });
        typed.set(editor, field);
        tr.setMeta('carveField', field);
        // The history keeps the steps of one composition together, however long they take.
        if (composition) tr.setMeta('composition', composition);
        // Two fields next to each other are two undo steps.
        editor.view.dispatch(separate ? closeHistory(tr) : tr);
        entered = false;
        edited = true;
    };
    const render = (updated = current) => {
        current = updated;
        const value = asLines(typeof current.attrs.value === 'string' ? current.attrs.value : '');
        // Setting the value moves the caret, so only a change from outside sets it.
        if (field.value !== value) {
            const { value: old, selectionEnd: caret } = field;
            const focused = field.matches(':focus');
            field.value = value;
            // An undo leaves the caret behind its change. In a run of one character only the old caret tells where that is.
            if (focused) {
                const shorter = Math.min(old.length, value.length);
                let same = 0;
                while (same < shorter && old.at(-1 - same) === value.at(-1 - same)) same++;
                let start = 0;
                while (start < shorter && old[start] === value[start]) start++;
                const at = Math.min(Math.max(caret + value.length - old.length, value.length - same), value.length - Math.min(same, shorter - start));
                field.setSelectionRange(at, at);
            }
        }
        field.rows = Math.max(1, value.replace(/\n$/, '').split('\n').length);
        field.readOnly = !editor.isEditable;
    };
    /** Tells the host about the focus as Tiptap does for the text. */
    const report = (name, event) => {
        const focused = name === 'focus';
        if (editor.isDestroyed || editor.isFocused === focused) return;
        // The focus can be back by now, as when an undo takes the field away.
        const { dom, root } = editor.view;
        if (!focused && dom.ownerDocument.hasFocus() && inEditor(editor.view, root.activeElement)) return;
        editor.isFocused = focused;
        editor.view.dispatch(editor.state.tr.setMeta(name, { event }).setMeta('addToHistory', false));
    };
    const leave = (side) => {
        const pos = position();
        if (pos === null) return;
        const { state, view } = editor;
        const selection = side === 0 ? NodeSelection.create(state.doc, pos)
            : Selection.findFrom(state.doc.resolve(side < 0 ? pos : pos + current.nodeSize), side) ?? NodeSelection.create(state.doc, pos);
        // Focus comes first: the browser's own selection, read on focus, would replace the new one.
        view.focus();
        view.dispatch(closeHistory(view.state.tr.setSelection(selection).scrollIntoView()));
        edited = false;
    };
    // What is done next in the document is an undo step of its own. Not in the event itself, which the view can cause.
    field.addEventListener('blur', () => queueMicrotask(() => {
        if (edited && field.isConnected && !editor.isDestroyed) editor.view.dispatch(closeHistory(editor.state.tr));
        edited = false;
    }));
    // Hosts save when the editor loses the focus, which a control in it does not mean to the view.
    const watch = (element) => {
        watched.add(element);
        element.addEventListener('focusin', (event) => queueMicrotask(() => report('focus', event)));
        element.addEventListener('focusout', (event) => {
            if (!inEditor(editor.view, event.relatedTarget)) queueMicrotask(() => report('blur', event));
        });
    };
    field.addEventListener('focus', () => {
        field.readOnly = !editor.isEditable;
        entered = true;
        // Commands act on the selection, so it follows the focus.
        queueMicrotask(() => {
            const pos = position();
            if (editor.isDestroyed || pos === null || !field.matches(':focus')) return;
            const { selection, doc, tr } = editor.state;
            if (!(selection instanceof NodeSelection && selection.from === pos)) editor.view.dispatch(tr.setSelection(NodeSelection.create(doc, pos)).setMeta('addToHistory', false));
        });
    });
    // The editor can turn read-only while the field has the focus.
    const sync = () => { if (field.readOnly === editor.isEditable) render(); };
    editor.on('update', sync);
    // The document's history holds these edits; the browser's own would record its undo as one more edit.
    const travel = (history) => {
        if (typeof editor.commands[history] !== 'function') return false;
        if (!editor.isEditable) return true;
        editor.commands[history]();
        // The focus follows to the place of the change, where the next key goes.
        const { selection } = editor.state;
        if (!(selection instanceof NodeSelection && selection.from === position()) && !focusSource(editor)) editor.view.focus();
        return true;
    };
    field.addEventListener('compositionstart', () => { composition = Symbol('composition'); });
    // Some browsers send the last input behind this event.
    field.addEventListener('compositionend', () => {
        const ended = composition;
        setTimeout(() => { if (composition === ended) composition = null; });
    });
    const historyOf = (event) => ({ historyUndo: 'undo', historyRedo: 'redo' })[event.inputType];
    field.addEventListener('beforeinput', (event) => {
        if (historyOf(event) && event.cancelable && travel(historyOf(event))) event.preventDefault();
    });
    field.addEventListener('input', (event) => {
        // An undo that could not be canceled is taken back and runs in the document's history.
        if (historyOf(event) && typeof editor.commands.undo === 'function') {
            render();
            travel(historyOf(event));
            return;
        }
        commit(field.value);
        render();
    });
    field.addEventListener('keydown', (event) => {
        if (event.isComposing) return;
        // A host can switch the editor back without an event.
        field.readOnly = !editor.isEditable;
        const { selectionStart: start, selectionEnd: end, value } = field;
        const history = (event.ctrlKey || event.metaKey) && !event.altKey ? { z: event.shiftKey ? 'redo' : 'undo', y: 'redo' }[event.key.toLowerCase()] : undefined;
        if (history) {
            if (!travel(history)) return;
        } else if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        else if (event.key === 'Escape') leave(0);
        else if (start !== end) return;
        else if (['ArrowUp', 'ArrowLeft'].includes(event.key) && start === 0) leave(-1);
        else if (['ArrowDown', 'ArrowRight'].includes(event.key) && start === value.length) leave(1);
        else return;
        event.preventDefault();
    });
    render();
    return { field, commit, render, watch, destroy: () => editor.off('update', sync) };
}

/** Whether an event is for a control in `element`. With the whole block selected, Safari reports a copy as one of its field, which has no focus then. */
export function controlEvent(element, event) {
    if (!element.contains(event.target)) return false;
    return !/^(?:copy|cut|paste|beforeinput|key|composition)/.test(event.type) || element.contains(element.getRootNode().activeElement);
}

/** The attributes that show on the block itself, a host's included. */
const others = ({ attrs: { value: _value, ...attrs } }) => JSON.stringify(attrs);

/** The NodeView of a comment or raw block: its `<pre>` with the field in it. */
export function sourceView(className, label, treeType) {
    return (props) => {
        const { node, HTMLAttributes } = props;
        const dom = document.createElement('pre');
        for (const [name, value] of Object.entries({ ...HTMLAttributes })) {
            if (value !== null && value !== undefined) dom.setAttribute(name, String(value));
        }
        dom.className = [className, HTMLAttributes?.class].filter(Boolean).join(' ');
        // As `renderHTML` writes it, which a host's styles select.
        if (treeType) dom.setAttribute('data-carve-type', treeType);
        const { field, render, watch, destroy } = sourceField(props, label);
        watch(dom);
        dom.appendChild(field);
        return {
            dom,
            update: (updated) => {
                if (updated.type !== node.type || others(updated) !== others(node)) return false;
                render(updated);
                return true;
            },
            stopEvent: (event) => controlEvent(field, event),
            ignoreMutation: () => true,
            destroy,
        };
    };
}
