import { Editor } from '@tiptap/core';
import { AllSelection, NodeSelection, TextSelection } from '@tiptap/pm/state';
import * as engine from '@markup-carve/carve';
import { CarveKit, carveToProseMirror, serializeToCarve } from '../index.js';

// Random edits over fixed seeds. An edit may change what is selected. It must
// never lose what is not: text, atoms, ids. And every result must save.
const sources = {
    figures: '{#one}\n![a](a.png)\n^ Fig #: first\n\nBetween\n\n> ![b](b.png)\n> ^ Inner\n^ Outer\n\n![c](c.png)\n%% note\n^ Third\n\nEnd\n',
    anchors: '{#q .wide}\n> {#h .red}\n> == Quoted\n>\n> {#p}\n> Para\n\n{#two k=v}\n== Second\n\n{#three}\nThird\n',
    lists: '{#l}\n- One\n- {#i}\n  Two\n\n  - Nested\n- Three\n\n. A\n. B\n\n- [x] done\n- [ ] open\n\n* Far\n\n* Apart\n\nMid\n',
    hidden: '---\ntitle: T\n---\n\n%% note\n\nVisible\n\n```=html\n<b>x</b>\n```\n\nText ![in](b.png) and $`x` more\n\n{#c}\n``` js\ncode\n```\n\nLast\n',
    tables: '|= A |= B |\n| a | ![i](i.png) |\n^ Table cap\n\n::: note "News"\nBody\n\n- item\n:::\n\n:: Term\n:  Def\n\nTail\n',
    wrapped: '{#q}\n> {#n}\n> ::: note "News"\n> Body\n> :::\n\n{#r}\n***\n\n{#s}\n> {#v}\n> :: Term\n> :  Def\n\n{#t}\n> {#u}\n> | a | b |\n\n{#x}\n- > ![a](a.png)\n  > ^ Fig #: one\n\nText\n\n![b](b.png)\n^ Fig #*: two*\n',
    panels: '{#g}\n::: figure\n{#p}\n![a](a.png)\n^ Panel #\n\n![b](b.png)\n^ Second\n:::\n^ Fig #\n\n{#r}\n***\n\n{#e}\n= End\n',
    quote: '{#q}\n> Quoted *text*\n>\n> Second\n^ Author\n\nAfter\n\n$$`a+b`\n^ Formula\n',
};

let seed;
const random = n => {
    seed = (seed + 0x6D2B79F5) | 0;
    let v = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    v ^= v + Math.imul(v ^ (v >>> 7), 61 | v);
    return ((v ^ (v >>> 14)) >>> 0) % n;
};
const pick = list => list[random(list.length)];
// A real key event: the keyboardShortcut command replays the steps of an edit at shifted positions.
const key = (name, shiftKey = false) => ({ view }) => {
    view.someProp('handleKeyDown', handler => handler(view, new KeyboardEvent('keydown', { key: name, shiftKey })));
};
const command = (name, ...args) => editor => editor.commands[name](...args);
const paste = (html, text = '') => editor => {
    const clipboardData = new DataTransfer();
    if (html) clipboardData.setData('text/html', html);
    clipboardData.setData('text/plain', text);
    editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
};
const type = text => editor => {
    const { from, to } = editor.state.selection;
    if (!editor.view.someProp('handleTextInput', handler => handler(editor.view, from, to, text))) {
        editor.view.dispatch(editor.state.tr.insertText(text, from, to));
    }
};
const chain = (...names) => editor => names.reduce((commands, name) => commands[name](), editor.chain()).run();
// A drag with the copy key held: the block before or after which it lands is random.
const dragCopy = editor => {
    const { doc, selection, tr } = editor.state;
    const at = pick([0, ...Array.from({ length: doc.childCount }, (_, index) => index + 1)]);
    let pos = 0;
    for (let index = 0; index < at; index++) pos += doc.child(index).nodeSize;
    let slice = selection.content();
    editor.view.someProp('transformPasted', transform => { slice = transform(slice, editor.view); });
    if (slice.openStart || slice.openEnd || slice.content.childCount !== 1) tr.replaceRange(pos, pos, slice);
    else tr.replaceRangeWith(pos, pos, slice.content.firstChild);
    if (tr.docChanged) editor.view.dispatch(tr.setMeta('uiEvent', 'drop'));
};
const edits = {
    bold: command('toggleBold'), h2: command('toggleHeading', { level: 2 }), paragraph: command('setParagraph'),
    bullets: command('toggleBulletList'), numbers: command('toggleOrderedList'), tasks: command('toggleTaskList'),
    quote: command('toggleBlockquote'), code: command('toggleCodeBlock'), rule: command('setHorizontalRule'),
    br: command('setHardBreak'), image: command('setImage', { src: 'n.png', alt: 'n' }), clear: command('clearNodes'),
    enter: key('Enter'), softEnter: key('Enter', true), backspace: key('Backspace'), delete: key('Delete'),
    tab: key('Tab'), shiftTab: key('Tab', true), deleteSelection: command('deleteSelection'), type: type('z'),
    pasteText: paste('', 'uu'), pasteLines: paste('<p>uu</p><p>vv</p>'), pasteImage: paste('<img src="p.png" alt="p">'),
    dragCopy, clearJoin: chain('clearNodes', 'joinBackward'), quoteList: chain('toggleBlockquote', 'toggleBulletList'),
    pasteList: paste('<ul><li>uu</li><li>vv</li></ul>'), pasteHeading: paste('<h2>uu</h2>'),
};

