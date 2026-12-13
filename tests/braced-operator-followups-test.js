// C2-I-115: adjacent exact tokens in braced spans retain separate scopes.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { parse, render } from '@markup-carve/carve';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const textmate = await textmateLineTokenizer(resolve('textmate/carve.tmLanguage.json'));
const compact = await textmateLineTokenizer(resolve('textmate/carve.compact.tmLanguage.json'));

function prismSmart(source) {
    const found = [];
    function walk(node) {
        if (typeof node === 'string') return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node.type === 'typography') found.push(node.content);
        else walk(node.content);
    }
    walk(Prism.tokenize(source, Prism.languages.carve));
    return found;
}
function modelSmart(source) {
    const found = [];
    function walk(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'smart_punctuation') found.push(node.source);
        for (const child of node.children ?? []) walk(child);
    }
    walk(parse(source));
    return found;
}
function hljsSmart(source) {
    return [...hljs.highlight(source, { language: 'carve' }).value.matchAll(/<span class="hljs-literal">([^<]*)<\/span>/g)]
        .map((match) => match[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>'));
}
function textmateSmart(tokenize, source) {
    return tokenize(source)
        .filter(({ scope }) => scope.split(' ').includes('constant.other.smart_typography.carve'))
        .map(({ text }) => text);
}

for (const [source, html, smart] of [
    ['{-a --><=-}', '<p><del>a →≤</del></p>', ['-->', '<=']],
    ['{-a -->>=-}', '<p><del>a →≥</del></p>', ['-->', '>=']],
    ['{*a -->>=} b*}', '<p><strong>a →≥} b</strong></p>', ['-->', '>=']],
    ['{*a -->!=} b*}', '<p><strong>a →≠} b</strong></p>', ['-->', '!=']],
    ['{-a -->---}', '<p><del>a →–</del></p>', ['-->', '--']],
    ['{-a <-->---}', '<p><del>a ↔–</del></p>', ['<-->', '--']],
    ['{-a <--->---}', '<p><del>a ⟷–</del></p>', ['<--->', '--']],
    ['{=a ----<=}', '<p><mark>a ––&lt;</mark></p>', ['--', '--']],
]) {
    assert.equal(render(source).trim(), html, source);
    assert.deepEqual(modelSmart(source), smart, `carve-js ${source}`);
    assert.deepEqual(prismSmart(source), smart, `Prism ${source}`);
    assert.deepEqual(hljsSmart(source), smart, `highlight.js ${source}`);
    assert.deepEqual(textmateSmart(textmate, source), smart, `TextMate ${source}`);
    assert.deepEqual(textmateSmart(compact, source), smart, `compact TextMate ${source}`);
}
// An escaped arrow, a refused long shaft, and a longer exact arrow must not
// give their suffix to the comparison rule.
for (const [source, smart] of [
    [String.raw`{-a \-->!=-}`, []],
    [String.raw`{-a \\-->!=-}`, ['-->', '!=']],
    ['{-a ====>!=-}', []],
    ['{-a ---->!=-}', []],
    ['{-a <====>!=-}', []],
    ['{-a <---->!=-}', []],
    ['{=a <----<=}', []],
    ['{=a <-----<=}', []],
    ['{=a <<----<=}', []],
    ['{=a <----!=}', []],
    ['{*a <-->=} b*}', ['<-->']],
]) {
    assert.deepEqual(modelSmart(source), smart, `carve-js ${source}`);
    assert.deepEqual(prismSmart(source), smart, `Prism ${source}`);
    assert.deepEqual(hljsSmart(source), smart, `highlight.js ${source}`);
    assert.deepEqual(textmateSmart(textmate, source), smart, `TextMate ${source}`);
    assert.deepEqual(textmateSmart(compact, source), smart, `compact TextMate ${source}`);
}
// Prism already scoped this arrow on main; the follow-up comparison must not
// make its deletion typography rule cross the escaped prefix greedily.
const escapedPrefix = String.raw`{-a \--->-}`;
assert.deepEqual(modelSmart(escapedPrefix), ['-->']);
assert.deepEqual(prismSmart(escapedPrefix), ['-->']);
for (let length = 2; length <= 12; length++) {
    for (const sign of ['<', '!', '>']) {
        const source = `{=a ${'-'.repeat(length)}${sign}=}`;
        const smart = modelSmart(source);
        assert.deepEqual(prismSmart(source), smart, `Prism dash run ${source}`);
        assert.deepEqual(hljsSmart(source), smart, `highlight.js dash run ${source}`);
        assert.deepEqual(textmateSmart(textmate, source), smart, `TextMate dash run ${source}`);
        assert.deepEqual(textmateSmart(compact, source), smart, `compact TextMate dash run ${source}`);
    }
}
console.log('Braced operator follow-ups: eight exact fixtures, eleven boundary cases, one Prism regression, and 33 dash runs passed');
