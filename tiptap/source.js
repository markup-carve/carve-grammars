import { restoreHeaders } from './table-headers.js';
import { destination, formatsIn, proseMirrorToTreeWithOrigins, takesFormat, treeToProseMirror, withRole } from './tree.js';

function requireEngine(engine, names) {
    if (engine?.AST_VERSION !== undefined && !/^3\.\d+$/.test(engine.AST_VERSION)) {
        throw new TypeError('The Carve kit needs an AST 3.0 engine (carve-js 0.2.1 or later)');
    }
    for (const name of names) {
        if (typeof engine?.[name] !== 'function') {
            throw new TypeError(`The Carve kit needs the carve-js engine: pass { engine } with a ${name}() function`);
        }
    }
    return engine;
}

const POSITIONS = new Set(['pos', 'segments', 'srcByteLength']);

/** Adjacent text nodes compare as one (C2-A-040). */
function coalesced(list) {
    const out = [];
    for (const item of list) {
        const last = out[out.length - 1];
        if (item?.type === 'text' && last?.type === 'text') out[out.length - 1] = { ...last, value: `${last.value ?? ''}${item.value ?? ''}` };
        else out.push(item);
    }
    return out;
}

/** Structural equality of two trees without positions, for engines that have no `treesEqual`. */
function sameTree(a, b) {
    if (Array.isArray(a)) {
        if (!Array.isArray(b)) return false;
        const left = coalesced(a);
        const right = coalesced(b);
        return left.length === right.length && left.every((item, index) => sameTree(item, right[index]));
    }
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b;
    const keys = (value) => Object.keys(value).filter((key) => value[key] !== undefined && !POSITIONS.has(key)).sort();
    const left = keys(a);
    const right = keys(b);
    return left.length === right.length && left.every((key, index) => key === right[index] && sameTree(a[key], b[key]));
}

/**
 * ProseMirror JSON of Carve 0.2 source, read by the engine the host passes (carve-js `parse`).
 *
 * @param {string} source
 * @param {{ engine: { parse: Function }, parse?: object, urlPolicy?: object, mapping?: object }} options
 */
