/** The reference structure of a source (carve-js) and its TextMate scopes, both as one class per character. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const WORK = resolve(process.env.SWEEP_WORK ?? '.');
const require = createRequire(join(WORK, 'package.json'));
const vsctm = require('vscode-textmate');
const oniguruma = require('vscode-oniguruma');
const carve = await import(pathToFileURL(join(WORK, 'node_modules/@markup-carve/carve/dist/index.js')).href);

const FILE = process.env.SWEEP_GRAMMAR ?? 'carve.tmLanguage.json';
const REPO = resolve(import.meta.dirname, '../..');
export const GRAMMARS = {
    '0.2.9': join(WORK, 'node_modules/grammars-0.2.9/textmate', FILE),
    '0.2.10': join(WORK, 'node_modules/grammars-0.2.10/textmate', FILE),
    main: join(REPO, 'textmate', FILE),
};

const wasm = readFileSync(join(WORK, 'node_modules/vscode-oniguruma/release/onig.wasm'));
await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));

async function load(path) {
    const grammar = vsctm.parseRawGrammar(readFileSync(path, 'utf8'), path);
    const registry = new vsctm.Registry({
        onigLib: Promise.resolve({
            createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
            createOnigString: (line) => new oniguruma.OnigString(line),
        }),
        loadGrammar: async (scope) => (scope === grammar.scopeName ? grammar : null),
    });
    return registry.loadGrammar(grammar.scopeName);
}
const loaded = {};
/** Grammars with the same bytes share one result. */
const twin = {};
const texts = {};
for (const [name, path] of Object.entries(GRAMMARS)) {
    texts[name] = readFileSync(path, 'utf8');
    twin[name] = Object.keys(texts).find((other) => texts[other] === texts[name]);
    if (twin[name] === name) loaded[name] = await load(path);
}

/** The source lines with the offset of their first character. */
export function linesOf(source) {
    const out = [];
    let start = 0;
    for (const match of source.matchAll(/\r\n|\r|\n|$/g)) {
        out.push({ start, text: source.slice(start, match.index) });
        start = match.index + match[0].length;
        if (!match[0]) break;
    }
    return out;
}

/** One scope string per character of `source`; line ends keep an empty string. */
export function scopes(name, source) {
    const out = Array(source.length).fill('');
    let state = vsctm.INITIAL;
    for (const { start, text } of linesOf(source)) {
        const result = loaded[name].tokenizeLine(text, state);
        state = result.ruleStack;
        for (const token of result.tokens) {
            const joined = token.scopes.slice(1).join(' ');
            for (let i = token.startIndex; i < Math.min(token.endIndex, text.length); i++) out[start + i] = joined;
        }
    }
    return out;
}

const cache = new Map();
/** The structural class of a scope string. What an embedded grammar colors inside code stays code. */
export function classOf(scope) {
    let found = cache.get(scope);
    if (found === undefined) {
        const quoted = scope.split('markup.raw.code.carve')[0].includes('markup.quote.carve') ? '+quoted' : '';
        const has = (part) => scope.includes(part);
        const kind = has('markup.raw.code.carve') ? 'code'
            : has('punctuation.definition.fenced') ? 'fence'
            : has('markup.fenced_code') ? 'info'
            : has('meta.frontmatter') || has('.frontmatter.') ? 'frontmatter'
            : has('comment.block') || has('comment.line') ? 'comment'
            : has('constant.language.checkbox') || has('definition.checkbox') ? 'task'
            : has('punctuation.definition.list.definition') ? 'definition-mark'
            : has('punctuation.definition.list') ? 'list-mark'
            : has('punctuation.definition.quote') ? 'quote-mark'
            : has('punctuation.definition.heading') ? 'heading-mark'
            : has('markup.heading.carve') ? 'heading'
            : has('thematic-break') ? 'rule'
            : has('definition.admonition') || has('definition.figure-group') ? 'div-mark'
            : has('footnote') && !has('string.other.footnote.inline') ? 'note-mark'
            : 'text';
        cache.set(scope, found = { kind, quoted });
    }
    return found;
}

