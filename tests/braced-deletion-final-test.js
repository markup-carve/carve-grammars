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
    [String.raw`{-a \\---->---}`, ['--']],
]) {
    assert.deepEqual(modelSmart(source), smart, `model ${source}`);
    assert.deepEqual(prismSmart(source), smart, `Prism escape boundary ${source}`);
}
console.log('Braced deletion final: sixteen cross-grammar fixtures and three Prism escape guards passed');
