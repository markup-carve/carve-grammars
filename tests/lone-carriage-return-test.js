// C2-B-010: a lone CR is not a line end, so no block starts behind it and none ends at it.
import assert from 'node:assert/strict';
import { parse } from '@markup-carve/carve';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { csv, tsv } from '../highlightjs/delimited.mjs';
import { clauseCases } from './lib/clause-cases.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
hljs.registerLanguage('csv', csv);
hljs.registerLanguage('tsv', tsv);
const run = {
    'highlight.js': (source) => hljs.highlight(source, { language: 'carve' }).value,
    Prism: (source) => Prism.highlight(source, Prism.languages.carve, 'carve'),
};
const plain = (html) => html.replace(/<[^>]*>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&');

// A block marker behind a lone CR is text of the paragraph.
for (const block of ['# T', '= T', '- x', '1. x', '> x', '| a |', '***', '```', '::: note', ':: t', '%%% x', '[a]: /u', '*[A]: x', '^ c']) {
    const source = `a\r${block}`;
    assert.deepEqual(parse(source).children.map((node) => node.type), ['paragraph'], JSON.stringify(source));
    for (const [name, highlight] of Object.entries(run)) assert.equal(highlight(source), source.replaceAll('>', highlight('>x').includes('&gt;') ? '&gt;' : '>'), `${name}: ${JSON.stringify(source)}`);
}
// A line goes on past it.
assert.equal(run['highlight.js']('# T\rb'), '<span class="hljs-section"># T\rb</span>');
assert.equal(run['highlight.js']('%% c\rd\nx'), '<span class="hljs-comment">%% c\rd</span>\nx');
assert.match(run.Prism('# T\rb'), /<span class="token title important">.*T\rb<\/span>$/s);
// The CR that belongs to a line end is the last one.
assert.equal(run['highlight.js']('a\r\r\n\r\n# b'), 'a\r\r\n\r\n<span class="hljs-section"># b</span>');
// An embedded language keeps its own line ends, and Carve in Carve reads as Carve.
assert.match(run['highlight.js']('```js\n// a\rx = 1\n```'), /<span class="hljs-comment">\/\/ a<\/span>\rx/);
assert.match(run['highlight.js']('```carve\n# a\rx\n```\n# c\rd'), /hljs-section"># a\rx<\/span>\n.*hljs-section"># c\rd<\/span>$/s);
assert.match(run.Prism('---\n# c\rkey: 1\n---\n# T\rx'), /comment"># c<\/span>\r.*key.*T\rx<\/span>$/s);
assert.match(run.Prism('x\n\n---yaml\n# c\rkey: 1\n---\n# T\rx'), /comment"># c<\/span>\r.*key.*T\rx<\/span>$/s);
// It is text of a CSV or TSV field and ends no header row.
assert.match(run['highlight.js']('```csv\na,b\r"c",d\ne,f\n```'), /hljs-attr">b\r&quot;c&quot;<\/span>.*hljs-attr">d<\/span>\n<span class="hljs-string">e/s);
assert.match(run['highlight.js']('```tsv\na\tb\rc\n```'), /hljs-attr">b\rc<\/span>/);

// A document that holds every control character keeps its lone CR: it is a footnote key, a CRLF alone is not.
const controls = Array.from({ length: 31 }, (_, at) => String.fromCharCode(at + 1)).join('');
assert.match(run['highlight.js'](`${controls}\n\nx [^\r] y`), /hljs-symbol">\[\^\r\]<\/span> y$/);
assert.match(run['highlight.js'](`${controls}\n\nx [^\r\n] y`), /\nx \[\^\r\n\] y$/);

// Every document reads as its copy with another control character in place of the lone CR.
const inputs = [];
(function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (typeof node.input === 'string') inputs.push(node.input);
    for (const value of Object.values(node)) walk(value);
})(clauseCases);
let checked = 0;
for (const input of inputs) {
    // An embedded language has line ends of its own.
    if (/[\r\x10\x11&]|---|```|~~~/.test(input) || input.length > 2000) continue;
    const source = input.replace(/(\n)|( )/g, (match, lineEnd, space, at) => (at % 3 ? match : lineEnd ? '\r' : ' \r'));
    if (!/\r(?!\n)/.test(source)) continue;
    const copy = source.replace(/\r(?!\n)/g, '\x10');
    for (const [name, highlight] of Object.entries(run)) {
        const html = highlight(source);
        assert.equal(html, highlight(copy).replaceAll('\x10', '\r'), `${name}: ${JSON.stringify(source)}`);
        assert.equal(plain(html), name === 'Prism' ? source.replaceAll('\xa0', ' ') : source, `${name}: ${JSON.stringify(source)}`);
    }
    checked++;
}
assert.ok(checked > 500, `${checked} inputs`);

// Its cost grows with the document, in highlight.js also with Carve fences between.
const time = (highlight, source) => {
    const start = process.cpuUsage().user;
    highlight(source);
    return process.cpuUsage().user - start;
};
for (const [name, highlight] of Object.entries(run)) {
    const text = (size) => `# a\rb\n\n- *x*\ry\n\n${name === 'Prism' ? '' : '```carve\n# a\rx\n```\n\n'}`.repeat(size);
    time(highlight, text(50));
    const small = Math.min(time(highlight, text(150)), time(highlight, text(150)));
    assert.ok(Math.min(time(highlight, text(1200)), time(highlight, text(1200))) < small * 8 * 3 + 50000, `${name}: not linear`);
}
{
    // Carve fences four deep, the most highlight.js reads: every level keeps its text.
    let nested = '# a\rb\n';
    for (const fence of ['```', '````', '`````', '``````']) nested = `${fence}carve\n${nested}${fence}\n# b\rc\n`;
    const highlight = run['highlight.js'];
    time(highlight, nested.repeat(100));
    const small = Math.min(time(highlight, nested.repeat(400)), time(highlight, nested.repeat(400)));
    assert.ok(Math.min(time(highlight, nested.repeat(3200)), time(highlight, nested.repeat(3200))) < small * 8 * 3 + 50000, 'nested fences: not linear');
}
console.log(`Lone carriage returns: ${checked} inputs read as text in highlight.js and Prism`);
