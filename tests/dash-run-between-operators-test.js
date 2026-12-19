// C2-I-111: a hyphen run between operator characters is still dashes, unless an arrow
// takes it or it is four or more hyphens beside `<` or `>` (C2-I-115).
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import * as carveJs from '@markup-carve/carve';
import carve from '../highlightjs/carve.mjs';
import { covered, textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const textmate = await textmateLineTokenizer(resolve('textmate/carve.tmLanguage.json'));
const compact = await textmateLineTokenizer(resolve('textmate/carve.compact.tmLanguage.json'));

function engine(source) {
    const found = [];
    (function walk(node) {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node.type === 'smart_punctuation') found.push(node.source);
        if (node.children) walk(node.children);
    })(carveJs.parse(source));
    return found.join('');
}
function prism(source) {
    const found = [];
    (function walk(node) {
        if (typeof node === 'string') return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node.type === 'typography' && typeof node.content === 'string') found.push(node.content);
        else walk(node.content);
    })(Prism.tokenize(source, Prism.languages.carve));
    return found.join('');
}
const highlight = (source) => [...hljs.highlight(source, { language: 'carve' }).value
    .matchAll(/<span class="hljs-literal">([^<]*)<\/span>/g)]
    .map((match) => match[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>')).join('');

const cases = [
    ['a <!-- b', '--'], ['x <!-- c --> y', '---->'], ['a >--< b', '--'], ['a =--= b', '--'],
    ['a =---! b', '---'], ['a >---= b', '---'], ['a!--<b', '--'], ['a =----= b', '----'],
    ['{=a >--=}', '--'], ['{=a !---=} b=}', '---'], ['{=a =--=}', '--'],
    ['a ----> b', ''], ['a <---- b', ''], ['a =----> b', ''], ['a <----= b', ''],
];
let checks = 0;
for (const [source, expected] of cases) {
    assert.equal(engine(source), expected, `carve-js ${source}`);
    assert.equal(prism(source), expected, `Prism ${source}`);
    assert.equal(highlight(source), expected, `highlight.js ${source}`);
    assert.equal(covered(textmate, source, 'constant.other.smart_typography.carve'), expected, `TextMate ${source}`);
    assert.equal(covered(compact, source, 'constant.other.smart_typography.carve'), expected, `compact TextMate ${source}`);
    checks += 5;
}
console.log(`Dash runs between operator characters: ${checks} checks passed`);
