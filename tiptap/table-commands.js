import { isInTable, selectedRect } from '@tiptap/pm/tables';
import { Decoration } from '@tiptap/pm/view';
import { openBehindSource } from './source-view.js';
import { placeTableRows } from './table-headers.js';

const alignments = new Set(['left', 'center', 'right']);

/** The number of cells of a row that are written: all but the empty padding at its end. */
function writtenCells(row) {
    let count = 0;
    row.forEach((cell, _, index) => {
        const empty = cell.content.content.every((block) => block.isTextblock && !block.content.size);
        if (!cell.attrs.carve?.$pad || !empty) count = index + 1;
    });
    return count;
}

// Match the serializer's section assignment after header toggles and row
// insertion. A synthetic padding cell in a short row is never a marker.
function headRows(table) {
    const data = table.attrs.carve;
    const sections = data?.$sections?.slice() ?? [{ type: 'table_body' }];
    const rows = [];
    table.forEach((row) => {
        const cells = [];
        const written = writtenCells(row);
        row.forEach((cell, _, index) => {
            if (index < written) cells.push({ type: cell.type.name });
        });
        rows.push({ cells, carve: row.attrs.carve ?? {} });
    });
    return placeTableRows(rows, sections, data?.$explicitHeader)
        .map((row) => sections[row.section]?.type === 'table_head');
}

// The editor counts to a string or a fraction too, unlike the serializer.
const spanned = (value) => Math.max(1, Number(value) || 1);

/** The column each cell starts in, row by row, and the number of columns. TableMap recounts the rows above for each row. */
function cellColumns(table) {
    // Per column, the first row that a row span above leaves free.
    const free = [];
    const rows = [];
    table.forEach((row, _, y) => {
        const starts = [];
        let x = 0;
        row.forEach((cell) => {
            while (free[x] > y) x++;
            starts.push(x);
            for (const end = x + spanned(cell.attrs.colspan); x < end; x++) free[x] = y + spanned(cell.attrs.rowspan);
        });
        rows.push(starts);
    });
    return { rows, width: free.length };
}

// Visit each cell once at its logical origin. A span never contributes to
// a second column, nor does a row span vote twice for an alignment.
class Columns {
    constructor(table) {
        const { rows, width } = cellColumns(table);
        this.data = ['csv', 'tsv'].includes(table.attrs.carve?.$data) && !table.content.content.some((row) => row.content.content.some((cell) => cell.attrs.carve?.align));
        this.columns = Array.from({ length: width }, (_, index) => ({
            fields: table.attrs.carve?.columns?.[index] ?? { type: 'table_column' },
            cells: [],
            padding: [],
        }));
        const heads = headRows(table);
        table.forEach((row, rowOffset, y) => {
            row.forEach((cell, offset, index) => {
                const at = rowOffset + 1 + offset;
                const x = rows[y][index];
                if (cell.attrs.carve?.$pad && !cell.textContent) {
                    this.columns[x].padding.push({ cell, at, align: cell.attrs.carve.align });
                    return;
                }
                // A data cell in the head gives its column nothing (C2-B-213).
                const inHead = heads[y];
                const head = inHead && cell.type.spec.tableRole === 'header_cell';
                const column = this.columns[x];
                const align = cell.attrs.carve?.align;
                column.cells.push({ cell, at, y, inHead, head, align });
                if (head && alignments.has(align)) column.marker = align;
                if (head && cell.attrs.carve?.valign) column.vertical = cell.attrs.carve.valign;
            });
        });
    }

    decorate(start, decorations) {
        for (const column of this.columns) {
            for (const { cell, at, align } of column.cells) {
                const value = align ?? column.marker ?? column.fields.align;
                const vertical = cell.attrs.carve?.valign ?? column.vertical ?? column.fields.valign;
                const styles = [];
                if (alignments.has(value)) styles.push('text-align: ' + value);
                if (['top', 'middle', 'bottom', 'baseline'].includes(vertical)) styles.push('vertical-align: ' + vertical);
                if (styles.length) decorations.push(Decoration.node(start + at, start + at + cell.nodeSize, { style: styles.join('; ') }));
            }
        }
    }

    inherit(tr, start, row) {
        for (const { cells, marker, fields } of this.columns) {
            if (marker || fields.align) continue;
            const target = cells.find((entry) => entry.y === row);
            if (!target || target.inHead) continue;
            const others = cells.filter((entry) => !entry.inHead && entry !== target);
            const value = others[0]?.align;
            if (alignments.has(value) && others.every((entry) => entry.align === value)) {
                setMarker(tr, start, target, value);
            }
        }
    }

