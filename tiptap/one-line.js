import { getTextSerializersFromSchema } from '@tiptap/core';
import { DOMSerializer, Fragment, Slice } from '@tiptap/pm/model';
import { PluginKey, TextSelection } from '@tiptap/pm/state';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { BreakMarksStep } from './break-marks-step.js';
import { pasteForm } from './mark-rules.js';
import { asParagraph, figureBody, plainInline } from './figure-edits.js';
import { rowFits } from './row-breaks.js';
import { isWholeMark, proseMirrorToTree } from './tree.js';

const cells = new Set(['tableCell', 'tableHeader']);
export const lines = new Set([...cells, 'carveCaption', 'carveTitle', 'carveDefinitionTerm']);
const isBreak = node => ['hardBreak', 'carveSoftBreak'].includes(node.type.name);

export function lineDepth($pos) {
    for (let depth = $pos.depth; depth > 0; depth--) {
        if (lines.has($pos.node(depth).type.name)) return depth;
    }
    return 0;
}

/** Whether the cursor or a text selection is within the line of one table cell. */
export function inCell({ selection, schema }) {
    const { $from, $to } = selection;
    return selection instanceof TextSelection && Boolean(schema.nodes.hardBreak) && $from.sameParent($to) && cells.has($from.node(lineDepth($from)).type.name);
}

function breaks(node, hard = true) {
    let count = 0;
    node.descendants(child => {
        if (isBreak(child) && (hard || child.type.name !== 'hardBreak')) count++;
        if (child.isText) count += child.text.match(/[\r\n]/g)?.length ?? 0;
    });
    return count;
}

const oneBlock = (node) => node.isTextblock || (node.childCount === 1 && node.firstChild.type.name === 'paragraph');

const sharedWhole = (before, after) => before?.marks.filter((mark) => isWholeMark(mark) && mark.isInSet(after.marks)) ?? [];

const spaced = (before, after) => isBreak(before) || isBreak(after) || /\s$/.test(before.text ?? '') || /^\s/.test(after.text ?? '');

/** How often a hard break in a cell cuts one note, citation or span with an id in two, which would make two of it. */
function cuts(cell) {
    let count = 0;
    let before = null;
    let broken = false;
    cell.firstChild.forEach((node) => {
        if (node.type.name === 'hardBreak') {
            broken = true;
            return;
        }
        if (broken && sharedWhole(before, node).length) count++;
        before = node;
        broken = false;
    });
    return count;
}

export function validLine(node, previous) {
    if (!lines.has(node.type.name)) return true;
    if (!oneBlock(node)) return false;
    const known = previous?.type === node.type ? previous : null;
    if (cells.has(node.type.name)) {
        // A hard break has a continuation row of its own; every other line end has no spelling in a cell.
        const other = breaks(node, false);
        const cut = cuts(node);
        return (!other || (known !== null && other <= breaks(known, false))) && (!cut || (known !== null && oneBlock(known) && cut <= cuts(known)));
    }
    // Already authored continuations remain editable. Do not introduce new ones.
    const count = breaks(node);
    return !count || (known !== null && count <= breaks(known));
}

