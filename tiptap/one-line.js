import { getTextSerializersFromSchema } from '@tiptap/core';
import { DOMSerializer, Fragment, Slice } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { asParagraph, figureBody, plainInline } from './figure-edits.js';

const cells = new Set(['tableCell', 'tableHeader']);
export const lines = new Set([...cells, 'carveCaption', 'carveTitle', 'carveDefinitionTerm']);
const isBreak = node => ['hardBreak', 'carveSoftBreak'].includes(node.type.name);

export function lineDepth($pos) {
    for (let depth = $pos.depth; depth > 0; depth--) {
        if (lines.has($pos.node(depth).type.name)) return depth;
    }
    return 0;
}

const noteOf = node => node?.marks.find(mark => mark.type.name === 'carveInlineFootnote');
// Marks end at a cell's break and start again behind it, which would make two notes of one.
const insideNote = (before, after) => Boolean(noteOf(before) && noteOf(after)?.eq(noteOf(before)));

// A cell holds hard breaks, one continuation row each. The other lines hold none.
function breaks(node) {
    const kept = cells.has(node.type.name) ? 'hardBreak' : null;
    let count = 0;
    node.descendants((child, pos, parent, index) => {
        if (isBreak(child) && (child.type.name !== kept || insideNote(parent.maybeChild(index - 1), parent.maybeChild(index + 1)))) count++;
        if (child.isText) count += child.text.match(/[\r\n]/g)?.length ?? 0;
    });
    return count;
}

export function validLine(node, previous) {
    if (!lines.has(node.type.name)) return true;
    if (!node.isTextblock && (node.childCount !== 1 || node.firstChild.type.name !== 'paragraph')) return false;
    // Already authored continuations remain editable. Do not introduce new ones.
    const count = breaks(node);
    return !count || (previous?.type === node.type && count <= breaks(previous));
}

// Delay separators until the next inline, so empty blocks and trailing breaks
// cannot introduce a space at the edge of a cell.
// Comments, raw blocks and frontmatter have no inline content, so they never show up in the line.
// `hard` keeps hard breaks, for a cell: those between two inlines, and those at an edge with text `before` or `after` it.
function inlineContent(fragment, schema, hard = null) {
    const content = [];
    let separate = false;
    let waiting = 0;
    fragment.descendants(node => {
        if (!node.isInline) {
            if (node.isTextblock) separate = true;
            return true;
        }
        if (isBreak(node)) {
            separate = true;
            if (hard && node.type.name === 'hardBreak' && (content.length || hard.before)) waiting++;
            return false;
        }
        if (waiting && !insideNote(content.at(-1), node)) {
            for (; waiting; waiting--) content.push(schema.nodes.hardBreak.create());
            separate = false;
        }
        waiting = 0;
        if (separate && content.length && !/\s$/.test(content.at(-1).text ?? '') && !/^\s/.test(node.text ?? '')) {
            content.push(schema.text(' '));
        }
        separate = false;
        content.push(node.isText ? node.withText(node.text.replace(/\s*[\r\n]\s*/g, ' ')) : node);
        return false;
    });
    if (hard?.after) for (; waiting; waiting--) content.push(schema.nodes.hardBreak.create());
    return Fragment.from(content);
}

/** The mark without its id, or null for a span that had nothing else. */
function withoutId(mark) {
    const { id, ...attrs } = mark.attrs.carve.attrs;
    const { attrs: _, ...carve } = mark.attrs.carve;
    const rest = Object.keys(attrs).length > 0;
    if (!rest && mark.type.name === 'carveSpan') return null;
    return mark.type.create({ ...mark.attrs, carve: rest ? { ...carve, attrs } : carve });
}

// The same for marks that are equal, in whatever order their fields stand.
const markKey = mark => JSON.stringify(mark, (_, value) => (value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(name => [name, value[name]])) : value));

