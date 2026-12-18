/**
 * All three highlighters: a code fence opener and a div opener that is no sigil
 * div may end with a run of glued attribute blocks (C2-B-254, C2-B-255). The run
 * takes the attribute scopes, the language, name and title keep theirs, and a
 * code body stays verbatim. A raw fence (C2-B-105), a sigil div, a comment fence,
 * two spaced blocks and an invalid block are not attributes.
 */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { readFileSync } from 'node:fs';
import { createHighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import githubLight from '@shikijs/themes/github-light';
import { textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const full = await textmateLineTokenizer(resolve('textmate/carve.tmLanguage.json'));
const compact = await textmateLineTokenizer(resolve('textmate/carve.compact.tmLanguage.json'));

const KINDS = {
    attr: { prism: ['attributes'], hljs: ['attr'], textmate: ['meta.attributes.carve'] },
    language: { prism: ['language'], hljs: ['title'], textmate: ['fenced_code.block.language.carve'] },
    title: { prism: ['string'], hljs: ['string'], textmate: ['string.quoted.double.fenced.title.carve', 'string.quoted.double.admonition.title.carve'] },
    divName: { prism: ['class-name'], hljs: [], textmate: ['entity.name.tag.admonition.carve'] },
    figure: { prism: ['figure-group-delimiter'], hljs: ['section'], textmate: ['punctuation.definition.figure-group.carve', 'entity.name.tag.figure-group.carve'] },
    label: { prism: ['symbol'], hljs: [], textmate: [] },
    strong: { prism: ['bold'], hljs: ['strong'], textmate: ['markup.bold.carve', 'punctuation.definition.bold.carve'] },
};

// Text under one of `kinds`, not counting an attribute block unless asked for.
function prismCovered(source, kinds) {
    let out = '';
    const visit = (node, inKind) => {
        if (typeof node === 'string') {
            if (inKind) out += node;
        } else if (Array.isArray(node)) node.forEach((child) => visit(child, inKind));
        else if (node.type !== 'attributes' || kinds.includes('attributes')) visit(node.content, inKind || kinds.includes(node.type));
    };
    visit(Prism.tokenize(source, Prism.languages.carve), false);
    return out;
}
const unescape = (text) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&');
function hljsCovered(source, kinds) {
    const stack = [];
    let out = '';
    for (const [, open, text] of hljs.highlight(source, { language: 'carve' }).value.matchAll(/<span class="([^"]*)">|<\/span>|([^<]+)/g)) {
        if (open !== undefined) stack.push(open);
        else if (text === undefined) stack.pop();
        else if (stack.some((c) => kinds.some((kind) => c.split(' ').includes(`hljs-${kind}`)))) out += unescape(text);
    }
    return out;
}
const textmateCovered = (tokenize) => (source, scopes) => tokenize(source)
    .filter((leaf) => leaf.scope.split(' ').some((scope) => scopes.includes(scope)))
    .map((leaf) => leaf.text)
    .join('');
const highlighters = [['prism', prismCovered], ['hljs', hljsCovered], ['textmate', textmateCovered(full)], ['textmate', textmateCovered(compact)]];

let count = 0;
const check = (rows) => {
    for (const [name, cover] of highlighters) {
        for (const [source, kind, expected, only] of rows) {
            if ((only && !only.includes(name)) || !KINDS[kind][name].length) continue;
            const squash = (text) => text.replace(/\s+/g, '');
            assert.equal(squash(cover(source, KINDS[kind][name])), squash(expected), `${name}: ${kind} in ${JSON.stringify(source)}`);
            count++;
        }
    }
};

// Code fence openers: the run is attributes, the language and title keep their scopes, the body stays verbatim.
check([
    ['```python {.numberLines}\nx *b*\n```\n', 'attr', '{.numberLines}'],
    ['```python {.numberLines}\nx *b*\n```\n', 'language', 'python'],
    ['```python {.numberLines}\nx *b*\n```\n', 'strong', ''],
    ['```python{.a}{.b}\nx *b*\n```\n', 'attr', '{.a}{.b}'],
    ['```python{.a}{.b}\nx *b*\n```\n', 'language', 'python'],
    ['```python{.a}{.b}\nx *b*\n```\n', 'strong', ''],
    ['```python "T" {#id .a key=v}\nx *b*\n```\n', 'attr', '{#id .a key=v}'],
    ['```python "T" {#id .a key=v}\nx *b*\n```\n', 'language', 'python'],
    ['```python "T" {#id .a key=v}\nx *b*\n```\n', 'title', '"T"'],
    ['```python "T" {#id .a key=v}\nx *b*\n```\n', 'strong', ''],
    ['```csv {table}\na,b\n```\n', 'attr', '{table}'],
    ['```csv {table}\na,b\n```\n', 'language', 'csv'],
    ['```js [l] {.x}\nx *b*\n```\n', 'attr', '{.x}'],
    ['```js [l] {.x}\nx *b*\n```\n', 'strong', ''],
    ['``` {.x}\nx *b*\n```\n', 'attr', '{.x}'],
    ['``` {.x}\nx *b*\n```\n', 'strong', ''],
    ['```{.x}\nx *b*\n```\n', 'attr', '{.x}'],
    ['- ```js {.x}\n  x *b*\n  ```\n', 'attr', '{.x}'],
    ['- ```js {.x}\n  x *b*\n  ```\n', 'strong', ''],
    ['::: note\n```js {.x}\nx *b*\n```\n:::\n', 'attr', '{.x}'],
    ['::: note\n```js {.x}\nx *b*\n```\n:::\n', 'strong', ''],
    ['> ```js {.x}\n> x *b*\n> ```\n', 'attr', '{.x}', ['prism']],
    ['> ```js {.x}\n> x *b*\n> ```\n', 'strong', ''],
]);

// Not attributes: two spaced blocks, a second space behind the fence, a raw fence, an invalid block.
check([
    ['```python {.a} {.b}\nx *b*\n```\n', 'attr', ''],
    ['```python {.a} {.b}\nx *b*\n```\n', 'language', 'python', ['prism', 'textmate']],
    ['```python {.a} {.b}\nx *b*\n```\n', 'strong', ''],
    ['```  {.x}\nx\n```\n', 'attr', ''],
    ['```=html {.x}\n<b>\n```\n', 'attr', ''],
    ['```=rtf {.x}\nx\n```\n', 'attr', ''],
    ['```js {_x}\nx\n```\n', 'attr', ''],
    ['```js {.x} "T"\nx\n```\n', 'attr', ''],
]);

// Div openers: the run is attributes after a name, a title, a label or the spaces of an anonymous div.
check([
    ['::: note {.x}\nbody *b*\n:::\n', 'attr', '{.x}'],
    ['::: note {.x}\nbody *b*\n:::\n', 'divName', 'note'],
    ['::: note {.x}\nbody *b*\n:::\n', 'strong', '*b*'],
    ['::: note{.x}\nbody\n:::\n', 'attr', '{.x}'],
    ['::: {.warning}\nbody\n:::\n', 'attr', '{.warning}'],
    ['::: note "T" {.x}{.y}\nbody\n:::\n', 'attr', '{.x}{.y}'],
    ['::: note "T" {.x}{.y}\nbody\n:::\n', 'title', '"T"', ['prism', 'textmate']],
    ['::: note "T" {.x}{.y}\nbody\n:::\n', 'divName', 'note'],
    ['::: "T" [l] {.x}\nbody\n:::\n', 'attr', '{.x}'],
    ['::: figure {#f}\nbody\n:::\n', 'attr', '{#f}'],
    ['::: figure {#f}\nbody\n:::\n', 'figure', '::: figure:::'],
    ['- ::: note {.x}\n  body\n  :::\n', 'attr', '{.x}'],
    ['- ::: figure {#f}\n  body\n  :::\n', 'attr', '{#f}'],
    ['> ::: note {.x}\n> body\n> :::\n', 'attr', '{.x}', ['prism', 'textmate']],
]);

// Not attributes on a div opener: spaced blocks, a block before a title, a sigil div, a comment fence, a glued anonymous run.
check([
    ['::: note {.x} {.y}\nbody\n:::\n', 'attr', ''],
    ['::: note {.x} "T"\nbody\n:::\n', 'attr', ''],
    ['::: > {.x}\nbody\n:::\n', 'attr', ''],
    ['::: | {.x}\nbody\n:::\n', 'attr', ''],
    ['%%% {.x}\nbody\n%%%\n', 'attr', ''],
    ['::: {_x}\nbody\n:::\n', 'attr', ''],
]);

// Review findings on #1176: each row fails on the first version of this change.
check([
    ['```js "A" "B" {.x}\nx\n```\n', 'attr', ''],
    ['```js "A" "B" {.x}\nx\n```\n', 'title', '"A"', ['textmate']],
    ['::: [l] {.x}\nbody\n:::\n', 'attr', '{.x}'],
    ['```js {.-foo}\nx\n```\n', 'attr', '{.-foo}'],
    ['```js {.x}{.-foo}\nx\n```\n', 'attr', '{.x}{.-foo}'],
    ['::: note {#-test}\nbody\n:::\n', 'attr', '{#-test}'],
    ['```js {title="a`b"}\n*prose*\n', 'strong', '*prose*'],
    ['```js {.x}\n*b*\n', 'attr', '{.x}'],
    ['```js {.x}\n*b*\n', 'strong', ''],
    ['```js "a\\"b" {.x}\nx\n```\n', 'attr', '{.x}'],
    ['::: note "a\\"b" {.x}\nbody\n:::\n', 'attr', '{.x}'],
    ['```js! {.x}\nx\n```\n', 'attr', ''],
    ['::: note\nexample ::: note {.x}\n:::\n', 'attr', '', ['prism', 'hljs']],
]);

// Second review round on #1176: each row fails on 705c05eb.
check([
    ['```js\n' + 'x'.repeat(33000) + '\n```\n*outside*\n', 'strong', '*outside*'],
    ['```js "a\\"`b" {.x}\n*prose*\n', 'strong', '*prose*'],
    ['```js [`] {.x}\n*prose*\n', 'strong', '*prose*'],
    ['```js [a "b"] {.x}\n*x*\n', 'title', ''],
    ['```js [a "b"] {.x}\n*x*\n', 'attr', '{.x}'],
    ['```js [a "b"] {.x}\nx\n```\n', 'title', ''],
    ['```js "t" [a "b"]\nx\n```\n', 'title', '"t"'],
]);

// Follow-up review of #1176: each assertion fails on 3db7e4d9.
check([
    ['```js {.café}\nx\n```\n', 'attr', ''],
    ['```js {döner}\nx\n```\n', 'attr', ''],
    ['::: note {#你好}\nbody\n:::\n', 'attr', ''],
    ['::: {.café}\nbody\n:::\n', 'attr', ''],
    ['::: note [a "b"] {.x}\nbody\n:::\n', 'title', ''],
    ['::: note [a "b"] {.x}\nbody\n:::\n', 'divName', 'note'],
    ['::: note [a "b"] {.x}\nbody\n:::\n', 'label', '[a "b"]'],
    ['::: note "t [x]" [l]\nbody\n:::\n', 'label', '[l]'],
    ['```js "a\rb" {title="a`b"}\n*prose*\n', 'strong', '*prose*', ['hljs']],
]);
// Prism: an opener's class and id keep their tokens with a leading hyphen (C2-I-030).
const prismAttrParts = (source) => {
    const out = [];
    const visit = (node, inAttr) => {
        if (Array.isArray(node)) node.forEach((child) => visit(child, inAttr));
        else if (typeof node !== 'string') {
            if (inAttr && (node.type === 'class-name' || node.type === 'id')) out.push(`${node.type}:${node.content}`);
            visit(node.content, inAttr || node.type === 'attributes');
        }
    };
    visit(Prism.tokenize(source, Prism.languages.carve), false);
    return out.join(' ');
};
for (const source of ['```js {.-foo #-test}\nx\n```\n', '::: note {.-foo #-test}\nbody\n:::\n', '::: figure {.-foo #-test}\nbody\n:::\n']) {
    assert.equal(prismAttrParts(source), 'class-name:.-foo id:#-test', JSON.stringify(source));
    count++;
}

// The backtick check runs once per info string, after the whole fence run: long space and backtick runs cost linear time.
const longRuns = [
    ['40,000 trailing spaces', '```js' + ' '.repeat(40000) + '\nx\n```\n'],
    ['a closed 80,000-backtick fence', '`'.repeat(80000) + 'js\nx\n' + '`'.repeat(80000) + '\n'],
    ['an unclosed 80,000-backtick fence', '`'.repeat(80000) + 'js\nx\n'],
    // Prism is slow here since before #1176; only highlight.js scans the info string across a lone CR.
    ['32,000 fence runs split by lone carriage returns', '```!\r'.repeat(32000) + '\n', 'hljs'],
];
for (const [name, run] of [['prism', (s) => Prism.tokenize(s, Prism.languages.carve)], ['hljs', (s) => hljs.highlight(s, { language: 'carve' })]]) {
    for (const [label, source, only = name] of longRuns) {
        if (only !== name) continue;
        let best = Infinity;
        for (let i = 0; i < 3; i++) {
            const start = performance.now();
            run(source);
            best = Math.min(best, performance.now() - start);
        }
        assert.ok(best < 500, `${name}: ${label} took ${best.toFixed(0)} ms`);
        count++;
    }
}

// Shiki's JavaScript regex engine compiles both grammars, so they hold no Oniguruma-only syntax such as conditionals.
for (const path of ['textmate/carve.tmLanguage.json', 'textmate/carve.compact.tmLanguage.json']) {
    const grammar = { ...JSON.parse(readFileSync(resolve(path), 'utf8')), name: 'carve' };
    const shiki = await createHighlighterCore({ themes: [githubLight], langs: [grammar], engine: createJavaScriptRegexEngine() });
    const lines = shiki.codeToTokensBase('hello\n```js {.x}\nx\n```\n```=rtf {.x}\nx\n```\n::: note {.x}\nb\n:::\n::: > {.x}\nb\n:::\n', { lang: 'carve', theme: 'github-light' });
    assert.equal(lines.length, 14, path);
    count++;
}

console.log(`Fence opener attributes: ${count} assertions passed`);
