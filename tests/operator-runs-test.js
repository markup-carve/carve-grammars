// C2-I-115 and C2-I-117: a smart token needs its entire operator run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import { createHighlighter } from './lib/shiki.js';
import carve from '../highlightjs/carve.mjs';
import { covered, textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const textmate = await textmateLineTokenizer(resolve('textmate/carve.tmLanguage.json'));
const compact = await textmateLineTokenizer(resolve('textmate/carve.compact.tmLanguage.json'));
const arrows = ['-->', '<--', '<-->', '==>', '<==', '<==>', '--->', '<---', '<--->', '===>', '<===', '<===>'];
const comparisons = ['!=', '<=', '>='];
const textRuns = ['->', '<-', '=>', '<->', '<=>', '---->', '<====', '====>', '!==', '>>=', '<<=', '>=>', '<=<', '=>=', '!=!'];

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
for (const [run, expected] of [
    ...arrows.map(run => [run, [run]]),
    ...comparisons.map(run => [run, [run]]),
    ...textRuns.map(run => [run, []]),
]) {
    const source = `a ${run} b`;
    assert.deepEqual(prismSmart(source), expected, `Prism ${run}`);
    assert.deepEqual(hljsSmart(source), expected, `highlight.js ${run}`);
    assert.equal(covered(textmate, source, 'constant.other.smart_typography.carve'), expected.join(''), `TextMate ${run}`);
    assert.equal(covered(compact, source, 'constant.other.smart_typography.carve'), expected.join(''), `compact TextMate ${run}`);
}
const contextual = [
    ['a >--> b', ['-->']], ['a -==> b', ['==>']],
    ['a !------> b', []], ['a <----- b', []], ['a ---->= b', []],
    ['a !<------ b', []], ['a ><------ b', []], ['a =<------ b', []],
    ['{*a >--> b*}', ['-->']], ['{*a -==> b*}', ['==>']],
    ['{*a <---- b*}', []], ['{*a !------> b*}', []],
    ['{=a -==>- b=}', ['==>']], ['{=a ===> b=}', ['===>']],
    ['{=a >-->} b=}', ['-->']], ['{*a >-->} b*}', ['-->']],
    ['{=a -==>=}', ['==>']], ['{=a >-->=}', ['-->']],
    ['{-a !<---}', ['<--']], ['{-a !<----}', ['<---']],
    ['{=a <<==} b=}', []],
    ['a ->= b', ['>=']], ['a -<= b', ['<=']], ['a -!= b', ['!=']],
    ['a >-- b', ['--']], ['a=-- b', ['--']], ['a !-- b', ['--']], ['a >--- b', ['---']],
    ['a >---- b', ['----']], ['a <---- b', []], ['a -<-- b', ['<--']],
    ['a --------> b', []], ['a -->> b', ['-->']], ['a -->< b', ['-->']], ['a <==< b', ['<==']],
    ['a --< b', ['--']], ['a -->- b', ['-->']], ['a --! b', ['--']],
    ['a--=b', ['--']], ['a---=b', ['---']], ['a-->!b', ['-->']], ['a!-->b', ['-->']], ['a<--!b', ['<--']],
    ['{=x--=}', ['--']], ['{=x---=}', ['---']], ['{=x----=}', ['----']],
    ['{++-+}', ['+-']], ['{=<=x=}', ['<=']], ['{=-->x=}', ['-->']],
    ['{=a -->=}', ['-->']], ['{=a <--=}', ['<--']],
    ['{=a <==>=}', ['<==>']], ['{=a <--->=}', ['<--->']],
    ['{=--> =}', ['-->']], ['a -->=}', ['>=']],
    ['{===>=}', ['==>']], ['{=<===}', ['<==']],
    ['{=!==}', ['!=']], ['{=<==}', ['<=']], ['{=>==}', ['>=']],
    ['{=a ---->=}', []],
];
for (const [source, expected] of contextual) {
    assert.deepEqual(prismSmart(source), expected, `Prism ${source}`);
    assert.deepEqual(hljsSmart(source), expected, `highlight.js ${source}`);
    assert.equal(covered(textmate, source, 'constant.other.smart_typography.carve'), expected.join(''), `TextMate ${source}`);
    assert.equal(covered(compact, source, 'constant.other.smart_typography.carve'), expected.join(''), `compact TextMate ${source}`);
}
const shiki = await createHighlighter({
    themes: ['github-light'],
    langs: [JSON.parse(readFileSync(resolve('textmate/carve.tmLanguage.json'), 'utf8'))],
});
for (const [source, expected] of [
    ['a >--> b', '-->'], ['a -==> b', '==>'],
    ['a <---- b', ''], ['a !------> b', ''],
]) {
    const scoped = shiki.codeToTokens(source, {
        lang: 'carve', theme: 'github-light', includeExplanation: true,
    }).tokens.flatMap((line) => line.flatMap((token) => (token.explanation ?? [])
        .filter((entry) => entry.scopes.some((scope) => scope.scopeName === 'constant.other.smart_typography.carve'))
        .map((entry) => entry.content))).join('');
    assert.equal(scoped, expected, `Shiki ${source}`);
}
for (const tokenizer of [textmate, compact]) {
    for (const [source, run] of [['{-a ----} tail', '---'], ['{-a -----} tail', '----']]) {
        const tokens = tokenizer(source);
        assert.equal(covered(tokenizer, source, 'constant.other.smart_typography.carve'), run, source);
        assert.ok(tokens.some(({ scope, text }) => text === ' tail' && scope === 'source.carve'), source);
    }
}
for (const source of ['{=a {-->x=}', '{=a -->} b=}']) {
    assert.deepEqual(prismSmart(source), ['-->'], `Prism literal brace ${source}`);
}
assert.deepEqual(hljsSmart('{-a <=-} tail'), ['<='], 'comparison at deletion closer');
assert.deepEqual(hljsSmart('{-a --<=-} tail'), ['--', '<='], 'dash and comparison before deletion closer');
assert.deepEqual(hljsSmart('{-a <=-<-} tail'), ['<='], 'comparison before another operator at deletion closer');
assert.deepEqual(hljsSmart('{=a <=-=} tail'), ['<='], 'comparison before another operator at highlight closer');
assert.deepEqual(hljsSmart('{-a -----} tail'), ['----'], 'complete dash run before deletion closer');
assert.deepEqual(hljsSmart('{-a ---->-} tail'), [], 'long hyphen arrow run stays text before deletion closer');
assert.deepEqual(hljsSmart('{-a ----<-} tail'), ['----'], 'long hyphen run before a less-than sign keeps dash scopes');
assert.deepEqual(hljsSmart('{=a --<=} tail'), ['--'], 'dash before a highlight closer');
assert.deepEqual(hljsSmart('{=a ----<=} tail'), ['--', '--'], 'two exact dashes before a highlight closer (#1099)');
for (const source of ['{-x--} tail', '{-x<->-} tail', '{=x<=>=} tail', '{=x----=} tail']) {
    assert.match(hljs.highlight(source, { language: 'carve' }).value, /<\/span> tail$/, `highlight.js closer ${source}`);
}
console.log(`0.2.1 operator runs: ${(arrows.length + comparisons.length + textRuns.length + contextual.length) * 4} assertions passed`);
