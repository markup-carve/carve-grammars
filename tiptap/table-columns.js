/** C2-W-145: the most columns the writer writes for a `colspan` that no mark cells give. */
const WRITTEN_COLSPAN = 1000;

export function spanCount(value) {
    return Number.isInteger(value) && value > 1 ? value : 1;
}

/** The columns each cell of a loaded row takes with the marks of its `$spanPattern`. */
export function markedColumns(pattern) {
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
        return { type: 'tableCell', attrs: { carve: { $pad: true }, ...(rest > 1 ? { colspan: rest } : {}) }, content: [{ type: 'paragraph' }] };
    });
}
