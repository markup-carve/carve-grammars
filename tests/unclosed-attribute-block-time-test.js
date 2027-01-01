// A long line of attribute blocks without a closing brace takes linear time, and
// an opener inside a broken block still opens the valid block that it starts.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import carveHljs from '../highlightjs/carve.mjs';

const require = createRequire(import.meta.url);
const Prism = require('prismjs');
globalThis.Prism = Prism;
await import('../prism/carve.js');
const hljs = require('highlight.js');
hljs.registerLanguage('carve', carveHljs);

const grammars = {
    Prism: (source) => Prism.highlight(source, Prism.languages.carve, 'carve'),
    'highlight.js': (source) => hljs.highlight(source, { language: 'carve' }).value,
};
const plain = (html) => html.replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
let checks = 0;

for (const [name, highlight] of Object.entries(grammars)) {
    // `#t` is a tag, but not inside a valid block, which is one literal atom (C2-I-035).
    for (const [source, tags] of [
        ['x {a=b #t\n', 1],
        ['x {a=b #t}\n', 0],
        ['x {a={b="y" #t}\n', 0],
        ['x {a={b={c="y" #t}\n', 0],
        ['x {.x{c={a=b #t}\n', 0],
        ['x {a=x{b=c #t} d}\n', 0],
        ['x {a="{b=1 #t}" !\n', 0],
        ['x \\{a={b=1 #t} d\n', 0],
        ['x {a={b={c=d #t\n', 1],
    ]) {
        const html = highlight(source);
        assert.equal(plain(html), source, `${name} keeps ${JSON.stringify(source)}`);
        assert.equal((html.match(/>#t</g) ?? []).length, tags, `${name}: ${JSON.stringify(source)}: ${html}`);
        checks += 2;
    }
    for (const [source, scope, count] of [
        ['x {_a=b {_c=d e_} f\n', /emphasis|underline/, 1],
        ['x {_a=b\n\n{_c_} d\n', /emphasis|underline/, 1],
        ['x {#a b=c d#} e\n', /comment/, 1],
        ['x {#i b=c {#i b=c\n', /comment|emphasis/, 0],
    ]) {
        const html = highlight(source);
        assert.equal(plain(html), source, `${name} keeps ${JSON.stringify(source)}`);
        assert.equal((html.match(new RegExp(`class="[^"]*(?:${scope.source})`, 'g')) ?? []).length, count, `${name}: ${JSON.stringify(source)}: ${html}`);
        checks += 2;
    }
    for (const [unit, prefix, suffix] of [['{a=', '|', ' |'], ['{=', '|', ' |'], ['{a=', 'x ', ''], ['{a=', '> | ', ' |'], ['{.a b=', '|', ' |'], ['{a={a="', '|', ' |'], ['{a=', '|', '" |'],
        ['{_a=', 'x ', ''], ['{_a=', '> ', ''], ['{_a=', 'x ', ' y\n\n{_z_}'], ['{#i b=', 'x ', ''], ['{#i b=', '', '']]) {
        const time = (length) => {
            const source = `${prefix}${unit.repeat(length / unit.length)}${suffix}\n`;
            let best = Infinity;
            for (let run = 0; run < 3; run++) {
                const start = performance.now();
                highlight(source);
                best = Math.min(best, performance.now() - start);
            }
            return best;
        };
        time(1000);
        const [small, large] = [time(6000), time(48000)];
        // Eight times the text: linear is 8, quadratic 64.
        assert.ok(large < 24 * Math.max(small, 3), `${name} reads ${JSON.stringify(prefix + unit)} in linear time: ${small.toFixed(1)} and ${large.toFixed(1)} ms`);
        checks++;
    }
}
// A braced comment and a braced underline are no broken blocks.
for (const [source, scope] of [['> a <b:c> {#x#} d\n', 'comment'], ['x {_a b_} c\n', 'emphasis']]) {
    assert.match(grammars['highlight.js'](source), new RegExp(scope), source);
    checks++;
}
console.log(`unclosed-attribute-block-time: ${checks} checks passed`);
