// Marker spellings of an edited block: the source layout the writer takes for it, and the repair of the
// decimal markers the writer spells its own way.

/** Marks a layout made here for an edited run, which takes the formats of the edited tree; a caller's own layout keeps its choices. */
export const RUN_LAYOUT = Symbol('carveRunLayout');

/**
 * The source layout of old blocks, addressed as the blocks of a run: `(from, count)` gives it for the old blocks
 * `from` to `from + count - 1`, or null. With it the writer keeps the spelling the edit left alone inside an edited
 * block: a marker such as the `1.` of `- 1. Body`, which stands behind another marker where no line-based repair
 * sees it. The layout is indexed by block once, so each run costs only its own entries.
 */
export function markerLayouts(layout, offsets) {
    if (!Array.isArray(layout?.nodes) || typeof layout.source !== 'string') return () => null;
    // Only the markers and the blocks that hold them: the other facts name a place and not a node, so an edit that moved blocks would carry them to another one.
    const holders = new Set();
    for (const { path, markerRaw } of layout.nodes) {
        if (markerRaw === undefined || typeof path !== 'string') continue;
        for (let end = path.length; end > 0 && !holders.has(path.slice(0, end)); end = path.lastIndexOf('/', end - 1)) holders.add(path.slice(0, end));
    }
    const byBlock = new Map();
    for (const entry of layout.nodes) {
        const match = holders.has(entry.path) ? /^\/children\/(\d+)(\/.*)?$/.exec(entry.path) : null;
        if (match === null) continue;
        // The formats come from the edited tree (`keepingFormats`), not from where a block stood before.
        const { sourceFormat: _format, fenced: _fenced, ...kept } = entry;
        const at = Number(match[1]);
        if (!byBlock.has(at)) byBlock.set(at, []);
        byBlock.get(at).push({ kept, rest: match[2] ?? '' });
    }
    return (from, count) => {
        const nodes = [];
        for (let at = 0; at < count; at++) for (const { kept, rest } of byBlock.get(from + at) ?? []) nodes.push({ ...kept, path: `/children/${at}${rest}` });
        return nodes.length === 0 ? null : { ...sliced({ ...layout, nodes }, offsets), [RUN_LAYOUT]: true };
    };
}

/**
 * `layout` with only the source its entries span, so the writer reads the run and not the whole document for each
 * edited block. Ranges are UTF-8 bytes of the input (C2-L-012); `offsets` maps them to string indexes.
 */
function sliced(layout, offsets) {
    if (layout.encoding !== 'utf-8') return layout;
    let base = Infinity;
    let end = 0;
    for (const { startOffset, endOffset } of layout.nodes) {
        base = Math.min(base, startOffset);
        end = Math.max(end, endOffset);
    }
    const from = offsets.get(base);
    const to = offsets.get(end);
    if (from === undefined || to === undefined) return layout;
    const nodes = layout.nodes.map((entry) => ({ ...entry, startOffset: entry.startOffset - base, endOffset: entry.endOffset - base }));
    // A byte order mark counts in the offsets, and stands before the first block.
    return { ...layout, bom: layout.bom && base === 0, source: layout.source.slice(from, to), nodes };
}

/** Whether `node` is or holds a list, whose markers `numberedMarkers` repairs. */
/** The start and item count of each decimal `.` list in `nodes`, in document order. */
export function listShapes(nodes) {
    return shapesOf(nodes).join();
}

function shapesOf(nodes) {
    return nodes.flatMap((node) => [...(node.type === 'list' && node.marker?.kind === 'ordered' && node.marker.style === '1' && node.marker.delimiter === '.' ? [`${node.marker.start ?? 1}:${node.children?.length ?? 0}`] : []), ...shapesOf(node.children ?? [])]);
}

export function holdsList(node) {
    if (node === null || typeof node !== 'object') return false;
    return node.type === 'list' || (node.children ?? []).some(holdsList);
}

/**
 * The writer spells a decimal list with bare `.` markers and a `{start=N}` line, and numbers without the zeros
 * the source padded them with. The edited block takes the markers its source spelled, in order (`3.`, `01.`, a
 * bare `.`), also behind another marker on the line (`- 01.`, `> 1.`). With items added or removed that order
 * is lost: the numbers are counted per list then, and only when the source numbered every item one after the
 * other. `starts` holds the string offsets of the list items of `old` (`was`) and of `text` (`now`), as the
 * engine read them, so text and code that only look like a marker stay as they are; without them only a marker
 * at the start of a line counts. The caller's reparse check rejects a result that reads differently.
 */