/** Where the first text with each mark that has an id starts. */
function markStarts(doc) {
    const starts = new Map();
    doc.descendants((node, pos) => {
        for (const mark of node.isInline ? node.marks : []) {
            if (mark.attrs.carve?.attrs?.id === undefined) continue;
            const key = markKey(mark);
            if (!starts.has(key)) starts.set(key, pos);
        }
    });
    return starts;
}

/** A continuation row starts outside every mark: a break in a cell carries none, and of a mark on several rows only the original's first keeps the id. */
export function repairCellBreaks(transactions, old, state) {
    if (!transactions.some(({ docChanged }) => docChanged)) return null;
    const start = old.doc.content.findDiffStart(state.doc.content);
    if (start === null) return null;
    const { tr } = state;
    let starts = null;
    state.doc.nodesBetween(start, Math.max(start, old.doc.content.findDiffEnd(state.doc.content).b), (node, pos) => {
        if (!cells.has(node.type.name)) return !node.isTextblock;
        let row = 0;
        const parts = new Map();
        node.descendants((child, offset) => {
            const at = pos + 1 + offset;
            if (child.type.name === 'hardBreak') {
                row++;
                if (child.marks.length) tr.removeMark(at, at + 1);
                return;
            }
            for (const mark of child.marks.filter(({ attrs }) => attrs.carve?.attrs?.id !== undefined)) {
                const key = markKey(mark);
                const same = parts.get(key);
                const to = at + child.nodeSize;
                if (!same) parts.set(key, { mark, at: [{ row, from: at, to }] });
                else if (same.at.at(-1).to === at) same.at.at(-1).to = to;
                else same.at.push({ row, from: at, to });
            }
        });
        for (const [key, { mark, at }] of parts) {
            if (at.every(part => part.row === at[0].row)) continue;
            starts ??= markStarts(old.doc);
            const now = starts.has(key) ? transactions.reduce((mapped, { mapping }) => mapping.map(mapped), starts.get(key)) : null;
            const owner = at.find(part => part.from <= now && now < part.to) ?? at[0];
            const rest = withoutId(mark);
            for (const part of at) {
                if (part === owner) continue;
                const { from, to } = part;
                tr.removeMark(from, to, mark);
                if (rest) tr.addMark(from, to, rest);
            }
        }
        return false;
    });
    return tr.docChanged ? tr : null;
}

function normalizeCells(fragment, schema) {
    const children = [];
    fragment.forEach(node => {
        if (cells.has(node.type.name) && !validLine(node)) {
            const paragraph = schema.nodes.paragraph.create(null, inlineContent(node.content, schema, {}));
            children.push(node.copy(Fragment.from(paragraph)));
        } else {
            children.push(node.isLeaf || node.isTextblock ? node : node.copy(normalizeCells(node.content, schema)));
        }
    });
    return Fragment.from(children);
}

function wholeFigure(node) {
    try {
        node.check();
    } catch {
        return false;
    }
    return !['paragraph', 'carveMedia'].includes(node.firstChild.type.name) || figureBody(node.firstChild);
}

// A copy that starts or ends inside a figure leaves the figure open, at any
// depth, and the document cannot take it. Inner figures are closed first; then
// a complete figure closes and a partial one gives way to its blocks.
// Start and end count the open levels, the node's own included.
function closeNode(node, start, end) {
    if (node.isTextblock || node.isLeaf || (!start && !end)) return { nodes: [node], start, end };
    const inner = closeFigures(node.content, Math.max(0, start - 1), Math.max(0, end - 1));
    const closed = node.copy(inner.content);
    if (node.type.name !== 'carveCaptioned') {
        return { nodes: [closed], start: start && inner.start + 1, end: end && inner.end + 1 };
    }
    if (wholeFigure(closed)) return { nodes: [closed], start: 0, end: 0 };
    const nodes = [];
    closed.forEach(child => {
        if (child.type.name === 'carveCaption') nodes.push(...child.content.content);
        else nodes.push(asParagraph(child));
    });
    const depth = (edge, child) => Math.max(0, child?.type.name === 'carveCaption' ? edge - 1 : edge);
    return { nodes, start: depth(inner.start, closed.firstChild), end: depth(inner.end, closed.lastChild) };
}

