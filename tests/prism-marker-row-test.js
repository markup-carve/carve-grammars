// C2-B-166: a table row on the line of a list marker has the tokens it has at the start of a line.
// C2-B-024: a heading mark in the lines of a quoted paragraph is text.
import assert from 'node:assert/strict';
import { render } from '@markup-carve/carve';
import { engines, growth, scopeAt } from './lib/scopes.js';

const rows = ['| a | b |', '|= a |= b |', '| `a|b` | *c* |', '|{.c} x | < |', '| a |{k="v"}', '| a | {.x}', '| [l](u) | #tag |', '| a \\| b |', '| a {% b %} c |', '| ^ | < |'];
for (const row of rows) {
    const alone = engines.prism(row);
    for (const marker of ['- ', '1. ', '- [x] ', '- - ', '-{.c} ', 'A.  ', 'a. ']) {
        for (const below of ['', '\n', '\n  | b |', '\n\ntext']) {
            const source = marker + row + below;
            assert.match(render(source), /<table>/, `engine: ${source}`);
            assert.deepEqual(engines.prism(source).slice(marker.length, marker.length + row.length), alone, source);
        }
    }
}
// In a div and behind a note label too.
for (const source of ['::: note\n- | a |\n:::', '[^n]: | a |\n\nx[^n]']) assert.match(scopeAt('prism', source, '|'), /table-boundary/, source);
for (const source of ['- | a | b', 'text\n2. | a |', '- x | a |', '-| a |', 'x - | a |', '```\n- | a |\n```']) {
    assert.doesNotMatch(render(source), /<table>/, `engine: ${source}`);
    assert.doesNotMatch(scopeAt('prism', source, '|'), /table/, source);
}
// The row below joins the cell above it.
assert.match(scopeAt('prism', '- | a |\n  | ^ |', '^'), /table-span/);

for (const [source, mark] of [['> a\n> # B', '#'], ['> a\n> = B', '='], ['> a\n>\n> # B', '#'], ['> a\n# B', '#'], ['> # B', '#'], ['- > a\n  > # B', '#'], ['> > a\n> > = B', '=']]) {
    const heading = /<h1/.test(render(source));
    for (const name of ['prism', 'highlightjs']) assert.equal(/title|section|heading/.test(scopeAt(name, source, mark)), heading, `${name}: ${source}`);
}
for (const [unit, head] of [['- | a | b |\n', ''], [' a |', '- |'], ['- | a | b\n', ''], ['- ', '| a |\n'], ['{.x} ', '- | a |']]) {
    const ratio = growth('prism', (size) => head + unit.repeat(size) + '\n', 200);
    assert.ok(ratio < 5, `${JSON.stringify(unit)} grows ${ratio.toFixed(1)} times faster than the text`);
}
console.log(`rows on marker lines: ${rows.length} rows behind 7 markers`);