export function carveToProseMirror(source, options = {}) {
    const engine = requireEngine(options.engine, ['parse']);
    const text = String(source ?? '');
    const lines = text.includes('header-rows') ? text.split('\n') : undefined;
    const parse = { ...options.parse, positions: !!lines };
    const read = /`[ \t]*[ct]sv\b|:::[ \t]*>/.test(text) ? engine.parseWithLayout?.(text, parse) : undefined;
    const tree = read?.tree ?? read?.document ?? engine.parse(text, parse);
    const formats = formatsOf(tree, read?.layout);
    return treeToProseMirror(tree, { lines, formats, urlPolicy: options.urlPolicy, mapping: options.mapping });
}

/**
 * What the tree does not say: the format of each table written as CSV or TSV, where the spaces at the edge of a cell count, and which
 * quotes are fenced.
 */
function formatsOf(tree, layout) {
    const found = new Map();
    for (const { path, sourceFormat, fenced } of layout?.nodes ?? []) {
        const format = fenced === true ? 'fenced' : sourceFormat;
        const node = path.slice(1).split('/').reduce((at, key) => at?.[key], tree);
        if (takesFormat(node, format)) found.set(node, format);
    }
    return found;
}

/** Byte offsets of a parse are UTF-8; the string offsets of the same places. */
function stringOffsets(source) {
    const map = new Map();
    let bytes = 0;
    for (let index = 0; index < source.length; index++) {
        map.set(bytes, index);
        const code = source.codePointAt(index);
        if (code > 0xffff) {
            bytes += 4;
            index++;
        } else {
            bytes += code > 0x7ff ? 3 : code > 0x7f ? 2 : 1;
        }
    }
    map.set(bytes, source.length);
    return map;
}

/** Writer layout that names the data tables and fenced quotes among `children`, or null without one. */
function formatLayout(formats, children, version = 2) {
    const nodes = formatsIn(children, formats).map(([path, format]) => ({ path: `/children${path}`, ...(format === 'fenced' ? { fenced: true } : { sourceFormat: format }), startOffset: 0, endOffset: 0, blankLinesBefore: 0, blankLinesAfter: 0 }));
    return nodes.length > 0 ? { version, encoding: 'utf-8', source: '', lineEndings: 'lf', bom: false, nodes } : null;
}

/** `engine` with other methods. An engine can be a class instance, whose methods a spread leaves behind. */
function overriding(engine, methods) {
    const own = { ...engine, LAYOUT_VERSION: engine.LAYOUT_VERSION };
    for (const name of ['parse', 'parseWithLayout', 'treesEqual', 'write']) {
        if (typeof engine[name] === 'function') own[name] = (...args) => engine[name](...args);
    }
    return { ...own, ...methods };
}

/** `engine` with a `write` that keeps the CSV or TSV tables and fenced quotes of `formats`, which the tree alone does not tell from others. */
function keepingFormats(engine, formats) {
    return overriding(engine, { write(document, settings) {
        const layout = settings?.layout === undefined ? formatLayout(formats, document.children, engine.LAYOUT_VERSION) : null;
        const tables = layout?.nodes.filter((entry) => entry.fenced === undefined) ?? [];
        const layouts = layout === null ? [] : tables.length === 0 || tables.length === layout.nodes.length ? [layout] : [layout, { ...layout, nodes: tables }];
        for (const layout of layouts) {
            try {
                return engine.write(document, { ...settings, layout });
            } catch {
                // An engine without this layout version, or a block only the plain writer can spell.
            }
        }
        return engine.write(document, settings);
    } });
}

/**
 * Source for `tree` that keeps the original text of the top-level blocks an edit left alone:
 * runs of unchanged blocks keep their source, the other runs are written by the engine. An edited
 * CSV or TSV table keeps its format.
 */
function splice(tree, origins, original, openers, source, engine, writeOptions) {
    const before = original.children ?? [];
    const after = tree.children ?? [];
    if (before.length === 0 || before.some((node) => node.pos?.startOffset === undefined)) return null;
    const offsets = stringOffsets(source);
    // A block keeps its source when it is the loaded block it came from, unchanged and in order.
    const matches = [];
    let cursor = 0;
    for (const [at, node] of after.entries()) {
        const origin = origins[at];
        const match = Number.isInteger(origin) && origin >= cursor && origin < before.length &&
            engine.treesEqual(node, before[origin]) ? origin : -1;
        matches.push(match);
        if (match >= 0) cursor = match + 1;
    }
    const parts = [];
    for (let index = 0; index < after.length;) {
        let last = index;
        if (matches[index] >= 0) {
            while (last + 1 < after.length && matches[last + 1] === matches[last] + 1) last++;
            const start = offsets.get(before[matches[index]].pos.startOffset);
            const end = offsets.get(before[matches[last]].pos.endOffset);
            if (start === undefined || end === undefined) return null;
            parts.push({ text: source.slice(start, end), first: matches[index], last: matches[last] });
            index = last + 1;
            continue;
        }
        while (last < after.length && matches[last] < 0) last++;
        const run = after.slice(index, last);
        const from = index > 0 ? matches[index - 1] + 1 : 0;
        const olds = before.slice(from, last < after.length ? matches[last] : before.length);
        const document = { ...tree, children: run };
        let out = writeInScope(engine, tree, document, writeOptions).replace(/\n+$/, '');
        // The writer spells every heading `=`; a single edited heading keeps the `#` its source used.
        if (run.length === 1 && olds.length === 1 && run[0].type === 'heading' && olds[0].type === 'heading') {
            const start = offsets.get(olds[0].pos?.startOffset);
            const level = run[0].level;
            if (start !== undefined && source.startsWith(`${'#'.repeat(level)} `, start) && out.startsWith(`${'='.repeat(level)} `)) {
                out = `${'#'.repeat(level)}${out.slice(level)}`;
            }
        }
        if (run.length === 1 && olds.length === 1 && run[0].type === 'list' && olds[0].type === 'list') {
            const start = offsets.get(olds[0].pos?.startOffset);
            const end = offsets.get(olds[0].pos?.endOffset);
            if (start !== undefined && end !== undefined) out = numberedMarkers(out, source.slice(start, end));
        }
        out = fenceLengths(out, run, run.map((node, at) => (before[origins[index + at]]?.type === node.type ? openers.get(origins[index + at]) : undefined)), engine);
        // A run that replaces its old blocks one for one, each keeping its type, stands where they stood.
        const aligned = olds.length === run.length && olds.length > 0 && olds.every((node, at) => node.type === run[at].type);
        parts.push({ text: out, first: aligned ? from : -1, last: aligned ? from + olds.length - 1 : -1 });
        index = last;
    }
    // Between two parts that follow on from neighbouring old blocks the source's own gap stays, so
    // `## A\n## B` keeps its single line feed; elsewhere (a block that changed its type) a blank line separates.
    let joined = '';
    for (const [at, part] of parts.entries()) {
        if (at > 0) {
            const previous = parts[at - 1];
            let gap = '\n\n';
            if (previous.last >= 0 && part.first === previous.last + 1) {
                const end = offsets.get(before[previous.last].pos.endOffset);
                const start = offsets.get(before[part.first].pos.startOffset);
                const between = end === undefined || start === undefined ? '' : source.slice(end, start);
                if (/^\n+$/.test(between)) gap = between;
            }
            joined += gap;
        }
        joined += part.text;
    }
    // A kept block that ends the source in a lone CR keeps it as content (C2-B-010): a line feed would make it a line ending.
    return joined.endsWith('\r') ? joined : `${joined}\n`;
}

// The lookbehind keeps a long run of spaces without a line feed linear.
const LINE_FEEDS = /(?<![ \t])[ \t]*\n[ \t\n]*/g;

/** The node of `tree` at the JSON pointer `path`. */
function nodeAt(tree, path) {
    let node = tree;
    for (const key of String(path ?? '').split('/').slice(1)) node = node?.[key];
    return node;
}

/** Code and text leaves with a line feed below a writer-reported node. */
function lineFedLeaves(node, found) {
    if (node === null || typeof node !== 'object') return;
    if ((node.type === 'code' || node.type === 'text') && typeof node.value === 'string' && node.value.includes('\n')) found.add(node);
    for (const child of node.children ?? []) lineFedLeaves(child, found);
    for (const child of node.title ?? []) lineFedLeaves(child, found);
}

/** Recoverable leaves of a line block named by a writer loss on one of its lines. */
function lineFedInLineBlock(tree, pointer, found) {
    let path = String(pointer ?? '').replace(/\/value$/, '');
    while (path !== '') {
        const node = nodeAt(tree, path);
        if (node?.type === 'line_block') {
            lineFedLeaves(node, found);
            return;
        }
        path = path.slice(0, path.lastIndexOf('/'));
    }
}

/**
 * The writer spells a decimal list with bare `.` markers and a `{start=N}` line. The edited block takes
 * the markers its source spelled, in order (`3.`, `01.`, a bare `.`). With items added or removed that
 * order is lost: the numbers are counted per list then, and only when the source numbered every item
 * one after the other. The caller's reparse check rejects a result that reads differently.
 */
