/** C2-W-145: the most columns the writer writes for a `colspan` that no mark cells give. */
const WRITTEN_COLSPAN = 1000;

/**
 * The `colspan` of a pasted or loaded cell element, at most 1,000 as the HTML Standard says: the editor builds an entry
 * per column. A loaded row with more marks lists each in its `data-carve`, which is longer than their number.
 */
export function htmlColspan(element) {
    const marks = element.closest('tr')?.getAttribute('data-carve')?.length ?? 0;
    const count = Number.parseInt(element.getAttribute('colspan') ?? '', 10);
    return count > 1 ? Math.min(count, Math.max(WRITTEN_COLSPAN, marks)) : 1;
}

export function spanCount(value) {
    return Number.isInteger(value) && value > 1 ? value : 1;
}

/** The columns each cell of a loaded row takes with the marks of its `$spanPattern`. */
function markedColumns(pattern) {
    const columns = [];
    let run = false;
    for (const span of pattern) {
        if (span === null) columns.push(1);
        else if (span === 'colspan' && run) columns[columns.length - 1]++;
        run = span === null || (span === 'colspan' && run);
    }
    return columns;
}

/** The columns a cell is written with; `marked` is the number that loaded marks give it. */
export function writtenColspan(colspan, marked = 1) {
    return Math.min(colspan, Math.max(WRITTEN_COLSPAN, marked));
}

/** Whether the row has its loaded cells with their loaded counts and, with `headers`, their loaded cell types. */
export function sameCells({ carve, cells }, headers = true) {
    const counts = carve.$spanCounts;
    if (!Array.isArray(counts)) return true;
    if (counts.length !== cells.length) return false;
    for (let at = 0; at < counts.length; at++) {
        const { type, attrs } = cells[at];
        if (counts[at][0] !== spanCount(attrs?.colspan) || counts[at][1] !== spanCount(attrs?.rowspan)
            || (headers && carve.$spanHeaders?.[at] !== (type === 'tableHeader')) || attrs?.carve?.$cellIndex !== at) return false;
    }
    return true;
}

/**
 * The counts above the limit, which the engine's writer limits and reports. Loaded marks give a count of any size while
 * the spans of the table are the loaded ones: `marked` has their columns for each cell. With `countsOnly`, the counts
 * stand without marks, which could not line up beside a cell that has none for its count.
 */
export function limitColumns(rows, sameRows) {
    const wide = rows.some(({ cells }) => cells.some(({ attrs }) => spanCount(attrs?.colspan) > WRITTEN_COLSPAN));
    if (!wide) return { marked: [], limited: false, countsOnly: false };
    const spans = sameRows && rows.every((row) => sameCells(row, false));
    const marked = rows.map(({ carve }) => (spans && Array.isArray(carve.$spanPattern) ? markedColumns(carve.$spanPattern) : []));
    const limited = rows.some(({ cells }, index) => cells.some(({ attrs }, at) => {
        const colspan = spanCount(attrs?.colspan);
        return writtenColspan(colspan, marked[index][at]) < colspan;
    }));
    return { marked, limited, countsOnly: limited && !(sameRows && rows.every((row) => sameCells(row))) };
}

/** The width of each row of `rows` ([colspan, rowspan] per cell), row spans from above included. */
export function gridWidths(rows) {
    // [first column, column behind, rows left] by first column. An entry per column would grow with the counts.
    let open = [];
    return rows.map((cells) => {
        const added = [];
        let column = 0;
        let at = 0;
        for (const [colspan, rowspan] of cells) {
            for (; at < open.length && open[at][0] <= column; at++) column = Math.max(column, open[at][1]);
            if (rowspan > 1) added.push([column, column + colspan, rowspan]);
            column += colspan;
        }
        const width = open.reduce((most, [, end]) => Math.max(most, end), column);
        open = (added.length > 0 ? [...open, ...added].sort((a, b) => a[0] - b[0]) : open)
            .filter(([, , left]) => left > 1).map(([start, end, left]) => [start, end, left - 1]);
        return width;
    });
}

/**
 * Fills up the short rows, since ProseMirror tables are rectangular. The way back drops the cells while empty. The columns
 * that are never written share the last cell of a row, so no count sets the number of cells. `widths` are the row widths.
 */
export function padRows(rows, widths) {
    const widest = (each) => each.reduce((most, width) => Math.max(most, width), 0);
    const wide = rows.some(({ content }) => content.some(({ attrs }) => attrs.colspan > WRITTEN_COLSPAN));
    const written = !wide ? widths : gridWidths(rows.map(({ attrs: { carve }, content }) => {
        const marked = markedColumns(carve.$spanPattern ?? []);
        return content.map(({ attrs }, at) => [writtenColspan(spanCount(attrs.colspan), marked[at]), spanCount(attrs.rowspan)]);
    }));
    const [width, writtenWidth] = [widest(widths), widest(written)];
    for (const [index, { content }] of rows.entries()) {
        const missing = width - widths[index];
        const length = missing && Math.max(1, Math.min(missing, writtenWidth - written[index]));
        for (let at = 1; at <= length; at++) content.push({ type: 'tableCell', attrs: { carve: { $pad: true } }, content: [{ type: 'paragraph' }] });
        if (missing > length) {
            const rest = missing - length + 1;
            content.at(-1).attrs = { carve: { $pad: true, $padColumns: rest }, colspan: rest };
        }
    }
}

/**
 * A padding cell without the `colspan` that only filled up its row. Column commands change that count, so its size tells
 * nothing.
 */
export function unpadded(cell) {
    if (cell.attrs?.carve?.$padColumns === undefined) return cell;
    const { colspan: _colspan, ...attrs } = cell.attrs;
    return { ...cell, attrs };
}