function closeFigures(content, start, end) {
    if (!content.childCount) return { content, start, end };
    if (content.childCount === 1) {
        const only = closeNode(content.firstChild, start, end);
        return { content: Fragment.from(only.nodes), start: only.start, end: only.end };
    }
    const first = closeNode(content.firstChild, start, 0);
    const last = closeNode(content.lastChild, 0, end);
    const nodes = [...first.nodes];
    for (let index = 1; index < content.childCount - 1; index++) nodes.push(content.child(index));
    nodes.push(...last.nodes);
    return { content: Fragment.from(nodes), start: first.start, end: last.end };
}

// `$inline` says the loaded source held the image as text. Pasted alone on a line it is a block again.
// The role of a line with one image or formula follows from where it lands: a caption has none.
function asPasted(content, parent = null) {
    const nodes = [];
    content.forEach(node => {
        if (parent !== 'carveCaptioned') node = asParagraph(node);
        if (node.attrs.carve?.role && !/\n/.test(node.firstChild?.attrs.alt ?? node.firstChild?.attrs.value ?? '')) {
            const { role, ...carve } = node.attrs.carve;
            node = node.type.create({ ...node.attrs, carve: Object.keys(carve).length ? carve : null }, node.content, node.marks);
        }
        // The alignment a short row's missing cell waits with is its column's, which is another one now.
        if (node.attrs.carve?.$pad && node.attrs.carve.align && node.content.content.every(({ content }) => !content.size)) {
            const { align, ...carve } = node.attrs.carve;
            node = node.type.create({ ...node.attrs, carve }, node.content, node.marks);
        }
        if (!node.isLeaf) nodes.push(node.copy(asPasted(node.content, node.type.name)));
        else if (!node.attrs.carve?.$inline) nodes.push(node);
        else {
            const { $inline, ...carve } = node.attrs.carve;
            nodes.push(node.type.create({ ...node.attrs, carve: Object.keys(carve).length ? carve : null }, null, node.marks));
        }
    });
    return Fragment.from(nodes);
}

/** Whether a slice holds whole cells. Text copied out of a cell comes with the table around it, open down to the text. */
export function holdsCells({ content, openStart, openEnd }) {
    let role = content.firstChild?.type.spec.tableRole;
    while (content.childCount === 1 && ((openStart > 0 && openEnd > 0) || role === 'table')) {
        content = content.firstChild.content;
        openStart--;
        openEnd--;
        role = content.firstChild?.type.spec.tableRole;
    }
    // Copied rows are open themselves. Open any further, the slice starts or ends in a cell's text.
    return ['row', 'cell', 'header_cell'].includes(role) && Math.max(openStart, openEnd) <= (role === 'row' ? 1 : 0);
}

export function transformPasted(slice, view) {
    const { schema, selection } = view.state;
    if (selection instanceof CellSelection && !slice.openStart) {
        // Tiptap keeps an empty paragraph behind a table, which comes along when everything is copied.
        const [table, ...rest] = slice.content.content;
        if (rest.length && table.type.spec.tableRole === 'table' && rest.every(node => node.type.name === 'paragraph' && !node.content.size)) {
            slice = new Slice(Fragment.from(table), 0, 0);
        }
    }
    if (selection instanceof CellSelection && !holdsCells(slice)) {
        const content = inlineContent(slice.content, schema, {});
        // Nothing to show, so nothing to replace the cells with.
        if (!content.size) return Slice.empty;
        const paragraph = schema.nodes.paragraph.create(null, content);
        return new Slice(Fragment.from(paragraph), 1, 1);
    }
    const closed = closeFigures(slice.content, slice.openStart, slice.openEnd);
    return new Slice(normalizeCells(asPasted(closed.content), schema), closed.start, closed.end);
}

