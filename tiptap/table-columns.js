/** C2-W-145: the most columns the writer writes for a `colspan` that no mark cells give. */
const WRITTEN_COLSPAN = 1000;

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

/** Whether the row has its loaded cells with their loaded counts. */
export function sameSpans({ carve, cells }) {
    const counts = carve.$spanCounts;
    if (!Array.isArray(counts)) return true;
    return counts.length === cells.length && cells.every(({ attrs }, at) =>
        counts[at][0] === spanCount(attrs?.colspan) && counts[at][1] === spanCount(attrs?.rowspan) && attrs?.carve?.$cellIndex === at);
}

/** Whether the row also has its loaded header cells. */
export function sameCells(row) {
    return sameSpans(row) && (!Array.isArray(row.carve.$spanCounts)
        || row.cells.every((cell, at) => row.carve.$spanHeaders?.[at] === (cell.type === 'tableHeader')));
}

/**
 * The counts above the limit, which the engine's writer limits and reports. Loaded marks give a count of any size while
 * the spans of the table are the loaded ones: `marked` has their columns for each cell. With `countsOnly`, the counts
 * stand without marks, which could not line up beside a cell that has none for its count.
 */
export function limitColumns(rows, sameRows) {
    const spans = sameRows && rows.every(sameSpans);
    const marked = rows.map(({ carve }) => (spans && Array.isArray(carve.$spanPattern) ? markedColumns(carve.$spanPattern) : []));
    const limited = rows.some(({ cells }, index) => cells.some(({ attrs }, at) => {
        const colspan = spanCount(attrs?.colspan);
        return writtenColspan(colspan, marked[index][at]) < colspan;
    }));
    return { marked, limited, countsOnly: limited && !(sameRows && rows.every(sameCells)) };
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

/** The padding cells for `missing` columns. The last one covers the rest, so no count of the tree sets their number. */
export function paddingCells(missing) {
    const length = Math.min(missing, WRITTEN_COLSPAN);
    return Array.from({ length }, (_, at) => {
        const rest = at === length - 1 ? missing - at : 1;
        const attrs = rest > 1 ? { carve: { $pad: true, $padColumns: rest }, colspan: rest } : { carve: { $pad: true } };
        return { type: 'tableCell', attrs, content: [{ type: 'paragraph' }] };
    });
}

/** The columns of a padding cell that covers more than one; an edited count is a span. */
export function paddingColumns(cell) {
    const columns = cell.attrs?.carve?.$padColumns;
    return columns !== undefined && columns === cell.attrs.colspan ? spanCount(columns) : 1;
}
