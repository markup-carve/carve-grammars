// Marker spellings of an edited block: the source layout the writer takes for it, and the repair of the
// decimal markers the writer spells its own way.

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
        return nodes.length === 0 ? null : sliced({ ...layout, nodes }, offsets);
    };
}

/**
 * `layout` with only the source its entries span, so the writer reads the run and not the whole document for each
 * edited block. Ranges are UTF-8 bytes of the input (C2-L-012); `offsets` maps them to string indexes.
 */
function sliced(layout, offsets) {
    if (layout.encoding !== 'utf-8' || layout.bom) return layout;
    const base = Math.min(...layout.nodes.map(({ startOffset }) => startOffset));
    const end = Math.max(...layout.nodes.map(({ endOffset }) => endOffset));
    const from = offsets.get(base);
    const to = offsets.get(end);
    if (from === undefined || to === undefined) return layout;
    const nodes = layout.nodes.map((entry) => ({ ...entry, startOffset: entry.startOffset - base, endOffset: entry.endOffset - base }));
    return { ...layout, source: layout.source.slice(from, to), nodes };
}

/** Whether `node` is or holds a list, whose markers `numberedMarkers` repairs. */
export function holdsList(node) {
    if (node === null || typeof node !== 'object') return false;
    return node.type === 'list' || (node.children ?? []).some(holdsList);
}

/**
 * The writer spells a decimal list with bare `.` markers and a `{start=N}` line, and numbers without the zeros
 * the source padded them with. The edited block takes the markers its source spelled, in order (`3.`, `01.`, a
 * bare `.`), also behind another marker on the line (`- 01.`, `> 1.`). With items added or removed that order
 * is lost: the numbers are counted per list then, and only when the source numbered every item one after the
 * other. The caller's reparse check rejects a result that reads differently.
 */
export function numberedMarkers(text, old) {
    const oldLines = old.split('\n');
    const oldCode = fencedLines(oldLines);
    const was = oldLines.flatMap((line, at) => (oldCode[at] ? [] : markerChain(line).filter(isDecimal).map(({ raw }) => raw)));
    const lines = text.split('\n');
    const code = fencedLines(lines);
    const written = lines.reduce((sum, line, at) => sum + (code[at] ? 0 : markerChain(line).filter(isDecimal).length), 0);
    let spelled;
    if (written === was.length) spelled = was;
    else if (was.length > 0 && was.every((marker) => marker !== '.') && counted(old)) spelled = null;
    else return text;
    if (spelled !== null && spelled.every((marker) => marker === '.')) return text;
    const state = { spelled, at: 0, next: new Map(), open: [] };
    return lines.map((raw, index) => (code[index] ? shifted(raw, state.open) : respelled(raw, state))).filter((line) => line !== null).join('\n');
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

/** `raw` with each open item's change of marker width applied at that item's column, behind any quote marks. */
function shifted(raw, open) {
    let out = raw;
    // Innermost first: its column lies right of the outer ones, which its change leaves in place.
    for (const [column, extra] of [...open].reverse()) {
        const head = out.slice(0, column);
        // A lazy line, or one that ends before the column, is not indented to the item.
        if (extra === 0 || head.length < column || !/^[ >]*$/.test(head) || out.length === column) continue;
        out = extra > 0 ? head + ' '.repeat(extra) + out.slice(column) : head + out.slice(column).replace(new RegExp(`^ {0,${-extra}}`), '');
    }
    return out;
}

/** `raw` with the source's spelling of each decimal marker on it, or null for a `{start=N}` line that a number replaces. */
function respelled(raw, state) {
    const { open, next } = state;
    const startLine = /^( *)\{start=(\d+)\}$/.exec(raw);
    const chain = markerChain(raw).filter(({ raw: marker }) => marker !== '>' && marker[0] !== ':');
    const indent = startLine?.[1].length ?? chain[0]?.column;
    // Text at or left of an item's marker is outside that item: it ends there, and so does its list.
    const edge = indent ?? (/^[ >]*$/.test(raw) ? undefined : /^(?: *>)* */.exec(raw)[0].length);
    if (edge !== undefined) {
        while (open.length > 0 && open[open.length - 1][0] >= edge) open.pop();
        for (const deeper of [...next.keys()]) if (indent === undefined ? deeper >= edge : deeper > edge) next.delete(deeper);
    }
    const line = shifted(raw, open);
    if (startLine !== null) {
        if (state.spelled === null) {
            next.set(indent, Number(startLine[2]));
            return null;
        }
        // A start line stays only where the source's own marker does not carry the number.
        return state.spelled[state.at] === '.' ? line : null;
    }
    let out = line;
    let moved = line.length - raw.length;
    for (const { column, raw: marker } of chain) {
        const spelling = isDecimal({ raw: marker }) ? spellingAt(state, column, marker) : marker;
        if (!isDecimal({ raw: marker })) next.delete(column);
        out = out.slice(0, column + moved) + spelling + out.slice(column + moved + marker.length);
        open.push([column, spelling.length - marker.length]);
        moved += spelling.length - marker.length;
    }
    return out;
}

/** The marker of the next decimal item at `column`: the source's own, or the count of its list from the number the writer gave its first item. */
function spellingAt(state, column, written) {
    if (state.spelled !== null) return state.spelled[state.at++];
    const number = state.next.get(column) ?? (written === '.' ? 1 : Number.parseInt(written, 10));
    state.next.set(column, number + 1);
    return `${number}.`;
}

/** For each line, whether it is the content of a fenced block (`` ``` `` or `~~~`), whose lines are no markers. */
function fencedLines(lines) {
    const inside = [];
    let fence = null;
    for (const line of lines) {
        // Behind quote marks too, so a numbered line of quoted code is no marker either.
        const opener = /^(?: *>)* *(`{3,}|~{3,})/.exec(line);
        if (fence === null) {
            inside.push(false);
            if (opener !== null) fence = opener[1];
            continue;
        }
        const closes = opener !== null && opener[1][0] === fence[0] && opener[1].length >= fence.length && line.slice(opener[0].length).trim() === '';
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