const hidden = new Set(['carveComment', 'carveRawBlock', 'carveFrontmatter']);

function holdsSource(fragment) {
    let found = false;
    fragment.descendants(node => { found ||= hidden.has(node.type.name); });
    return found;
}

/** Pastes a line into each selected cell. prosemirror-tables would put new cells there, without their type and attributes. */
export function pasteIntoCells(view, slice) {
    const { selection, schema, tr } = view.state;
    if (!(selection instanceof CellSelection) || holdsCells(slice)) return false;
    if (!slice.size) return true;
    // A caption number is text outside a caption. Put in later, it would make new cells of these.
    const content = Fragment.from(plainInline(inlineContent(slice.content, schema, {}), schema));
    const selected = [];
    selection.forEachCell((cell, pos) => selected.push([cell, pos]));
    selected.sort(([, a], [, b]) => a - b);
    // One step for cells side by side: the rules check each step, and a table can have thousands of cells.
    const runs = [];
    for (const [cell, pos] of selected) {
        const line = cell.firstChild.type.name === 'paragraph' ? cell.firstChild.copy(content) : schema.nodes.paragraph.create(null, content);
        if (runs.at(-1)?.to !== pos) runs.push({ from: pos, filled: [], starts: [] });
        const run = runs.at(-1);
        run.starts.push(pos);
        run.filled.push(cell.copy(Fragment.from(line)));
        run.to = pos + cell.nodeSize;
    }
    const moved = new Map();
    let shift = 0;
    for (const { from, to, filled, starts } of runs) {
        let at = from + shift;
        tr.replaceWith(at, to + shift, filled);
        filled.forEach((cell, index) => {
            moved.set(starts[index], at);
            at += cell.nodeSize;
        });
        shift = at - to;
    }
    tr.setSelection(CellSelection.create(tr.doc, moved.get(selection.$anchorCell.pos), moved.get(selection.$headCell.pos)));
    // Without `uiEvent`: for it Tiptap runs its paste rules from the first to the last change, over cells not selected too.
    // The cells are the same as before, so a pasted id does not take theirs.
    tr.setMeta('carveOriginal', runs.flatMap(({ filled }) => filled));
    view.dispatch(tr.setMeta('paste', true).scrollIntoView());
    return true;
}

export const isHidden = (node) => hidden.has(node.type.name) || (node.type.name === 'carveInline' && node.attrs.carve?.type === 'comment');

// Nodes never change, and reading selected cells asks about the same table once per cell.
const perNode = (test) => {
    const known = new WeakMap();
    return (node) => {
        if (!known.has(node)) known.set(node, test(node));
        return known.get(node);
    };
};

const holdsHidden = perNode((node) => isHidden(node) || node.content.content.some(holdsHidden));

/** Whether readers see nothing of a node: a comment, raw block or frontmatter, an empty paragraph, or a quote or list around such nodes. */
const unseen = perNode((node) => {
    if (isHidden(node)) return true;
    if (node.type.spec.tableRole) return false;
    return (node.type.name === 'paragraph' || holdsHidden(node)) && node.content.content.every(unseen);
});

/** The same, where an empty block of any kind shows nothing either. */
const blank = perNode((node) => unseen(node) || (!node.type.spec.tableRole && !node.isAtom && node.content.content.every(blank)));

