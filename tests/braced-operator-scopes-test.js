// C2-I-115: the active braced closer does not extend an exact arrow.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { parse, render } from '@markup-carve/carve';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { covered, textmateLineTokenizer } from './lib/textmate-lines.js';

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
function hljsSmart(source) {
    return [...hljs.highlight(source, { language: 'carve' }).value.matchAll(/<span class="hljs-literal">([^<]*)<\/span>/g)]
        .map((match) => match[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>'));
}
function expectedSmart(source) {
    const found = [];
    function walk(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'smart_punctuation') found.push(node.source);
        for (const child of node.children ?? []) walk(child);
    }
    walk(parse(source));
    return found;
}
function check(source, expected) {
    assert.deepEqual(expectedSmart(source), expected, `carve-js ${source}`);
    assert.deepEqual(prismSmart(source), expected, `Prism ${source}`);
    assert.deepEqual(hljsSmart(source), expected, `highlight.js ${source}`);
    assert.equal(covered(textmate, source, 'constant.other.smart_typography.carve'), expected.join(''), `TextMate ${source}`);
    assert.equal(covered(compact, source, 'constant.other.smart_typography.carve'), expected.join(''), `compact TextMate ${source}`);
}
const fixtures = [
    ['{=a ---><=}', '<p><mark>a ⟶&lt;</mark></p>', ['--->']],
    ['{-a --->--}', '<p><del>a ⟶-</del></p>', ['--->']],
    ['{*a --->=} b*}', '<p><strong>a ⟶=} b</strong></p>', ['--->']],
];
for (const [source, html, smart] of fixtures) {
    assert.equal(render(source).trim(), html, source);
    check(source, smart);
}
const arrows = ['-->', '<--', '<-->', '==>', '<==', '<==>', '--->', '<---', '<--->', '===>', '<===', '<===>'];
let siblings = 0;
for (const arrow of arrows) {
    for (const source of [
        `{=a ${arrow}<=}`, `{-a ${arrow}--}`, `{*a ${arrow}=} b*}`,
    ]) {
        // The parser supplies the expected exact punctuation for the whole
        // sibling family; the three ticket examples above pin it explicitly.
        check(source, expectedSmart(source));
        siblings++;
    }
}
console.log(`Braced operator scopes: ${fixtures.length} fixtures and ${siblings} sibling shapes passed`);