function select(editor) {
    const { doc } = editor.state;
    const kind = random(12);
    if (kind === 0) return new AllSelection(doc);
    if (kind < 3) {
        const nodes = [];
        doc.descendants((node, pos) => {
            if (!node.isText && NodeSelection.isSelectable(node)) nodes.push(pos);
        });
        if (nodes.length) return NodeSelection.create(doc, pick(nodes));
    }
    const spots = [];
    doc.descendants((node, pos) => {
        if (node.isTextblock) spots.push([pos + 1, pos + 1 + node.content.size]);
    });
    if (!spots.length) return new AllSelection(doc);
    const spot = () => {
        const [from, to] = pick(spots);
        return pick([from, to, from + random(to - from + 1)]);
    };
    const anchor = spot();
    return TextSelection.between(doc.resolve(anchor), doc.resolve(kind < 7 ? anchor : spot()));
}

// Formatting may lose nothing at all; the other edits replace or delete the selection.
const formatting = new Set(['bold', 'h2', 'paragraph', 'bullets', 'numbers', 'tasks', 'quote', 'code', 'clear', 'tab', 'shiftTab',
    'dragCopy', 'clearJoin', 'quoteList']);
const concealed = new Set(['carveComment', 'carveRawBlock', 'carveFrontmatter']);
const atom = node => ['image', 'carveMath', 'horizontalRule'].includes(node.type.name);

// The selected ranges. A selected figure medium stands for its figure, which goes with it.
function selected(doc, selection) {
    const ranges = selection.ranges.map(({ $from, $to }) => [$from.pos, $to.pos]).filter(([from, to]) => from < to);
    // Every cell of a table selected: Backspace removes the table.
    if (selection.isColSelection?.() && selection.isRowSelection()) {
        const { $anchorCell } = selection;
        ranges.push([$anchorCell.before(-1), $anchorCell.after(-1)]);
    }
    doc.descendants((node, pos) => {
        if (node.type.name !== 'carveCaptioned') return;
        const media = node.firstChild.type.name === 'paragraph' ? [pos + 2, pos + 3] : [pos + 1, pos + 1 + node.firstChild.nodeSize];
        if (ranges.some(([from, to]) => from <= media[0] && to >= media[1])) ranges.push([pos, pos + node.nodeSize]);
    });
    return ranges;
}

// Text and atoms outside the ranges, as counts, and the ids of blocks with content outside them.
function contents(doc, ranges = [], after = false) {
    const counts = new Map();
    const ids = new Map();
    const add = (name, map = counts) => map.set(name, (map.get(name) ?? 0) + 1);
    const outside = (from, to) => !ranges.some(range => range[0] <= from && range[1] >= to);
    const remains = (node, pos) => {
        let found = false;
        // A wrapper around a rule or a break is still there.
        if (!ranges.length && !node.isTextblock) node.descendants(child => { found ||= ['hardBreak', 'carveInline'].includes(child.type.name); });
        node.descendants((child, offset) => {
            const start = pos + 1 + offset;
            if (child.isText) for (let at = 0; at < child.nodeSize; at++) found ||= outside(start + at, start + at + 1);
            else if (atom(child)) found ||= outside(start, start + child.nodeSize);
        });
        return found;
    };
    doc.descendants((node, pos, parent) => {
        const id = node.attrs.carve?.attrs?.id;
        const held = node.isLeaf ? outside(pos, pos + node.nodeSize) : remains(node, pos) || (!ranges.length && node.isTextblock && (node.content.size > 0 || (after && node.type.name === 'codeBlock')));
        if (id && node.isBlock && held) add(id, ids);
        if (node.isText) {
            [...node.text].forEach((char, index) => {
                if (!/\S/.test(char) || !outside(pos + index, pos + index + 1)) return;
                add(char);
                if (!concealed.has(parent.type.name)) add(`visible ${char}`);
            });
        } else if (atom(node) && outside(pos, pos + node.nodeSize)) {
            add(`${node.type.name} ${node.attrs.src ?? node.attrs.value ?? node.textContent}`);
        }
    });
    return { counts, ids };
}

// The document with the ids on its nodes, for a fault report.
function outline(node) {
    if (node.isText) return JSON.stringify(node.text);
    const id = node.attrs.carve?.attrs?.id;
    const children = [];
    node.forEach(child => children.push(outline(child)));
    return `${node.type.name.replace('carve', '')}${id ? `#${id}` : ''}${children.length ? `(${children.join(', ')})` : ''}`;
}

