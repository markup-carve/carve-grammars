// C2-B-010: no Prism token ends between a CR and its LF. A browser shows such a CR as a line of its own.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Prism from 'prismjs';
import { clauseCases } from './lib/clause-cases.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');

const inputs = new Set();
const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    for (const key of ['input', 'source']) if (typeof node[key] === 'string') inputs.add(node[key]);
    Object.values(node).forEach(walk);
};
walk(clauseCases);
walk(JSON.parse(readFileSync(new URL('../spec/spec/0.2/conformance/examples.json', import.meta.url), 'utf8')));
// Entries in a container that a fence, a comment or an item cuts.
const FENCE = '```';
const wraps = {
    '': (lines) => lines,
    quote: (lines) => lines.map((line) => `> ${line}`),
    item: (lines) => lines.map((line, index) => (index === 0 ? '- ' : '  ') + line),
    description: (lines) => [':: t', ...lines.map((line, index) => (index === 0 ? ': ' : '  ') + line)],
    note: (lines) => lines.map((line, index) => (index === 0 ? '[^1]: ' : '  ') + line),
};
for (const inner of Object.values(wraps)) {
    for (const outer of Object.values(wraps)) {
        for (const body of [[`${FENCE}js`, 'body', FENCE], [`${FENCE}js`, 'body'], ['%%%', 'body', '%%%'], ['# h', 'x'], ['> a', '# b'], ['`a', 'b` c'], ['| a |', '^ c'], ['a', '- b', '', 'c']]) {
            inputs.add(outer(inner(body)).join('\n'));
        }
    }
}
let checked = 0;
for (const source of inputs) {
    if (!source.includes('\n') || source.includes('\r')) continue;
    const html = Prism.highlight(source.replaceAll('\n', '\r\n'), Prism.languages.carve, 'carve');
    assert.ok(!/\r(?!\n)/.test(html), JSON.stringify(source));
    checked++;
}
assert.ok(checked > 2000, `${checked} inputs`);
console.log(`Prism CRLF line ends: whole in ${checked} inputs`);
