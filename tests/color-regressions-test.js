// Shapes whose colors a stricter rule once took away although the engine reads them.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { render } from '@markup-carve/carve';
import Prism from 'prismjs';

// Before the Carve grammar, which embeds the languages that are registered.
globalThis.Prism = Prism;
const require = createRequire(import.meta.url);
for (const language of ['toml', 'yaml', 'json']) require(`prismjs/components/prism-${language}`);
const { engines } = await import('./lib/scopes.js');

let checks = 0;
// The text of `source` whose scope has `scope`, a line break and other text between two parts shown as one blank.
const scoped = (name, source, scope) => {
    const scopes = engines[name](source);
    assert.equal(scopes.length, source.length, `${name} keeps ${JSON.stringify(source)}`);
    return [...source].map((char, i) => (scope.test(scopes[i]) && !/[\r\n]/.test(char) ? char : ' ')).join('').trim().replace(/ +/g, ' ');
};
// Each row: source, a part of the engine's HTML, and the text that `scope` covers in each grammar.
const check = (scope, rows, names = ['prism', 'highlightjs']) => {
    for (const [source, html, text] of rows) {
        assert.ok(render(source).replace(/\n\s*/g, '').includes(html), `the engine reads ${JSON.stringify(source)}: ${render(source)}`);
        for (const name of names) {
            assert.equal(scoped(name, source, scope), text, `${name}: ${JSON.stringify(source)}`);
            checks++;
        }
    }
};

// A table of TOML is no Carve row.
check(/table class-name/, [
    ['---toml\n[meta]\ntitle = "Example"\n---\n\nx\n', '<p>x</p>', 'meta'],
    ['---toml\na = 1\n[[b.c]]\nd = 2\n---\n\n| x |\n', '<td>x</td>', 'b.c'],
    ['x\n\n---toml\n[meta]\na = 1\n---\n', '<p>x</p>', 'meta'],
], ['prism']);
check(/table-boundary/, [['---toml\na = [\n  "> | b |",\n]\n---\n\n| x |\n', '<td>x</td>', '| |']], ['prism']);

console.log(`color-regressions: ${checks} checks passed`);
