/**
 * Prism and highlight.js color single-letter and Roman numeral list markers,
 * and a line holding many of them highlights quickly.
 */
import assert from 'node:assert/strict';

import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);

const highlighters = {
    prism: (source) => Prism.highlight(source, Prism.languages.carve, 'carve'),
    hljs: (source) => hljs.highlight(source, { language: 'carve', ignoreIllegals: true }).value,
};

for (const [name, run] of Object.entries(highlighters)) {
    for (const marker of ['a)', 'i)', 'iv)', 'IV)', 'i.', 'iv.']) {
        const html = run(`${marker} item\n`);
        const colored = [...html.matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map((match) => match[1].trim());
        assert.ok(colored.includes(marker), `${name}: ${marker} is not colored as a marker: ${html}`);
    }
}

function cpuMs(run, source) {
    const start = process.cpuUsage();
    run(source);
    const elapsed = process.cpuUsage(start);
    return (elapsed.user + elapsed.system) / 1000;
}

const LIMIT_MS = 1000;
for (const [name, head, tail, count] of [
    ['prism', ': ', '+', 26],
    ['hljs', '> ', ':: x', 24],
]) {
    const run = highlighters[name];
    const line = (markers) => `${head}${'i) '.repeat(markers)}${tail}\n`;
    // Compile the expressions before timing.
    run(line(4));
    const elapsed = cpuMs(run, line(count));
    assert.ok(elapsed < LIMIT_MS, `${name}: a line of ${count} markers took ${elapsed.toFixed(0)} ms`);
}

console.log('Prism and highlight.js list marker lines: colored and quick');
