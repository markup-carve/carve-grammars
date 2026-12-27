// A long attribute block at a line start tokenizes in linear time in Prism (carve-grammars#951).
import assert from 'node:assert/strict';
import Prism from 'prismjs';

globalThis.Prism = Prism;
await import('../prism/carve.js');

const tokenize = (source) => Prism.tokenize(source, Prism.languages.carve);

function cpuMs(source) {
    const start = process.cpuUsage();
    tokenize(source);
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
// The grammar caches verdicts by source, so each run gets its own.
const repeated = (unit, count) => cpuMs(`${unit.repeat(count)}${runs++}`);
for (const unit of ['{{ $v }}{.c}{#d} ', '*a*{.c}{#d} ']) {
    repeated(unit, 1000);
    let ratio = Infinity;
    for (let retry = 0; retry < 3 && ratio >= 2; retry++) {
        const short = Math.min(repeated(unit, 1000), repeated(unit, 1000), repeated(unit, 1000));
        ratio = Math.min(repeated(unit, 4000), repeated(unit, 4000)) / (4 * short);
    }
    assert.ok(ratio < 2, `${JSON.stringify(unit)} took ${ratio.toFixed(2)} times a linear baseline`);
}
