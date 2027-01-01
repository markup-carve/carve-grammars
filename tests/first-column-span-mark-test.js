// C2-B-172, C2-B-173: a `<` in the first column has no cell to its left and is text.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);

const engines = {
    'highlight.js': (source) => (hljs.highlight(source, { language: 'carve' }).value.match(/hljs-table-span/g) ?? []).length,
    Prism: (source) => (Prism.highlight(source, Prism.languages.carve, 'carve').match(/token table-span/g) ?? []).length,
};
for (const name of ['carve', 'carve.compact']) {
    const tokenize = await textmateLineTokenizer(resolve(`textmate/${name}.tmLanguage.json`));
    engines[name] = (source) => tokenize(source).filter(({ scope }) => /table\.(?:col|row)span/.test(scope)).length;
}
// The `<` beside a `^` that joins is text (C2-B-172); the TextMate rules read one line and color it.
for (const [source, spans] of [
    ['| < | b |', 0], ['  | < | b |', 0], ['|<|<|', 1], ['| a | < |', 1], ['| a | < | < |', 2],
    ['| a | b |\n| ^ | < |', { 'highlight.js': 1, Prism: 1, carve: 2, 'carve.compact': 2 }], ['| a | b |\n| < | ^ |', 1], ['| a | < | {.r}', 1], ['\ufeff| < | b |', 0], ['      | < | b |', 0], ['|a\\| < |b|', 0], ['|a\\| ^ |b|', 0], ['|a\\\\| < |b|', 1], ['|a\\\\\\\\| < |b|', 1], ['|a|b|c|\n|a\\\\\\\\| ^ |b|', 1],
]) {
    for (const [name, found] of Object.entries(engines)) assert.equal(found(source), spans[name] ?? spans, `${name}: ${JSON.stringify(source)}`);
}
console.log('First column span marks: 15 shapes');
