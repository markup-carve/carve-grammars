// C2-B-001: a quote in an item may hold a list whose item holds a quote, all on one line. Each marker has its scope.
import assert from 'node:assert/strict';
import { render } from '@markup-carve/carve';
import { engines, growth, scopeAt } from './lib/scopes.js';

let checks = 0;
// The markers in order. Everything else of the line is no marker.
for (const [source, markers] of [
    ['- > - > 1. a', ['-', '-', '1.']],
    ['> - > * a', ['-', '*']],
    ['1. > - > - [x] a', ['1.', '-', '-', '[x]']],
    ['> - > - > A.  a', ['-', '-', 'A.']],
    ['- > - > -{.c} a', ['-', '-', '-']],
    ['- > - > 1. - a - b', ['-', '-', '1.', '-']],
    ['- > - > a - b 1. c', ['-', '-']],
    ['- > a > - b', ['-']],
]) {
    assert.equal((render(source).match(/<li/g) ?? []).length, markers.filter((marker) => marker[0] !== '[').length, `engine: ${source}`);
    for (const name of ['prism', 'highlightjs']) {
        const scopes = engines[name](source);
        assert.equal(scopes.length, source.length);
        const marked = [...source].map((char, i) => (/bullet|list/.test(scopes[i]) && !/attr/.test(scopes[i]) ? char : ' ')).join('');
        assert.deepEqual(marked.trim().split(/ +/), markers, `${name}: ${source}`);
        checks++;
    }
}
for (const name of ['prism', 'highlightjs']) assert.doesNotMatch(scopeAt(name, '> a\n> - > - b', '- b'), /bullet|list/, name);
for (const name of ['prism', 'highlightjs']) {
    for (const [unit, head, tail] of [['- > ', '', 'a'], ['> - ', '', 'a'], ['- ', '- > - > ', 'a'], ['a 1. ', '- > - > ', ''], ['> ', '- > ', 'a']]) {
        const ratio = growth(name, (size) => head + unit.repeat(size) + tail + '\n', 300);
        assert.ok(ratio < 5, `${name}: ${JSON.stringify(unit)} grows ${ratio.toFixed(1)} times faster than the text`);
        checks++;
    }
}
console.log(`second-quote-markers: ${checks + 2} checks passed`);
