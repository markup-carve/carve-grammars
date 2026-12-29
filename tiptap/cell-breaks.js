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

const PROBE = [{ type: 'table', columns: [{ type: 'table_column' }], children: [{ type: 'table_body', children: [{ type: 'table_row', children: [
    { type: 'table_cell', header: false, children: [{ type: 'cell_paragraph', children: [{ type: 'text', value: 'a' }, { type: 'hard_break' }, { type: 'text', value: 'b' }] }] },
] }] }] }];

/** Whether the writer of `engine` spells a line break in a cell without a layout. Such an engine reads no space behind the break, an older one does (C2-B-184). */
function writesCellBreaks(engine, astVersion) {
    try {
        engine.write({ type: 'document', astVersion, children: structuredClone(PROBE) });
        return true;
    } catch {
        return false;
    }
}

/** A line feed with the whitespace around it. */
export const LINE_FEEDS = /(?<![ \t])[ \t]*\n[ \t\n]*/g;

const cellLines = (node) => (node.type === 'cell_paragraph' ? [node] : (node.children ?? []).flatMap(cellLines));

/** A table with a line break in a cell is written with pipes, where a line feed in text, code or an alt text is a space. */
function flattenLines(node) {
    const key = { text: 'value', code: 'value', image: 'alt' }[node.type];
    if (typeof node[key] === 'string') node[key] = node[key].replace(LINE_FEEDS, ' ');
    (Array.isArray(node.children) ? node.children : []).forEach(flattenLines);
}

// A lone carriage return is content (C2-B-010).
const LEADING_SPACE = /^(?:[ \t\n]|\r\n)+/;
const blankText = (node) => node.type === 'text' && node.value.replace(LEADING_SPACE, '') === '';

/** The continuation rows that the hard breaks in the line `children` of a cell start: those with content behind them (C2-L-035). */
export function continuationRows(children) {
    const last = children.findLastIndex((child) => !blankText(child));
    return children.slice(0, Math.max(last, 0)).filter((child) => child.type === 'hard_break').length;
}

/**
 * Gives the content behind each hard break in the cells of `tree` the form its continuation row reads back as in
 * `engine`: with one space before it, or none. Spaces at the edges of such a cell go. Returns whether the writer needs a layout for these breaks.
 */
export function fitCellBreaks(tree, engine) {
    // Asked only for a tree with such a break.
    let joined;
    const visit = (node) => {
        if (node === null || typeof node !== 'object' || !Array.isArray(node.children)) return;
        if (node.type !== 'cell_paragraph') {
            if (node.type === 'table') {
                const lines = cellLines(node);
                if (lines.some(({ children }) => children?.some((child) => child.type === 'hard_break'))) lines.forEach(flattenLines);
            }
            node.children.forEach(visit);
            return;
        }
        if (!node.children.some((child) => child.type === 'hard_break')) return;
        const last = node.children.findLastIndex((child) => !blankText(child));
        const out = [];
        let behind = false;
        // Spaces alone are no content, so those at the end get no row.
        for (const child of node.children.slice(0, last + 1)) {
            let next = child;
            // Neither the cell nor a row starts with a space of its own.
            if (child.type === 'text' && (behind || out.length === 0)) {
                const value = child.value.replace(LEADING_SPACE, '');
                if (value === '') continue;
                if (value !== child.value) next = { ...child, value };
            }
            if (behind) {
                joined ??= !writesCellBreaks(engine, tree.astVersion);
                if (joined && next.type === 'text') next = { ...next, value: ` ${next.value}` };
                else if (joined) out.push({ type: 'text', value: ' ' });
            }
            out.push(next);
            behind = next.type === 'hard_break';
        }
        const end = out[out.length - 1];
        if (end.type === 'text' && /[ \t]$/.test(end.value)) out[out.length - 1] = { ...end, value: end.value.replace(/[ \t]+$/, '') };
        node.children = out;
    };
    visit(tree);
    return joined === true;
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
