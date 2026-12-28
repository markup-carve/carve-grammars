// C2-B-024, C2-B-091: whether a list marker opens an item turns on the paragraph the lines above it leave open.
import assert from 'node:assert/strict';
import { parse } from '@markup-carve/carve';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

hljs.registerLanguage('carve', carve);
const shapes = [
    ['{$n}: v', true], ['# T\n{$n}: v', true], ['> quote\n^ cap', true], ['| a |\n^ cap', true], ['# T', true], ['{.a}', true], ['{{ x.crv }}', true],
    ['- a\n{{ x.crv }}', true], ['# T\n  more', true], ['[r]: /u', true],
    ['text\n= T', false], ['text\n# T', false], ['text\n{{ x.crv }}', false], ['text\n{.a}', false], ['text\n[r]: /u', false], ['text\n%% c\n= T', false],
    ['[^1]: n\n[r]: /u', true], ['[^1]: n\n*[A]: b', true], ['[^1]: n\n[r]: /u\n= T', true], ['[^1]: n\n{.a}', false], ['- | a |\n> q', false],
    ['> quote\n= T', false], ['[^1]: n\n= T', false], ['[^1]: n', false], ['text\n^ cap', false],
];
for (const [above, opens] of shapes) {
    for (const marker of ['1.', 'b.', '-']) {
        const source = `${above}\n${marker} last`;
        let item = false;
        (function walk(node, inside) {
            if (node.type === 'text' && node.value === 'last') item = inside;
            node.children?.forEach((child) => walk(child, node.type === 'list_item'));
            if (node.type === 'list_item') item ||= node.children[0]?.children?.[0]?.value === 'last';
        })(parse(source), false);
        assert.equal(item, opens, `engine: ${JSON.stringify(source)}`);
        assert.equal(hljs.highlight(source, { language: 'carve' }).value.includes(`hljs-bullet">${marker}</span> last`), opens, JSON.stringify(source));
    }
}
console.log(`List markers below a block: ${shapes.length * 3} shapes`);