function numberedMarkers(text, old) {
    const ORDERED = /^( *)(\d+\.|\.) /;
    const oldLines = old.split('\n');
    const oldCode = fencedLines(oldLines);
    const was = oldLines.map((line, at) => (oldCode[at] ? undefined : ORDERED.exec(line)?.[2])).filter((marker) => marker !== undefined);
    const lines = text.split('\n');
    const code = fencedLines(lines);
    const written = lines.filter((line, at) => !code[at] && ORDERED.test(line)).length;
    let spelled;
    if (written === was.length) spelled = was;
    else if (was.length > 0 && was.every((marker) => marker !== '.') && counted(old)) spelled = null;
    else return text;
    if (spelled !== null && spelled.every((marker) => marker === '.')) return text;
    const next = new Map();
    // Open items as [marker indent, extra width of the marker]: their later lines move right with it.
    const open = [];
    const out = [];
    let at = 0;
    for (const [index, raw] of lines.entries()) {
        if (code[index]) {
            const shift = raw === '' ? 0 : open.reduce((sum, [, extra]) => sum + extra, 0);
            out.push(' '.repeat(shift) + raw);
            continue;
        }
        const startLine = /^( *)\{start=(\d+)\}$/.exec(raw);
        const marker = ORDERED.exec(raw);
        const item = /^( *)(?:[-*]|\d+[.)]|[a-zA-Z]+[.)]|\.) /.exec(raw);
        const indent = (startLine ?? item)?.[1].length;
        if (indent !== undefined) {
            while (open.length > 0 && open[open.length - 1][0] >= indent) open.pop();
            for (const deeper of [...next.keys()]) if (deeper > indent) next.delete(deeper);
        } else if (raw.trim() !== '') {
            // Text at or left of an item's marker is outside that item: it ends there, and so does its list.
            const text = /^ */.exec(raw)[0].length;
            while (open.length > 0 && open[open.length - 1][0] >= text) open.pop();
            for (const deeper of [...next.keys()]) if (deeper >= text) next.delete(deeper);
        }
        const shift = raw === '' ? 0 : open.reduce((sum, [, extra]) => sum + extra, 0);
        if (startLine !== null) {
            if (spelled === null) next.set(indent, Number(startLine[2]));
            // A start line stays only where the source's own marker does not carry the number.
            else if (spelled[at] === '.') out.push(' '.repeat(shift) + raw);
            continue;
        }
        if (marker === null) {
            if (item !== null) {
                open.push([indent, 0]);
                next.delete(indent);
            }
            out.push(raw === '' ? raw : ' '.repeat(shift) + raw);
            continue;
        }
        let spelling;
        if (spelled === null) {
            const number = next.get(indent) ?? 1;
            next.set(indent, number + 1);
            spelling = `${number}.`;
        } else {
            spelling = spelled[at];
        }
        at++;
        open.push([indent, spelling.length - 1]);
        out.push(`${' '.repeat(shift)}${marker[1]}${spelling}${raw.slice(marker[1].length + 1)}`);
    }
    return out.join('\n');
}

/** `text`, the source of `run`, with a fence at least as long as the one in `fences` for each block. The writer makes them as short as it can. */
function fenceLengths(text, run, fences, engine) {
    if (!fences.some((fence) => fence?.length > 3)) return text;
    const written = engine.parse(text).children ?? [];
    if (written.length !== run.length) return text;
    const offsets = stringOffsets(text);
    let out = text;
    for (let at = run.length - 1; at >= 0; at--) {
        const start = offsets.get(written[at].pos?.startOffset);
        const end = offsets.get(written[at].pos?.endOffset);
        if (fences[at] && start !== undefined && end !== undefined) out = out.slice(0, start) + fenceLength(out.slice(start, end), fences[at]) + out.slice(end);
    }
    return out;
}

function fenceLength(block, fence) {
    const now = /^(?:\{.*\}\n)*(`{3,}|:{3,})/.exec(block);
    if (now === null || fence[0] !== now[1][0] || fence.length <= now[1].length) return block;
    // A caption can follow the closing fence.
    const close = `${block}\n`.lastIndexOf(`\n${now[1]}\n`);
    const open = now[0].length - now[1].length;
    if (close < open) return block;
    return `${block.slice(0, open)}${fence}${block.slice(now[0].length, close + 1)}${fence}${block.slice(close + 1 + now[1].length)}`;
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

/**
 * Writes a run of changed blocks. An abbreviation or a reference link in the run is spelled only where its
 * definition is in the written document, which may sit in a block outside the run: on a refusal the run is
 * written again with the document's definitions after it, and their own spelling is cut off the end.
 */
const SCOPED_DEFINITIONS = new Set(['abbreviation_def', 'link_reference_definition']);

function writeInScope(engine, tree, document, options) {
    try {
        return engine.write(document, options);
    } catch (error) {
        // The writer checks the address of a reference against its heading, which stands in another run.
        const addresses = linksOf(document.children).filter((link) => link.key !== undefined).map((link) => [link, link.href]);
        if (addresses.length === 0 && !(tree.children ?? []).some((node) => SCOPED_DEFINITIONS.has(node.type))) throw error;
        for (const [link] of addresses) delete link.href;
        try {
            return writeWithDefinitions(engine, tree, document, options);
        } finally {
            for (const [link, href] of addresses) if (href !== undefined) link.href = href;
        }
    }
}

function writeWithDefinitions(engine, tree, document, options) {
    try {
        return engine.write(document, options);
    } catch (error) {
        const definitions = (tree.children ?? []).filter((node) => SCOPED_DEFINITIONS.has(node.type) && !document.children.includes(node));
        if (definitions.length === 0) throw error;
        const { layout: _layout, ...plain } = options ?? {};
        const tail = engine.write({ ...tree, children: definitions }, plain).replace(/\n+$/, '');
        const both = engine.write({ ...document, children: [...document.children, ...definitions] }, plain).replace(/\n+$/, '');
        if (!both.endsWith(`\n\n${tail}`)) throw error;
        return `${both.slice(0, -(tail.length + 2))}\n`;
    }
}

/** The nodes of `type` in `nodes` and below, without the content of included files, which has definitions of its own. */
function nodesOf(type, nodes, found = [], included = false) {
    for (const node of nodes) {
        if (node === null || typeof node !== 'object') continue;
        if (node.type === type) found.push(node);
        const { children, ...rest } = node;
        nodesOf(type, Object.values(node.type === 'include' && !included ? rest : node).filter((value) => value !== null && typeof value === 'object'), found, included);
    }
    return found;
}
const linksOf = (nodes) => nodesOf('link', nodes);

/** A paragraph with `node` inside a line. A word beside it could be an abbreviation of the document. */
const between = (node) => ({ type: 'paragraph', children: [{ type: 'text', value: ', ' }, node, { type: 'text', value: ' ,' }] });

/** Whether the top-level `child` of `tree` has a spelling. */
function writable(engine, tree, child, options) {
    try {
        writeInScope(engine, tree, { ...tree, children: [child] }, options);
        return true;
    } catch {
        return false;
    }
}

/** The place of each heading that `blocks` show, by address; a note's by its key, which stays when notes move. */
function headingPlaces(blocks) {
    const places = new Map();
    const visit = (node, path) => {
        if (Array.isArray(node)) {
            // A note by its key and, for a second one of that key, its count.
            const seen = new Map();
            return node.forEach((child, at) => {
                if (child?.type !== 'footnote') return visit(child, [...path, at]);
                seen.set(child.key, (seen.get(child.key) ?? -1) + 1);
                visit(child, [...path, ['^', child.key, seen.get(child.key)]]);
            });
        }
        if (node === null || typeof node !== 'object') return;
        const id = node.type === 'heading' ? node.attrs?.id ?? node.generatedId : undefined;
        if (typeof id === 'string' && !places.has(`#${id}`)) places.set(`#${id}`, JSON.stringify(path));
        for (const [key, value] of Object.entries(node)) if (key !== 'attrs' && value !== null && typeof value === 'object') visit(value, [...path, key]);
    };
    visit(withoutUnusedNotes(blocks), []);
    return places;
}

