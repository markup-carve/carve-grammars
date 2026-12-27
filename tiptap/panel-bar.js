import { createStyleTag } from '@tiptap/core';
import { DOMSerializer } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';

/*
 * The label bar on tab sets (`::: tabs`) and code groups (`::: code-group`): switch, rename, add, remove
 * and reorder panels. Switching is view-local (`data-active`), except that a selection in the panel it hides moves
 * to the panel it shows; the edits are transactions, so they reach the document and the undo history.
 */

const KINDS = ['tabset', 'codegroup'];
const BASE_STYLE = [
    ...KINDS.map((kind) => `.carve-${kind}-panels > * { display: none; }`),
    ...KINDS.map((kind) => `.carve-${kind}-panels > [data-carve-type="title"] { display: block; }`),
].join('\n');

function shownRules(from, to) {
    return KINDS.flatMap((kind) => Array.from({ length: to - from }, (_, at) =>
        `.carve-${kind}[data-active-child="${from + at}"] > .carve-${kind}-panels > :nth-child(${from + at + 1}) { display: block; }`)).join('\n');
}

// Per document: the style tag, how many child indexes its rules cover, and the editors that need it. It grows when a panel
// past them is shown, and goes with its last editor, since a later one can have `injectCSS: false`.
const styles = new WeakMap();

function injectStyle(editor, child) {
    if (editor.options.injectCSS === false) return;
    let style = styles.get(document);
    if (style === undefined) {
        style = { tag: createStyleTag(`${BASE_STYLE}\n${shownRules(0, 16)}`, editor.options.injectNonce, 'carve-panels'), covered: 16, editors: new Set() };
        styles.set(document, style);
    }
    if (!style.editors.has(editor)) {
        const { editors, tag } = style;
        const page = document;
        editors.add(editor);
        editor.on('destroy', () => {
            editors.delete(editor);
            if (editors.size > 0) return;
            tag.remove();
            styles.delete(page);
        });
    }
    if (child < style.covered) return;
    const covered = Math.max(child + 1, style.covered * 2);
    style.tag.textContent += `\n${shownRules(style.covered, covered)}`;
    style.covered = covered;
}

function classesOf(node) {
    const classes = node.attrs.carve?.attrs?.classes;
    return Array.isArray(classes) ? classes : [];
}

/** The text of a panel's title, the `carveTitle` a titled div starts with. */
function titleOf(child) {
    const first = child?.firstChild;
    return first?.type.name === 'carveTitle' ? first.textContent : null;
}

/** A div's own title is not a panel. */
function panelOffset(node) {
    return node.firstChild?.type.name === 'carveTitle' ? 1 : 0;
}

/** Move panel `from` to index `to`: the target is counted in the list without the moved panel. */
function movePanel({ tr, node, pos, from, to }) {
    const children = [];
    node.forEach((child) => children.push(child));
    const moved = children[from];
    if (!moved || !children[to] || from === to) return false;
    let start = pos + 1;
    for (let index = 0; index < from; index++) start += children[index].nodeSize;
    const remaining = children.filter((_, index) => index !== from);
    let insertAt = pos + 1;
    for (let index = 0; index < to; index++) insertAt += remaining[index].nodeSize;
    tr.delete(start, start + moved.nodeSize);
    tr.insert(insertAt, moved);
    return true;
}

function removePanel({ tr, node, index, childPos }) {
    const child = node.maybeChild(index);
    const from = childPos(index);
    if (from === null || !child) return false;
    tr.delete(from, from + child.nodeSize);
    return true;
}

const TABS = {
    kind: 'tabset',
    labelKey: 'tabs',
    labelOf: titleOf,
    fallbackLabel: (index) => `Tab ${index + 1}`,
    setLabel: ({ tr, state, node, index, value, childPos }) => {
        const child = node.maybeChild(index);
        const at = childPos(index);
        if (at === null || child?.type.name !== 'carveDiv') return false;
        const title = child.firstChild?.type.name === 'carveTitle' ? child.firstChild : null;
        if (value === null) {
            if (title !== null) tr.delete(at + 1, at + 1 + title.nodeSize);
            return true;
        }
        const text = state.schema.text(value);
        if (title !== null) tr.replaceWith(at + 2, at + 2 + title.content.size, text);
        else tr.insert(at + 1, state.schema.nodes.carveTitle.create(null, text));
        return true;
    },
    newPanel: (schema, index) => schema.nodes.carveDiv.create(
        { carve: { attrs: { classes: ['tab'] } } },
        [schema.nodes.carveTitle.create(null, schema.text(`Tab ${index + 1}`)), schema.nodes.paragraph.create()],
    ),
};

