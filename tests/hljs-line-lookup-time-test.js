/** An LF document reads as fast as its CRLF copy: no line lookup searches back past its line. */
import assert from 'node:assert/strict';

import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

hljs.registerLanguage('carve', carve);
const run = (source) => hljs.highlight(source, { language: 'carve' }).value;

let runs = 0;
function cpuMs(source) {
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
for (const [name, line] of Object.entries(shapes)) {
    const lf = Array.from({ length: 16000 }, (_, at) => line(at)).join('');
    const crlf = lf.replaceAll('\n', '\r\n');
    assert.equal(run(crlf), run(lf).replaceAll('\n', '\r\n'), name);
    let ratio = Infinity;
    for (let retry = 0; retry < 3 && ratio >= 3; retry++) {
        ratio = Math.min(cpuMs(lf), cpuMs(lf)) / Math.max(1, Math.min(cpuMs(crlf), cpuMs(crlf)));
    }
    assert.ok(ratio < 3, `${name}: LF took ${ratio.toFixed(2)} times its CRLF copy`);
}
console.log('highlight.js line lookups: linear');