export function numberedMarkers(text, old, starts = { was: null, now: null }) {
    const was = itemsOf(old, starts.was).filter(isDecimal).map(({ raw }) => raw);
    const items = itemsOf(text, starts.now);
    const written = items.filter(isDecimal).length;
    let spelled;
    // The source's markers in order only for the same lists: an edit that moved items between lists recounts.
    if (written === was.length && starts.sameLists !== false) spelled = was;
    // A writer that numbered the list itself, from its layout, counted it already.
    else if (was.length > 0 && was.every((marker) => marker !== '.') && counted(old) && items.some((item) => item.raw === '.')) spelled = null;
    else return text;
    if (spelled !== null && spelled.every((marker) => marker === '.')) return text;
    const state = { spelled, at: 0, next: new Map(), open: [] };
    const byLine = new Map();
    for (const item of items) byLine.set(item.line, [...(byLine.get(item.line) ?? []), item]);
    const lines = text.split('\n');
    // A `{start=N}` line in code is code.
    const code = fencedLines(lines);
    // Only a start line right above a decimal item at its column belongs to the list; another is a block's attribute.
    const startsList = (line, column) => (byLine.get(line + 1) ?? []).some((item) => item.column === column && isDecimal(item));
    return lines.map((raw, line) => respelled(raw, byLine.get(line) ?? [], state, code[line] || !startsList(line, /^ */.exec(raw)[0].length))).filter((line) => line !== null).join('\n');
}

/** The list items of `text` as `{ line, column, raw }`: the markers at `starts`, or without it the first marker of a line outside code. */
function itemsOf(text, starts) {
    const lines = text.split('\n');
    if (starts === null) {
        const code = fencedLines(lines);
        return lines.flatMap((raw, line) => {
            const first = code[line] ? undefined : markerChain(raw).find(({ raw: marker }) => marker !== '>' && marker[0] !== ':');
            return first !== undefined && first.column === /^ */.exec(raw)[0].length ? [{ line, ...first }] : [];
        });
    }
    const MARKER = /(?:\d+[.)]|[a-zA-Z]+[.)]|[-*+]|\.)(?= |$)/y;
    const items = [];
    let line = 0;
    let lineStart = 0;
    for (const start of [...starts].sort((a, b) => a - b)) {
        while (line < lines.length - 1 && start > lineStart + lines[line].length) lineStart += lines[line++].length + 1;
        MARKER.lastIndex = start - lineStart;
        const found = MARKER.exec(lines[line]);
        if (found !== null) items.push({ line, column: start - lineStart, raw: found[0] });
    }
    return items;
}

/** The markers that open a line, each `{ column, raw }`, outermost first: list markers, quote and description marks. */
function markerChain(line) {
    const chain = [];
    const MARKER = /(>|::?|[-*+]|\d+[.)]|[a-zA-Z]+[.)]|\.)( +|$)/y;
    let column = /^ */.exec(line)[0].length;
    for (;;) {
        MARKER.lastIndex = column;
        const found = MARKER.exec(line);
        if (found === null || (found[2] === '' && found[1] !== '>')) break;
        chain.push({ column, raw: found[1] });
        column += found[0].length;
        if (found[2] === '') break;
    }
    return chain;
}

const isDecimal = ({ raw }) => /^(?:\d+\.|\.)$/.test(raw);

const quotesBefore = (raw, column) => raw.slice(0, column).split('>').length - 1;

/** The column of the first text in `raw` behind `quotes` quote marks, or undefined on a line that is blank there. */
function textColumn(raw, quotes) {
    const column = new RegExp(`^(?: *>){0,${quotes}} *`).exec(raw)[0].length;
    return column === raw.length ? undefined : column;
}

/** `raw` with each open item's change of marker width applied at that item's column, behind any quote marks. */
function shifted(raw, open) {
    let out = raw;
    // Innermost first: its column lies right of the outer ones, which its change leaves in place.
    for (const { column, extra } of [...open].reverse()) {
        const head = out.slice(0, column);
        // A lazy line, or one that ends before the column, is not indented to the item.
        if (extra === 0 || head.length < column || !/^[ >]*$/.test(head) || out.length === column) continue;
        out = extra > 0 ? head + ' '.repeat(extra) + out.slice(column) : head + out.slice(column).replace(new RegExp(`^ {0,${-extra}}`), '');
    }
    return out;
}