const CODE_GROUP = {
    kind: 'codegroup',
    labelKey: 'codeBlocks',
    labelOf: (child) => child?.attrs.carve?.groupLabel ?? child?.attrs.language ?? null,
    fallbackLabel: (index) => `Block ${index + 1}`,
    // The label, not the language: renaming a tab must not change the block's highlighting.
    setLabel: ({ tr, node, index, value, childPos }) => {
        const child = node.maybeChild(index);
        const at = childPos(index);
        if (at === null || child?.type.name !== 'codeBlock') return false;
        const { groupLabel, ...rest } = child.attrs.carve ?? {};
        const carve = value === null ? rest : { ...rest, groupLabel: value };
        tr.setNodeAttribute(at, 'carve', Object.keys(carve).length > 0 ? carve : null);
        return true;
    },
    newPanel: (schema, index) => schema.nodes.codeBlock.create({ carve: { groupLabel: `Block ${index + 1}`, $newline: false } }),
};

/** The bar a `carveDiv` gets, or null for a div that is neither a tab set nor a code group. */
export function panelKind(node) {
    const classes = classesOf(node);
    if (classes.includes('tabs')) return TABS;
    if (classes.includes('code-group')) return CODE_GROUP;
    return null;
}

/**
 * Whether a cursor in the textblock `node` types body text: not a term, a title, a caption or the bare paragraph of a
 * block image, and not the empty paragraph the kit puts first in a list item that starts with another block.
 */
function isBodyText(node, parent, index) {
    if (!['paragraph', 'heading'].includes(node.type.name) || ['image', 'math'].includes(node.attrs.carve?.role)) return false;
    return node.content.size > 0 || index > 0 || parent?.childCount === 1 || !['listItem', 'taskItem'].includes(parent?.type.name);
}

const isBibliography = (node) => node.attrs.carve?.kind === 'references';

/**
 * The position of the first node in `node` at `pos` that passes `test` and that no panel bar in it hides, or null.
 * `titles` includes the titles of the sets in it, and `skip` names the nodes it does not look into.
 */
function findShown(view, node, pos, test, titles = false, skip = () => false, parent = null, index = 0) {
    if (skip(node)) return null;
    if (test(node, parent, index)) return pos;
    if (node.isTextblock || node.isAtom) return null;
    const shown = node.type.name === 'carveDiv' && panelKind(node) !== null ? view.nodeDOM(pos)?.getAttribute?.('data-active-child') ?? null : null;
    let at = pos + 1;
    for (let child = 0; child < node.childCount; child++) {
        const inner = node.child(child);
        const found = shown === null || shown === String(child) || (titles && child < panelOffset(node)) ? findShown(view, inner, at, test, titles, skip, node, child) : null;
        if (found !== null) return found;
        at += inner.nodeSize;
    }
    return null;
}

function defaultView(node) {
    return DOMSerializer.renderSpec(document, node.type.spec.toDOM(node));
}

function button(text, className, label) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = className;
    element.textContent = text;
    if (label) element.setAttribute('aria-label', label);
    return element;
}