/** `blocks` without the footnotes and snippets that nothing refers to, whose headings are no targets. */
function withoutUnusedNotes(blocks) {
    const [notes, snippets] = [['footnote', 'key'], ['snippet_definition', 'name']]
        // Of two definitions with one name the first counts.
        .map(([type, field]) => new Map(blocks.filter((block) => block.type === type).reverse().map((block) => [block[field], block])));
    const kept = blocks.filter(({ type }) => type !== 'footnote' && type !== 'snippet_definition');
    const use = (definitions, name) => {
        if (definitions.has(name)) kept.push(definitions.get(name));
        definitions.delete(name);
    };
    for (const block of kept) {
        for (const { key } of nodesOf('footnote_ref', [block])) use(notes, key);
        for (const { name } of nodesOf('snippet_use', [block])) use(snippets, name);
    }
    return kept;
}

/** A copy of `node` without the ids a host gave it and the nodes in it. */
function withoutIds(node) {
    if (Array.isArray(node)) return node.map(withoutIds);
    if (node === null || typeof node !== 'object') return node;
    const { id: _id, ...rest } = node;
    return Object.fromEntries(Object.entries(node.type === undefined ? node : rest).map(([key, value]) => [key, withoutIds(value)]));
}

/**
 * The keys of `lost` references that still name a heading. Asked of a document with only the headings, included files and
 * definitions of `tree`, since other blocks may have no spelling.
 */
function namedHeadings(engine, tree, lost, options, parse) {
    const blocks = withoutUnusedNotes(tree.children);
    const targets = ['heading', 'include'].flatMap((type) => nodesOf(type, blocks)).map(({ caption: _caption, ...node }) => node);
    const definitions = tree.children.filter((node) => SCOPED_DEFINITIONS.has(node.type));
    // A lost link can stand in a heading too, and an id only once.
    const references = lost.map((link) => ({ type: 'paragraph', children: [withoutIds(link)] }));
    const write = (nodes) => writeLineFeeds(engine, { ...tree, children: [...nodes, ...definitions, ...references] }, options);
    let source;
    try {
        source = write(targets);
    } catch {
        source = write(targets.filter((node) => writable(engine, tree, node, options)));
    }
    return new Set(linksOf([engine.parse(source, parse)]).filter(({ key, href }) => key !== undefined && href !== undefined).map(({ key }) => key));
}

/**
 * Points the links of `renamed`, which became inline with their new text, at the place their heading has in `source`.
 * Returns whether one changed. One that a host gave an address of its own keeps that.
 */