/** The ProseMirror plugin hook: a mark cannot run over a continuation row, so a hard break in a cell has none. */
export function plainCellBreaks(transactions, old, state) {
    if (!transactions.some((tr) => tr.docChanged)) return null;
    const start = old.doc.content.findDiffStart(state.doc.content);
    if (start === null) return null;
    const end = Math.max(start, old.doc.content.findDiffEnd(state.doc.content).b);
    const { tr } = state;
    const marked = [];
    let cellEnd = 0;
    state.doc.nodesBetween(start, end, (node, pos) => {
        if (cells.has(node.type.name)) {
            cellEnd = pos + node.nodeSize;
            return oneBlock(node);
        }
        if (node.type.name === 'hardBreak' && node.marks.length && pos < cellEnd) marked.push(pos);
        return true;
    });
    if (marked.length > 100) {
        // Each step copies the table's rows, so many breaks go in one.
        tr.step(new BreakMarksStep(marked.map((pos) => ({ pos, marks: [] })))).setMeta('carveFigureRepair', true);
    } else for (const pos of marked) tr.removeMark(pos, pos + 1);
    // Text typed behind the break does not go on with a note or span that ended before it.
    const { $from, empty } = state.selection;
    const stored = state.storedMarks?.filter((mark) => !isWholeMark(mark)) ?? null;
    const behind = empty && $from.nodeBefore?.type.name === 'hardBreak' && cells.has($from.node(-1)?.type.name);
    if (behind && stored && stored.length < state.storedMarks.length) return tr.setStoredMarks(stored);
    return tr.docChanged ? tr.setStoredMarks(state.storedMarks) : null;
}

/** A cell's line with a space in place of each hard break between two inlines. */
function withoutBreaks(line) {
    const content = [];
    let broken = false;
    line.forEach((node) => {
        if (node.type.name === 'hardBreak') {
            broken = true;
            return;
        }
        const last = content.at(-1);
        if (broken && last && !spaced(last, node)) content.push(node.type.schema.text(' ', sharedWhole(last, node)));
        broken = false;
        content.push(node);
    });
    return Fragment.from(content);
}

/** Where the offset `at` of a line is once its breaks are spaces. Right behind a break it is behind the space. */
function offsetWithoutBreaks(line, at) {
    const before = line.cut(0, at);
    if (before.lastChild?.type.name !== 'hardBreak') return withoutBreaks(before).size;
    return withoutBreaks(line).size - withoutBreaks(line.cut(at)).size;
}

const holdsBreak = (node) => node.isTextblock && node.content.content.some(({ type }) => type.name === 'hardBreak');

/** The row without the breaks of the cells that `chosen` takes. */
function plainRow(row, chosen) {
    const plain = (node) => (holdsBreak(node) ? node.copy(withoutBreaks(node.content)) : node.isTextblock || node.isLeaf ? node : node.copy(Fragment.from(node.content.content.map(plain))));
    return row.copy(Fragment.from(row.content.content.map((cell) => (chosen(cell) ? plain(cell) : cell))));
}

const sourceIndex = (block) => block.attrs.carve?.$index;

/** A block as a save writes it, without the spaces at its edges and the like. */
function savedBlock(block) {
    try {
        return JSON.stringify(proseMirrorToTree({ type: 'doc', content: [block.toJSON()] }));
    } catch {
        return null;
    }
}

function savesAlike(a, b) {
    if (a.eq(b)) return true;
    const saved = a.type === b.type ? savedBlock(a) : null;
    return saved !== null && saved === savedBlock(b);
}

/**
 * For each block of `doc`, whether it still saves with their source: as in `splice` in `source.js`, it is as in the
 * document `loaded`, and no block behind it there came first. A block without a source stays as it was in `old`.
 */
function keptBlocks(doc, loaded, old) {
    const before = new Set(old.content.content);
    const sources = new Map();
    loaded.forEach((block) => {
        const index = sourceIndex(block);
        if (!Number.isInteger(index)) return;
        if (sources.has(index)) sources.get(index).push(block);
        else sources.set(index, [block]);
    });
    let cursor = 0;
    return doc.content.content.map((block) => {
        const index = sourceIndex(block);
        if (!Number.isInteger(index)) return before.has(block);
        if (index < cursor || !sources.get(index)?.some((source) => savesAlike(source, block))) return false;
        cursor = index + 1;
        return true;
    });
}

const fullRows = new WeakMap();

/** The rows of the tables in a block that have no room for their breaks, each as its table, its index and its place in the block. */
function rowsWithoutRoom(block) {
    if (!fullRows.has(block)) {
        const full = [];
        const read = (node, pos) => {
            if (node.type.spec.tableRole === 'table') node.forEach((row, at, index) => { if (!rowFits(node, index)) full.push([node, index, pos + 1 + at]); });
            return !node.isTextblock;
        };
        if (read(block, 0)) block.descendants((node, pos) => read(node, 1 + pos));
        fullRows.set(block, full);
    }
    return fullRows.get(block);
}

