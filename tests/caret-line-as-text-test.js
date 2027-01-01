/**
 * A caret line with no captionable block directly above it is text, and so is a list
 * marker, a quote marker or a heading below it (C2-B-015, C2-B-017, C2-B-024). A
 * `figure` with a title or a label is a plain div, and figure groups do not nest
 * (C2-B-127). The engine says which reading holds.
 */
import assert from 'node:assert/strict';

import { parse } from '@markup-carve/carve';
import hljs from 'highlight.js';
import Prism from 'prismjs';
import carve from '../highlightjs/carve.mjs';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);

const div = (opener) => `::: ${opener}\nhi\n:::`;
const hosts = {
    figure: div('figure'), 'figure with attributes': div('figure {.a}'), 'figure with trailing text': div('figure x'),
    'figure with a label': div('figure [label]'), 'figure with a title': div('figure "t"'), 'figure with an empty label': div('figure []'),
    'figure with a label and attributes': div('figure [l]{.a}'), 'figure with a glued label': div('figure[l]'),
    'figure in a figure': ':::: figure\n::: figure\nhi\n:::', 'figure after a figure': `${div('figure')}\n\n${div('figure')}`,
    'figure in a labelled figure': ':::: figure [l]\n::: figure\nhi\n:::', note: div('note'), 'labelled note': div('note [l]'), verse: div('|'),
    paragraph: 'hi', heading: '# h', break: '***', comment: '%%%\nx\n%%%', 'raw block': '``` =html\nx\n```', 'code block': '```\nx\n```',
    'blank line below code': '```\nx\n```\n', image: '![a](b.png)', 'image with text': '![a](b.png) t', 'display math': '$$`x`', 'math with text': '$$`x` t',
};
const belows = { bullet: ['- c', 'list'], ordered: ['1. c', 'list'], quote: ['> c', 'block_quote'], heading: ['# c', 'heading'], fence: ['```\nc\n```', 'code_block'] };
const containers = { document: ['', ''], item: ['- ', '  '], quote: ['> ', '> '], 'quote in an item': ['- > ', '  > '], div: ['::: note\n', '', '\n:::'] };
// What the grammars read the same below any text: a nested quote marker keeps its color in a quote, and in
// Prism also in a div. Prism colors no fence in a quoted div, and cuts a quoted div at a nested one.
const skipped = (container, host, below) => container.startsWith('quote') && below === 'quote';
const skippedInPrism = (container, host, below) => (container === 'div' && below === 'quote')
    || (container.startsWith('quote') && (below === 'fence' || host === 'figure in a figure'));

const SCOPES = { bullet: /bullet|\blist\b/, ordered: /bullet|\blist\b/, quote: /quote/, heading: /section|title/, fence: /code/ };
const scopeAt = {
    hljs: (source, at) => {
        const stack = [];
        let offset = 0;
        for (const [, open, text] of hljs.highlight(source, { language: 'carve' }).value.matchAll(/<span class="([^"]*)">|<\/span>|([^<]+)/g)) {
            if (open !== undefined) stack.push(open);
            else if (text === undefined) stack.pop();
            else if ((offset += text.replace(/&\w+;|&#x27;/g, '.').length) > at) return stack.join(' ');
        }
        return '';
    },
    prism: (source, at) => {
        let offset = 0;
        const find = (node, scope) => {
            if (typeof node === 'string') return (offset += node.length) > at ? scope : undefined;
            if (!Array.isArray(node)) return find(node.content, `${scope} ${node.type}`);
            for (const child of node) {
                const found = find(child, scope);
                if (found !== undefined) return found;
            }
            return undefined;
        };
        return find(Prism.tokenize(source, Prism.languages.carve), '') ?? '';
    },
};
const opensAt = (source, at, type) => {
    const visit = (node) => node !== null && typeof node === 'object' && (node.type === type && node.pos?.startOffset === at || Object.values(node).some(visit));
    return visit(parse(source).children);
};

let count = 0;
for (const [container, [first, next, last = '']] of Object.entries(containers)) {
    for (const [host, above] of Object.entries(hosts)) {
        for (const [below, [lines, type]] of Object.entries(belows)) {
            if (skipped(container, host, below)) continue;
            const text = `${above}\n^ cap\n${lines}`;
            const source = first + text.split('\n').join(`\n${next}`) + last + '\n';
            const at = source.indexOf('^ cap') + 6 + next.length;
            const opens = opensAt(source, at, type);
            for (const [name, read] of Object.entries(scopeAt)) {
                if (name === 'prism' && skippedInPrism(container, host, below)) continue;
                assert.equal(SCOPES[below].test(read(source, at)), opens, `${name}: ${below} below a caret line, ${host}, ${container}: ${JSON.stringify(source)}`);
                count++;
            }
        }
    }
}
// An item whose own text starts with a caret keeps its marker.
for (const source of ['> - ^ cap\n>   more\n', '- ^ cap\n', '> h\n>\n> 1. ^ cap\n']) {
    const at = source.search(/[-1]/);
    for (const [name, read] of Object.entries(scopeAt)) {
        assert.match(read(source, at), SCOPES.bullet, `${name}: item marker in ${JSON.stringify(source)}`);
        count++;
    }
}
// In a quoted div, and in a div whose text Prism reads in parts.
for (const [source, opens] of [
    ['> ::: note\n> ^ cap\n> - c\n> :::\n', false], ['> ::: note\n> hi\n> - c\n> :::\n', false], ['> ::: note\n> # h\n> - c\n> :::\n', true],
    ['::: figure {.a}\n```\n```\n::: figure {.a}\n:::\n:::\n^ cap\n- i\n:::\n', true],
    ['  ::: >\n  ::: |\n  :::\n  [l](u) z\n  :::\n  ^ cap\n  - i\n  :::\n', true],
]) {
    const at = source.indexOf('- ');
    assert.equal(opensAt(source, at, 'list'), opens);
    for (const [name, read] of Object.entries(scopeAt)) {
        assert.equal(SCOPES.bullet.test(read(source, at)), opens, `${name}: ${JSON.stringify(source)}`);
        count++;
    }
}
console.log(`caret lines that are text: ${count} checks passed`);