function readdress(engine, source, { renamed, parse, loaded }, original) {
    const before = new Set(linksOf(original?.children ?? []).map(({ key, href }) => `${key}\n${href}`));
    if (renamed.size === 0) return false;
    const named = [...renamed].filter(([link, { key, href }]) => (loaded.has(link) || before.has(`${key}\n${href}`)));
    if (named.length === 0 || typeof engine.parse !== 'function') return false;
    // A footnote in a name would bring back the headings of a note that nothing else refers to, and change which
    // heading another name finds, so each such name is read on its own.
    const noted = [...new Set(named.map(([, { key }]) => key).filter((key) => key.includes('[^')))];
    const groups = [[...new Set(named.map(([, { key }]) => key).filter((key) => !key.includes('[^')))], ...noted.map((key) => [key])];
    // The address of each heading in the saved document, by its place.
    const saved = () => new Map([...headingPlaces(engine.parse(source, parse).children ?? [])].map(([address, place]) => [place, address]));
    const addresses = new Map();
    let shown = null;
    let blockCount;
    for (const group of groups.filter(({ length }) => length > 0)) {
        let blocks;
        try {
            if (group[0].includes('[^')) shown ??= saved();
            // A source that ends in a lone CR (see `splice`) gets a CRLF line end, which keeps that CR content.
            const ended = source.endsWith('\n') ? source : `${source}\r\n`;
            blocks = engine.parse(ended + group.map((key) => `\n[${key}][]\n`).join(''), parse).children ?? [];
        } catch {
            return false;
        }
        // A kept block left open at the end, such as an unclosed div, takes the probes in: no address can be read.
        blockCount ??= (engine.parse(source, parse).children ?? []).length;
        if (blocks.length !== blockCount + group.length) throw new Error('reference probes joined the last block');
        const probes = blocks.slice(-group.length);
        if (probes.some(({ type }) => type !== 'paragraph')) return false;
        // A probe can give a heading another address: the one found takes the address it has in the saved document.
        const found = group[0].includes('[^') ? headingPlaces(blocks.slice(0, -group.length)) : null;
        for (const { key, href } of linksOf(probes)) {
            const address = found === null ? href : shown.get(found.get(href));
            if (address !== undefined) addresses.set(key, address);
        }
    }
    const moved = named.filter(([link, { key }]) => addresses.get(key) !== undefined && destination(addresses.get(key), link) !== link.href);
    for (const [link, { key }] of moved) link.href = destination(addresses.get(key), link);
    return moved.length > 0;
}

/**
 * `engine.write(tree)`, with the references whose heading an edit took away. One whose key still names a heading
 * stays. Another becomes an inline link to the address it had. Repairs `tree` in place.
 * Only a parser tells the two apart.
 */
function writeSpellable(given, tree, settings, original) {
    const { write: options, parse, loaded, renamed } = settings;
    const engine = overriding(given, { renamed, parseSettings: parse });
    const write = () => {
        const source = writeLineFeeds(engine, tree, options);
        return readdress(given, source, settings, original) ? writeLineFeeds(engine, tree, options) : source;
    };
    let error;
    try {
        return write();
    } catch (refused) {
        error = refused;
    }
    const lost = new Map();
    for (const { code, path } of Array.isArray(error?.diagnostics) ? error.diagnostics : []) {
        if (code !== 'field-unspellable' || !String(path).endsWith('/href')) continue;
        const link = nodeAt(tree, String(path).slice(0, -'/href'.length));
        if (link?.type === 'link' && link.key !== undefined && typeof link.href === 'string') lost.set(link, link.href);
    }
    if (lost.size === 0 || typeof engine.parse !== 'function') throw error;
    for (const link of lost.keys()) delete link.href;
    let named;
    try {
        named = namedHeadings(engine, tree, [...lost.keys()], options, parse);
    } catch {
        for (const [link, href] of lost) link.href = href;
        throw error;
    }
    const before = new Set(linksOf(original?.children ?? []).map(({ key, href }) => `${key}\n${href}`));
    const inlined = new Map();
    for (const [link, href] of lost) {
        // The writer derives the address of a heading by rules of its own, so the reference goes without one.
        if (named.has(link.key) && (loaded.has(link) || before.has(`${link.key}\n${href}`))) continue;
        const { key, namespace, refForm } = link;
        inlined.set(link, { key, namespace, refForm, href });
        for (const field of ['key', 'namespace', 'refForm']) delete link[field];
        link.href = destination(href, link);
    }
    try {
        return write();
    } catch (refused) {
        // A block that only the loaded source can spell has to stay as it is there, with its reference.
        for (const child of inlined.size ? tree.children : []) {
            const links = linksOf([child]).filter((link) => inlined.has(link));
            if (links.length && !writable(engine, tree, child, options)) for (const link of links) Object.assign(link, inlined.get(link));
        }
        throw refused;
    }
}

const spaced = (alt) => alt.replace(LINE_FEEDS, ' ');

const LINES = new Set(['paragraph', 'heading', 'title', 'line']);

/** The images with a line feed in their alt text, by the paragraph, heading or title they are in, or by its parent elsewhere. */
function fedImages(node, found = new Map(), block = null) {
    if (node === null || typeof node !== 'object') return found;
    if (node.type === 'image' && node.alt?.includes('\n')) found.set(block, [...found.get(block) ?? [], node]);
    if (node.type !== undefined && (LINES.has(node.type) || !LINES.has(block?.type))) block = node;
    for (const [key, child] of Object.entries(node)) fedImages(child, found, key === 'title' && Array.isArray(child) ? { type: 'title', children: child } : block);
    return found;
}

/** Whether the writer can spell a block of its own with these `children`, where `others` gives the values of other text. */
function writableBlock(engine, tree, { type, level }, children, options, others = (value) => value) {
    const copy = (node) => {
        if (Array.isArray(node)) return node.map(copy);
        if (node === null || typeof node !== 'object') return node;
        if (node.type === 'image') return { type: 'image', src: node.src ?? 'a', alt: node.alt };
        return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, key === 'value' && typeof value === 'string' ? others(value) : copy(value)]));
    };
    const block = type === 'heading' ? { type, level, children: copy(children) } : withRole({ type: 'paragraph', children: copy(children) }, false);
    return writable(engine, tree, block, options);
}

