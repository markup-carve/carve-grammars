// The marks of a cell, a quote and a paragraph line have color where the engine's HTML has them.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { render } from '@markup-carve/carve';
import carveHljs from '../highlightjs/carve.mjs';

const require = createRequire(import.meta.url);
const Prism = require('prismjs');
globalThis.Prism = Prism;
await import('../prism/carve.js');
const hljs = require('highlight.js');
hljs.registerLanguage('carve', carveHljs);

// The text of each scope, in order: `[scopes, text]`.
const prism = (source) => {
    const env = { code: source, grammar: Prism.languages.carve, language: 'carve' };
    Prism.hooks.run('before-tokenize', env);
    env.tokens = Prism.tokenize(env.code, env.grammar);
    Prism.hooks.run('after-tokenize', env);
    const walk = (node, scopes) => {
        if (typeof node === 'string') return [[scopes, node]];
        if (Array.isArray(node)) return node.flatMap((child) => walk(child, scopes));
        return walk(node.content, [...scopes, node.type]);
    };
    return walk(env.tokens, []);
};
const highlightJs = (source) => {
    const walk = (node, scopes) => (typeof node === 'string' ? [[scopes, node]]
        : node.children.flatMap((child) => walk(child, node.scope ? [...scopes, node.scope] : scopes)));
    return walk(hljs.highlight(source, { language: 'carve' })._emitter.rootNode, []);
};
const textOf = (runs, scope) => runs.filter(([scopes]) => scopes.includes(scope)).map(([, text]) => text).join('');
const grammars = [['Prism', prism, 'bold', 'code', 'raw-inline'], ['highlight.js', highlightJs, 'strong', 'code', null]];
let checks = 0;
const same = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const check = (source, html, test) => {
    assert.ok(render(source).replace(/\n\s*/g, '').includes(html), `the engine reads ${JSON.stringify(source)}`);
    for (const [name, read, ...scopes] of grammars) {
        const runs = read(source);
        same(runs.map(([, text]) => text).join(''), source, `${name} keeps ${JSON.stringify(source)}`);
        test(runs, `${name}: ${JSON.stringify(source)}`, ...scopes);
    }
};

// Emphasis over a code span that holds a pipe.
for (const [source, html, bold] of [
    ['| *a `|` b* | c |\n', '<strong>a <code>|</code> b</strong>', '*a `|` b*'],
    ['> | *a `|` b* | c |\n', '<strong>a <code>|</code> b</strong>', '*a `|` b*'],
    ['| *a ``|` | ``b* | c |\n', '<strong>a <code>|` | </code>b</strong>', '*a ``|` | ``b*'],
    ['| *a `*` | c* |\n', '<td>*a <code>*</code></td>', ''],
    ['| *a `b* | c` |\n', '<td>*a <code>b* | c</code></td>', ''],
    ['| *a | b* |\n', '<td>*a</td>', ''],
    ['| *a `` | c* |\n', '<td>*a ``</td>', ''],
]) check(source, html, (runs, message, strong) => same(textOf(runs, strong), bold, message));

// C2-B-166: a pipe in an unquoted value ends no row, so the line is a paragraph.
for (const [source, html, pipes] of [
    ['| ^ |{k=a|b}\n', '<p>| ^ |{k=a|b}</p>', ''],
    ['> | ^ |{k=a|b}\n', '<p>| ^ |{k=a|b}</p>', ''],
    ['- | a |{k=a|b}\n', '| a |{k=a|b}</li>', ''],
    ['| a |  {.c}\n', '<p>| a |  {.c}</p>', ''],
    ['| a |\n| ^ |{k=a|b}\n', '<p>| ^ |{k=a|b}</p>', '||'],
    ['| a |{k="a|b"}\n', '<td>a</td>', '||'],
]) check(source, html, (runs, message) => same(textOf(runs, 'table-boundary'), pipes, message));

// The markers of a quote on a list marker line.
for (const [source, markers] of [
    ['- > 1. [x] a\n', ['1.', '[x]']],
    ['1. > > - [ ] a\n', ['-', '[ ]']],
    ['- > A.  [x] a\n', ['A.', '[x]']],
    ['- > a - b 1. c\n', []],
]) {
    const runs = highlightJs(source);
    same(runs.filter(([scopes]) => scopes.includes('quote') && scopes.includes('bullet')).map(([, text]) => text), markers, source);
}

// A code span ends with its item and with a quote, also one below a comment line.
check('- a ` b\n- `<b>`{=html}\n', '<li>&lt;b&gt;</li>', (runs, message, strong, code, raw) => {
    if (raw) same(textOf(runs, raw), '`<b>`{=html}', message);
    else same(textOf(runs, code), '`<b>`', message);
});
check('%% hi\n> a `b\n>\n`<b>`{=html}\n', '<blockquote><p>a `b</p></blockquote>', (runs, message, strong, code, raw) => {
    if (raw) same(textOf(runs, raw), '`<b>`{=html}', message);
    else same(textOf(runs, code), '`<b>`', message);
});

// Openers and backtick runs of a cell are paired in one pass.
for (const unit of ['*a`', '*a `|` ', '*a``b`']) {
    const time = (count) => {
        const source = `| ${unit.repeat(count)} |\n`;
        let best = Infinity;
        for (let run = 0; run < 4; run++) {
            const start = performance.now();
            highlightJs(source);
            best = Math.min(best, performance.now() - start);
        }
        return best;
    };
    time(200);
    const [small, large] = [time(500), time(2000)];
    assert.ok(large < 10 * Math.max(small, 5), `highlight.js reads ${JSON.stringify(unit)} in linear time: ${small.toFixed(1)} and ${large.toFixed(1)} ms`);
    checks++;
}
console.log(`cell-quote-comment-colors: ${checks} checks passed`);
