// C2-B-109: a bare run closes a code fence at any indent its container owns.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { parse } from '@markup-carve/carve';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const run = (source) => hljs.highlight(source, { language: 'carve' }).value;

/** Whether the last line reads as a heading. */
const engines = {
    Prism: (source) => Prism.tokenize(source, Prism.languages.carve).at(-1).type === 'title',
    'highlight.js': (source) => run(source).endsWith('<span class="hljs-section"># After</span>'),
};
for (const name of ['carve', 'carve.compact']) {
    const tokenize = await textmateLineTokenizer(resolve(`textmate/${name}.tmLanguage.json`));
    engines[name] = (source) => tokenize(source).at(-1).scope.includes('markup.heading');
}

const F = '```';
const indents = ['', ' ', '   ', '    ', '\t'];
const sources = [];
for (const info of ['', 'js', '=html']) {
    for (const open of indents) for (const close of indents) sources.push(`${open}${F}${info}\n${open}*x*\n${close}${F}\n\n# After`);
    for (const close of ['  ', '   ', '     ']) {
        sources.push(`- ${F}${info}\n  *x*\n${close}${F}\n\n# After`, `- a\n\n  ${F}${info}\n  *x*\n${close}${F}\n\n# After`);
    }
}
for (const source of sources) {
    const blocks = parse(source).children.map((block) => block.type);
    assert.equal(blocks.at(-1), 'heading', source);
    for (const [name, heading] of Object.entries(engines)) assert.ok(heading(source), `${name}: ${JSON.stringify(source)}`);
    assert.ok(!run(source).includes('hljs-strong'), source);
    // The container walk reads the closer the same way: the item's own fence is seen.
    const after = `${source}\n\n- ${F}\n  *y*\n`;
    assert.ok(!run(after).includes('hljs-strong'), after);
    assert.ok(!Prism.highlight(after, Prism.languages.carve, 'carve').includes('token strong'), after);
}

// C2-B-111, C2-B-112: a fence on a marker line without a closer runs to the end of its item.
for (const marker of ['- ', '1. ', '- [ ] ', '- - ']) {
    const html = run(`${marker}${F}js\n${' '.repeat(marker === '1. ' ? 3 : marker === '- - ' ? 4 : 2)}*x*\n\n*b*\n\n# After`);
    assert.match(html, /<span class="hljs-code">```js\n +\*x\*<\/span>\n\n<span class="hljs-strong">\*b\*<\/span>/, marker);
}
assert.ok(!run(`text\n- ${F}\n  *x*`).includes('hljs-code'));

// A closer past the opener belongs to its own container.
for (const source of [`- a\n\n  ${F}\n  x\n\n# After\n\n    ${F}\n    *b*\n    ${F}`, `- ${F}js\n  *x*\n\t${F}\n\n# After`]) {
    assert.ok(parse(source).children.some((block) => block.type === 'heading'), source);
    assert.ok(run(source).includes('<span class="hljs-section"># After</span>'), source);
    assert.ok(!run(source).includes('hljs-strong'), source);
    const prism = Prism.highlight(source, Prism.languages.carve, 'carve');
    assert.ok(prism.includes('token title') && !prism.includes('token strong'), source);
}
// Each CRLF is read one way, so a body without its closer costs no backtracking.
{
    const source = `  ${F}\n${'  x\n'.repeat(60)}\n# After\n\n    ${F}\n    y\n    ${F}`.replaceAll('\n', '\r\n');
    const start = process.cpuUsage();
    Prism.tokenize(source, Prism.languages.carve);
    run(source);
    assert.ok(process.cpuUsage(start).user < 2e6, 'CRLF fence body');
}
// Under paragraph text the marker line opens no fence, so its run is a code span.
assert.ok(!run(`text\n- ${F}js\n*x*${F}`).includes('hljs-strong'));

// A body past the closer lookahead keeps its language.
const long = run(`${F}js\n${'console.log("hi");\n'.repeat(2000)}${F}\n\n# After`);
assert.ok(long.includes('language-javascript') && long.endsWith('<span class="hljs-section"># After</span>'));
console.log(`Fence closers: ${sources.length} shapes`);
