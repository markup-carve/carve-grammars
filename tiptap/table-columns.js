/** C2-W-145: the most columns the writer writes for a `colspan` that no mark cells give. */
export const WRITTEN_COLSPAN = 1000;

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

/**
 * The width of each row of `rows` ([colspan, rowspan, clip] per cell), row spans from above included. `clip` gets the
 * columns of a cell that has fewer before a row span from above.
 */
export function gridWidths(rows) {
    // [first column, column behind, rows left] by first column. An entry per column would grow with the counts.
    let open = [];
    return rows.map((cells) => {
        const added = [];
        let column = 0;
        let at = 0;
        for (const [colspan, rowspan, clip] of cells) {
            for (; at < open.length && open[at][0] <= column; at++) column = Math.max(column, open[at][1]);
            let end = column + colspan;
            if (clip && open[at]?.[0] < end) {
                end = open[at][0];
                clip(end - column);
            }
            if (rowspan > 1) added.push([column, end, rowspan]);
            column = end;
        }
        const width = open.reduce((most, [, end]) => Math.max(most, end), column);
        open = (added.length > 0 ? [...open, ...added].sort((a, b) => a[0] - b[0]) : open)
            .filter(([, , left]) => left > 1).map(([start, end, left]) => [start, end, left - 1]);
        return width;
    });
}

/** Fills up the short rows, since ProseMirror tables are rectangular. The way back drops the cells while empty. `widths` are the row widths. */
export function padRows(rows, widths) {
    const width = widths.reduce((most, each) => Math.max(most, each), 0);
    for (const [index, { content }] of rows.entries()) {
        for (let at = widths[index]; at < width; at++) content.push({ type: 'tableCell', attrs: { carve: { $pad: true } }, content: [{ type: 'paragraph' }] });
    }
}

/**
 * A padding cell without the `colspan` that only filled up its row, which JSON of 0.2.11 and earlier has. Column commands
 * change that count, so its size tells nothing.
 */
export function unpadded(cell) {
    if (cell?.attrs?.carve?.$padColumns === undefined) return cell;
    const { colspan: _colspan, ...attrs } = cell.attrs;
    return { ...cell, attrs };
}

/** The `colspan` to save: the loaded one of a cell that the editor shows with fewer columns, until its span is edited. */
export function loadedColspan(attrs) {
    const cut = attrs?.carve?.$colspan;
    return cut && cut.shown === (attrs.colspan ?? 1) ? cut.count : attrs?.colspan;
}

function showColumns(cell, shown) {
    const { attrs } = cell;
    return { ...cell, attrs: { ...attrs, colspan: shown, carve: { ...attrs.carve, $colspan: { count: loadedColspan(attrs), shown } } } };
}

// Not `spanCount`: the editor also counts to a string or a fraction.
const isWide = (cell) => cell?.attrs?.colspan > WRITTEN_COLSPAN;

/** Whether a row has a wide cell. Plain loops, since each load reads every cell. */
function hasWide(rows) {
    for (const row of rows) {
        if (!Array.isArray(row?.content)) continue;
        for (const cell of row.content) if (isWide(cell)) return true;
    }
    return false;
}

/**
 * The table rows of editor JSON with the columns a save writes for each cell, since an editor builds an entry per column.
 * The loaded count stays in `carve.$colspan`. Rows with no such cell come back as they are.
 */
export function limitRows(rows) {
    if (!hasWide(rows)) return rows;
    let limited = false;
    const out = rows.map((row) => {
        const pattern = row.attrs?.carve?.$spanPattern;
        const marked = Array.isArray(pattern) ? markedColumns(pattern) : [];
        return { ...row, content: (row.content ?? []).map((cell, at) => {
            const most = writtenColspan(Infinity, marked[cell.attrs?.carve?.$cellIndex ?? at]);
            const over = isWide(cell) && cell.attrs.colspan > most;
            limited ||= over;
            const own = unpadded(cell);
            return over && own === cell ? showColumns(cell, most) : own;
        }) };
    });
    if (!limited) return rows;
    // Fewer columns can move a cell to a row span from above, where the editor would cut its count for good.
    padRows(out, gridWidths(out.map(({ content }) => content.map(({ attrs }, at) => [
        spanCount(attrs?.colspan), spanCount(attrs?.rowspan), (columns) => { content[at] = showColumns(content[at], columns); },
    ]))));
    return out;
}
