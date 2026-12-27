// C2-B-166, C2-B-167 and C2-B-182: what ends a table row, and an alignment mark with a glued part behind it.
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

/** The first of `names` in a scope, as its key. */
const kindOf = (scope, names) => Object.keys(names).find((kind) => names[kind].test(scope)) ?? '';
const TOKENS = { comment: /comment/, align: /table-alignment/, span: /table-span/, pipe: /table-boundary/ };
const SCOPES = { comment: /comment\.line/, align: /table\.alignment/, span: /table\.(?:col|row)span/, pipe: /separator\.table/, header: /operator\.table\.header/ };

/** `source` as [kind, text] pairs for the parts of a table row; neighbors of one kind are joined. */
function parts(pieces) {
    const out = [];
    for (const [kind, text] of pieces) {
        if (out.at(-1)?.[0] === kind) out.at(-1)[1] += text;
        else out.push([kind, text]);
    }
    return out.filter(([kind]) => kind !== '').map(([kind, text]) => [kind, text.trim()]);
}
function prism(source) {
    const pieces = [];
    const walk = (node, scope) => {
        if (typeof node === 'string') pieces.push([kindOf(scope, TOKENS), node]);
        else if (Array.isArray(node)) node.forEach((child) => walk(child, scope));
        else walk(node.content, `${node.type} ${scope}`);
    };
    walk(Prism.tokenize(source, Prism.languages.carve), '');
    return parts(pieces);
}
function highlight(source) {
    const pieces = [];
    const open = [];
    for (const { 0: found, 1: name } of hljs.highlight(source, { language: 'carve' }).value.matchAll(/<span class="([^"]*)">|<\/span>|[^<]+/g)) {
        if (name !== undefined) open.push(name);
        else if (found === '</span>') open.pop();
        else pieces.push([kindOf(open.join(' '), TOKENS), found.replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&quot;', '"').replaceAll('&amp;', '&')]);
    }
    return parts(pieces);
}
const engines = { Prism: prism, 'highlight.js': highlight };
for (const name of ['carve', 'carve.compact']) {
    const tokenize = await textmateLineTokenizer(resolve(`textmate/${name}.tmLanguage.json`));
    // A header cell's `|=` is one scope here.
    engines[name] = (source) => parts(tokenize(source).map(({ scope, text }) => [kindOf(scope, SCOPES), text])).map(([kind, text]) => (kind === 'header' ? ['pipe', text.replace('=', '')] : [kind, text]));
}

function cells(source) {
    const found = [];
    const walk = (node) => {
        if (node === null || typeof node !== 'object') return;
        if (node.type === 'table_cell') found.push(node);
        Object.values(node).forEach(walk);
    };
    walk(parse(source));
    return found;
}

const pipe = ['pipe', '|'];
const align = (mark) => ['align', mark];
const comment = (text) => ['comment', text];
for (const [source, expected] of [
    // A line comment behind the closing pipe or its attribute block.
    ['| A | < | %% note', [pipe, pipe, ['span', '<'], pipe, comment('%% note')]],
    ['| a | b | %%', [pipe, pipe, pipe, comment('%%')]],
    ['| a |{.r} %% n', [pipe, pipe, comment('%% n')]],
    ['| a | {.r} %% n', [pipe, pipe, comment('%% n')]],
    ['| a | {.r}', [pipe, pipe]],
    ['|= a |= b | %% n', [pipe, pipe, pipe, comment('%% n')]],
    ['| a | {.r k="v"} %% n', [pipe, pipe, comment('%% n')]],
    ['| a | {.-r}{#i} %% n', [pipe, pipe, comment('%% n')]],
    ['| a | {:123456789 k=a{b} %% n', [pipe, pipe, comment('%% n')]],
    ['| a | {k="}"} %% n', [pipe, pipe, comment('%% n')]],
    ['| a | {.r}{#i}', [pipe, pipe]],
    ['| a | %% see `b`', [pipe, pipe, comment('%% see `b`')]],
    ['| a | {.r} %% see `b`', [pipe, pipe, comment('%% see `b`')]],
    // The parts of the block follow the mark with or without a space.
    ['|{>.c} a |', [pipe, align('>'), pipe]],
    ['|{>^.c} a |', [pipe, align('>^'), pipe]],
    ['|{>vx} a |', [pipe, align('>v'), pipe]],
    ['|{> vx} a |', [pipe, align('>'), pipe]],
    ['|{?v#i .c} a |', [pipe, align('?v'), pipe]],
    ['|{>k="x y"} a |', [pipe, align('>'), pipe]],
    ['|={>.c}a |', [pipe, align('>'), pipe]],
    // So does the text the block.
    ['|{>}A |{~}B |', [pipe, align('>'), pipe, align('~'), pipe]],
    ['|{>}|', [pipe, align('>'), pipe]],
    ['|{>}{.c} a |', [pipe, align('>'), pipe]],
    // No marks: a part that is none, and a mark in a later block.
    ['|{>v=1} a |', [pipe, pipe]],
    ['|{>#i.c} a |', [pipe, pipe]],
    ['|{.a}{>} a |', [pipe, pipe]],
    ['|{>123} a |', [pipe, pipe]],
    ['|{>.c=1} a |', [pipe, pipe]],
    // A pipe in a quoted value ends the cell.
    ['|{> k="`x|y`"} b |', [pipe, align('>'), pipe]],
    ['|{>k="x|y"} b |', [pipe, pipe, pipe]],
]) {
    assert.notEqual(cells(source).length, 0, source);
    assert.equal(cells(source).filter((cell) => cell.align ?? cell.valign).length, expected.filter(([kind]) => kind === 'align').length, source);
    for (const [name, read] of Object.entries(engines)) assert.deepEqual(read(source), expected, `${name}: ${source}`);
}

// Without a closing pipe that separates, the line is text.
for (const source of ['|= abc', '|= a | b', '|=', '| a | b \\|', '|= a \\|', '| a |%% x', '| a | b | %% note | x', '| a |  {.c} %% n', '| a | {*b*} %% n', '| a | {.é}{.a}', '| `a | {k="`"}{.r}', '| `a | {k="`"} %% n', '| a']) {
    assert.deepEqual(cells(source), [], source);
    for (const [name, read] of Object.entries(engines)) assert.deepEqual(read(source).filter(([kind]) => kind !== 'comment'), [], `${name}: ${source}`);
}
// An escaped backslash escapes no pipe.
for (const [name, read] of Object.entries(engines)) assert.deepEqual(read('| a \\\\|'), [pipe, pipe], name);

// Code that opens in the row and closes in the comment holds the pipe. TextMate reads line by line and takes it for a row.
assert.deepEqual(cells('| `a | %% hi`'), []);
for (const name of ['Prism', 'highlight.js']) assert.deepEqual(engines[name]('| `a | %% hi`').filter(([kind]) => kind !== 'comment'), [], name);

// A `+` line continues a row with a comment, and no text line. A comment behind the `+` line itself makes it text.
const plus = (source) => Prism.tokenize(source, Prism.languages.carve).some((token) => /plus|continuation|table-/.test(`${token.type} ${token.alias}`));
for (const [source, continued] of [['| a | {.r} %% n\n+ b |', true], ['| a | %% n\n+ b |', true], ['| a \\| %% n\n+ b |', false], ['| a |  {.c}\n+ b |', false]]) {
    assert.equal(cells(source).length, continued ? 1 : 0, source);
    assert.equal(plus(source), continued, source);
}

// Nor does such a line host a caption.
for (const [row, hosts] of [['| a | {.r} %% n', true], ['| a |  {.c}', false], ['| a | {*b*}', false]]) {
    assert.equal(JSON.stringify(parse(`${row}\n^ cap`)).includes('caption'), hosts, row);
    assert.equal(/caption/.test(hljs.highlight(`${row}\n^ cap`, { language: 'carve' }).value), hosts, row);
}

// The comment stays its own token, so a table of such rows costs Prism no pass per row.
const time = (rows, source = '| a | b | %% n\n| a %% h | b | %% n\n| a {% h %} | b | {.r}{#i}\n'.repeat(rows / 3)) => {
    const { user } = process.cpuUsage();
    Prism.tokenize(source, Prism.languages.carve);
    return process.cpuUsage().user - user;
};
time(500);
assert.ok(Math.min(time(2000), time(2000)) < 2e6, 'Prism: 2000 rows with a comment take over 2 s');
// Nor does a long line above a `+` line cost a scan per character.
const long = `${'a'.repeat(40000)}\n+ c |`;
assert.ok(Math.min(time(0, long), time(0, long)) < 2e6, 'Prism: a long line above a `+` line takes over 2 s');

console.log('Table rows end where the engine ends them, and glued alignment parts are read');