/** Gives the `images` of a block alt texts that the writer can spell there, with as many of their line feeds as it can keep. */
function repairAlts(engine, tree, block, images, options) {
    // A line of verse holds no line feed.
    if (block.type === 'line') return images.forEach((image) => { image.alt = spaced(image.alt); });
    const space = (some) => some.forEach((image) => { image.alt = spaced(image.alt); });
    let others;
    const fits = () => writableBlock(engine, tree, block, block.children ?? images, options, others);
    if (fits()) return;
    // Other text changes only where these alt texts on one line do not help.
    const loaded = images.map(({ alt }) => alt);
    space(images);
    const found = [undefined, (value) => value.replace(LINE_FEEDS, '\n'), spaced].some((way) => { others = way; return fits(); });
    images.forEach((image, at) => { image.alt = loaded[at]; });
    if (others && fits()) return;
    const alone = (alt) => writable(engine, tree, between({ type: 'image', src: 'a', alt }), options);
    for (const image of images) image.alt = [image.alt, image.alt.replace(LINE_FEEDS, '\n')].find(alone) ?? spaced(image.alt);
    // Something else is at fault, or the block needs the rest of the document.
    if (!found || fits()) return;
    // One only fails with what is beside it.
    const alts = new Map(images.map((image) => [image, image.alt]));
    const restore = (some) => {
        some.forEach((image) => { image.alt = alts.get(image); });
        if (fits()) return [];
        space(some);
        const half = some.length >> 1;
        return half ? [...restore(some.slice(0, half)), ...restore(some.slice(half))] : some;
    };
    space(images);
    // One can depend on another that gets its line feeds back later.
    for (let left = images, before = Infinity; left.length && left.length < before;) {
        before = left.length;
        left = restore(left);
    }
}

/**
 * Gives the `[name][]` and `[name]` references whose text is no longer the name the form that has both. A name with
 * brackets has no spelling there, so such a reference becomes inline. Returns whether one changed.
 */
function nameReferences(engine, tree, diagnostics, options) {
    const scoped = (tree.children ?? []).filter(({ type }) => SCOPED_DEFINITIONS.has(type));
    const refused = (node) => {
        const child = between(node);
        // Its own definition is enough for most, and a document can have many.
        const near = scoped.filter(({ type, key }) => type === 'abbreviation_def' || key === node.key);
        return !writable(engine, { ...tree, children: near }, child, options) && !writable(engine, tree, child, options);
    };
    const named = ({ key, children }) => children?.length === 1 && children[0].type === 'text' && children[0].value === key && /^[\p{L}\p{N} ]+$/u.test(key);
    // The writer can name the text beside a reference, so each one in the block is tried alone.
    const blocks = new Set(diagnostics.map(({ path }) => nodeAt(tree, /^\/children\/\d+/.exec(String(path ?? ''))?.[0] ?? '')));
    const renamed = [...blocks].flatMap((block) => ['link', 'image'].flatMap((type) => nodesOf(type, [block])))
        .filter((node) => ['collapsed', 'shortcut'].includes(node.refForm) && !named(node) && refused(node));
    // A reference to nothing shows as its text; with a name the full form cannot hold, the text becomes its name.
    const collapse = (node) => {
        // Inside a line, with a short definition of each note it names.
        const notes = [...new Set(nodesOf('footnote_ref', node.children).map(({ key }) => key))]
            .map((key) => ({ type: 'footnote', key, namespace: 'footnote', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'x' }] }] }));
        const inline = { type: 'paragraph', children: [{ type: 'text', value: 'x' }, { type: 'link', href: 'u', children: node.children }] };
        let key;
        try {
            const label = /^x\[([^]*)\]\(u\)$/.exec(engine.write({ ...tree, children: [inline, ...notes] }, options).split('\n\n')[0].replace(/\n$/, ''))?.[1];
            key = label === undefined ? undefined : linksOf(engine.parse(`[${label}][]\n`, engine.parseSettings).children ?? [])[0]?.key;
        } catch {
            return false;
        }
        if (typeof key !== 'string') return false;
        const old = { key: node.key, refForm: node.refForm };
        Object.assign(node, { key, refForm: 'collapsed' });
        if (refused(node)) {
            Object.assign(node, old);
            return false;
        }
        collapsed.push([node, old]);
        return true;
    };
    // Its new name would find a target: it is written as the text it shows.
    const flatten = (node, old) => {
        Object.assign(node, old);
        const parent = (function find(value) {
            if (value === null || typeof value !== 'object') return undefined;
            if (Array.isArray(value) && value.includes(node)) return value;
            for (const item of Array.isArray(value) ? value : Object.values(value)) {
                const found = find(item);
                if (found) return found;
            }
            return undefined;
        })(tree.children);
        if (!parent) return false;
        const at = parent.indexOf(node);
        // Attributes behind a reference to nothing show as text too.
        let attributes = '';
        if (node.attrs !== undefined || node.lang !== undefined) {
            const { attrs, lang } = node;
            try {
                const written = engine.write({ ...tree, children: [{ type: 'paragraph', children: [{ type: 'link', href: 'u', ...(attrs !== undefined ? { attrs } : {}), ...(lang !== undefined ? { lang } : {}), children: [{ type: 'text', value: 'x' }] }] }] }, options);
                attributes = /^\[x\]\(u\)(\{[^]*\})\n?$/.exec(written)?.[1];
            } catch {
                attributes = undefined;
            }
            if (attributes === undefined) return false;
        }
        parent.splice(at, 1, { type: 'text', value: '[' }, ...node.children, { type: 'text', value: `][]${attributes}` });
        return true;
    };
    // Whether a new name finds a target in the saved document, read as the host reads it, once every name is in place.
    const resolving = () => {
        try {
            const keys = new Set(linksOf([engine.parse(engine.write(tree, options), engine.parseSettings)]).filter(({ href }) => href !== undefined).map(({ key }) => key));
            return ({ key }) => keys.has(key);
        } catch {
            // Something else keeps the document from being written: the headings, includes and definitions alone.
            return (node) => {
                const shown = withoutUnusedNotes(tree.children ?? []);
                const targets = [
                    ...nodesOf('heading', shown).map(({ type, level, attrs, children }) => ({ type, level, ...(attrs ? { attrs } : {}), children })),
                    ...nodesOf('include', shown).map(({ caption, ...include }) => include),
                    // Every note, as an included file can refer to one: a note that cannot be written leaves the text unlinked.
                    ...(tree.children ?? []).filter(({ type }) => SCOPED_DEFINITIONS.has(type) || type === 'footnote'),
                ];
                try {
                    const read = engine.parse(engine.write({ ...tree, children: [{ type: 'paragraph', children: [node] }, ...targets] }, options), engine.parseSettings);
                    return linksOf([read]).some((link) => link.key === node.key && link.href !== undefined);
                } catch {
                    return true;
                }
            };
        }
    };
    const collapsed = [];
    let changed = false;
    for (const node of renamed) {
        const { key, namespace, refForm } = node;
        node.refForm = 'full';
        if (!refused(node)) {
            changed = true;
            continue;
        }
        const address = node.type === 'link' ? 'href' : 'src';
        if (typeof node[address] === 'string') {
            const href = node[address];
            for (const field of ['key', 'namespace', 'refForm']) delete node[field];
            node[address] = destination(href, node);
            if (!refused(node)) {
                changed = true;
                if (node.type === 'link') engine.renamed?.set(node, { key, href });
                continue;
            }
            node[address] = href;
        } else if (node.type === 'link' && collapse(node)) {
            changed = true;
            continue;
        }
        // Something else is at fault.
        Object.assign(node, { key, namespace, refForm });
    }
    // A flattened name in a heading can give another name a target, so it is checked again until none changes.
    // Only a name flattened in a heading, or with an id, changes the targets the others are checked against.
    const inHeadings = new Set(['link', 'image'].flatMap((type) => nodesOf(type, nodesOf('heading', tree.children ?? []))));
    for (let pending = collapsed, resolves = pending.length > 0 && resolving(), known = new Map(); pending.length > 0;) {
        const entry = pending.find(([node]) => known.get(node) ?? known.set(node, resolves(node)).get(node));
        if (!entry) break;
        if (!flatten(...entry)) Object.assign(...entry);
        pending = pending.filter((other) => other !== entry);
        // A flattened id can free one that a heading's generated id gives way to.
        if (pending.length > 0 && (inHeadings.has(entry[0]) || entry[0].attrs?.id !== undefined)) [resolves, known] = [resolving(), new Map()];
    }
    return changed;
}