// A selection from before a wrapper into it deletes the wrapper's start: what is left may join the block before it.
function deletedWrappers(doc, { from, to, empty }) {
    const ids = [];
    if (empty) return ids;
    doc.nodesBetween(from, to, (node, pos) => {
        const id = node.attrs.carve?.attrs?.id;
        if (id && !node.isTextblock && pos >= from && to < pos + node.nodeSize) ids.push(id);
    });
    return ids;
}

function missing(before, after) {
    for (const [name, count] of before) if ((after.get(name) ?? 0) < count) return `${name} ${count} -> ${after.get(name) ?? 0}`;
    return null;
}

function fault(before, selection, edit, editor, source) {
    const { doc } = editor.state;
    try {
        doc.check();
    } catch (error) {
        return `schema: ${error.message}`;
    }
    const ranges = formatting.has(edit) ? [] : edit === 'pasteImage' && selection instanceof NodeSelection
        ? [[selection.from, selection.to]] : selected(before, selection);
    const kept = contents(before, ranges);
    // An empty code block is saved, so an id may stay on one.
    const all = contents(doc, [], true);
    // Backspace or Delete beside a rule removes the rule.
    if (edit === 'clearJoin' || (selection.empty && ['backspace', 'delete'].includes(edit))) {
        kept.counts.delete('horizontalRule ');
        before.descendants(node => { if (node.type.name === 'horizontalRule') kept.ids.delete(node.attrs.carve?.attrs?.id); });
    }
    const lost = missing(kept.counts, all.counts);
    if (lost) return `lost: ${lost}`;
    if (!formatting.has(edit)) for (const gone of deletedWrappers(before, selection)) kept.ids.delete(gone);
    const id = missing(kept.ids, all.ids);
    if (id) return `id: ${id}`;
    const had = contents(before).ids;
    for (const [name, count] of all.ids) if (count > Math.max(1, had.get(name) ?? 0)) return `duplicate id: ${name}`;
    try {
        const saved = serializeToCarve(editor.getJSON(), { engine, source });
        const again = serializeToCarve(carveToProseMirror(saved, { engine }), { engine, source: saved });
        if (again !== saved) return `unstable: ${JSON.stringify([saved, again])}`;
    } catch (error) {
        return `save: ${error.message}`;
    }
    return null;
}

export function run(first, count, length) {
    const faults = new Map();
    let edited = 0;
    let refused = 0;
    for (let start = first; start < first + count; start++) {
        for (const [name, source] of Object.entries(sources)) {
            seed = start * 7919 + name.length * 31 + name.charCodeAt(0);
            const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) });
            document.body.append(editor.view.dom);
            const log = [];
            let clipboard = null;
            for (let step = 0; step < length; step++) {
                editor.view.dispatch(editor.state.tr.setSelection(select(editor)));
                const { selection, doc } = editor.state;
                const what = `${selection.constructor.name} ${selection.from}-${selection.to}`;
                if (random(6) === 0 && !selection.empty) {
                    const clipboardData = new DataTransfer();
                    editor.view.dom.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
                    clipboard = [clipboardData.getData('text/html'), clipboardData.getData('text/plain')];
                    log.push(`${what} copy`);
                    continue;
                }
                const cells = node => !selection.$from.node(-1)?.type.spec.tableRole || !/<t[dh]/.test(node);
                // Pasted cells overwrite the cells beside the caret by design.
                const edit = clipboard && random(4) === 0 && cells(clipboard[0]) ? 'paste' : pick(Object.keys(edits));
                log.push(`${what} ${edit}`);
                let problem;
                const steps = [];
                const listen = ({ transaction, appendedTransactions = [] }) => [transaction, ...appendedTransactions].forEach(tr => steps.push(...tr.steps));
                editor.on('transaction', listen);
                try {
                    if (edit === 'paste') paste(...clipboard)(editor);
                    else edits[edit](editor);
                } catch (error) {
                    problem = `throws: ${error.message}`;
                }
                editor.off('transaction', listen);
                if (!problem && editor.state.doc.eq(doc)) {
                    refused++;
                    continue;
                }
                edited++;
                problem ??= fault(doc, selection, edit, editor, source);
                if (!problem) continue;
                const group = `${problem.split(':')[0]} | ${edit} | ${name}`;
                const known = faults.get(group);
                if (!known || log.length < known.log.length) {
                    faults.set(group, { problem, seed: start, log: [...log], before: outline(doc), after: outline(editor.state.doc), steps: steps.map(step => JSON.stringify(step.toJSON()).slice(0, 300)), count: (known?.count ?? 0) + 1 });
                } else known.count++;
                break;
            }
            editor.destroy();
        }
    }
    return { edited, refused, faults };
}