const INLINE = new Set(['text', 'smart_punctuation', 'code', 'mention', 'tag', 'symbol', 'math', 'autolink']);
const FENCED = new Set(['admonition', 'div', 'directive', 'line_block', 'block_quote']);

/**
 * One expected class per character, or null where the tree says nothing about it (attributes, tables, definitions).
 * Null characters are never judged.
 */
export function truth(source) {
    const { tree, layout } = carve.parseWithLayout(source);
    const at = [];
    for (let i = 0, bytes = 0; i <= source.length; i++) {
        at[bytes] = i;
        const code = source.charCodeAt(i);
        if (code >= 0xd800 && code < 0xdc00) { bytes += 4; i++; } else bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
    }
    const lines = linesOf(source);
    const lineAt = (offset) => {
        let low = 0;
        let high = lines.length - 1;
        while (low < high) {
            const middle = (low + high + 1) >> 1;
            if (lines[middle].start <= offset) low = middle; else high = middle - 1;
        }
        return low;
    };
    const kinds = Array(source.length).fill(null);
    const quoted = Array(source.length).fill(false);
    const free = Array(source.length).fill(false);
    const put = (from, to, kind) => {
        for (let i = from; i < to; i++) if (!/\s/.test(source[i])) kinds[i] = kind;
    };
    const facts = new Map(layout.nodes.map((node) => [node.path, node]));
    const marks = [];
    const quotes = [];
    const visit = (node, path, heading, chain) => {
        const from = node.pos && at[node.pos.startOffset];
        const to = node.pos && at[node.pos.endOffset];
        const fact = facts.get(path) ?? {};
        if (node.type === 'block_quote') {
            for (let i = from; i < to; i++) quoted[i] = true;
            // The marks of a fenced quote are colons, and whether its body counts as quoted is not in the scopes.
            if (fact.fenced) for (let i = from; i < to; i++) free[i] = true;
            else {
                chain = [...chain, { from, first: lineAt(from), last: lineAt(to) }];
                quotes.push(chain);
            }
        }
        if (INLINE.has(node.type) && node.pos) put(from, to, heading ? 'heading' : 'text');
        if (node.type === 'comment') put(from, to, 'comment');
        if (node.type === 'thematic_break') put(from, to, 'rule');
        if (node.type === 'code_block' || node.type === 'raw_block') {
            const first = lineAt(from);
            const last = lineAt(to);
            const open = from + (source.slice(from).match(/^[`~]+/)?.[0].length ?? 0);
            put(from, open, 'fence');
            put(open, lines[first].start + lines[first].text.length, 'info');
            const values = node.value.split(/\r\n|\r|\n/);
            values.forEach((value, index) => {
                const line = lines[first + 1 + index];
                const text = value.trim();
                if (!text || !line || first + 1 + index > last) return;
                const start = line.text.lastIndexOf(text);
                if (start >= 0) put(line.start + start, line.start + start + text.length, 'code');
            });
            if (fact.closerRaw) marks.push([to - fact.closerRaw.length, to, 'fence']);
        }
        if (FENCED.has(node.type) && fact.openerRaw) {
            marks.push([from, from + fact.openerRaw.length, 'div-mark']);
            if (fact.closerRaw) marks.push([to - fact.closerRaw.length, to, 'div-mark']);
        }
        if (node.type === 'list_item' && fact.markerRaw) {
            const end = from + fact.markerRaw.length;
            marks.push([from, end, 'list-mark']);
            if (node.task) {
                const line = lines[lineAt(from)];
                const box = line.text.slice(end - line.start).match(/^(?:\{.*?\})?[ \t]+(\[.\])/);
                if (box) marks.push([end + box[0].length - 3, end + box[0].length, 'task']);
            }
        }
        if (node.type === 'heading' && fact.markerRaw) {
            const line = lines[lineAt(to)];
            const start = line.text.search(/#+(?:[ \t{]|$)/);
            if (start >= 0) marks.push([line.start + start, line.start + start + fact.markerRaw.length, 'heading-mark']);
        }
        if (node.type === 'footnote' && fact.markerRaw) marks.push([from, from + fact.markerRaw.length - 1, 'note-mark']);
        for (const key of ['title', 'caption', 'children']) {
            const value = node[key];
            const below = heading || node.type === 'heading';
            if (Array.isArray(value)) value.forEach((child, i) => child?.type && visit(child, `${path}/${key}/${i}`, below, chain));
            else if (value?.type) visit(value, `${path}/${key}`, below, chain);
        }
    };
    visit(tree, '', false, []);
    for (const chain of quotes) {
        const own = chain.at(-1);
        marks.push([own.from, own.from + 1, 'quote-mark']);
        for (let number = own.first + 1; number <= own.last; number++) {
            const { start, text } = lines[number];
            let position = 0;
            for (const quote of chain) {
                if (quote.first === number) { position = quote.from - start + 1; continue; }
                while (/[ \t]/.test(text[position] ?? '')) position++;
                if (text[position] !== '>') break;
                marks.push([start + position, start + position + 1, 'quote-mark']);
                quoted[start + position] = true;
                position++;
            }
        }
    }
    for (const [from, to, kind] of marks) put(from, to, kind);
    return { kinds, quoted, free };
}

/** Whether a character with the scope class `got` is right. `quoted` is judged apart from the kind. */
const same = (want, got) => want === got || (want === 'info' && got === 'fence') || (want === 'fence' && got === 'info');

/**
 * The judgements of one grammar on two axes, per character: null (not judged), '' (right) or what is wrong.
 * `block` is the kind of block mark or content. `quote` is whether the character lies in a quote; it is also judged
 * on characters inside a quote whose kind is unknown, such as the attributes behind a list marker.
 */
export function judge(expected, scope, source) {
    const block = [];
    const quote = [];
    for (let i = 0; i < source.length; i++) {
        const want = expected.kinds[i];
        const got = classOf(scope[i]);
        block.push(want === null ? null : same(want, got.kind) ? '' : got.kind);
        const known = !/\s/.test(source[i]) && !expected.free[i] && (want !== null || expected.quoted[i]);
        quote.push(!known ? null : expected.quoted[i] === Boolean(got.quoted) ? '' : got.quoted ? 'quoted' : 'unquoted');
    }
    return { block, quote };
}

/** The judgements of all grammars for one source, and the ranges of a line that 0.2.9 and main judge differently. */
export function compare(source) {
    const expected = truth(source);
    const scope = {};
    const verdict = {};
    for (const name of Object.keys(GRAMMARS)) {
        scope[name] = scope[twin[name]] ?? scopes(name, source);
        verdict[name] = verdict[twin[name]] ?? judge(expected, scope[name], source);
    }
    const ranges = [];
    const covered = new Set();
    const lines = linesOf(source);
    for (const axis of ['block', 'quote']) {
        const [old, mid, main] = ['0.2.9', '0.2.10', 'main'].map((name) => verdict[name][axis]);
        const want = (at) => (axis === 'block' ? expected.kinds[at] : expected.quoted[at] ? 'in quote' : 'not in quote');
        const key = (at) => `${want(at)}|${old[at]}|${mid[at]}|${main[at]}`;
        lines.forEach(({ start, text }, number) => {
            for (let i = 0; i < text.length; i++) {
                const at = start + i;
                if (old[at] === null || old[at] === main[at]) continue;
                let end = i + 1;
                while (end < text.length && key(start + end) === key(at)) end++;
                for (let k = i; k < end; k++) covered.add(start + k);
                ranges.push({ axis, line: number + 1, from: i + 1, to: end, text: text.slice(i, end), want: want(at), old: old[at], mid: mid[at], main: main[at] });
                i = end - 1;
            }
        });
    }
    let unjudged = 0;
    for (let i = 0; i < source.length; i++) if (scope['0.2.9'][i] !== scope.main[i] && !covered.has(i) && !/\s/.test(source[i])) unjudged++;
    const right = Object.fromEntries(Object.entries(verdict).map(([name, { block, quote }]) => [name, !block.some(Boolean) && !quote.some(Boolean)]));
    return { ranges, right, unjudged, scope, expected, verdict };
}
