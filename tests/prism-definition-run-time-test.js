/**
 * Consecutive definitions share their paragraph verdict. Matching another
 * definition on the next line should not reenter the context validator.
 *
 * Measures growth, not absolute time: the median of paired long/short ratios
 * cancels machine speed and load. 8x more input costs about 9x when linear and
 * over 20x without the shared verdict, so 14x separates them with margin.
 */
import assert from 'node:assert/strict';
import Prism from 'prismjs';

globalThis.Prism = Prism;
await import('../prism/carve.js');

const SHORT = 16384;
const LONG = 131072;
const SAMPLES = 9;
const MAX_GROWTH = 14;

function cpuMs(source) {
    const start = process.cpuUsage();
    Prism.tokenize(source, Prism.languages.carve);
    const elapsed = process.cpuUsage(start);
    return (elapsed.user + elapsed.system) / 1000;
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[sorted.length >> 1];
}

let run = 0;
for (const unit of ['[a]: /u\n', '*[A]: x\n']) {
    // A new text every time: the rules keep their matches of the last ones.
    const input = (size) => `${run++}\n\n${unit.repeat(Math.ceil(size / unit.length))}`.slice(0, size);
    for (let i = 0; i < 3; i++) {
        cpuMs(input(SHORT));
        cpuMs(input(LONG));
    }
    const ratios = [];
    for (let i = 0; i < SAMPLES; i++) ratios.push(cpuMs(input(LONG)) / cpuMs(input(SHORT)));
    const growth = median(ratios);
    assert.ok(growth < MAX_GROWTH, `${JSON.stringify(unit)}: 8x more input cost ${growth.toFixed(2)}x`);
}

console.log('Prism definition runs: near-linear growth');