/** `raw`, whose list items are `items`, with the source's spelling of each decimal marker, or null for a list's `{start=N}` line that a number replaces. */
function respelled(raw, items, state, noStartLine) {
    const { open, next } = state;
    const startLine = noStartLine ? null : /^( *)\{start=(\d+)\}$/.exec(raw);
    const indent = startLine?.[1].length ?? items[0]?.column;
    // Text at or left of an item's marker, a quote beside the item included, is outside that item: it ends there, and so does its list.
    const reached = ({ column, quotes }) => {
        const text = textColumn(raw, quotes);
        return text !== undefined && text <= column;
    };
    while (open.length > 0 && reached(open[open.length - 1])) open.pop();
    for (const [column, { quotes }] of [...next]) {
        // The list goes on only where the line's own text starts with its next item: behind another marker it is a new list.
        const goesOn = textColumn(raw, quotes) === column && (column === indent || items.some((item) => item.column === column));
        if (!goesOn && reached({ column, quotes })) next.delete(column);
    }
    const line = shifted(raw, open);
    if (startLine !== null) {
        if (state.spelled === null) {
            next.set(indent, { number: Number(startLine[2]), quotes: 0 });
            return null;
        }
        // A start line stays only where the source's own marker does not carry the number.
        return state.spelled[state.at] === '.' ? line : null;
    }
    let out = line;
    let moved = line.length - raw.length;
    for (const { column, raw: marker } of items) {
        const spelling = isDecimal({ raw: marker }) ? spellingAt(state, column, marker, quotesBefore(raw, column)) : marker;
        if (!isDecimal({ raw: marker })) next.delete(column);
        out = out.slice(0, column + moved) + spelling + out.slice(column + moved + marker.length);
        open.push({ column, extra: spelling.length - marker.length, quotes: quotesBefore(raw, column) });
        moved += spelling.length - marker.length;
    }
    return out;
}

/** The marker of the next decimal item at `column`: the source's own where it says the same, or the count of its list from the number the writer gave its first item. */
function spellingAt(state, column, written, quotes) {
    if (state.spelled !== null) {
        const old = state.spelled[state.at++];
        return old;
    }
    const number = state.next.get(column)?.number ?? (written === '.' ? 1 : Number.parseInt(written, 10));
    state.next.set(column, { number: number + 1, quotes });
    return `${number}.`;
}

/** For each line, whether it is the content of a fenced block (`` ``` `` or `~~~`), whose lines are no markers. */
function fencedLines(lines) {
    const inside = [];
    let fence = null;
    for (const line of lines) {
        const opener = /^ *(`{3,}|~{3,})/.exec(line);
        if (fence === null) {
            inside.push(false);
            if (opener !== null) fence = opener[1];
            continue;
        }
        const closes = opener !== null && opener[1][0] === fence[0] && opener[1].length >= fence.length && line.trim() === opener[1];
        inside.push(!closes);
        if (closes) fence = null;
    }
    return inside;
}

/** Whether every list of `source` numbers its items one after the other. */
function counted(source) {
    const next = new Map();
    const lines = source.split('\n');
    const code = fencedLines(lines);
    for (const [index, line] of lines.entries()) {
        if (code[index]) continue;
        const item = /^( *)(?:[-*]|(\d+)\.|[a-zA-Z]+[.)]|\d+\)) /.exec(line);
        if (item === null) {
            // Other text at or left of a list's indent ends that list: a later one counts from its own start.
            const text = /^( *)\S/.exec(line);
            if (text !== null) for (const indent of [...next.keys()]) if (indent >= text[1].length) next.delete(indent);
            continue;
        }
        const indent = item[1].length;
        for (const deeper of [...next.keys()]) if (deeper > indent) next.delete(deeper);
        // Another kind of item at this indent is another list: the next numbered one counts from its own start.
        if (item[2] === undefined) {
            next.delete(indent);
            continue;
        }
        const number = Number(item[2]);
        if (item[2] !== String(number)) return false;
        if (next.has(indent) && next.get(indent) !== number) return false;
        next.set(indent, number + 1);
    }
    return true;
}

const ITEM_MARKER = /^(?:[-*+]|\d+[.)]|[a-zA-Z]+[.)]|\.)$/;

/**
 * The list item markers that `nodes` of a source layout place, sorted by byte offset: `(from, to, base)` gives the
 * string offsets, from `base`, of those in `[from, to)` bytes. Built once, so each edited list reads only its own.
 */
export function itemStarts(nodes, offsets) {
    const items = (nodes ?? []).filter(({ markerRaw }) => markerRaw !== undefined && ITEM_MARKER.test(markerRaw))
        .map(({ startOffset }) => startOffset).sort((a, b) => a - b);
    return (from, to, base) => {
        let low = 0;
        let high = items.length;
        while (low < high) {
            const middle = (low + high) >> 1;
            if (items[middle] < from) low = middle + 1;
            else high = middle;
        }
        const starts = new Set();
        for (let at = low; at < items.length && items[at] < to; at++) {
            const index = offsets.get(items[at]);
            if (index !== undefined) starts.add(index - base);
        }
        return starts;
    };
}
