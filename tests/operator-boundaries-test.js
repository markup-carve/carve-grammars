// C2-I-115 and C2-I-117: a refused shaft and a span delimiter each have an edge.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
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

function check(source, expected = modelSmart(source)) {
    assert.deepEqual(modelSmart(source), expected, source);
    assert.deepEqual(prismSmart(source), expected, `Prism ${source}`);
    assert.deepEqual(hljsSmart(source), expected, `highlight.js ${source}`);
    assert.deepEqual(textmateSmart(textmate, source), expected, `TextMate ${source}`);
    assert.deepEqual(textmateSmart(compact, source), expected, `compact TextMate ${source}`);
}

for (const [source, expected] of [
    ['{=a ->==}', ['>=']],
    ['a ---->-<= b', ['<=']],
    ['{_a <--}_}', ['<--']],
    ['{=a {===>=}', ['==>']],
    ['{-a -->->-}', ['-->']],
    ['{-a <->=-}', ['>=']],
    ['{-a <---->=-}', []],
    ['{=a <---->==}', []],
    [String.raw`{=a \>==}`, []],
]) check(source, expected);

for (const sign of ['!=', '<=', '>=']) {
    for (const prefix of ['-', '<-', '>-', '!-', '=-', '---->-', '====>-', '<---->-', '<====>-', '-->', '<-->']) {
        check(`{=a ${prefix}${sign}=}`);
        check(`{-a ${prefix}${sign}-}`);
        check(`a ${prefix}${sign} b`);
    }
}
for (const mark of ['_', '/', '*', '~', '=', '+', '^', ',']) {
    for (const arrow of ['<--', '<---', '<==', '<===']) check(`{${mark}a ${arrow}}${mark}}`);
}
for (const arrow of ['-->', '--->', '<-->', '<--->', '==>', '===>', '<==>', '<===>']) {
    for (const tail of ['>', '<', '!', '=']) check(`{-a ${arrow}-${tail}-}`);
}
for (const prefix of ['> ', '- ', '> - ', '> line\n', '- line\n', '::: box\n']) {
    check(`${prefix}{=a ->==}${prefix.startsWith(':::') ? '\n:::' : ''}`);
}
for (const source of ['{=a ==>-<==}', '{=a <=-<==}', '{-a <---->==>-}', '{=a ---->->=} tail',
    String.raw`{=a \---->==}`, String.raw`{-a \!!=-}`, '{=a !=!=--=}', '{=a --!!=-=}', '{=a {---->==}']) {
    check(source);
}
for (const source of ['{=foo `{=bar` baz=}', '{=a {# {= #} x=}']) {
    assert.equal(Prism.tokenize(source, Prism.languages.carve)[0].type, 'highlight', source);
}

// The text rule must consume the prefix once, even with many refused shafts.
check(`a ${'<---->'.repeat(256)}-<= b`, ['<=']);
check(`a ${'<---->-!=-'.repeat(256)} b`);
console.log('Operator boundaries in prose and braced spans passed');
