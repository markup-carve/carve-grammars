// C2-B-111, C2-B-112: item markers, fences and headings below notes, quotes, divs and descriptions are read as carve-js reads them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from '@markup-carve/carve';
import { growth, engines } from './lib/scopes.js';

const F = '```';
const KINDS = {
    marker: { highlightjs: /bullet/, prism: /(?<!-)\blist\b|\bitem-marker\b|letter-list-marker/ },
    code: { highlightjs: /\bcode\b/, prism: /\bcode\b|code-block|code-lines/ },
    strong: { highlightjs: /strong/, prism: /bold/ },
    heading: { highlightjs: /section/, prism: /\btitle(?!-)/ },
    comment: { highlightjs: /comment/, prism: /comment/ },
};
const has = (node, type) => node !== null && typeof node === 'object'
    && (node.type === type || Object.values(node).some((value) => has(value, type)));

let checked = 0;
/** `⟦x⟧` marks the probed text. The first character of each has `kind`, or no kind but those in `not`. */
function check(marked, kind, not = false) {
    const at = marked.indexOf('⟦');
    const source = marked.replace(/[⟦⟧]/g, '');
    for (const engine of ['highlightjs', 'prism']) {
        const scope = engines[engine](source)[at];
        const message = `${engine}: ${JSON.stringify(marked)} is ${not ? 'not ' : ''}${kind}, got "${scope}"`;
        if (not) assert.doesNotMatch(scope, KINDS[kind][engine], message);
        else assert.match(scope, KINDS[kind][engine], message);
        checked++;
    }
}
const isText = (marked, kind) => check(marked, kind, true);

// A note's first line is no item that the next line continues.
check('[^1]: - a\n⟦-⟧ x', 'marker');
check('[^1]: - a\n⟦1.⟧ x', 'marker');
check('[^1]: 1. a\n⟦1.⟧ b', 'marker');
check('[^1]: a. a\n⟦b.⟧ b', 'marker');
check('[^1]: - a\n\n⟦-⟧ x', 'marker');
check('- >\n  ⟦2.⟧ z', 'marker');
check(':: t\n: - d\n⟦a.⟧ x', 'marker');
check(`:: t\n: - d\n⟦A.⟧{.x}  ${F}\n        *s*\n        ${F}`, 'marker');
isText(':: t\n: d\n⟦a.⟧ x', 'marker');
check('> ⟦-⟧{.x} z', 'marker');
check('- [ ] > # h\n⟦-⟧ [ ] z', 'marker');
check('> - x\n> ⟦-⟧ z', 'marker');
check('a. ::: note\n   ⟦1.⟧ x\n   :::\n', 'marker');

// Text of the paragraph above, not an item.
isText('[^1]: n\n⟦1.⟧ [ ] z', 'marker');
isText('{% c %}\n⟦1.⟧ [ ] z', 'marker');
isText('{% c %}\n⟦a.⟧{.x} z', 'marker');
isText('text\n⟦1.⟧ z', 'marker');
isText('+ x\n⟦(1)⟧ y', 'marker');

// Headings after a closed div, and text while the div is open.
check('a. ::: note\n   x\n   :::\n⟦#⟧ h', 'heading');
isText('a. ::: note\n   x\n⟦#⟧ h', 'heading');
check('> - ```\n>   *s*\n>   ```\n> ⟦#⟧ h', 'heading');

// `(a)` and `+` open no item, so no fence stands behind them.
check(`(a) ${F}\n    ⟦*s*⟧\n    ${F}`, 'strong');
check(`+ ${F}\n  ⟦*s*⟧\n\n*s*`, 'strong');
check(`(a) ⟦${F}⟧\nw *s* ${F}`, 'code');

// A comment over a fence run opens no fence.
check(`⟦{%⟧ ${F}\nx %}\n*s*`, 'comment');
check(`{% ${F}\nx %}\n⟦*s*⟧`, 'strong');

// A `>` in a task box or an attribute value quotes nothing.
check(`-{k=">"} ${F}js\n  ⟦*s*⟧\n  ${F}`, 'code');
check(`- [>] ${F}js\n      ⟦*s*⟧\n      ${F}`, 'code');
// A quote at the margin ends the fence that an item's quote holds.
check(`- ***\n  > ${F}\n> ⟦*s*⟧\n> ${F}`, 'strong');

// C2-B-166: a pipe in the row's attributes is no cell boundary, one in a comment is.
check('| a |{k="x|y"}\n⟦-⟧ hi', 'marker');
check('| a | {k="x|y"} %% c\n⟦-⟧ hi', 'marker');
isText('| a |{k="x|y"} %% p|q\n⟦-⟧ hi', 'marker');
check('| a `|{k="x`|y"}\n⟦-⟧ hi', 'marker');

