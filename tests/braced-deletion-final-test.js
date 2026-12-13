// C2-I-115: escapes and deletion closers do not absorb adjacent smart tokens.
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
function hljsSmart(source) {
    return [...hljs.highlight(source, { language: 'carve' }).value.matchAll(/<span class="hljs-literal">([^<]*)<\/span>/g)]
        .map((match) => match[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>'));
}
function textmateSmart(tokenize, source) {
    return tokenize(source).filter(({ scope }) => scope.split(' ').includes('constant.other.smart_typography.carve'))
        .map(({ text }) => text);
}
for (const [source, html, smart] of [
    ['{-<-------}', '<p><del>&lt;------</del></p>', []],
    ['{-<------!-}', '<p><del>&lt;------!</del></p>', []],
    ['{-<------<-}', '<p><del>&lt;------&lt;</del></p>', []],
    [String.raw`{-a \--->-}`, '<p><del>a -→</del></p>', ['-->']],
    ['{-a -->----}', '<p><del>a →—</del></p>', ['-->', '---']],
    ['{-a <-->----}', '<p><del>a ↔—</del></p>', ['<-->', '---']],
    ['{-a ==>---}', '<p><del>a ⇒–</del></p>', ['==>', '--']],
    ['{-a -->-----}', '<p><del>a →––</del></p>', ['-->', '--', '--']],
    ['{-a -->------}', '<p><del>a →—–</del></p>', ['-->', '---', '--']],
]) {
    assert.equal(render(source).trim(), html, source);
    assert.deepEqual(modelSmart(source), smart, `model ${source}`);
    assert.deepEqual(prismSmart(source), smart, `Prism ${source}`);
    assert.deepEqual(hljsSmart(source), smart, `highlight.js ${source}`);
    assert.deepEqual(textmateSmart(textmate, source), smart, `TextMate ${source}`);
    assert.deepEqual(textmateSmart(compact, source), smart, `compact TextMate ${source}`);
}
// Refused long < shafts remain text next to the deletion closer. Vary the
// shaft length, operator or prose before it, and paragraph or quote host.
let refusedShaftCases = 0;
for (const prefix of ['', 'a ', '!', '>', '=', '-', '<', '!=', '<=', 'a !=', 'a <', 'x ', '  ']) {
    for (let length = 4; length <= 13; length++) {
        for (const host of ['', '> ']) {
            const source = `${host}{-${prefix}<${'-'.repeat(length)}-}`;
            assert.deepEqual(modelSmart(source), [], `model refused shaft ${source}`);
            assert.deepEqual(prismSmart(source), [], `Prism refused shaft ${source}`);
            assert.deepEqual(hljsSmart(source), [], `highlight.js refused shaft ${source}`);
            assert.deepEqual(textmateSmart(textmate, source), [], `TextMate refused shaft ${source}`);
            assert.deepEqual(textmateSmart(compact, source), [], `compact TextMate refused shaft ${source}`);
            refusedShaftCases++;
        }
    }
}
for (const [source, smart] of [
    ['{-a -->---------}', ['-->', '--', '--', '--', '--']],
    ['{-a -->----------}', ['-->', '---', '---', '---']],
    ['{-a -->--------}', ['-->', '---', '--', '--']],
    [String.raw`{-a \\--->---}`, ['--->', '--']],
    [String.raw`{-a \--->!= -}`, ['-->', '!=']],
    [String.raw`{-a \\--->!= -}`, ['--->', '!=']],
    [String.raw`{-a \----->!= -}`, []],
    ['{--->!= -}', ['-->', '!=']],
    [String.raw`{-a \--->---}`, ['-->', '--']],
    [String.raw`{-a \--->-----}`, ['-->', '--', '--']],
    // A refused shaft is text up to its `>`, and the dash run behind it still counts.
    [String.raw`{-a \\---->---}`, ['--']],
    ['{-a ---->---}', ['--']],
    // An exact arrow bounds the comparison after it outside a closed span too.
    [String.raw`{-a \--->!=}`, ['-->', '!=']],
    ['a -->!= b', ['-->', '!=']],
    ['{+a ==>!=', ['==>', '!=']],
]) {
    assert.deepEqual(modelSmart(source), smart, `model ${source}`);
    assert.deepEqual(prismSmart(source), smart, `Prism ${source}`);
    assert.deepEqual(hljsSmart(source), smart, `highlight.js ${source}`);
    assert.deepEqual(textmateSmart(textmate, source), smart, `TextMate ${source}`);
    assert.deepEqual(textmateSmart(compact, source), smart, `compact TextMate ${source}`);
}
for (const [source, smart] of [
    [String.raw`{-a \==>----}`, ['---']],
    [String.raw`{-a \<-->----}`, ['-->', '---']],
]) {
    assert.deepEqual(modelSmart(source), smart, `model ${source}`);
    assert.deepEqual(prismSmart(source), smart, `Prism escape boundary ${source}`);
}
// Prism does not mark these yet.
for (const [source, smart] of [
    ['a ---->---', ['---']],
    ['{+a ---->---+}', ['---']],
    [String.raw`{-a \\\\\--->!= -}`, ['-->', '!=']],
]) {
    assert.deepEqual(modelSmart(source), smart, `model ${source}`);
    assert.deepEqual(hljsSmart(source), smart, `highlight.js ${source}`);
    assert.deepEqual(textmateSmart(textmate, source), smart, `TextMate ${source}`);
    assert.deepEqual(textmateSmart(compact, source), smart, `compact TextMate ${source}`);
}
console.log(`Braced deletion final: nineteen cross-grammar fixtures, ${refusedShaftCases} refused-shaft cases, and two Prism escape guards passed`);
