// An open quote in one CSV or TSV fence does not reach the next one.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

const delimited = createRequire(import.meta.url)('../highlightjs/delimited.js');
hljs.registerLanguage('carve', carve);
hljs.registerLanguage('csv', delimited.csv);
hljs.registerLanguage('tsv', delimited.tsv);
const run = (source) => hljs.highlight(source, { language: 'carve' }).value;

const F = '```';
for (const [language, separator] of [['csv', ','], ['tsv', '\t']]) {
    const second = `${F}${language}\na${separator}b\nx${separator}y\n${F}\n`;
    for (const body of [`a${separator}"b`, `a${separator}b\nx${separator}"y`, `a${separator}b\nx${separator}"`]) {
        const first = `${F}${language}\n${body}\n${F}\n`;
        assert.equal(run(`${first}\n${second}`), `${run(first)}\n${run(second)}`, JSON.stringify(body));
    }
}
console.log('CSV and TSV: an open quote ends with its fence');
