/**
 * highlight.js reads a long run of spaces or tabs in linear time. Two rules
 * scanned the rest of the run from every position in it, and the list marker
 * lookbehinds did so for a run in front of `:`, `|`, `%`, `#`, `>` or a backtick.
 * Lines above a `+`, empty definitions, divs in an item and span attributes had
 * rules that tried every way to split the run.
 */
import assert from 'node:assert/strict';

import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

// Without it highlight.js registers an empty language for a grammar that throws.
hljs.debugMode();
hljs.registerLanguage('carve', carve);

const SIZES = [1000, 4000, 16000, 64000];
const LIMIT = 5;
const blanks = { spaces: ' ', tabs: '\t', mixed: ' \t' };
const shapes = {
    'a blank start': (run) => `${run}x`,
    'text': (run) => `a${run}x`,
    'a line end': (run) => `a${run}`,
    'a dash': (run) => `-${run}x`,
    'a colon': (run) => `:${run}x`,
    'a list item': (run) => `- a${run}x`,
    'a nested item': (run) => `- a\n  - b${run}x`,
    'a table row': (run) => `| a${run}x | b |`,
    'a row in an item': (run) => `- | a${run}x |`,
    'a quote': (run) => `> a${run}x`,
    'a div': (run) => `::: note\na${run}x\n:::`,
    'an item above a plus': (run) => `- a${run}x\n+\nb`,
    'a quote above a plus': (run) => `> a${run}x\n+`,
    'an empty description': (run) => `:${run}\nx`,
    'an empty abbreviation': (run) => `*[A]:${run}`,
    'a bare div in an item': (run) => `- :::${run}`,
    'a div name in an item': (run) => `- ::: x${run}^`,
    'a heading above a snippet': (run) => `# a${run}x\n{$n}: v`,
    'a row above a snippet': (run) => `| a${run}x |\n{$n}: v`,
    'a span attribute': (run) => `a [x]{#i${run}}`,
};
for (const tail of [': b', ':: b', '| b', '%% c', '# b', '= b', '> b', '`c`', '+']) {
    shapes[`text before ${tail}`] = (run) => `a${run}${tail}`;
    shapes[`an item before ${tail}`] = (run) => `- a${run}${tail}`;
}

// CPU time of one call. Every batch reads the same number of characters whatever
// the size, so a short call is not lost in the clock's resolution.
function cpuMs(source, size) {
    const calls = SIZES.at(-1) / size;
    const start = process.cpuUsage();
    for (let i = 0; i < calls; i++) hljs.highlight(source, { language: 'carve' });
    const { user, system } = process.cpuUsage(start);
    return (user + system) / 1000 / calls;
}

// Below this a ratio is noise; quadratic time is far above it at every size.
const FLOOR_MS = 1;

for (const [blank, unit] of Object.entries(blanks)) {
    for (const [name, shape] of Object.entries(shapes)) {
        const source = (size) => shape(unit.repeat(size / unit.length));
        // Compile the matchers before timing.
        for (let i = 0; i < 4; i++) hljs.highlight(source(100), { language: 'carve' });
        for (let i = 1; i < SIZES.length; i++) {
            const [short, long] = [SIZES[i - 1], SIZES[i]];
            // Both sizes are timed next to each other in every attempt, so a machine that
            // slows down midway does not set a fast short call against a slow long one.
            let ratio = Infinity;
            for (let attempt = 0; attempt < 30 && ratio >= LIMIT && !(attempt > 9 && ratio > 2 * LIMIT); attempt++) {
                // Let a burst of other work on the machine pass.
                if (attempt > 2) await new Promise((done) => setTimeout(done, 50));
                const shortMs = cpuMs(source(short), short);
                const longMs = cpuMs(source(long), long);
                ratio = Math.min(ratio, longMs < FLOOR_MS ? 0 : longMs / shortMs);
            }
            assert.ok(ratio < LIMIT, `${blank} in ${name}: ${long} took ${ratio.toFixed(1)} times as long as ${short}`);
        }
    }
}

// The run stays plain text, and the mark behind it keeps its reading.
const html = (source) => hljs.highlight(source, { language: 'carve' }).value;
const run = ' '.repeat(5000);
assert.equal(html(`a${run}x`), `a${run}x`);
assert.equal(html(`a${run}: b`), `a${run}: b`);
assert.equal(html(`-${run}# b`).replaceAll(run, ' '), html('- # b'));
assert.equal(html(`:: a\n:${run}b`).replaceAll(run, ' '), html(':: a\n: b'));
assert.match(html(`- a${run}*b*`), /hljs-bullet.*hljs-strong/);
console.log('highlight.js blank runs: linear');
