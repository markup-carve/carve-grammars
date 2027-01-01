/**
 * A comment block in a line block has the comment color from its first `%%%` to its
 * last, whichever containers hold the line block (C2-B-109, C2-B-123). The closer of
 * the line block ends a comment that is open in it.
 */
import assert from 'node:assert/strict';

import hljs from 'highlight.js';
import Prism from 'prismjs';
import carve from '../highlightjs/carve.mjs';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);

const comments = {
    hljs: (source) => {
        const open = [];
        let text = '';
        for (const [, scope, part] of hljs.highlight(source, { language: 'carve' }).value.matchAll(/<span class="([^"]*)">|<\/span>|([^<]+)/g)) {
            if (scope !== undefined) open.push(scope);
            else if (part === undefined) open.pop();
            else if (open.includes('hljs-comment')) text += part.replaceAll('&gt;', '>');
        }
        return text;
    },
    prism: (source) => {
        const read = (node, inside) => {
            if (typeof node === 'string') return inside ? node : '';
            return Array.isArray(node) ? node.map((child) => read(child, inside)).join('') : read(node.content, inside || node.type === 'comment');
        };
        return read(Prism.tokenize(source, Prism.languages.carve), false);
    },
};
const block = ['x', '%%%', 'y', '%%%', ':::'];
let count = 0;
for (const [name, first, next] of [
    ['document', '', ''], ['item', '- ', '  '], ['quote', '> ', '> '], ['definition', ':: t\n: ', '  '], ['item in a quote', '> - ', '>   '],
    ['definition in a quote', '> :: t\n> : ', '>   '], ['definition in a quote, CRLF', '> :: t\r\n> : ', '>   '],
    ['definition in a quote in an item', '- > :: t\n  > : ', '  >   '], ['definition in a nested quote', '> > :: t\n> > : ', '> >   '],
]) {
    const feed = name.endsWith('CRLF') ? '\r\n' : '\n';
    const source = [`${first}::: |`, ...block.map((line) => next + line)].join(feed) + feed;
    for (const [grammar, read] of Object.entries(comments)) {
        assert.equal(read(source).trim(), ['%%%', `${next}y`, `${next}%%%`].join(feed), `${grammar}: ${name}`);
        count++;
    }
}
// Prism follows the block scan also where the comment has no closer.
assert.equal(comments.prism('> :: t\n> : ::: |\n>   x\n>   %%%\n>   y\n>   :::\n> z\n').trim(), '%%%\n>   y');
count++;
console.log(`comment blocks in line blocks: ${count} checks passed`);
