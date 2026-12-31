// C2-B-166: a table row behind a description, footnote or quoted marker has the scopes it has at the start of a line.
import assert from 'node:assert/strict';
import { render } from '@markup-carve/carve';
import { engines, growth, scopeAt } from './lib/scopes.js';

let checks = 0;
const rows = ['| a | b |', '|= a |= b |', '| `a|b` | *c* |', '| a |{k="v"}', '| [l](u) | /i/ |', '| a \\| b |', '| ^ | < |', '| a | %% c'];
for (const row of rows) {
    const alone = engines.highlightjs(row);
    for (const [lead, outer] of [[':: t\n: ', ''], [':: t\n: x\n: ', ''], ['- :: t\n  : ', ''], [':: t\n: - ', ''], ['[^a]: ', ''], ['> :: t\n> : ', 'quote'], [':: t\n: > ', 'quote'], ['- > - > ', 'quote']]) {
        for (const tail of ['', '\n', '\n\ntext[^a]']) {
            const source = lead + row + tail;
            if (!lead.startsWith('[') || tail.includes('[')) assert.match(render(source), /<table>/, `engine: ${source}`);
            const scopes = engines.highlightjs(source).slice(lead.length, lead.length + row.length);
            assert.deepEqual(scopes, alone.map((scope) => [outer, scope].filter(Boolean).join(' ')), source);
            checks++;
        }
    }
}
assert.match(scopeAt('highlightjs', ':: t\n: | a |\n  | ^ |', '^'), /table-span/);
for (const source of [': | a |', ':: t\n: x | a |', ':: t\n: | a | b', '[^a]: x | a |', '> a\n> - | a |', ':: | a |', 'x [^a]: | a |']) {
    assert.doesNotMatch(render(source), /<table>/, `engine: ${source}`);
    assert.doesNotMatch(scopeAt('highlightjs', source, '|'), /table/, source);
    checks++;
}
for (const [unit, head] of [[' a |', ':: t\n: |'], [': | a |\n', ':: t\n'], [' a |', '[^a]: |'], ['> - | a |\n', ''], ['- > ', ''], ['| ', ':: t\n: ']]) {
    const ratio = growth('highlightjs', (size) => head + unit.repeat(size) + '\n', 200);
    assert.ok(ratio < 5, `${JSON.stringify(unit)} grows ${ratio.toFixed(1)} times faster than the text`);
    checks++;
}
console.log(`hljs-container-row: ${checks + 1} checks passed`);
