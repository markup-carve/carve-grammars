import { proseMirrorToTreeWithOrigins, treeToProseMirror } from './tree.js';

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
    const tree = engine.parse(String(source ?? ''), { ...options.parse, positions: false });
    return treeToProseMirror(tree, { urlPolicy: options.urlPolicy, mapping: options.mapping });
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

/** The layout entries of the original blocks `from` to `from + count`, as paths into a document of those blocks. */
function runLayout(layout, from, count) {
    const nodes = [];
    for (const entry of layout.nodes ?? []) {
        const match = /^\/children\/(\d+)(\/.*)?$/.exec(entry.path ?? '');
        if (match === null) continue;
        const index = Number(match[1]) - from;
        if (index >= 0 && index < count) nodes.push({ ...entry, path: `/children/${index}${match[2] ?? ''}` });
    }
    return { nodes };
}

/**
 * Source for `tree` that keeps the original text of the top-level blocks an edit left alone:
 * runs of unchanged blocks keep their source, the other runs are written by the engine. A changed
 * run that stands where as many original blocks of the same types stood is written with their
 * layout, so the writer keeps their spelling (fences, markers) where it can.
 */
function splice(tree, origins, original, layout, source, engine, writeOptions) {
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
        let written = null;
        if (layout !== null && olds.length === run.length && olds.every((node, at) => node.type === run[at].type)) {
            try {
                written = writeInScope(engine, tree, document, { ...writeOptions, layout: runLayout(layout, from, run.length) });
            } catch {
                written = null;
            }
        }
        let out = (written ?? writeInScope(engine, tree, document, writeOptions)).replace(/\n+$/, '');
        // The writer spells every heading `=`; a single edited heading keeps the `#` its source used.
        if (run.length === 1 && olds.length === 1 && run[0].type === 'heading' && olds[0].type === 'heading') {
            const start = offsets.get(olds[0].pos?.startOffset);
            const level = run[0].level;
            if (start !== undefined && source.startsWith(`${'#'.repeat(level)} `, start) && out.startsWith(`${'='.repeat(level)} `)) {
                out = `${'#'.repeat(level)}${out.slice(level)}`;
            }
        }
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
    return `${joined}\n`;
}

const LINE_FEEDS = /[ \t]*\n[ \t\n]*/g;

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
 * Writes a run of changed blocks. An abbreviation in the run is spelled only where its definition is in the
 * written document, which may sit in a block outside the run: on a refusal the run is written again with
 * the document's definitions after it, and their own spelling is cut off the end.
 */
function writeInScope(engine, tree, document, options) {
    try {
        return engine.write(document, options);
    } catch (error) {
        const definitions = (tree.children ?? []).filter((node) => node.type === 'abbreviation_def' && !document.children.includes(node));
        if (definitions.length === 0) throw error;
        const { layout: _layout, ...plain } = options ?? {};
        const tail = engine.write({ ...tree, children: definitions }, plain).replace(/\n+$/, '');
        const both = engine.write({ ...document, children: [...document.children, ...definitions] }, plain).replace(/\n+$/, '');
        if (!both.endsWith(`\n\n${tail}`)) throw error;
        return `${both.slice(0, -(tail.length + 2))}\n`;
    }
}

/**
 * `engine.write(tree)`, with the line feeds it refuses read again. The HTML input stream turns a lone
 * CR, which is content (C2-B-010), into a line feed (C2-H-195 row 1). Code first loses the spaces and
 * tabs around it, as a code span reads its line ends; where that has no spelling either (C2-W-016),
 * and in a cell's text that no data table can spell, it reads as a space, as the importer reads a
 * cell. Repairs `tree` in place.
 */
function writeSpellable(engine, tree, options) {
    for (const round of [0, 1]) {
        let refused;
        try {
            return engine.write(tree, options);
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
    return engine.write(tree, options);
}

/**
 * Carve 0.2 source of ProseMirror JSON (`editor.getJSON()`), written by the engine the host
 * passes (carve-js `write`). With `source`, the source the document was loaded from, an
 * unedited document returns `source` unchanged and the blocks an edit left alone keep their
 * text where the result reads back as the same tree. With the engine's `parseWithLayout`, an
 * edited block is written with its original layout, so the writer keeps its spelling where it can.
 *
 * @param {object} doc
 * @param {{ engine: { parse: Function, write: Function, treesEqual?: Function, parseWithLayout?: Function }, source?: string, parse?: object, write?: object, mapping?: object }} options
 */
export function serializeToCarve(doc, options = {}) {
    const engine = requireEngine(options.engine, ['write']);
    const { tree, origins } = proseMirrorToTreeWithOrigins(doc, { mapping: options.mapping });
    if (typeof options.source !== 'string') return writeSpellable(engine, tree, options.write);
    requireEngine(engine, ['parse']);
    const equal = typeof engine.treesEqual === 'function' ? engine.treesEqual : sameTree;
    const host = { ...engine, treesEqual: equal };
    const withLayout = typeof engine.parseWithLayout === 'function' ? engine.parseWithLayout(options.source, options.parse) : null;
    const original = withLayout?.tree ?? withLayout?.document ?? engine.parse(options.source, options.parse);
    if (equal(tree, original)) return options.source;
    let full;
    try {
        full = writeSpellable(engine, tree, options.write);
    } catch (error) {
        if (!Array.isArray(error?.diagnostics)) throw error;
        try {
            const kept = splice(tree, origins, original, withLayout?.layout ?? null, options.source, host, options.write);
            if (kept !== null && equal(engine.parse(kept, options.parse), tree)) return kept;
        } catch {
            throw error;
        }
        throw error;
    }
    const spliced = splice(tree, origins, original, withLayout?.layout ?? null, options.source, host, options.write);
    if (spliced === null || spliced === full) return full;
    return equal(engine.parse(spliced, options.parse), engine.parse(full, options.parse)) ? spliced : full;
}
