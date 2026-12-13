import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { parse } from '@markup-carve/carve';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const textmate = await textmateLineTokenizer(resolve('textmate/carve.tmLanguage.json'));
const compact = await textmateLineTokenizer(resolve('textmate/carve.compact.tmLanguage.json'));
const grammars = {
    prism(source) {
        const found = [];
        function walk(node) {
            if (typeof node === 'string') return;
            if (Array.isArray(node)) return node.forEach(walk);
            if (node.type === 'typography') found.push(node.content);
            else walk(node.content);
        }
        walk(Prism.tokenize(source, Prism.languages.carve));
        return found.join('');
    },
    highlightjs(source) {
        return [...hljs.highlight(source, { language: 'carve' }).value.matchAll(/<span class="hljs-literal">([^<]*)<\/span>/g)]
            .map((match) => match[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')).join('');
    },
    textmate(source) { return textmate(source).filter(({ scope }) => scope.split(' ').includes('constant.other.smart_typography.carve')).map(({ text }) => text).join(''); },
    compact(source) { return compact(source).filter(({ scope }) => scope.split(' ').includes('constant.other.smart_typography.carve')).map(({ text }) => text).join(''); },
};
function parserSmart(source) {
    const found = [];
    function walk(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'smart_punctuation') found.push(node.source);
        for (const child of node.children ?? []) walk(child);
    }
    walk(parse(source));
    return found.join('');
}
const hosts = [
    (run) => `a ${run} b`,
    (run) => `{+a ${run}+}`,
    (run) => `{-a ${run}-}`,
    (run) => `/a ${run}/`,
    (run) => `*a ${run}*`,
    (run) => `[a ${run}](target)`,
];
const arrows = ['-->', '<--', '<-->', '==>', '<==', '<==>', '--->', '<---', '<--->', '===>', '<===', '<===>'];
const runs = new Set([
    ...arrows, ...['---->', '----->', '====>', '<----', '<-----', '<====', '<====='],
    ...['--', '---', '----', '-----', '------', '==', '===', '===='],
    ...['!=', '<=', '>=', '=='],
]);
for (const arrow of arrows) for (const tail of ['--', '---', '----', '-----', '!=', '<=', '>=', '==', '=>', '<']) runs.add(arrow + tail);
for (const shaft of ['---->', '----->', '====>', '<----', '<====']) for (const tail of ['--', '---', '----', '!=', '<=', '>=', '==']) runs.add(shaft + tail);
const sources = new Set([
    'a ---->---', '{+a ---->---+}', String.raw`a \===>`, String.raw`{-a \===>-}`, String.raw`\<-->!=`,
]);
for (const run of runs) for (const host of hosts) sources.add(host(run));
for (const run of runs) for (const escaped of ['-', '=', '<']) for (const host of hosts) sources.add(host(`\\${escaped}${run}`));
const mismatches = Object.fromEntries(Object.keys(grammars).map((name) => [name, []]));
for (const source of sources) {
    const expected = parserSmart(source);
    for (const [name, smart] of Object.entries(grammars)) {
        const actual = smart(source);
        if (actual !== expected) mismatches[name].push({ source, expected, actual });
    }
}
const counts = Object.fromEntries(Object.entries(mismatches).map(([name, cases]) => [name, cases.length]));
if (process.env.SMART_BASELINE) writeFileSync(process.env.SMART_BASELINE, JSON.stringify(mismatches));
console.log(`Smart typography comparison: ${sources.size} sources; ${JSON.stringify(counts)}`);
if (!process.env.SMART_BASELINE) {
    const limits = { prism: 0, highlightjs: 0, textmate: 0, compact: 0 };
    for (const [name, limit] of Object.entries(limits)) assert.ok(counts[name] <= limit, `${name}: ${counts[name]} mismatches exceeds ${limit}`);
    for (const [source, expected] of [
        ['a ---->---', '---'],
        ['{+a ---->---+}', '---'],
        [String.raw`a \===>`, '==>'],
        [String.raw`{-a \===>-}`, '==>'],
        [String.raw`\<-->!=`, '-->!='],
    ]) {
        assert.equal(parserSmart(source), expected, `parser: ${source}`);
        for (const [name, smart] of Object.entries(grammars)) assert.equal(smart(source), expected, `${name}: ${source}`);
    }
}