// C2-B-238: a leaf extension ends at the matching bracket.
isText('::note[a][b]\n⟦#⟧ h', 'heading');
isText('::note[\\`x]`]\n⟦#⟧ h', 'heading');
isText('::note[a ] c]\n⟦#⟧ h', 'heading');
isText('::note[a](b)\n⟦#⟧ h', 'heading');
check('::note[a [b] c]\n⟦#⟧ h', 'heading');
check('::note[`]`]{.x}\n⟦#⟧ h', 'heading');

// C2-B-236: a snippet definition holds no id.
isText('{$v #x}: a\n⟦#⟧ h', 'heading');
isText('{$v}{#x}: a\n⟦#⟧ h', 'heading');
isText('{$v }: a\n⟦#⟧ h', 'heading');
check('{$v .x k="}"}{.y}: a\n⟦#⟧ h', 'heading');

isText('{#k}\n{$v}: a\n⟦#⟧ h', 'heading');
isText('{.x}\n{#k}\n{.y}\n{$v}: a\n⟦#⟧ h', 'heading');
check('{.k}\n{$v}: a\n⟦#⟧ h', 'heading');
check('{k="a #b" c=d#e}\n{$v}: a\n⟦#⟧ h', 'heading');
check('{$v a={b}: x\n⟦#⟧ h', 'heading');
check('{$v :abcdefghi}: x\n⟦#⟧ h', 'heading');

const MARKERS = ['-', '*', '1.', '1)', 'a.', 'a)', 'A.', 'i.', 'I.', '- -', '- 1.', 'a. -'];
const CONTAINERS = {
    '': (lines) => lines,
    'quote': (lines) => lines.map((line) => `> ${line}`),
    'description': (lines) => [':: t', ...lines.map((line, index) => (index === 0 ? ': ' : '  ') + line)],
    'note': (lines) => lines.map((line, index) => (index === 0 ? '[^1]: ' : '      ') + line),
    'div': (lines) => ['::: note', ...lines, ':::'],
};
const isCode = (source) => {
    const tree = parse(source);
    return (has(tree, 'code_block') || has(tree, 'raw_block')) && !has(tree, 'strong');
};

for (const [container, wrap] of Object.entries(CONTAINERS)) {
    for (const marker of MARKERS) {
        for (const attributes of ['', '{.x}']) {
            for (const box of ['', '[ ] ']) {
                for (const info of ['', 'js', '=html']) {
                    for (const closed of [true, false]) {
                        const pad = ' '.repeat(`${marker} `.length);
                        const lines = [`${marker}${attributes} ${box}${F}${info}`, `${pad}⟦*s*⟧`, ...(closed ? [pad + F] : [])];
                        const marked = wrap(lines).join('\n');
                        if (isCode(marked.replace(/[⟦⟧]/g, ''))) check(marked, 'code');
                    }
                }
            }
        }
    }
    for (const bare of [`${F}\n⟦*s*⟧\n${F}`, `${F}js\n⟦*s*⟧`]) {
        const marked = wrap(bare.split('\n')).join('\n');
        if (isCode(marked.replace(/[⟦⟧]/g, ''))) check(marked, 'code');
    }
}
assert.ok(checked > 1000, `${checked} checks`);

// Both grammars read the blocks with the same function.
const scanner = (file) => {
    const source = readFileSync(file, 'utf8').split('\n');
    const start = source.findIndex((line) => /function blockScanner\(/.test(line));
    const indent = /^\s*/.exec(source[start])[0];
    const end = source.findIndex((line, index) => index > start && line === `${indent}}`);
    assert.ok(start > 0 && end > start + 50, file);
    return source.slice(start, end + 1).map((line) => line.trim()).join('\n');
};
assert.equal(scanner('prism/carve.js'), scanner('highlightjs/carve.js'), 'blockScanner is the same function in both files');

const SOURCES = {
    'notes and items': (size) => '[^1]: - a\n- x\n'.repeat(size),
    'open fences behind markers': (size) => `- ${F}\n  *s*\n\nx\n\n`.repeat(size),
    'quoted fences behind markers': (size) => `> - ${F}\n>   *s*\n>   ${F}\n`.repeat(size),
    'carve fences behind markers': (size) => `- ${F}carve\n  *s*\n  ${F}\n`.repeat(size),
    'descriptions with fences': (size) => `:: t\n: ${F}\n  *s*\n  ${F}\n`.repeat(size),
    'quote markers in a text line': (size) => `text\n${'> '.repeat(size * 25)}abc`,
    'short runs in an open fence': (size) => `${F}\`\n${`${F}\n`.repeat(size * 25)}`,
    'open fences in descriptions': (size) => `:: t\n: - ${F}\n`.repeat(size * 6),
};
for (const [name, make] of Object.entries(SOURCES)) {
    for (const engine of ['highlightjs', 'prism']) {
        const ratio = growth(engine, make, 40);
        assert.ok(ratio < 5, `${engine}: ${name} grows by ${ratio.toFixed(1)} per character`);
    }
}
console.log(`${checked} item, fence and heading checks passed`);