/**
 * The ProseMirror plugin hook: a row whose breaks the writer refuses gets spaces for them, first in the cells that the
 * edit brought. A save writes an edited block anew as a whole, so this reads each table of the changed blocks.
 */
export function fitRowBreaks(transactions, old, state, loaded) {
    if (!transactions.some((tr) => tr.docChanged)) return null;
    const { doc, selection } = state;
    if (!doc.content.content.some((block) => rowsWithoutRoom(block).length)) return null;
    const kept = keptBlocks(doc, loaded, old.doc);
    const full = [];
    doc.forEach((block, offset, index) => { if (!kept[index]) full.push(...rowsWithoutRoom(block).map(([table, row, pos]) => [table, row, offset + pos])); });
    if (!full.length) return null;
    const known = new Set();
    old.doc.descendants((node) => {
        if (cells.has(node.type.name)) known.add(node);
        return !node.isTextblock;
    });
    const { tr } = state;
    // The text position in a changed line, which the steps would move to its end.
    const carets = new Map();
    for (const [table, index, rowPos] of full) {
        const row = table.child(index);
        const fresh = (cell) => !known.has(cell);
        const chosen = rowFits(table, index, plainRow(row, fresh)) ? fresh : () => true;
        row.forEach((cell, offset) => {
            if (!chosen(cell)) return;
            const from = rowPos + 1 + offset;
            doc.nodesBetween(from, from + cell.nodeSize, (line, pos) => {
                if (pos < from || !holdsBreak(line)) return true;
                const at = tr.mapping.map(pos + 1);
                tr.replaceWith(at, at + line.content.size, withoutBreaks(line.content));
                for (const caret of [selection.anchor, selection.head]) {
                    if (caret > pos && caret <= pos + 1 + line.content.size) carets.set(caret, [pos, offsetWithoutBreaks(line.content, caret - pos - 1)]);
                }
                return false;
            });
        });
    }
    if (selection instanceof TextSelection && carets.size) {
        const placed = (pos) => (carets.has(pos) ? tr.mapping.map(carets.get(pos)[0]) + 1 + carets.get(pos)[1] : tr.mapping.map(pos));
        tr.setSelection(TextSelection.create(tr.doc, placed(selection.anchor), placed(selection.head)));
    }
    return tr.setMeta('carveFigureRepair', true).setStoredMarks(state.storedMarks);
}

const brokenCells = new WeakMap();

/** The cells into which an edit that does nothing else puts line breaks. */
function cellsWithNewBreak(tr) {
    if (brokenCells.has(tr)) return brokenCells.get(tr);
    const found = new Set();
    const breaksOnly = tr.steps.every(({ slice }) => !slice?.content.content.some((node) => node.type.name !== 'hardBreak'));
    if (breaksOnly) tr.steps.forEach(({ from, slice }, at) => {
        if (!slice?.content.size) return;
        const $at = tr.doc.resolve(tr.mapping.slice(at).map(from, -1));
        for (let { depth } = $at; depth > 0; depth--) if (cells.has($at.node(depth).type.name)) found.add($at.node(depth));
    });
    brokenCells.set(tr, found);
    return found;
}

/** Whether an edit does nothing but put line breaks into the row at `index`, which has no room for them. */
export function overfillsRow(tr, table, index) {
    const broken = cellsWithNewBreak(tr);
    const row = table.child(index);
    const typed = broken.size ? row.content.content.filter((cell) => broken.has(cell)) : [];
    return typed.length > 0 && !(rowFits(table, index) && rowFits(table, index, row, typed));
}