    align(tr, start, index, value) {
        const column = this.columns[index];
        // The cells of a CSV or TSV table have no marks: with one, the table would be written with pipes.
        if (this.data) {
            // A declaration is a prefix, so the columns before this one need an alignment too.
            for (const [at, item] of this.columns.entries()) {
                const align = at === index && (value !== 'left' || item.fields.align) ? value : item.fields.align ?? (at < index && value !== 'left' ? 'left' : undefined);
                if (align) item.fields = { ...item.fields, align, resolvedAlign: align };
            }
            writeColumns(tr, start, this.columns.map((item) => item.fields));
            if (this.columns.some((item) => item.fields.align)) dropUnreadAligns(tr, start);
            return;
        }
        const header = column.cells.find((entry) => entry.head);
        const marker = value === 'left' ? undefined : value;
        for (const entry of column.cells) {
            setMarker(tr, start, entry, header && header !== entry ? undefined : marker);
        }
        // For the text a cell of a short row gets later. An empty one is saved without it.
        for (const entry of column.padding) setMarker(tr, start, entry, header ? undefined : marker);
        const fields = { ...column.fields };
        if (fields.align !== undefined) fields.align = value;
        if (header && marker) fields.resolvedAlign = marker;
        else delete fields.resolvedAlign;
        column.fields = fields;
        writeColumns(tr, start, this.columns.map((item) => item.fields));
    }
}

function setMarker(tr, start, { cell, at, align }, value) {
    if (align === value) return;
    const carve = { ...cell.attrs.carve };
    if (value) carve.align = value;
    else delete carve.align;
    tr.setNodeMarkup(start + at, null, { ...cell.attrs, carve });
}

/** An `aligns` the engine could not read stands as an ordinary attribute, beside which a new one has no place. */
function dropUnreadAligns(tr, start) {
    const { attrs } = tr.doc.nodeAt(start - 1);
    const { keyValues, ...rest } = attrs.carve.attrs ?? {};
    if (!keyValues?.some(([key]) => key.toLowerCase() === 'aligns')) return;
    const { attrs: _attrs, ...carve } = attrs.carve;
    const kept = keyValues.filter(([key]) => key.toLowerCase() !== 'aligns');
    if (kept.length) rest.keyValues = kept;
    if (Object.keys(rest).length) carve.attrs = rest;
    tr.setNodeMarkup(start - 1, null, { ...attrs, carve });
}

function writeColumns(tr, start, columns) {
    const { attrs } = tr.doc.nodeAt(start - 1);
    tr.setNodeMarkup(start - 1, null, { ...attrs, carve: { ...attrs.carve, columns } });
}

function shiftColumns(tr, rect, edge) {
    const { tableStart, table, left, right } = rect;
    const fields = table.attrs.carve?.columns;
    if (!fields) return;
    const columns = [...fields];
    if (!edge) {
        columns.splice(left, right - left);
    } else {
        const at = rect[edge];
        const adjacent = edge === 'left' ? left : right - 1;
        const neighbor = columns[adjacent];
        const added = { type: 'table_column' };
        // A declaration is a prefix. Never create an aligned entry after a gap.
        if (columns[0]?.align && columns.slice(0, at).every((column) => column.align)) added.align = 'left';
        if (columns[0]?.valign && columns.slice(0, at).every((column) => column.valign)) added.valign = 'top';
        if (typeof neighbor?.width === 'number') {
            added.width = neighbor.width / 2;
            columns[adjacent] = { ...neighbor, width: added.width };
        }
        columns.splice(at, 0, added);
    }
    writeColumns(tr, tableStart, columns);
}

function resize(command, edge) {
    return () => (props) => {
        const { state, tr, dispatch } = props;
        if (!isInTable(state)) return false;
        const rect = selectedRect(state);
        if (!edge && rect.right - rect.left === rect.map.width) return false;
        if (!command()(props)) return false;
        if (!dispatch) return true;
        if (edge === 'top' || edge === 'bottom') {
            const table = tr.doc.nodeAt(rect.tableStart - 1);
            new Columns(table).inherit(tr, rect.tableStart, rect[edge]);
        } else {
            shiftColumns(tr, rect, edge);
        }
        return true;
    };
}

export function tableDecorations(doc, decorations) {
    doc.descendants((node, pos) => {
        if (node.type.spec.tableRole === 'table') new Columns(node).decorate(pos + 1, decorations);
    });
}

export function withTableCommands(table) {
    return table.extend({
        addCommands() {
            const commands = this.parent();
            return {
                ...commands,
                // The stock command replaces what is selected.
                insertTable: (...args) => (props) => {
                    if (props.dispatch) openBehindSource(props.tr);
                    return commands.insertTable(...args)(props);
                },
                addColumnBefore: resize(commands.addColumnBefore, 'left'),
                addColumnAfter: resize(commands.addColumnAfter, 'right'),
                deleteColumn: resize(commands.deleteColumn),
                addRowBefore: resize(commands.addRowBefore, 'top'),
                addRowAfter: resize(commands.addRowAfter, 'bottom'),
                alignColumn: (value) => ({ state, tr, dispatch }) => {
                    if (!alignments.has(value) || !isInTable(state)) return false;
                    const rect = selectedRect(state);
                    if (dispatch) new Columns(rect.table).align(tr, rect.tableStart, rect.left, value);
                    return true;
                },
            };
        },
    });
}