/**
 * `engine.write(tree)`, with the line feeds of an alt text that it refuses read again: without the whitespace around
 * them where that is enough, else as a space, as in a cell, above a caption, or where a line of it would start something
 * else, such as a table. Only images change, since the writer can name the whole document for one of them. Repairs
 * `tree` in place.
 */
function writeAlts(engine, tree, options) {
    for (;;) {
        try {
            return engine.write(tree, options);
        } catch (error) {
            if (!Array.isArray(error?.diagnostics)) throw error;
            const fed = fedImages(tree);
            const alts = new Map([...fed.values()].flat().map((image) => [image, image.alt]));
            for (const { path } of error.diagnostics) {
                const [, pointer, field] = /^(.*?)(\/alt|\/role|\/title)?$/.exec(String(path ?? ''));
                const node = nodeAt(tree, pointer);
                // A paragraph has its role from the image in it.
                const named = { '/alt': [node], '/role': node?.children, '/title': nodesOf('image', [node?.title ?? null]) }[field] ?? [];
                for (const image of named) if (alts.has(image)) {
                    const stripped = image.alt.replace(LINE_FEEDS, '\n');
                    image.alt = stripped === image.alt ? spaced(image.alt) : stripped;
                }
            }
            const captions = new Set(nodesOf('caption', tree.children).flatMap(({ children }) => children));
            for (const [block, images] of fed) {
                repairAlts(engine, tree, block, images, options);
                if (block.type !== 'paragraph' || captions.has(block)) continue;
                // On one line again, an image can be a block (C2-B-197).
                const { role, children } = withRole(block, false, false, block.caption !== undefined);
                if (role === undefined) delete block.role;
                else Object.assign(block, { role, children });
            }
            // Ends, since an alt text loses line feeds or whitespace each time.
            // A reference can be refused for an alt text beside it, so it comes after those.
            if ([...alts].every(([image, alt]) => image.alt === alt) && !nameReferences(engine, tree, error.diagnostics, options)) throw error;
        }
    }
}

/**
 * `engine.write(tree)`, with the line feeds it refuses read again. The HTML input stream turns a lone
 * CR, which is content (C2-B-010), into a line feed (C2-H-195 row 1). Code first loses the spaces and
 * tabs around it, as a code span reads its line ends; where that has no spelling either (C2-W-016),
 * and in a cell's text that no data table can spell, it reads as a space, as the importer reads a
 * cell. Repairs `tree` in place.
 */
function writeLineFeeds(engine, tree, options) {
    for (const round of [0, 1]) {
        let refused;
        try {
            return writeAlts(engine, tree, options);
        } catch (error) {
            if (!Array.isArray(error?.diagnostics)) throw error;
            refused = new Set();
            for (const entry of error.diagnostics) {
                const nearby = new Set();
                const pointer = String(entry.path ?? '').replace(/\/value$/, '');
                lineFedLeaves(nodeAt(tree, pointer), nearby);
                const valueLoss = entry.code === 'field-unspellable' && String(entry.path).endsWith('/value') &&
                    ['text', 'code'].includes(nodeAt(tree, pointer)?.type);
                const lineLoss = entry.code === 'structure-unspellable' &&
                    ['line', 'line_block', 'text', 'code'].includes(nodeAt(tree, pointer)?.type);
                if (nearby.size === 0 && (lineLoss || valueLoss)) lineFedInLineBlock(tree, pointer, nearby);
                for (const node of nearby) refused.add(node);
            }
            if (refused.size === 0) throw error;
        }
        for (const node of refused) node.value = node.value.replace(LINE_FEEDS, round === 0 && node.type === 'code' ? '\n' : ' ');
    }
    return writeAlts(engine, tree, options);
}