// Delay separators until the next inline, so empty blocks and trailing breaks
// cannot introduce a space at the edge of a cell.
// Comments, raw blocks and frontmatter have no inline content, so they never show up in the line.
// With `keep` a hard break with content behind it stays one. `before` and `after` are the nodes beside the content.
function inlineContent(fragment, schema, { keep = false, before = null, after = null } = {}) {
    const content = [];
    let separate = false;
    let broken = false;
    let waiting = 0;
    // Puts what the breaks since the last inline become in front of `node`.
    const join = (node) => {
        const last = content.at(-1) ?? (broken ? before : null);
        const whole = sharedWhole(last, node);
        if (waiting && !whole.length) for (; waiting; waiting--) content.push(schema.nodes.hardBreak.create());
        else if (separate && last && !spaced(last, node)) content.push(schema.text(' ', whole));
        separate = false;
        broken = false;
        waiting = 0;
    };
    fragment.descendants(node => {
        if (!node.isInline) {
            if (node.isTextblock) separate = true;
            return true;
        }
        if (isBreak(node)) {
            separate = true;
            broken = true;
            if (keep && node.type.name === 'hardBreak') waiting++;
            return false;
        }
        // Spaces at the start of a line show nothing, so breaks before them can still be the last ones.
        if (waiting && node.isText && !node.marks.length && /^[ \t\r\n]*$/.test(node.text)) return false;
        join(node);
        content.push(node.isText ? node.withText(node.text.replace(/\s*[\r\n]\s*/g, ' ')) : node);
        return false;
    });
    if (broken && after) join(after);
    return Fragment.from(content);
}

