/**
 * highlight.js: the first highlighted document does not make V8 compile the rules of a whole mode as one regex
 * (carve-grammars#1247). Such a regex held up to 290,000 characters and took seconds. V8 compiles a regex on its
 * first run, so this looks at every regex that runs, which no machine load can change.
 */
import assert from 'node:assert/strict';

import hljs from 'highlight.js/lib/common';
import carve from '../highlightjs/carve.mjs';

hljs.registerLanguage('carve', carve);
const documents = {
    small: 'Hello *world* and /more/.\n\n- item\n',
    blocks: '---\ntitle: x\n---\n\n# Heading {#id}\n\nText with `code`, [a](b), {=mark=} and "quotes".\n\n> quote *b*\n> - item\n\n'
        + '1. one\n   - two\n\n|= a |= b |\n| c | d |\n\n::: note\n*Hi*[^1]\n:::\n\n```js\nlet a = 1\n```\n\n[^1]: Foot *note*\n',
};
const LIMIT = 100_000;
const exec = RegExp.prototype.exec;
for (const [name, source] of Object.entries(documents)) {
    let longest = 0;
    let ran = 0;
    RegExp.prototype.exec = function (text) {
        ran++;
        longest = Math.max(longest, this.source.length);
        return Reflect.apply(exec, this, [text]);
    };
    try {
        assert.match(hljs.highlight(source, { language: 'carve' }).value, /hljs-/);
    } finally {
        RegExp.prototype.exec = exec;
    }
    assert.ok(ran > 100, 'the regexes that ran were seen');
    assert.ok(longest < LIMIT, `${name}: a regex of ${longest} characters ran, the limit is ${LIMIT}`);
}
console.log('highlight.js first run: no regex joins the rules of a whole mode');
