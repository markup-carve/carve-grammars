// C2-B-010: a CSV or TSV fence keeps its header row with CRLF line ends.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

const delimited = createRequire(import.meta.url)('../highlightjs/delimited.js');
hljs.registerLanguage('carve', carve);
hljs.registerLanguage('csv', delimited.csv);
hljs.registerLanguage('tsv', delimited.tsv);
const run = (source, language = 'carve') => hljs.highlight(source, { language }).value;

const F = '```';
for (const [language, separator] of [['csv', ','], ['tsv', '\t']]) {
    const rows = `a${separator}b\nx${separator}y`;
    for (const source of [`{table}\n${F}${language}\n${rows}\n${F}`, `${F}${language}\n${rows}\n${F}\n`]) {
        const html = run(source);
        assert.match(html, /hljs-attr">a<\/span>.*hljs-attr">b<\/span>\n.*hljs-string">x</, source);
        assert.equal(run(source.replaceAll('\n', '\r\n')), html.replaceAll('\n', '\r\n'), source);
    }
    assert.match(run(rows, language), /hljs-attr">a<\/span>.*\n.*hljs-string">x</);
}
console.log('CSV and TSV headers: LF and CRLF agree');
