// A line comment behind an `A.  ` marker has the scope it has behind any other marker.
import assert from 'node:assert/strict';
import { render } from '@markup-carve/carve';
import { growth, scopeAt } from './lib/scopes.js';

let checks = 0;
for (const lead of ['A.  ', '  A.  ', 'IV.  ', 'A.  - ', 'A.  [x] ', '- a\n- b\n\nA.  ']) {
    for (const text of ['a ', '| a | ', '`c` ', '']) {
        const source = `${lead}${text}%% *x*`;
        assert.doesNotMatch(render(source), /%%/, `engine: ${source}`);
        assert.match(scopeAt('prism', source, '%'), /comment/, source);
        assert.match(scopeAt('prism', source, 'x*'), /comment/, source);
        checks++;
    }
}
for (const source of ['A.  `a %% x`', 'A.  a%% x', 'A.  a \\%% x']) {
    assert.doesNotMatch(scopeAt('prism', source, '%'), /comment/, source);
    checks++;
}
assert.match(scopeAt('prism', 'A.  a %% x', 'A.'), /bullet/);
assert.ok(growth('prism', (size) => 'A.  | a | %% x\n'.repeat(size), 200) < 5);
console.log(`prism-letter-marker-comment: ${checks + 2} checks passed`);
