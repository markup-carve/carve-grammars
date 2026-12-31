// C2-B-111, C2-B-112: a code fence behind a list marker is code to its closer or to the end of its item.
import assert from 'node:assert/strict';
import { parse } from '@markup-carve/carve';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { growth, scopeAt } from './lib/scopes.js';

const F = '```';
const MARKERS = ['-', '*', '1.', '1)', '12.', 'a.', 'a)', 'i.', 'ii.', 'ii)', 'A. ', 'A)', 'II. ', 'II)', '.', '- -', '- a.', '1. -', 'a. -'];
const has = (node, type) => node !== null && typeof node === 'object'
    && (node.type === type || Object.values(node).some((value) => has(value, type)));

let checked = 0;
/** The body is code, no markup in it is colored, and the text below the item is read again. */
function isCode(source) {
    const tree = parse(source);
    assert.ok(has(tree, 'code_block') || has(tree, 'raw_block'), `carve-js: ${JSON.stringify(source)}`);
    assert.ok(!has(tree, 'strong'), `carve-js: ${JSON.stringify(source)}`);
    for (const text of [source, source.replaceAll('\n', '\r\n')]) {
        assert.match(scopeAt('highlightjs', text, '*strong*'), /^code/, JSON.stringify(text));
        assert.equal(scopeAt('highlightjs', text, '# After'), 'section', JSON.stringify(text));
        checked++;
    }
}

for (const marker of MARKERS) {
    for (const attributes of ['', '{.x}', '{#i k="}"}']) {
        const glued = marker.trimEnd() + attributes + marker.slice(marker.trimEnd().length);
        for (const box of ['', '[ ] ', '[x] ']) {
            for (const info of ['', 'js', ' js', '=html', ' "T"']) {
                const pad = ' '.repeat(marker.length + 1);
                const open = `${glued} ${box}${F}${info}\n${pad}*strong*\n`;
                isCode(`${open}${pad}${F}\n\n# After`);
                isCode(`${open}\n# After`);
                // A run inside a line of the body ends no fence, and neither does a blank line.
                isCode(`${glued} ${box}${F}${info}\n${pad}x ${F} y\n\n${pad}*strong*\n${pad}${F}\n\n# After`);
            }
        }
    }
}
// In a quote the text below it is read again.
for (const marker of ['', ...MARKERS.map((marker) => `${marker} `), '-{.x} ', 'a.{.x} [ ] ']) {
    for (const info of ['', 'js']) {
        const pad = ' '.repeat(marker.length);
        const source = `> ${marker}${F}${info}\n> ${pad}*strong*\n> ${pad}${F}\n\n# After`;
        assert.equal(scopeAt('highlightjs', source, '# After'), 'section', source);
        if (!marker) assert.match(scopeAt('highlightjs', source, '*strong*'), /code/, source);
        checked++;
    }
}
// Items on both sides, a nested item, a tab, a longer run and a closer short of the content.
for (const source of [
    `a. one\nb. ${F}js\n   *strong*\n   ${F}\nc. three\n\n# After`,
    `-{.x} one\n-{.x} ${F}\n  *strong*\n  ${F}\n-{.x} three\n\n# After`,
    `- one\n  -{.x} ${F}\n    *strong*\n    ${F}\n\n# After`,
    `-{.x} ${F}\n\t*strong*\n\t${F}\n\n# After`,
    `a. ${F + F}\n   ${F}\n   *strong*\n   ${F + F}\n\n# After`,
    `a. ${F}\n   *strong*\n ${F}\n\n# After`,
    `text\n\na. ${F}\n   *strong*\n   ${F}\n\n# After`,
    // Only spaces and tabs stand behind a closer, and a letter outside the BMP is one column.
    `a. ${F}\n   ${F}\u00A0\n   *strong*\n   ${F}\n\n# After`,
    `-{k="😀"} a. ${F}\n          *strong*\n          ${F}\n\n# After`,
    `-{k="civil. x"} ${F}\n  *strong*\n  ${F}\n\n# After`,
    `xiv. ${F}\n     *strong*\n     ${F}\n\n# After`,
]) isCode(source);
// Only the mark at the start of the document is no column.
assert.equal(scopeAt('highlightjs', `-{k="\uFEFF"} a. ${F}js\n         *strong*`, '*strong*'), 'strong');
// An open fence ends with its item.
for (const marker of ['a.', '-{.x}']) {
    const source = `${marker} ${F}\n   *code*\n\n*strong*\n`;
    assert.match(scopeAt('highlightjs', source, '*code*'), /^code/);
    assert.equal(scopeAt('highlightjs', source, '*strong*'), 'strong');
}
// A run of Roman letters that is no number opens no item (C2-B-036).
for (const word of ['civil', 'iiii', 'ic']) {
    const source = `${word}. ${F}js\n   *strong*\n`;
    assert.ok(has(parse(source), 'strong'), source);
    assert.equal(scopeAt('highlightjs', source, '*strong*'), 'strong', source);
}
// Its run may open a code span, which ends at the paragraph's end at the latest.
for (const [source, type] of [
    [`civil. ${F}js\n   *strong* here${F}`, 'code'],
    [`  text\na. ${F}js\n   *strong* here${F} x`, 'code'],
    [`civil. ${F}js\n   *strong*\n\nx${F}`, 'strong'],
    [`civil. ${F}js\n   *strong*\n   ${F}\n   x${F}`, 'strong'],
]) {
    assert.equal(has(parse(source), 'strong'), type === 'strong', source);
    assert.match(scopeAt('highlightjs', source, '*strong*'), RegExp(type), source);
}
// Under paragraph text the marker opens no item, so the line opens no fence.
assert.equal(scopeAt('highlightjs', `  text\na. ${F}js\n   *strong*\n   x`, '*strong*'), 'strong');

