// A table row in a list or quote colors as one outside does.
import assert from 'node:assert/strict';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

hljs.registerLanguage('carve', carve);
const run = (source) => hljs.highlight(source, { language: 'carve' }).value;
const marks = (source) => [...run(source).matchAll(/hljs-(table-[a-z]+|strong|code|comment)">([^<]*)</g)].map(([, scope, text]) => `${scope} ${text.trim()}`);

for (const row of ['| a | b |', '|= a |= b |', '|=< a |> b |', '| *a* | `b|c` | d %% e |', '| a \\| b | c | %% d', '|{>.x} a | < |', '| < | b |']) {
    const expected = marks(row);
    assert.ok(expected.length > 1, row);
    for (const prefix of ['> ', '> > ', '- ', '1. ', '- [ ] ', '- - ', '> - ', '- > ', '-{.x} ', '>  ']) {
        assert.deepEqual(marks(prefix + row), expected, prefix + row);
        assert.equal(run(`${prefix}${row}\r\n`), run(`${prefix}${row}\n`).replace('\n', '\r\n'), `CRLF: ${prefix}${row}`);
    }
}
// Text that only looks like a row stays text.
for (const source of ['text\n- | a | b |', '> | a', '> \\| a | b |', '- a | b |', '- `| a |`', '> ::: |\n> x', '-| a |', '>| a |', 'text\n> | a |', '> text\n> - | a |', '- x\n> | a |', '- > q\n> | a |']) {
    assert.ok(!/hljs-table-/.test(run(source)), source);
}
// A quote behind an item marker goes on at the item's indent.
assert.deepEqual(marks('- > q\n  > | a | b |'), marks('| a | b |'));
// A quote below an item that holds a table opens a table of its own.
for (const above of ['- | c |', '1. | c |', '- > | c |']) assert.deepEqual(marks(`${above}\n> | a |`), marks(`${above}\n\n> | a |`), above);
// The quote goes on below a cell with an open code or emphasis run, and a cell keeps its tag.
assert.match(run('> | `a | *b |\n> x'), /<span class="hljs-quote">&gt; x<\/span>$/);
assert.match(run('> | #tag |'), /hljs-symbol">#tag</);
assert.match(run('- | #tag |'), /hljs-symbol">#tag</);
console.log('Tables in lists and quotes: 7 rows behind 10 prefixes');
