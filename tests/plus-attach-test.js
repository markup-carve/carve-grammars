// The `+` that attaches the next block to a list item or quote
// (C2-B-059, markup-carve/carve#7679): a lone `+` at column 0 directly under
// the host, and a marker line whose content is only `+`. Every refused shape
// below reads as text in carve-js; the grammars keep it unscoped.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const tokenizeTextMate = await textmateLineTokenizer(resolve('textmate/carve.tmLanguage.json'));
const tokenizeCompact = await textmateLineTokenizer(resolve('textmate/carve.compact.tmLanguage.json'));

function prismLeaves(source) {
    const out = [];
    const visit = (node, types) => {
        if (typeof node === 'string') out.push([types, node]);
        else if (Array.isArray(node)) node.forEach((child) => visit(child, types));
        else visit(node.content, [...types, node.type]);
    };
    visit(Prism.tokenize(source, Prism.languages.carve), []);
    return out;
}
function hljsLeaves(source) {
    const html = hljs.highlight(source, { language: 'carve' }).value;
    const out = [];
    const stack = [];
    for (const [, open, close, text] of html.matchAll(/<span class="([^"]*)">|(<\/span>)|([^<]+)/g)) {
        if (open !== undefined) stack.push(open.replace(/^hljs-/, ''));
        else if (close) stack.pop();
        else out.push([[...stack], text]);
    }
    return out;
}

// How many `+` characters each surface scopes as the attach marker.
const ENGINES = {
    TextMate: (source) => tokenizeTextMate(source)
        .filter(({ scope, text }) => text === '+' && scope.includes('punctuation.definition.list.continuation.carve')).length,
    'TextMate compact': (source) => tokenizeCompact(source)
        .filter(({ scope, text }) => text === '+' && scope.includes('punctuation.definition.list.continuation.carve')).length,
    Prism: (source) => prismLeaves(source).filter(([types, text]) => text === '+' && types.includes('plus-attach')).length,
    'highlight.js': (source) => hljsLeaves(source).filter(([scopes, text]) => text === '+' && scopes.at(-1) === 'punctuation').length,
};

let count = 0;
const check = (source, expected, label) => {
    for (const [engine, attached] of Object.entries(ENGINES)) {
        assert.equal(attached(source), expected, `${engine}: ${label}: ${JSON.stringify(source)}`);
        count++;
    }
};

// Standalone plus directly under the host (P1, P3).
check('- a\n+\ntext\n', 1, 'paragraph under a bullet item');
check('- a\n+\n```\nx\n```\n', 1, 'fence under a bullet item');
check('- a\n+\n| a |\n', 1, 'table under a bullet item');
check('10. a\n+\nb\n', 1, 'wide ordered item');
check('- [ ] a\n+\nb\n', 1, 'task item');
check('- a\n  b\n+\nc\n', 1, 'item continued on an indented line');
check('- - a\n+\nb\n', 1, 'nested item');
check('> a\n+\nb\n', 1, 'quote');
check('> a\nlazy\n+\nb\n', 1, 'quote with a lazy line');
check('- first\n+\n> second\n', 1, 'quote under an item');
check(`- a\n${'  b\n'.repeat(65)}+\nc\n`, 1, 'item continued on 65 lines');

// Marker-line plus (P2).
check('- +\ntext\n', 1, 'bullet marker line');
check('1. +\nx\n', 1, 'ordered marker line');
check('- [ ] +\n```\nx\n```\n', 1, 'task marker line');
check('-{.x} +\ntext\n', 1, 'marker line with a glued attribute block');
check('> - +\n> text\n', 1, 'quoted marker line');

// Refused: these read as text (P3, P6).
check('- a\n\n+\ntext\n', 0, 'blank line above');
check('> a\n>\n+\nb\n', 0, 'quote-marks-only line above');
check('+\nx\n', 0, 'line 1, no host');
check('Some\n+\nmore\n', 0, 'paragraph, no host');
check('# H\n+\nmore\n', 0, 'heading, no host');
check('  +\ntext\n', 0, 'indented plus');
check('```\n+\n```\n', 0, 'plus inside a fence');
check('- a\n  ```\n  +\n  ```\n', 0, 'plus inside a fence in an item');
check('- a\n+\ntext\n+\nmore\n', 1, 'a second plus inside the region');
check('- a +\n', 0, 'plus after item text');
check('- +a\n', 0, 'plus glued to text');
check('- a\n```\nx\n```\n+\ny\n', 0, 'a column-0 fence ended the item');
check('Some\n- +\nnext\n', 0, 'marker line under a paragraph is text');
check('>no space\n+\n', 0, 'glued quote text is no quote host');
check('-\titem\n+\n', 0, 'tab after list marker is no item host');

// The attached block keeps its own scopes.
const fence = tokenizeTextMate('- a\n+\n```\nx\n```\n').find(({ text }) => text === 'x');
assert.ok(fence.scope.includes('markup.raw.code.carve'), 'TextMate: attached fence body is code');
count++;

console.log(`plus attach: ${count} assertions passed`);
