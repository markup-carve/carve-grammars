// C2-B-209: `header-rows` sets which rows of a table fence are header rows.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import hljs from 'highlight.js';
import { render } from '@markup-carve/carve';
import carve from '../highlightjs/carve.mjs';

const delimited = createRequire(import.meta.url)('../highlightjs/delimited.js');
hljs.registerLanguage('carve', carve);
hljs.registerLanguage('csv', delimited.csv);
hljs.registerLanguage('tsv', delimited.tsv);
const run = (source, language = 'carve') => hljs.highlight(source, { language }).value;

const F = '```';
const ROWS = 'a,b\nx,y\n3,4\n';
const fence = (above, info = '', indent = '') => above + `${F}csv${info}\n${ROWS}${F}\n`.replace(/^(?=.)/gm, indent).slice(above.endsWith('- ') ? indent.length : 0);
// The kind of the first cell of each row, H or d.
const colored = (source) => [...run(source).matchAll(/hljs-(attr|string)"> *[ax3]</g)].map((m) => (m[1] === 'attr' ? 'H' : 'd')).join('');
const rendered = (source) => [...render(source).matchAll(/<tr>\s*<t([hd])/g)].map((m) => (m[1] === 'h' ? 'H' : 'd')).join('');

for (const [source, expected] of [
    [fence('{table}\n'), 'Hdd'],
    [fence('{table header-rows=0}\n'), 'ddd'],
    [fence('{table header-rows=1}\n'), 'Hdd'],
    [fence('{table header-rows=2}\n'), 'HHd'],
    [fence('{table header-rows="2"}\n'), 'HHd'],
    [fence("{header-rows='2' table}\n"), 'HHd'],
    [fence('{table header-rows=9}\n'), 'HHH'],
    [fence('{table header-rows=x}\n'), 'Hdd'],
    [fence('{table header-rows=""}\n'), 'Hdd'],
    [fence('{table title="header-rows=2"}\n'), 'Hdd'],
    [fence('', ' {table header-rows=2}'), 'HHd'],
    [fence('', ' "t" {table header-rows=0}'), 'ddd'],
    [fence('{table}\n', ' {header-rows=2}'), 'HHd'],
    [fence('{table header-rows=0}\n', ' {header-rows=2}'), 'HHd'],
    [fence('{table header-rows=0 header-rows=2}\n'), 'HHd'],
    [fence('{table}{header-rows=2}\n'), 'HHd'],
    [fence('{table header-rows=0}\n', ' {header-rows}'), 'Hdd'],
    [fence('{table header-rows=2 header-rows=x}\n'), 'Hdd'],
    [fence('{header-rows=0 table}\n{header-rows=2}\n'), 'HHd'],
    [fence('{table header-rows=2}\n%% note\n'), 'HHd'],
    [fence('# H\n{table header-rows=2}\n'), 'HHd'],
    [fence('::: note\n{table header-rows=2}\n') + ':::\n', 'HHd'],
    [fence('- i\n\n  {table header-rows=2}\n', '', '  '), 'HHd'],
    [fence('- {table header-rows=2}\n', '', '  '), 'HHd'],
    [fence('- i\n+\n{table header-rows=2}\n'), 'HHd'],
    [fence('\uFEFF{table header-rows=2}\n'), 'HHd'],
]) {
    assert.equal(rendered(source), expected, `carve-js: ${source}`);
    assert.equal(colored(source), expected, source);
    const crlf = source.replaceAll('\n', '\r\n');
    assert.equal(run(crlf), run(source).replaceAll('\n', '\r\n'), `CRLF: ${source}`);
}
// No table: the count says nothing, and the first row keeps the header color.
for (const above of ['', '{header-rows=2}\n', '{.table header-rows=0}\n', '{table header-rows=2}\n\n', 'text\n{table header-rows=2}\n', '- i\n  {table header-rows=0}\n']) {
    const source = fence(above, '', above.startsWith('- ') ? '  ' : '');
    assert.equal(rendered(source), '', source);
    assert.equal(colored(source), 'Hdd', source);
}
const tsv = run(`{table header-rows=2}\n${F}tsv\na\tb\nx\ty\n3\t4\n${F}`);
assert.match(tsv, /hljs-attr">a<.*\n.*hljs-attr">x<.*hljs-attr">y<.*\n.*hljs-string">3</);
// A quoted line break and an empty line count as the engine counts rows.
assert.match(run(`{table header-rows=2}\n${F}csv\n"a\nc",b\nx,y\n3,4\n${F}`), /hljs-attr">x<.*\n.*hljs-string">3</);
assert.match(run(`{table header-rows=2}\n${F}csv\na,b\n\nx,y\n${F}`), /hljs-attr">a<.*\n\n.*hljs-string">x</);
// One fence's count reaches neither the next fence nor a CSV text of its own.
assert.equal(colored(fence('{table header-rows=0}\n') + '\n' + fence('{table header-rows=2}\n') + '\n' + fence('{table}\n')), 'dddHHdHdd');
run(fence('{table header-rows=0}\n'));
assert.match(run(ROWS, 'csv'), /hljs-attr">a<.*\n.*hljs-string">x</);
console.log('CSV and TSV: header-rows sets the header rows');
