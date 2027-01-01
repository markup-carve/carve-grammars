/**
 * Prism: a code span over several lines of a quoted paragraph is one token, also where
 * its lines hold a second quote marker, which is text there (C2-B-015, C2-B-024). The
 * line that closes it has the color of the line that opens it.
 */
import assert from 'node:assert/strict';

import Prism from 'prismjs';

globalThis.Prism = Prism;
await import('../prism/carve.js');

const code = (source) => {
    const read = (node, inside) => {
        if (typeof node === 'string') return inside ? node : '';
        return Array.isArray(node) ? node.map((child) => read(child, inside)).join('') : read(node.content, inside || /^code/.test(node.type));
    };
    return read(Prism.tokenize(source, Prism.languages.carve), false);
};
let count = 0;
for (const [source, span] of [
    ['> text\n> . text\n>   - > ```\n>     > code\n>     > ```\n> same\n', '```\n>     > code\n>     > ```'],
    ['> text\n> . text\n>   - > ``\n>     > code\n>     > ``\n> same\n', '``\n>     > code\n>     > ``'],
    ['> text\n>   - > a ``` b\n>     > code\n>     > ``` c\n> same\n> - d\n', '``` b\n>     > code\n>     > ```'],
    ['> text\n> . text\n> - x\n>   - > ```\n>     > code\n>     > ```\n', '```\n>     > code\n>     > ```'],
    ['> text\r\n> . text\r\n>   - > ```\r\n>     > code\r\n>     > ```\r\n> same\r\n', '```\r\n>     > code\r\n>     > ```'],
    ['> text\n> . text\n> - same\n', ''],
]) {
    assert.equal(code(source), span, JSON.stringify(source));
    count++;
}
console.log(`quoted code over several lines: ${count} checks passed`);
