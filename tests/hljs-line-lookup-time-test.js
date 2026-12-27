/** An LF document reads as fast as its CRLF copy: no line lookup searches back past its line. */
import assert from 'node:assert/strict';

import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const engines = {
    'highlight.js': (source) => hljs.highlight(source, { language: 'carve' }).value,
    Prism: (source) => Prism.highlight(source, Prism.languages.carve, 'carve'),
};

let runs = 0;
function cpuMs(run, source) {
    // The grammar caches verdicts by source, so each run gets its own.
    const fresh = `${source}\nrun ${runs++}`;
    const start = process.cpuUsage();
    run(fresh);
    const { user, system } = process.cpuUsage(start);
    return (user + system) / 1000;
}

const shapes = {
    sections: (at) => `## Section ${at}\n\nSome text here.\n\n`,
    definitions: (at) => `[ref${at}]: /url${at}\n`,
};
for (const [engine, run] of Object.entries(engines)) for (const [name, line] of Object.entries(shapes)) {
    const lf = Array.from({ length: 16000 }, (_, at) => line(at)).join('');
    const crlf = lf.replaceAll('\n', '\r\n');
    assert.equal(run(crlf), run(lf).replaceAll('\n', '\r\n'), name);
    let ratio = Infinity;
    for (let retry = 0; retry < 3 && ratio >= 3; retry++) {
        ratio = Math.min(cpuMs(run, lf), cpuMs(run, lf)) / Math.max(1, Math.min(cpuMs(run, crlf), cpuMs(run, crlf)));
    }
    assert.ok(ratio < 3, `${engine}, ${name}: LF took ${ratio.toFixed(2)} times its CRLF copy`);
}
console.log('Line lookups in highlight.js and Prism: linear');