/** The blocks of a copy, without the ones around it and those the selection only touches. */
function copiedBlocks(slice, selection) {
    const { openStart, openEnd } = slice;
    // Text copied from inside one block has the blocks around it open on both sides. They are not copied themselves.
    let copied = slice.content;
    let around = 0;
    for (; around < Math.min(openStart, openEnd) && copied.childCount === 1; around++) copied = copied.firstChild.content;
    // A selection can end at the start of a block, or begin at the end of one, with nothing of it copied.
    const blocks = [...copied.content];
    const untouched = (node, open, { parent }) => {
        for (; open > 1 && node.childCount === 1; open--) node = node.firstChild;
        return open === 1 && node.isTextblock && !node.content.size && parent.content.size > 0;
    };
    if (blocks.length > 1 && untouched(blocks.at(-1), openEnd - around, selection.$to)) blocks.pop();
    if (blocks.length > 1 && untouched(blocks[0], openStart - around, selection.$from)) blocks.shift();
    return blocks;
}

/**
 * The plain text of a copy without the comments, raw blocks and frontmatter in it, or null when it holds none or nothing
 * else. Otherwise the text of Tiptap's `getTextBetween`, which has no way to pass over a node.
 */
export function copiedText(slice, { state: { selection, schema }, options }) {
    const { openStart, openEnd } = slice;
    const blocks = copiedBlocks(slice, selection);
    if (!blocks.some(holdsHidden) || blocks.every(unseen)) return null;
    const { blockSeparator = '\n\n' } = options.coreExtensionOptions?.clipboardTextSerializer ?? {};
    const serializers = getTextSerializersFromSchema(schema);
    const doc = schema.topNodeType.create(null, slice.content);
    const ranges = [];
    if (selection instanceof CellSelection && holdsCells(slice)) {
        doc.descendants((node, pos) => {
            if (!cells.has(node.type.name)) return true;
            ranges.push({ from: pos + 1, to: pos + 1 + node.content.size });
            return false;
        });
    } else ranges.push({ from: openStart, to: slice.content.size - openEnd });
    const read = (range) => {
        const { from, to } = range;
        let text = '';
        let skipped = false;
        doc.nodesBetween(from, to, (node, pos, parent, index) => {
            if (holdsHidden(node) && unseen(node)) {
                skipped = true;
                return false;
            }
            if (node.isBlock && pos > from && (text || !skipped)) text += blockSeparator;
            const serializer = serializers[node.type.name];
            if (serializer) text += serializer({ node, pos, parent, index, range });
            else if (node.isText) text += node.text.slice(Math.max(from, pos) - pos, to - pos);
            return !serializer;
        });
        return text;
    };
    // An empty result would hand over to Tiptap's serializer, which takes the hidden text along.
    return ranges.map(read).join(blockSeparator) || ' ';
}

