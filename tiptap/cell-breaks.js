// A line break in a cell of a pipe table is spelled with a continuation row: `| a \ |` and `+ b |` below it. The
// writer writes one only where its layout says so, and an edited tree has no layout.

const DATA_FORMATS = new Set(['csv', 'tsv']);
const RANGE = { startOffset: 0, endOffset: 0 };

/** The continuation rows of a cell's paragraph at `path`: one below each hard break that text with a leading space follows (C2-B-184). */
function wrapsOf(cell, path) {
    const wraps = [];
    const [paragraph] = cell.children ?? [];
    if (paragraph?.type !== 'cell_paragraph') return wraps;
    // C2-L-048: a wrap of a cell that covers several grid positions names its row and column.
    const place = { ...((cell.rowspan ?? 1) > 1 ? { row: 0 } : {}), ...((cell.colspan ?? 1) > 1 ? { col: 0 } : {}) };
    for (const [at, node] of (paragraph.children ?? []).entries()) {
        const next = paragraph.children[at + 1];
        if (node.type !== 'hard_break' || next?.type !== 'text' || !next.value?.startsWith(' ')) continue;
        wraps.push({ line: wraps.length + 1, ...place, path: `${path}/children/0/children/${at + 1}`, offset: 1 });
    }
    return wraps;
}

/** Layout entries for the line breaks in the cells of the pipe tables in `children`. `formats` names the CSV and TSV tables. */
export function cellBreakEntries(children, formats) {
    const entries = [];
    const visit = (node, path) => {
        if (node === null || typeof node !== 'object' || (node.type === 'table' && DATA_FORMATS.has(formats.get(node)))) return;
        if (node.type === 'table_row') {
            const cells = (node.children ?? []).map((cell, at) => [`${path}/children/${at}`, cell]).map(([at, cell]) => ({ path: at, ...RANGE, wraps: wrapsOf(cell, at) })).filter(({ wraps }) => wraps.length > 0);
            if (cells.length > 0) entries.push({ path, ...RANGE, continuationLines: Math.max(...cells.map(({ wraps }) => wraps.length)) }, ...cells);
            return;
        }
        (Array.isArray(node.children) ? node.children : []).forEach((child, at) => visit(child, `${path}/children/${at}`));
    };
    children.forEach((node, at) => visit(node, `/children/${at}`));
    return entries;
}
