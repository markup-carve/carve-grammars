/**
 * TextMate: the grammar stays small enough to load on a first highlight, and
 * the rules that keep it small (one fence language table, one div cap
 * injection) scope the shapes their per-context copies scoped.
 */
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

import { textmateLineTokenizer } from './lib/textmate-lines.js';

const path = 'textmate/carve.tmLanguage.json';
const bytes = statSync(path).size;
assert.ok(bytes < 1_600_000, `${path} is ${bytes} bytes; the limit is 1,600,000`);
const compactPath = 'textmate/carve.compact.tmLanguage.json';
const compactBytes = statSync(compactPath).size;
assert.ok(compactBytes < 980_000, `${compactPath} is ${compactBytes} bytes; the limit is 980,000`);
const fullGrammar = JSON.parse(readFileSync(path, 'utf8'));
const compactGrammar = JSON.parse(readFileSync(compactPath, 'utf8'));
assert.equal(compactGrammar.scopeName, fullGrammar.scopeName);
const names = (value, found = new Set()) => {
    if (value && typeof value === 'object') {
        if (typeof value.name === 'string') found.add(value.name);
        if (typeof value.contentName === 'string') found.add(value.contentName);
        for (const child of Object.values(value)) names(child, found);
    }
    return found;
};
assert.deepEqual(names(compactGrammar), names(fullGrammar), 'the compact grammar keeps every scope name');
const compactTokenize = await textmateLineTokenizer(compactPath);
assert.ok(compactTokenize('# Heading\n\nSome *bold* text.').some((entry) => entry.scope.includes('markup.bold.carve')));
assert.deepEqual(compactTokenize('>\n^ caption'), (await textmateLineTokenizer(path))('>\n^ caption'),
    'an empty quote does not make the next caret line a caption');

const tokenize = await textmateLineTokenizer(path);
const scopeOf = (source, text) => {
    const token = tokenize(source).findLast((entry) => entry.text.includes(text));
    assert.ok(token, `${JSON.stringify(source.slice(-80))}: no token with ${text}`);
    return token.scope;
};
const divs = (scope) => scope.match(/meta\.(?:admonition|figure-group)\.carve/g)?.length ?? 0;

// Every fence context reads the shared language table.
for (const [name, source] of [
    ['top level', '```js\nBODY\n```\nafter'],
    ['in a list item', '- x\n\n  ```js\n  BODY\n  ```\n\nafter'],
    ['on a marker line', '- ```js\n  BODY\n  ```\n\nafter'],
    ['on a wide marker line', '12. ```js\n    BODY\n    ```\n\nafter'],
    ['with a diff attribute', '{.diff}\n```js\nBODY\n```\nafter'],
]) {
    assert.match(scopeOf(source, 'BODY'), /markup\.raw\.code\.carve.*meta\.embedded\.block\.javascript/, name);
    assert.doesNotMatch(scopeOf(source, 'after'), /fenced_code/, name);
}
// A shorter fence line is code and does not end the embedded language.
assert.match(scopeOf('````js\na\n```\nBODY\n````\n', 'BODY'), /meta\.embedded\.block\.javascript/);

// A diff fence with no known language keeps its own opener and closer.
for (const opener of ['```', '````', '````foo', '```` js', '``` "t"']) {
    const ticks = opener.match(/`+/)[0];
    const source = `{.diff}\n${opener}\n+BODY\n${ticks}\nafter`;
    assert.match(scopeOf(source, 'BODY'), /markup\.raw\.code\.carve/, `${opener}: body`);
    assert.doesNotMatch(scopeOf(source, 'after'), /fenced_code/, `${opener}: closer`);
}

// A bare colon line at the cap closes its div, or is text when it closes nothing.
const open = (indent, count) => `${indent}::: note\n`.repeat(count);
for (const [name, lead, indent] of [['top level', '', ''], ['in a list item', '- x\n', '  ']]) {
    const full = lead + open(indent, 64);
    assert.equal(divs(scopeOf(`${full}${indent}TEXT`, 'TEXT')), 64, name);
    assert.equal(divs(scopeOf(`${full}${indent}::::\n${indent}TEXT`, 'TEXT')), 64, `${name}: a bare opener past the cap`);
    assert.equal(divs(scopeOf(`${full}${indent}:::\n${indent}TEXT`, 'TEXT')), 63, `${name}: a bare closer at the cap`);
}
console.log(`TextMate grammar size: ${bytes} bytes; fences and the div cap keep their scopes`);