export function readCarve(element) {
    const raw = element.getAttribute('data-carve');
    if (raw === null) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

/** The text of a block's HTML, where a `<br>` is a line feed. */
export function htmlText(element) {
    const copy = element.cloneNode(true);
    for (const line of copy.querySelectorAll('br')) line.replaceWith('\n');
    return copy.textContent;
}

// The elements the kit reads back. In another one, hidden text would be lost on paste.
const HIDDEN = ['comment', 'raw_block', 'frontmatter'].map((type) => `pre[data-carve-type="${type}"]`).join();

/**
 * Serializes a copy. The text readers do not see goes along as data, so that a mail program does not show it, unless
 * nothing else is copied. `noteCopy` takes the slice that was copied, whose open sides the serializer is not given.
 */
export function copySerializer(editor) {
    // By content, since a host's plugin can serialize other content, or the same, on the way.
    const noted = new WeakMap();
    let writing = false;
    let last = null;
    const serializer = {
        serializeFragment(fragment, ...rest) {
            // Content that a host changed after the note has no open sides here, where the blocks around it are empty.
            const hide = noted.get(fragment) ?? (last?.content.eq(fragment) ? last.hide : !fragment.content.every(blank));
            // A host can pass an element that holds an earlier copy.
            const earlier = new Set(rest[1]?.querySelectorAll('*'));
            const { schema, view } = editor;
            // Only one that comes after the kit's: one before it has called this one already. The host's own can
            // write with the one it found here.
            let after = false;
            const host = writing ? null : view.someProp('clipboardSerializer', (other) => {
                if (other === serializer) after = true;
                return after && other !== serializer ? other : undefined;
            });
            writing = true;
            let dom;
            try {
                dom = (host ?? DOMSerializer.fromSchema(schema)).serializeFragment(fragment, ...rest);
            } finally {
                writing = host === null;
            }
            if (!hide) return dom;
            for (const block of dom.querySelectorAll(HIDDEN)) {
                if (earlier.has(block)) continue;
                // One that is hidden already keeps its value.
                if (!block.hasAttribute('data-carve-value')) block.setAttribute('data-carve-value', htmlText(block));
                block.textContent = '';
                block.style.display = 'none';
            }
            // An inline comment has its text in `data-carve` already.
            for (const inline of dom.querySelectorAll('span[data-carve-type="inline"][data-carve]')) {
                if (!earlier.has(inline) && readCarve(inline)?.type === 'comment') inline.textContent = '';
            }
            return dom;
        },
    };
    const noteCopy = (slice, { selection }) => {
        const hide = !copiedBlocks(slice, selection).every(unseen);
        last = null;
        // The view leaves out blocks around the copy that are open on both sides.
        for (let { content } = slice; ; content = content.firstChild.content) {
            noted.set(content, hide);
            last ??= { content, hide };
            if (content.childCount !== 1) return;
        }
    };
    return { serializer, noteCopy };
}

export function pasteLine(view, slice, clear) {
    const { selection, schema, tr } = view.state;
    const { $from, $to } = selection;
    const depth = lineDepth($from);
    if (selection instanceof CellSelection || !depth) return false;
    // Leave rectangular table pastes to prosemirror-tables.
    if (cells.has($from.node(depth).type.name) && slice.content.firstChild?.type.spec.tableRole) return false;
    // A title or term and the block after it take pasted blocks as they are, and a comment has room behind the line.
    if (!$from.sameParent($to) && (holdsSource(slice.content) || ['carveTitle', 'carveDefinitionTerm'].includes($from.parent.type.name))) return false;
    const content = inlineContent(slice.content, schema, cells.has($from.node(depth).type.name)
        ? { before: $from.parentOffset > 0, after: $from.sameParent($to) && $to.parentOffset < $to.parent.content.size } : null);
    if (!content.size) return true;
    let at = selection.from;
    if ($from.sameParent($to)) tr.delete(at, selection.to);
    else {
        // What is left of the last block joins the line, as it does when the selection is deleted.
        at = clear(tr).selection.from;
        if (!lineDepth(tr.selection.$from)) return false;
    }
    tr.replaceWith(at, at, content);
    tr.setSelection(TextSelection.create(tr.doc, at + content.size));
    view.dispatch(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
    return true;
}

function down(editor, $from, depth) {
    const pos = $from.before(depth - 2);
    const map = TableMap.get($from.node(depth - 2));
    const { bottom, left } = map.findCell($from.before(depth) - pos - 1);
    if (bottom === map.height && !editor.commands.addRowAfter()) return true;
    const { tr } = editor.state;
    const fresh = TableMap.get(tr.doc.nodeAt(pos));
    const below = fresh.map[bottom * fresh.width + left];
    if (below !== undefined) editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 2 + below))).scrollIntoView());
    return true;
}

export function enterLine(editor, depth) {
    const { selection, tr, schema } = editor.state;
    const { $from } = selection;
    if (!selection.empty) return true;
    const name = $from.node(depth).type.name;
    if (cells.has(name)) return down(editor, $from, depth);
    if (name === 'carveCaption') {
        const pos = $from.after(depth - 1);
        if (tr.doc.resolve(pos).nodeAfter?.type.name !== 'paragraph') tr.insert(pos, schema.nodes.paragraph.create());
        editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1))).scrollIntoView());
    }
    return true;
}