/** The NodeView of `carveDiv`: a panel bar for tab sets and code groups, the plain rendering for any other div. */
export function carveDivView({ node, editor, getPos }, kitLabels) {
    const spec = panelKind(node);
    if (spec === null) return defaultView(node);
    const messages = kitLabels[spec.labelKey];
    injectStyle(editor, 0);
    let current = node;
    const prefix = `carve-${spec.kind}`;
    const dom = document.createElement('div');
    dom.className = prefix;
    const bar = document.createElement('div');
    bar.className = `${prefix}-bar`;
    bar.contentEditable = 'false';
    bar.setAttribute('role', 'tablist');
    const panels = document.createElement('div');
    panels.className = `${prefix}-panels`;
    dom.append(bar, panels);

    const positioned = () => typeof getPos === 'function' && typeof getPos() === 'number';
    const count = () => current.childCount - panelOffset(current);
    const activeIndex = () => Number(dom.getAttribute('data-active')) || 0;
    const setActive = (index) => {
        const active = Math.min(Math.max(index, 0), Math.max(0, count() - 1));
        dom.setAttribute('data-active', String(active));
        dom.setAttribute('data-active-child', String(active + panelOffset(current)));
        injectStyle(editor, active + panelOffset(current));
        bar.querySelectorAll('[role="tab"]').forEach((tab, at) => {
            tab.setAttribute('aria-selected', String(at === active));
            tab.tabIndex = at === active ? 0 : -1;
        });
    };
    const childPos = (index) => {
        if (!positioned()) return null;
        let pos = getPos() + 1;
        for (let at = 0; at < index; at++) pos += current.child(at).nodeSize;
        return pos;
    };
    // The set's own title stays visible, so a selection in it is not one the panels hold.
    const holdsSelection = () => {
        if (!editable()) return false;
        const { from, to } = editor.state.selection;
        return from > getPos() && to > childPos(panelOffset(current)) && to < getPos() + current.nodeSize;
    };
    /**
     * Show panel `index`. A selection the set `held` moves there unless it is there already, so the next edit does
     * not change unseen text. An edit of the panels can map it out of the set: ask `holdsSelection` before the edit.
     */
    const show = (index, held = holdsSelection()) => {
        setActive(index);
        if (!held) return;
        const { state, view } = editor;
        const { from, to } = state.selection;
        const at = childPos(activeIndex() + panelOffset(current));
        const panel = current.maybeChild(activeIndex() + panelOffset(current));
        const end = at + (panel?.nodeSize ?? 0);
        if (panel === null || (from >= at && to <= end)) return;
        const title = titleOf(panel) === null ? null : panel.firstChild;
        const body = (child) => child.isTextblock && child !== title;
        const text = findShown(view, panel, at, isBodyText, false, isBibliography) ?? findShown(view, panel, at, body) ?? findShown(view, panel, at, body, true) ?? (title === null ? null : at + 1);
        const atom = text === null ? findShown(view, panel, at, (child) => child.isAtom && NodeSelection.isSelectable(child)) : null;
        if (text === null && atom === null) return;
        const selection = text === null ? NodeSelection.create(state.doc, atom) : TextSelection.create(state.doc, text + 1);
        // Tiptap adds its trailing paragraph on any transaction; a switch leaves the document alone.
        view.dispatch(state.tr.setSelection(selection).setMeta('skipTrailingNode', true));
    };
    // No `.focus()`: it would pull the caret out of the bar, and Tiptap schedules it through requestAnimationFrame.
    const run = (edit) => {
        if (!positioned() || !editor.isEditable) return;
        const offset = panelOffset(current);
        editor.chain().command((props) => edit({
            ...props,
            node: current,
            pos: getPos(),
            childPos,
            panel: (index) => index + offset,
        })).run();
    };

    const beginRename = (index, tab) => {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = `${prefix}-rename`;
        const before = spec.labelOf(current.maybeChild(index + panelOffset(current))) ?? '';
        input.value = before;
        input.setAttribute('aria-label', messages.rename);
        let settled = false;
        const commit = (keep) => {
            if (settled) return;
            settled = true;
            const value = input.value.trim();
            input.replaceWith(tab);
            // Writing the same name again would drop the links and formatting in it.
            if (keep && value !== before.trim()) run((props) => spec.setLabel({ ...props, node: current, index: props.panel(index), value: value || null }));
        };
        input.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== 'Escape') return;
            event.preventDefault();
            commit(event.key === 'Enter');
        });
        input.addEventListener('blur', () => commit(true));
        input.addEventListener('mousedown', (event) => event.stopPropagation());
        tab.replaceWith(input);
        input.focus();
        input.select();
    };

    const keyTarget = (key, index) => {
        const last = count() - 1;
        if (key === 'ArrowRight') return Math.min(index + 1, last);
        if (key === 'ArrowLeft') return Math.max(index - 1, 0);
        if (key === 'Home') return 0;
        return key === 'End' ? last : null;
    };

    const tabs = () => {
        const offset = panelOffset(current);
        const out = [];
        for (let index = 0; index < count(); index++) out.push(spec.labelOf(current.child(index + offset)) || spec.fallbackLabel(index));
        return out;
    };
    const editable = () => editor.isEditable && positioned();
    let rendered = null;
    const renderTabs = () => {
        const labels = tabs();
        const key = JSON.stringify([labels, editable()]);
        if (key === rendered) return;
        rendered = key;
        bar.replaceChildren(...labels.map((label, index) => {
            const tab = button(label, `${prefix}-tab`);
            tab.setAttribute('role', 'tab');
            tab.dataset.index = String(index);
            if (editable()) tab.title = messages.renameHint;
            return tab;
        }), ...(editable() ? [controls] : []));
    };

    const actions = {
        left: () => move(-1),
        right: () => move(1),
        add: () => {
            const index = count();
            const held = holdsSelection();
            run(({ tr, state, node, pos }) => {
                tr.insert(pos + 1 + node.content.size, spec.newPanel(state.schema, index));
                return true;
            });
            show(index, held);
        },
        // A container with no panel is no smaller container: the last one stays.
        remove: () => {
            if (count() <= 1) return;
            const index = activeIndex();
            const held = holdsSelection();
            run((props) => removePanel({ ...props, index: props.panel(index) }));
            show(Math.min(index, count() - 1), held);
        },
    };
    const move = (by) => {
        const index = activeIndex();
        if (index + by < 0 || index + by >= count()) return;
        const held = holdsSelection();
        run((props) => movePanel({ ...props, from: props.panel(index), to: props.panel(index + by) }));
        show(index + by, held);
    };
    const controls = document.createElement('span');
    controls.className = `${prefix}-controls`;
    for (const [action, text, className, label] of [
        ['left', '‹', 'move', messages.moveLeft],
        ['right', '›', 'move', messages.moveRight],
        ['add', '+', 'add', messages.add],
        ['remove', '×', 'remove', messages.remove],
    ]) {
        const control = button(text, `${prefix}-${className}`, label);
        control.dataset.action = action;
        controls.appendChild(control);
    }

    // One listener per event on the bar; the buttons carry their index or action.
    const tabOf = (event) => event.target.closest?.('[role="tab"]') ?? null;
    bar.addEventListener('mousedown', (event) => {
        // The editor must not move its selection into the bar.
        if (event.target.closest?.('button')) event.preventDefault();
    });
    // `click` covers the mouse, Enter, Space and assistive technology.
    bar.addEventListener('click', (event) => {
        const action = event.target.closest?.('[data-action]')?.dataset.action;
        if (action !== undefined) actions[action]();
        const tab = tabOf(event);
        if (tab !== null) show(Number(tab.dataset.index));
    });
    bar.addEventListener('keydown', (event) => {
        const tab = tabOf(event);
        const next = tab === null ? null : keyTarget(event.key, Number(tab.dataset.index));
        if (next === null) return;
        event.preventDefault();
        show(next);
        bar.querySelectorAll('[role="tab"]')[next]?.focus();
    });
    bar.addEventListener('dblclick', (event) => {
        const tab = tabOf(event);
        if (tab === null || !editable()) return;
        event.preventDefault();
        beginRename(Number(tab.dataset.index), tab);
    });

    renderTabs();
    setActive(0);
    let shown = editor.isEditable;
    const sync = () => {
        if (shown === editor.isEditable) return;
        shown = editor.isEditable;
        renderTabs();
        setActive(activeIndex());
    };
    // `carveEditable` comes from the kit, also for a switch without an `update` event.
    for (const event of ['update', 'carveEditable']) editor.on(event, sync);

    return {
        dom,
        contentDOM: panels,
        ignoreMutation: (mutation) => bar.contains(mutation.target) ||
            (mutation.type === 'attributes' && mutation.target === dom),
        stopEvent: (event) => bar.contains(event.target),
        update: (updated) => {
            if (updated.type !== current.type || panelKind(updated) !== spec) return false;
            const previous = activeIndex();
            current = updated;
            renderTabs();
            setActive(previous);
            return true;
        },
        destroy: () => {
            for (const event of ['update', 'carveEditable']) editor.off(event, sync);
        },
    };
}
