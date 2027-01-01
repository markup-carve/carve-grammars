// The writer gives a table row at most 10,000 empty fragments for the line breaks in its cells (C2-L-035). Above that it
// reports each break of the row as lost, so the kit keeps every row it changes within that number.
import { TableMap } from '@tiptap/pm/tables';
import { blankText } from './cell-breaks.js';

const MOST = 10_000;

/** The continuation rows of a cell: one for each hard break that content or another break follows, and with `last` one for the last too. */
function continuationRows(cell, last) {
    let rows = 0;
    let open = false;
    cell.descendants((node) => {
        if (!node.isInline) return true;
        const isBreak = node.type.name === 'hardBreak';
        if (!isBreak && node.isText && !node.marks.length && blankText({ type: 'text', value: node.text })) return false;
        if (open) rows++;
        open = isBreak;
        return false;
    });
    return last && open ? rows + 1 : rows;
}

/** The most continuation rows of one cell in a row, and those of all its cells added up. In the cells `typed` the last break counts. */
function readBreaks(row, typed = []) {
    const counts = row.content.content.map((cell) => continuationRows(cell, typed.includes(cell)));
    return { most: counts.reduce((most, count) => Math.max(most, count), 0), sum: counts.reduce((sum, count) => sum + count, 0) };
}

const counted = new WeakMap();

function breaksOf(row) {
    if (!counted.has(row)) counted.set(row, readBreaks(row));
    return counted.get(row);
}

/** The columns at the end of a row that only fill it up, which a save leaves out. */
function padding(row) {
    let columns = 0;
    for (let at = row.childCount - 1; at >= 0; at--) {
        const { attrs, content } = row.child(at);
        if (!attrs.carve?.$pad || content.content.some((block) => !block.isTextblock || block.content.size)) break;
        columns += attrs.colspan ?? 1;
    }
    return columns;
}

/**
 * Whether the writer keeps the line breaks of the row at `index`, also with other content `row` in the same cells. With
 * `typed`, the break at the end of those cells counts, as it does once text is typed behind it.
 */
export function rowFits(table, index, row = table.child(index), typed = []) {
    const { most, sum } = typed.length ? readBreaks(row, typed) : breaksOf(row);
    if (most === 0) return true;
    const { width, map } = TableMap.get(table);
    if (width * most - sum <= MOST) return true;
    let start = 0;
    for (let at = 0; at < index; at++) start += table.child(at).nodeSize;
    // Behind the padding there can be a cell that spans down from a row above.
    const padded = map[(index + 1) * width - 1] > start ? padding(row) : 0;
    return (width - padded) * most - sum <= MOST;
}