/**
 * Carve 0.2 source of ProseMirror JSON (`editor.getJSON()`), written by the engine the host
 * passes (carve-js `write`). With `source`, the source the document was loaded from, an
 * unedited document returns `source` unchanged and the blocks an edit left alone keep their
 * text where the result reads back as the same tree. A CSV or TSV
 * table that `carveToProseMirror` loaded is written in its format where it can be.
 *
 * @param {object} doc
 * @param {{ engine: { parse: Function, write: Function, treesEqual?: Function, parseWithLayout?: Function }, source?: string, parse?: object, write?: object, mapping?: object }} options
 */
// Only a blank line between two items makes a list loose: one that lost all others but one is tight.
function tightenLists(node) {
    if (node === null || typeof node !== 'object') return;
    if (node.type === 'list' && node.spacing === 'loose' && node.children?.length === 1) node.spacing = 'tight';
    Object.values(node).forEach(tightenLists);
}

export function serializeToCarve(doc, options = {}) {
    const explicit = new Set();
    const formats = new Map();
    const given = requireEngine(options.engine, ['write']);
    // The reference links whose address is the one they were loaded with.
    const loaded = new WeakSet();
    const { tree, origins } = proseMirrorToTreeWithOrigins(doc, { mapping: options.mapping, explicit, formats, loaded });
    const settings = { ...options, loaded, renamed: new Map() };
    tightenLists(tree);
    const engine = formats.size > 0 ? keepingFormats(given, formats) : given;
    if (explicit.size) {
        const writer = overriding(engine, { write(document, settings) {
            const write = () => engine.write(document, settings);
            return restoreHeaders(write(), document, explicit, write);
        } });
        return serializeTree(tree, origins, writer, settings);
    }
    return serializeTree(tree, origins, engine, settings);
}

/** Returns a function that swaps the insides of `nodes` with how they are now, in place, and tells whether they differ. */
function remembered(nodes) {
    const copy = (node) => (Array.isArray(node) ? [...node] : { ...node });
    const states = new Map();
    const visit = (node) => {
        if (node === null || typeof node !== 'object') return;
        states.set(node, copy(node));
        Object.values(node).forEach(visit);
    };
    nodes.forEach(visit);
    return () => {
        let differ = false;
        for (const [node, state] of states) {
            const keys = Object.keys(state);
            if (keys.length === Object.keys(node).length && keys.every((key) => node[key] === state[key])) continue;
            differ = true;
            states.set(node, copy(node));
            for (const key of Object.keys(node)) if (!(key in state)) delete node[key];
            Object.assign(node, state);
            if (Array.isArray(node)) node.length = state.length;
        }
        return differ;
    };
}

function serializeTree(tree, origins, engine, options) {
    if (typeof options.source !== 'string') return writeSpellable(engine, tree, options);
    requireEngine(engine, ['parse']);
    const same = typeof engine.treesEqual === 'function' ? engine.treesEqual : sameTree;
    // The engine compares a reference by its key, so a new address from a host's own mark is compared here.
    const equal = (node, other) => {
        if (!same(node, other)) return false;
        const old = linksOf([other]);
        return linksOf([node]).every((link, at) => link.key === undefined || link.href === undefined || options.loaded.has(link) || link.href === old[at]?.href);
    };
    const host = overriding(engine, { treesEqual: equal });
    const withLayout = typeof engine.parseWithLayout === 'function' ? engine.parseWithLayout(options.source, options.parse) : null;
    const original = withLayout?.tree ?? withLayout?.document ?? engine.parse(options.source, options.parse);
    if (equal(tree, original)) return options.source;
    const openers = new Map();
    for (const { path, openerRaw } of withLayout?.layout?.nodes ?? []) {
        const at = /^\/children\/(\d+)$/.exec(path)?.[1];
        if (at !== undefined && openerRaw) openers.set(Number(at), openerRaw);
    }
    // A block that no edit touched has its text in the source, so it needs none of the repairs.
    const unedited = tree.children.filter((node, at) => {
        const old = Number.isInteger(origins[at]) ? original.children?.[origins[at]] : undefined;
        return old !== undefined && equal(node, old);
    }).map((node) => [remembered([node]), () => linksOf([node]).filter(({ key }) => key !== undefined).length])
        .map(([swap, references]) => ({ swap, references, loaded: references() }));
    // A link that became inline lost its heading, so its block needs the repair.
    const swapUnedited = () => unedited.filter(({ references, loaded }) => references() === loaded).filter(({ swap }) => swap()).length > 0;
    const spliced = () => splice(tree, origins, original, openers, options.source, host, options.write);
    const unrepaired = () => {
        if (!swapUnedited()) return null;
        try {
            const kept = spliced();
            const read = kept === null ? null : engine.parse(kept, options.parse);
            // A reference whose heading is gone needs its repair.
            const links = linksOf([read]);
            if (read !== null && equal(tree, read) && linksOf([tree]).every(({ href }, at) => href === links[at].href)) return kept;
        } catch (error) {
            if (!Array.isArray(error?.diagnostics)) throw error;
        }
        swapUnedited();
        return null;
    };
    let full;
    try {
        full = writeSpellable(engine, tree, options, original);
    } catch (error) {
        if (!Array.isArray(error?.diagnostics)) throw error;
        try {
            let kept = unrepaired() ?? spliced();
            if (kept !== null && readdress(engine, kept, options, original)) kept = spliced();
            if (kept !== null && equal(tree, engine.parse(kept, options.parse))) return kept;
        } catch {
            throw error;
        }
        throw error;
    }
    const untouched = unrepaired();
    if (untouched !== null) return untouched;
    const kept = spliced();
    if (kept === null || kept === full) return full;
    return equal(engine.parse(kept, options.parse), engine.parse(full, options.parse)) ? kept : full;
}
