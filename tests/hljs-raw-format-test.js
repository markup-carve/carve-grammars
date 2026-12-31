// `{=html}` is a raw format only when glued to a code span; anywhere else it is text (C2-I-021).
import assert from 'node:assert/strict';
import { render } from '@markup-carve/carve';
import { growth, scopeAt } from './lib/scopes.js';

let checks = 0;
for (const [source, raw] of [
    ['a `b`{=html}', true], ['a ``b``{=html}', true], ['# `a`{=html}', true], ['> `a`{=html}', true], ['- `a`{=html}', true],
    ['- | `a`{=html} |', true], ['a `b\nc`{=html}', true], ['> a `b\n> c`{=html}', true], [':: `a`{=html}\n: b', true],
    ['x `a{=html}', false], ['`a{=html} b', false], ['> a `b`` c{=html}', false], ['a `b\n\nc`{=html}', false], ['a{=html}', false],
    ['`a` {=html}', false], ['`a`{.c}{=html}', false], ['$`a`{=html}', false], ['!`a`{=html}', false], ['a\\`b`{=html}', false],
]) {
    assert.equal(!render(source).includes('{=html}'), raw, `engine: ${source}`);
    assert.equal(/meta/.test(scopeAt('highlightjs', source, '{=html}')), raw, source);
    checks++;
}
// Behind no code it may open a highlight.
assert.match(render('x {=html} y=}'), /<mark>html} y<\/mark>/);
assert.match(scopeAt('highlightjs', 'x {=html} y=}', ' y'), /addition/);
for (const unit of ['{=html}', '`a{=html}', '`a`{=html}']) assert.ok(growth('highlightjs', (size) => `x ${unit.repeat(size)}\n`, 300) < 5, unit);
console.log(`hljs-raw-format: ${checks + 4} checks passed`);
