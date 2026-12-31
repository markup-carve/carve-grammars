// C2-B-166: a table row behind a quoted list marker or a description marker has the tokens it has at the start of a line.
import assert from 'node:assert/strict';
import { render } from '@markup-carve/carve';
import { engines, growth, scopeAt } from './lib/scopes.js';

let checks = 0;
const rows = ['| a | b |', '|= a |= b |', '| `a|b` | *c* |', '| a |{k="v"}', '| [l](u) | #tag |', '| a \\| b |', '| ^ | < |'];
for (const row of rows) {
    const alone = engines.prism(row);
    for (const lead of ['> - ', '> 1. ', '> > - ', '- > - ', '> A.  ', ':: t\n: ', ':: t\n: x\n: ', '> :: t\n> : ', ':: t\n: - ']) {
        for (const below of ['', '\n', '\n\ntext']) {
            const source = lead + row + below;
            assert.match(render(source), /<table>/, `engine: ${source}`);
            const scopes = engines.prism(source).slice(lead.length, lead.length + row.length).map((scope) => scope.slice(scope.indexOf('table')));
            assert.deepEqual(scopes, alone, source);
            checks++;
        }
    }
}
// The rows of the item below, and the mark that joins the cell above it.
assert.match(scopeAt('prism', '> - a\n>\n>   | b |', '|'), /table-boundary/);
assert.match(scopeAt('prism', ':: t\n: | a |\n  | ^ |', '^'), /table-span/);
assert.match(scopeAt('prism', '> - | a | %% c', '%'), /comment/);
assert.match(scopeAt('prism', ':: t\n: | a | %% c', '%'), /comment/);
// No table: text above the marker, text in front of the pipe, no term.
for (const source of ['> a\n> 2. | a |', '> - x | a |', '> - | a | b', ': | a |', ': x\n  - | a |', '> : x\n>   - | a |', ':: t\n: x | a |', '> ```\n> - | a |\n> ```']) {
    assert.doesNotMatch(render(source), /<table>/, `engine: ${source}`);
    assert.doesNotMatch(scopeAt('prism', source, '|'), /table/, source);
    checks++;
}
for (const [unit, head] of [['> - | a | b |\n', ''], [' a |', '> - |'], [' a |', ':: t\n: |'], [': | a |\n', ':: t\n'], ['> : | a |\n', '> :: t\n']]) {
    const ratio = growth('prism', (size) => head + unit.repeat(size) + '\n', 200);
    assert.ok(ratio < 5, `${JSON.stringify(unit)} grows ${ratio.toFixed(1)} times faster than the text`);
    checks++;
}
console.log(`prism-container-row: ${checks} checks passed`);
