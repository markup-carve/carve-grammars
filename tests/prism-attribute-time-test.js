// Attribute blocks take linear time: a long one at a line start in Prism (carve-grammars#951), many on one line in Prism and highlight.js.
import assert from 'node:assert/strict';
import hljs from 'highlight.js';
import Prism from 'prismjs';
import carve from '../highlightjs/carve.mjs';

globalThis.Prism = Prism;
await import('../prism/carve.js');

const tokenize = (source) => Prism.tokenize(source, Prism.languages.carve);

hljs.registerLanguage('carve', carve);

function cpuMs(source, run = tokenize) {
    const start = process.cpuUsage();
    run(source);
    const elapsed = process.cpuUsage(start);
    return (elapsed.user + elapsed.system) / 1000;
}

for (const [name, shape] of [
    ['block at line start', (a) => `{${a}}`],
    ['block glued to a list marker', (a) => `-{${a}} x`],
    ['block glued to a bare dot', (a) => `.{${a}} . a`],
]) {
    const short = shape('a'.repeat(2000));
    const long = shape('a'.repeat(16000));
    tokenize(short);
    tokenize(long);

    let ratio = Infinity;
    for (let retry = 0; retry < 3 && ratio >= 3; retry++) {
        const samples = { short: [], long: [] };
        for (let round = 0; round < 6; round++) {
            const order = round % 2 ? [['long', long], ['short', short]] : [['short', short], ['long', long]];
            for (const [size, source] of order) samples[size].push(cpuMs(source));
        }
        ratio = Math.min(...samples.long) / (8 * Math.min(...samples.short));
    }

    assert.ok(ratio < 3, `${name}: tokenization took ${ratio.toFixed(2)} times a linear baseline`);
    console.log(`Prism ${name}: ${ratio.toFixed(2)} times linear baseline`);
}

// Many blocks on one line: neither the line nor the runs before a block are read again for it.
let runs = 0;
for (const [engine, run] of [['Prism', tokenize], ['highlight.js', (source) => hljs.highlight(source, { language: 'carve' })]]) {
    // The grammars cache verdicts by source, so each run gets its own.
    const repeated = (unit, count) => cpuMs(`${unit.repeat(count)}${runs++}`, run);
    for (const unit of ['{{ $v }}{.c}{#d} ', '*a*{.c}{#d} ']) {
        repeated(unit, 500);
        let ratio = Infinity;
        for (let retry = 0; retry < 3 && ratio >= 2; retry++) {
            const short = Math.min(repeated(unit, 500), repeated(unit, 500), repeated(unit, 500));
            ratio = Math.min(repeated(unit, 2000), repeated(unit, 2000)) / (4 * short);
        }
        assert.ok(ratio < 2, `${engine}, ${JSON.stringify(unit)}: ${ratio.toFixed(2)} times a linear baseline`);
        console.log(`${engine} ${unit}: ${ratio.toFixed(2)} times linear baseline`);
    }
}
