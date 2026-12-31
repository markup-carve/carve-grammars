/**
 * highlight.js reads a long quoted line, title or table row of unclosed openers
 * in linear time. Each opener once searched the rest of the line for its closer.
 */
import assert from 'node:assert/strict';

import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

hljs.registerLanguage('carve', carve);
const run = (source) => hljs.highlight(source, { language: 'carve', ignoreIllegals: true }).value;

function cpuMs(source) {
    const start = process.cpuUsage();
    run(source);
    const elapsed = process.cpuUsage(start);
    return (elapsed.user + elapsed.system) / 1000;
}

const limit = 2.5;
for (const [prefix, unit, suffix = ''] of [
    ['> ', 'a *b '], ['> ', 'a /b '], ['> ', 'a _b '], ['> ', 'a {=b '], ['> ', 'a {~b '], ['> ', 'a {% '],
    ['= ', 'a *b '], ['| ', 'a *b ', '|'], ['| ', 'a {=b ', '|'],
]) {
    const line = (size) => prefix + unit.repeat(Math.ceil(size / unit.length)) + suffix;
    const short = line(8192);
    const long = line(65536);
    run(short);
    let ratio = Infinity;
    for (let retry = 0; retry < 3 && ratio >= limit; retry++) {
        const samples = { short: [], long: [] };
        for (let round = 0; round < 3; round++) {
            samples.short.push(cpuMs(short));
            samples.long.push(cpuMs(long));
        }
        ratio = Math.min(...samples.long) / (8 * Math.min(...samples.short));
    }
    assert.ok(ratio < limit, `${JSON.stringify(prefix + unit)} took ${ratio.toFixed(2)} times a linear baseline`);
}
console.log('highlight.js quoted openers: linear on one long line');

// One search answers for the openers in front of the closer it found, not for those behind it or in the next cell.
const strong = (text) => `<span class="hljs-strong">${text}</span>`;
for (const [source, bold] of [
    ['> a *b *c', []],
    ['> a *b c* *d* *e', ['*b c*', '*d*']],
    ['> a *b\n> *c* *d', ['*c*']],
    ['= a *b * c* *d', ['*b * c*']],
    ['| a *b | c* | *d* |', ['*d*']],
    ['| a *b \\| c* *d |', ['*b <span class="hljs-symbol">\\|</span> c*']],
    ['| {*a | b*} {*c*} |', ['{*c*}']],
]) {
    const html = run(source);
    for (const text of bold) assert.ok(html.includes(strong(text)), `${JSON.stringify(source)}: ${text} is bold in ${html}`);
    assert.equal(html.split('hljs-strong').length - 1, bold.length, `${JSON.stringify(source)}: ${html}`);
}
console.log('highlight.js quoted openers: bold ends in its own line and cell');
