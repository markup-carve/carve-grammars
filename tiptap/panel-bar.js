import { createStyleTag } from '@tiptap/core';
import { DOMSerializer } from '@tiptap/pm/model';

/*
 * The label bar on tab sets (`::: tabs`) and code groups (`::: code-group`): switch, rename, add, remove
 * and reorder panels. Switching is view-local (`data-active`, no transaction); the edits are transactions,
 * so they reach the document and the undo history.
 */

const KINDS = ['tabset', 'codegroup'];
const PANEL_STYLE = [
    ...KINDS.map((kind) => `.carve-${kind}-panels > * { display: none; }`),
    ...KINDS.map((kind) => `.carve-${kind}-panels > [data-carve-type="title"] { display: block; }`),
    ...KINDS.flatMap((kind) => Array.from({ length: 32 }, (_, index) =>
        `.carve-${kind}[data-active-child="${index}"] > .carve-${kind}-panels > :nth-child(${index + 1}) { display: block; }`)),
].join('\n');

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
    noun: 'tab',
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
    noun: 'code block',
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

function defaultView(node) {
    return DOMSerializer.renderSpec(document, node.type.spec.toDOM(node));
}

function button(text, className, label) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = className;
    element.textContent = text;
    if (label) element.setAttribute('aria-label', label);
    // The editor must not move its selection into the bar.
    element.addEventListener('mousedown', (event) => event.preventDefault());
    return element;
}

/** The NodeView of `carveDiv`: a panel bar for tab sets and code groups, the plain rendering for any other div. */
export function carveDivView({ node, editor, getPos }) {
    const spec = panelKind(node);
    if (spec === null) return defaultView(node);
    if (editor.options.injectCSS !== false) createStyleTag(PANEL_STYLE, editor.options.injectNonce, 'carve-panels');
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
        input.value = spec.labelOf(current.maybeChild(index + panelOffset(current))) ?? '';
        input.setAttribute('aria-label', `Rename ${spec.noun}`);
        let settled = false;
        const commit = (keep) => {
            if (settled) return;
            settled = true;
            const value = input.value.trim();
            input.replaceWith(tab);
            if (keep) run((props) => spec.setLabel({ ...props, node: current, index: props.panel(index), value: value || null }));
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

    const renderTabs = () => {
        const offset = panelOffset(current);
        for (let index = 0; index < count(); index++) {
            const tab = button(spec.labelOf(current.child(index + offset)) || spec.fallbackLabel(index), `${prefix}-tab`);
            tab.setAttribute('role', 'tab');
            tab.addEventListener('click', () => setActive(index));
            tab.addEventListener('keydown', (event) => {
                const next = keyTarget(event.key, index);
                if (next === null) return;
                event.preventDefault();
                setActive(next);
                bar.querySelectorAll('[role="tab"]')[next]?.focus();
            });
            if (editor.isEditable && positioned()) {
                tab.title = `Double-click to rename this ${spec.noun}`;
                tab.addEventListener('dblclick', (event) => {
                    event.preventDefault();
                    beginRename(index, tab);
                });
            }
            bar.appendChild(tab);
        }
    };

    const control = (text, className, label, action) => {
        const element = button(text, className, label);
        element.addEventListener('mousedown', action);
        return element;
    };

    const renderControls = () => {
        if (!editor.isEditable || !positioned()) return;
        const controls = document.createElement('span');
        controls.className = `${prefix}-controls`;
        const move = (by) => () => {
            const index = activeIndex();
            if (index + by < 0 || index + by >= count()) return;
            run((props) => movePanel({ ...props, from: props.panel(index), to: props.panel(index + by) }));
            setActive(index + by);
        };
        controls.append(
            control('‹', `${prefix}-move`, `Move this ${spec.noun} left`, move(-1)),
            control('›', `${prefix}-move`, `Move this ${spec.noun} right`, move(1)),
            control('+', `${prefix}-add`, `Add a ${spec.noun}`, () => {
                const index = count();
                run(({ tr, state, node, pos }) => {
                    tr.insert(pos + 1 + node.content.size, spec.newPanel(state.schema, index));
                    return true;
                });
                setActive(index);
            }),
            // A container with no panel is no smaller container: the last one stays.
            control('×', `${prefix}-remove`, `Remove this ${spec.noun}`, () => {
                if (count() <= 1) return;
                const index = activeIndex();
                run((props) => removePanel({ ...props, index: props.panel(index) }));
                setActive(Math.min(index, count() - 1));
            }),
        );
        bar.appendChild(controls);
    };

    const render = () => {
        bar.textContent = '';
        renderTabs();
        renderControls();
    };
    render();
    setActive(0);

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
            render();
            setActive(previous);
            return true;
        },
    };
}
