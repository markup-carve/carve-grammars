// A long line of braced bold or italic openers without a closer takes linear time in Prism.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import Prism from 'prismjs';

globalThis.Prism = Prism;
await import('../prism/carve.js');

const highlight = (source) => Prism.highlight(source, Prism.languages.carve, 'carve');
let checks = 0;

// A closer stands behind a non-space character and before no letter or digit.
for (const [source, scope, text] of [
    ['x {*a* b\n', 'bold', '*a*'],
    ['x {*a {*b* c\n', 'bold', '*a {*b*'],
    ['x *a*b* c\n', 'bold', null],
    ['x {*a*𝐛 c\n', 'bold', null],
    ['x {/a/ b\n', 'italic', '/a/'],
    ['x {*a*} b\n', 'bold', '{*a*}'],
    ['x {*a\n\nb* c\n', 'bold', null],
]) {
    const html = highlight(source);
    assert.equal(html.replace(/<[^>]*>/g, ''), source, `keeps ${JSON.stringify(source)}`);
    const found = new RegExp(`<span class="token [^"]*${scope}[^"]*">(.*?)</span>`).exec(html);
    assert.equal(found ? found[1] : null, text, `${JSON.stringify(source)}: ${html}`);
    checks += 2;
}

for (const [unit, prefix, suffix] of [['{*a', 'x ', ''], ['{*a', '', ''], ['{/a', 'x ', ''], ['{*a ', 'x ', ''], ['{*a', '> ', ''], ['{*a', '- ', ''], ['{*a', '| ', ' |'], ['{*a', 'x ', '\n\n*b*']]) {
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
    const [small, large] = [time(2400), time(19200)];
    // Eight times the text: linear is 8, quadratic 64.
    assert.ok(large < 20 * Math.max(small, 3), `reads ${JSON.stringify(prefix + unit)} in linear time: ${small.toFixed(1)} and ${large.toFixed(1)} ms`);
    checks++;
}
console.log(`bare-opener-line-time: ${checks} checks passed`);
