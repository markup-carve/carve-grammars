// C2-B-172, C2-B-173: a `^` colors as a span mark only where it joins the cell above it.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { render } from '@markup-carve/carve';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const count = (text, pattern) => (text.match(pattern) ?? []).length;
const exact = {
    'highlight.js': (source) => count(hljs.highlight(source, { language: 'carve' }).value, /hljs-table-span">[ \t]*\^/g),
    Prism: (source) => count(Prism.highlight(source, Prism.languages.carve, 'carve'), /token table-span">[ \t]*\^/g),
};
const textMate = {};
for (const name of ['carve', 'carve.compact']) {
    const tokenize = await textmateLineTokenizer(resolve(`textmate/${name}.tmLanguage.json`));
    textMate[name] = (source) => tokenize(source).filter(({ scope }) => /table\.rowspan/.test(scope)).length;
}
const joined = (source) => [...render(source).matchAll(/rowspan="(\d+)"/g)].reduce((sum, [, span]) => sum + Number(span) - 1, 0);

// A TextMate row knows only whether it is the first one, so the shapes it reads apart stand on their own.
const everywhere = [
    ['| ^ | b |', 0], ['|^|', 0], ['| a | b |\n| ^ | c |', 1], ['| a | b |\n| ^ | ^ |', 2], ['| ^ |\n| ^ |', 1],
    ['| a |\n\n| ^ |', 0], ['| a |\ntext\n| ^ |', 0], ['text\n| ^ | b |', 0], ['| a |\n+ b |\n| ^ |', 1], ['| a |\n%% c\n| ^ |', 1],
    ['| a | b |\n| x \\\\\\| ^ | ^ |', 1], ['| a | b |\n| x \\\\\\\\\\| ^ | c |', 0], ['| a | b |\n| x \\\\| ^ |', 1],
    ['::: note\n| ^ |\n| ^ |\n:::', 1], ['- x\n\n  | ^ | b |\n  | ^ | c |', 1], ['| a |\r\n| ^ |', 1], ['| `x|y` | b |\n| ^ | ^ |', 2],
];
const byColumn = [
    ['| a |\n| ^ | ^ |', 1], ['| a | < |\n| ^ | ^ |', 0], ['| a | < |\n| ^ | b |', 0], ['|= a |= b |\n| ^ | c |', 0], ['|= a | b |\n| ^ | c |', 1],
    ['| a | b |\n| ^ | < |\n| ^ | ^ |', 3], ['| a | b |\n| c |\n| d | ^ |', 0], ['> | ^ |\n> | ^ |', 1], ['> | a |\n| ^ |', 0], ['| a |\n+ b | c |\n| x | ^ |', 1],
    ['| a |\n{.x}\n| ^ |', 0], ['> > | a |\n> | ^ |', 0],
    // An alignment mark outside braces is text or a span mark (C2-B-171, C2-B-182).
    ['|a|< |\n|^|^|', 0], ['|= a |= b |\n|< ^ | c |', 0], ['|a|{.x k="}"}<|\n|^|^|', 0],
    // A mark that joins adds no cell to a head row (C2-B-174).
    ['|= a |= b |\n| ^ |= c |', 1], ['|= a |= b |\n| ^ | ^ |', 0], ['|= a |= b |\n|= c | < |\n| ^ | ^ |', 0], ['|= a |= b |\n| ^ |= c |\n| ^ | d |', 1],
    // The declared head decides over the header cells (C2-B-186, C2-B-210).
    ['{header-rows=0}\n|= a |\n| ^ |', 1], ['{header-rows=1}\n| a |\n| ^ |\n| ^ |', 1], ['{.x header-rows}\n| a |\n| ^ |', 0], ['{header-rows="2"}\n{.x}\n%% c\n| a |\n+ b |\n| ^ |\n| ^ |', 1],
    ['{header-rows=x}\n|= a |\n| ^ |', 0], ['{header-rows=1 header-rows=0}\n|= a |\n| ^ |', 1], ['{title="header-rows=0"}\n|= a |\n| ^ |', 0], ['> {header-rows=0}\n> |= a |\n> | ^ |', 1],
    ['{header-rows=0}\n\n|= a |\n| ^ |', 0], ['text\n{header-rows=0}\n|= a |\n| ^ |', 0], ['# T\n{header-rows=0}\n|= a |\n| ^ |', 1],
    ['[r]: /u\n{header-rows=2}\n|= a |\n| ^ |', 1], ['*[AB]: abbr\n{header-rows=2}\n|= a |\n| ^ |', 1], ['{{ inc.crv }}\n{header-rows=2}\n|= a |\n| ^ |', 1], ['***\n{header-rows=2}\n|= a |\n| ^ |', 1],
    ['text\n# T\n{header-rows=2}\n|= a |\n| ^ |', 0], ['{header-rows=2} {.b}\n|= a |\n| ^ |', 0], ['{header-rows=2 "x"}\n|= a |\n| ^ |', 0], [':: t\n:  {header-rows=2}\n   |= a |\n   | ^ |', 1],
    // A code span may start right behind an escaped backtick.
    ['| a | b |\n| \\``x|y` | ^ |', 1],
    // The attributes of a row may hold pipes and braces in quotes.
    ['| a | {title="x|y"}\n| ^ |', 1], ['| a |{k="}"}\n| ^ |', 1], ['| a | {title="x|y"} %% c\n| ^ |', 1], ['| a | {title="x|y"} | b |\n| ^ | c | ^ |', 2],
    // A continuation row without a row above it is text.
    ['+ a |\n| ^ |', 0],
];
const onMarkerLines = [
    ['- | ^ |', 0], ['- | a |\n  | ^ |', 1], ['- | a |\n| ^ |', 0], ['- | a |\n- | ^ |', 0], ['- [ ] | a |\n  | ^ |', 1],
];
// Prism reads no row there.
const inItemsOfQuotes = [['> - | a |\n>   | ^ |', 1], ['- > | a |\n  > | ^ |', 1]];
for (const [shapes, engines] of [[everywhere, { ...exact, ...textMate }], [byColumn, exact], [onMarkerLines, exact], [inItemsOfQuotes, { 'highlight.js': exact['highlight.js'] }]]) {
    for (const [source, marks] of shapes) {
        assert.equal(joined(source), marks, `engine: ${JSON.stringify(source)}`);
        for (const [name, found] of Object.entries(engines)) assert.equal(found(source), marks, `${name}: ${JSON.stringify(source)}`);
    }
}

// The rows of one table are read once, also where many marks share a line.
const time = (run, source) => {
    const start = process.cpuUsage().user;
    run(source);
    return process.cpuUsage().user - start;
};
for (const [name, run] of Object.entries(exact)) {
    const documents = (size) => [`| a |\n${'| ^ |\n'.repeat(size)}`, `|${' a |'.repeat(size)}\n|${' ^ |'.repeat(size)}`, `|${' a |'.repeat(size)}\n${'+ b |\n'.repeat(size)}| ^ |`];
    documents(100).forEach(run);
    documents(1000).forEach((source, i) => {
        const small = Math.min(time(run, source), time(run, `${source} `));
        const large = documents(8000)[i];
        assert.ok(Math.min(time(run, large), time(run, `${large} `)) < small * 8 * 4 + 50000, `${name}: not linear`);
    });
}
console.log(`Row span marks: ${everywhere.length + byColumn.length + onMarkerLines.length + inItemsOfQuotes.length} shapes`);