// A loaded cell, caption, title or term can go on over several lines. A pasted one is new, and only a cell may, with hard breaks.
function normalizeLines(fragment, schema, beside = {}) {
    const children = [];
    fragment.forEach(node => {
        if (lines.has(node.type.name) && (!oneBlock(node) || breaks(node))) {
            const line = inlineContent(node.content, schema, { ...beside, keep: cells.has(node.type.name) });
            const [paragraph] = node.childCount === 1 && !node.isTextblock ? node.content.content : [schema.nodes.paragraph.create()];
            children.push(node.copy(node.isTextblock ? line : Fragment.from(paragraph.type.name === 'paragraph' ? paragraph.copy(line) : schema.nodes.paragraph.create(null, line))));
        } else {
            children.push(node.isLeaf || node.isTextblock ? node : node.copy(normalizeLines(node.content, schema, beside)));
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

/** Whether a slice is text copied inside one cell. The blocks around it are open and not part of the copy. */
function isCellText({ content, openStart, openEnd }) {
    let inside = false;
    for (; content.childCount === 1 && openStart > 0 && openEnd > 0; openStart--, openEnd--) {
        inside ||= cells.has(content.firstChild.type.name);
        content = content.firstChild.content;
    }
    return inside && !content.firstChild?.type.spec.tableRole;
}

export const cutKey = new PluginKey('carveCut');

/** The text last cut from this document, which a paste can put back into its note or citation. */
export const cutText = {
    init: () => null,
    apply(tr, cut, before) {
        if (tr.getMeta('uiEvent') === 'cut') return before.doc.textBetween(before.selection.from, before.selection.to, '\n', ' ');
        return tr.getMeta('carveSetContent') || (tr.steps[0]?.from === 0 && tr.steps[0].to === tr.before.content.size) ? null : cut;
    },
};

const ONE = new Set(['carveInlineFootnote', 'carveInlineExtension']);

/**
 * Fits pasted marks to the document. Load numbers (`$id`) start again in each document, so a pasted note or citation
 * gets a new one, unless it goes back into the one at the cursor. A reference whose key means another address here
 * keeps its own address.
 */
function adopted(slice, state) {
    let marked = false;
    slice.content.descendants(({ attrs, marks }) => {
        marked ||= Boolean(attrs.carve?.key) || marks.some(({ type, attrs: { carve } = {} }) => ONE.has(type.name) || carve?.key);
        return !marked;
    });
    if (!marked) return slice;
    const { doc, selection: { $from, $to } } = state;
    const addresses = new Map();
    let last = 0;
    doc.descendants((node) => {
        const { carve } = node.attrs;
        if (carve?.type === 'link_reference_definition' && !addresses.has(carve.key)) addresses.set(carve.key, carve.href);
        for (const mark of node.marks) last = Math.max(last, mark.attrs.carve?.$id ?? 0);
    });
    slice.content.descendants(({ marks }) => {
        for (const mark of marks) last = Math.max(last, mark.attrs.carve?.$id ?? 0);
    });
    const cut = cutKey.getState(state);
    const back = cut !== null && cut !== undefined && cut === slice.content.textBetween(0, slice.content.size, '\n', ' ');
    const around = [$from.nodeBefore?.marks ?? [], $to.nodeAfter?.marks ?? []];
    const stays = (mark) => (back ? around.some((marks) => mark.isInSet(marks)) : around.every((marks) => mark.isInSet(marks)));
    const fresh = new Map();
    const moved = (carve, address) => {
        // One without an address was unresolved where it was copied, and has none to keep.
        if (!address || carve?.namespace !== 'link' || !addresses.has(carve.key) || addresses.get(carve.key) === address) return carve;
        const { key, namespace, refForm, $defined, $address, ...rest } = carve;
        return rest;
    };
    const markOf = (mark) => {
        const { carve } = mark.attrs;
        if (mark.type.name === 'link') {
            const kept = moved(carve, carve?.$address ?? mark.attrs.href);
            return kept === carve ? mark : mark.type.create({ ...mark.attrs, carve: kept });
        }
        if (!ONE.has(mark.type.name) || !carve?.$id || stays(mark)) return mark;
        if (!fresh.has(carve.$id)) fresh.set(carve.$id, ++last);
        return mark.type.create({ ...mark.attrs, carve: { ...carve, $id: fresh.get(carve.$id) } });
    };
    const fit = (fragment) => {
        const nodes = [];
        fragment.forEach((node) => {
            const marks = node.marks.map(markOf);
            if (!node.isLeaf) nodes.push(node.copy(fit(node.content)));
            else if (node.type.name === 'image') {
                // An address the URL policy denies is in `carve`.
                const carve = moved(node.attrs.carve, node.attrs.src ?? node.attrs.carve?.src);
                nodes.push(carve === node.attrs.carve ? node.mark(marks) : node.type.create({ ...node.attrs, carve }, null, marks));
            } else nodes.push(node.mark(marks));
        });
        return Fragment.from(nodes);
    };
    return new Slice(fit(slice.content), slice.openStart, slice.openEnd);
}

export function transformPasted(pasted, view, plain = false) {
    const { schema, selection } = view.state;
    // Plain text comes with the marks of the text at the cursor, which are no copies.
    let slice = plain || pasteForm(view) === 'text' ? pasted : adopted(pasted, view.state);
    const { $from } = selection;
    const depth = lineDepth($from);
    if ((selection instanceof CellSelection || (depth && cells.has($from.node(depth).type.name))) && !slice.openStart) {
        // Tiptap keeps an empty paragraph behind a table, which comes along when everything is copied.
        const [table, ...rest] = slice.content.content;
        if (rest.length && table.type.spec.tableRole === 'table' && rest.every(node => node.type.name === 'paragraph' && !node.content.size)) {
            slice = new Slice(Fragment.from(table), 0, 0);
        }
    }
    if (selection instanceof CellSelection && !holdsCells(slice)) {
        const content = inlineContent(slice.content, schema, { keep: true });
        // Nothing to show, so nothing to replace the cells with.
        if (!content.size) return Slice.empty;
        const paragraph = schema.nodes.paragraph.create(null, content);
        return new Slice(Fragment.from(paragraph), 1, 1);
    }
    const closed = closeFigures(slice.content, slice.openStart, slice.openEnd);
    // Text out of a cell joins the text at the cursor, so a break at its edge counts as one beside other text.
    const text = schema.text('x');
    const beside = isCellText({ content: closed.content, openStart: closed.start, openEnd: closed.end }) ? { before: text, after: text } : {};
    return new Slice(normalizeLines(asPasted(closed.content), schema, beside), closed.start, closed.end);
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
    const [kept, spaces] = [true, false].map((keep) => Fragment.from(plainInline(inlineContent(slice.content, schema, { keep }), schema)));
    const filledWith = (cell, content) => cell.copy(Fragment.from(cell.firstChild.type.name === 'paragraph' ? cell.firstChild.copy(content) : schema.nodes.paragraph.create(null, content)));
    const chosen = new Set();
    selection.forEachCell((cell, pos) => chosen.add(pos));
    const selected = [];
    const table = selection.$anchorCell.node(-1);
    table.forEach((row, offset, index) => {
        const own = [];
        row.forEach((cell, at) => own.push([cell, selection.$anchorCell.start(-1) + offset + 1 + at]));
        const fill = (content) => own.map(([cell, pos]) => (chosen.has(pos) ? filledWith(cell, content) : cell));
        let filled = fill(kept);
        if (!rowFits(table, index, row.copy(Fragment.from(filled)))) filled = fill(spaces);
        own.forEach(([cell, pos], at) => { if (chosen.has(pos)) selected.push([cell, pos, filled[at]]); });
    });
    // One step for cells side by side: the rules check each step, and a table can have thousands of cells.
    const runs = [];
    for (const [cell, pos, filled] of selected) {
        if (runs.at(-1)?.to !== pos) runs.push({ from: pos, filled: [], starts: [] });
        const run = runs.at(-1);
        run.starts.push(pos);
        run.filled.push(filled);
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

/** Pasted content for the line at `$at`. Its line breaks stay in a cell whose row has room for them. */
function lineContent(fragment, $at) {
    const depth = lineDepth($at);
    const beside = { before: $at.nodeBefore, after: $at.nodeAfter };
    const { schema } = $at.doc.type;
    const spaces = () => inlineContent(fragment, schema, beside);
    if (!cells.has($at.node(depth).type.name)) return spaces();
    const content = inlineContent(fragment, schema, { ...beside, keep: true });
    const line = $at.parent.content;
    let node = $at.parent.copy(line.cut(0, $at.parentOffset).append(content).append(line.cut($at.parentOffset)));
    for (let at = $at.depth - 1; at >= depth - 1; at--) node = $at.node(at).copy($at.node(at).content.replaceChild($at.index(at), node));
    return rowFits($at.node(depth - 2), $at.index(depth - 2), node) ? content : spaces();
}

export function pasteLine(view, slice, clear) {
    const { selection, schema, tr } = view.state;
    const { $from, $to } = selection;
    const depth = lineDepth($from);
    if (selection instanceof CellSelection || !depth) return false;
    // Leave rectangular table pastes to prosemirror-tables. It refuses a table with anything beside it.
    const { firstChild, childCount } = slice.content;
    const beside = childCount > 1 && firstChild.type.spec.tableRole === 'table';
    if (cells.has($from.node(depth).type.name) && firstChild?.type.spec.tableRole && !beside && !isCellText(slice)) return false;
    // A title or term and the block after it take pasted blocks as they are, and a comment has room behind the line.
    if (!$from.sameParent($to) && (holdsSource(slice.content) || ['carveTitle', 'carveDefinitionTerm'].includes($from.parent.type.name))) return false;
    let at = selection.from;
    if ($from.sameParent($to)) tr.delete(at, selection.to);
    else {
        // What is left of the last block joins the line, as it does when the selection is deleted.
        at = clear(tr).selection.from;
        if (!lineDepth(tr.selection.$from)) return false;
    }
    const content = lineContent(slice.content, tr.doc.resolve(at));
    if (!content.size) return true;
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