for (const [name, make] of [
    ['one long body', (n) => `a. ${F}\n${'   x\n'.repeat(n)}`],
    ['many fences', (n) => `-{.x} ${F}\n  x\n`.repeat(n / 4)],
    ['long opener', (n) => `a. ${F}js {.${'a'.repeat(n)}}\n   x\n`],
]) assert.ok(growth('highlightjs', make, 2000) < 5, name);

// A quote decides nothing for the same lines in the next document.
const fresh = () => {
    const instance = hljs.newInstance();
    instance.registerLanguage('carve', carve);
    return (source) => instance.highlight(source, { language: 'carve' }).value;
};
const note = '[^a]: note\n  - [x] foo';
const second = fresh();
second(note.replace(/^/gm, '> '));
assert.equal(second(note), fresh()(note));

// A CSV grammar of the application's own is not written to.
{
    const instance = hljs.newInstance();
    const csv = { name: 'Own CSV', contains: [{ scope: 'number', match: /\d+/ }] };
    instance.registerLanguage('carve', carve);
    instance.registerLanguage('csv', () => csv);
    instance.highlight('1', { language: 'csv' });
    Object.freeze(csv);
    const html = instance.highlight(`# h\n\n${F}csv\n1,a\n${F}`, { language: 'carve' }).value;
    assert.match(html, /hljs-section"># h<.*\n\n.*\n.*hljs-number">1</);
}

// An unquoted value may hold an opening brace, so the sign behind the block is the cell's.
for (const engine of ['highlightjs', 'prism']) {
    for (const attributes of ['{.b}', '{k=a{b}', '{k=a{b}{.c}']) {
        assert.doesNotMatch(scopeAt(engine, `|${attributes} < |`, '<'), /span/, `${engine} ${attributes}`);
        assert.match(scopeAt(engine, `| x | y |\n| a |${attributes} < |`, '<'), /span/, `${engine} ${attributes}`);
        assert.match(scopeAt(engine, `| x | y |\n| a |${attributes} ^ |`, '^'), /span/, `${engine} ${attributes}`);
    }
}
console.log(`highlight.js: ${checked} fences behind list markers`);
