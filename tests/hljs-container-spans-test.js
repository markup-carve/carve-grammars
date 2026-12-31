// C2-B-172: a `^` joins the cell above it in a description and a footnote too, and a `<` beside
// it is text. C2-I-017: a code span runs over the lines of a quote.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import hljs from 'highlight.js';
import { render } from '@markup-carve/carve';
import carve from '../highlightjs/carve.mjs';
import { engines, scopeAt } from './lib/scopes.js';

// Prism reads no table in a description of a quote.
const isSpan = (scope) => /table-span/.test(scope);
const marks = (name, source) => engines[name](source).flatMap((scope, at) => (/[<^]/.test(source[at]) && isSpan(scope) ? [at] : []));
for (const [source, columns, rows, names = ['highlightjs', 'prism']] of [
    [':: term\n: | a | b |\n  | ^ | ^ |', 0, 2],
    [':: term\n: | a | b |\n  %% note\n  | ^ | ^ |', 0, 2],
    ['> :: term\n> : | a | b |\n>   | ^ | c |', 0, 1, ['highlightjs']],
    ['- :: term\n  : | a | b |\n    | ^ | < |', 0, 1],
    ['[^a]: | a | b |\n  | ^ | ^ |\n\nx[^a]', 0, 2],
    // No term above, so no description and no table.
    [': | a | b |\n  | ^ | c |', 0, 0],
    ['text\n2. | a |\n   | ^ |', 0, 0],
    ['| a | b |\n| ^ |{.x} < |', 0, 1],
    ['| a | b |\n| ^ | < |', 0, 1],
    ['| a | b | c |\n| ^ | < | < |', 1, 1],
    ['| a |\n| b |{.x} < |', 1, 0],
    ['|= a |\n| ^ | < |', 1, 0],
]) {
    const html = render(source);
    assert.equal((html.match(/colspan="2"/g) ?? []).length, columns, `engine: ${source}`);
    assert.equal((html.match(/rowspan="2"/g) ?? []).length, rows, `engine: ${source}`);
    for (const name of names) assert.equal(marks(name, source).length, columns + rows, `${name}: ${source}`);
}
assert.ok(!isSpan(scopeAt('highlightjs', '| a | b |\n| ^ |{.x} < |', '<')));

for (const source of [
    ':: term\n: > `a\n  > *b*`', '[^a]: > `a\n  > *b*`\n\nx[^a]', '> `a\n> *b*`', '- > `a\n  > *b*`',
    '> x `a\n> c\n> *b*` d', '> > `a\n> > *b*`',
]) {
    assert.match(render(source), /<code>a\n(?:c\n)?\*b\*<\/code>/, `engine: ${source}`);
    for (const text of ['`a', '*b*']) assert.match(scopeAt('highlightjs', source, text), /code/, source);
    assert.doesNotMatch(scopeAt('highlightjs', source, '*b*'), /strong/, source);
}
for (const source of ['> `a\n>\n> *b*`', '> `a\n\n> *b*`', '- > `a\n- > *b*`']) {
    assert.match(render(source), /<strong>b/, `engine: ${source}`);
    assert.match(scopeAt('highlightjs', source, '*b*'), /strong/, source);
}

// Only the bundled `csv` gets the row count of the table; a language of the application keeps its property.
const own = hljs.newInstance();
own.registerLanguage('carve', carve);
own.registerLanguage('csv', () => ({ headerRows: 7, contains: [{ scope: 'string', begin: /a/ }] }));
const table = '{table header-rows=2}\n```csv\na,b\nc,d\n```\n';
assert.match(own.highlight(table, { language: 'carve' }).value, /hljs-string">a</);
assert.equal(own.getLanguage('csv').headerRows, 7);
own.registerLanguage('csv', createRequire(import.meta.url)('../highlightjs/delimited.js').csv);
assert.match(own.highlight(table, { language: 'carve' }).value, /hljs-attr">c</);
console.log('highlight.js spans in containers: 24 checks');
