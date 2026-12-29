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
    ['text\n- | a |', false], ['text\n- | a |\n- | b |', false], ['- | a |', true], ['text\n\n- | a |', true], ['- | a |\ntext\n- | b |', false],
    ['text\n%% #region foo', true], ['text\n%% #endregion', true], ['%% c\ntext', false],
    ['text\n> q\n^ cap', false], ['text\n> q\n> r\n^ cap', false], ['# T\n> q\n^ cap', true], ['> q\n\n^ cap', false], ['> q\n^ cap\n> r\n^ cap', true],
    ['- | a |\n>', true], ['> q\n>', true], ['text\n>', false], ['text\n> q\n>', false], ['- | a |\n> x', false],
    // Indented text continues a label or the paragraph of an item, or is a paragraph.
    ['b. a\n  more\n{{ x.crv }}\n[^1]: n', true], ['b. a\n  more\n{.a}', true], ['  more', false], ['  more\n{.a}', false], ['# T\n  more\n[r]: /u', true],
    ['# T\n\n  more', false], ['%% c\n  more\n{.a}\ntext', false], ['# T\n%% c\n  more', true], ['- a\n\n  more', true], ['::: note', true], ['::: note\n+', false], ['***\n+', false], ['# T\n+', false], ['- a\n+\n```\n\nx\n```\n+', true], ['text\n::: note', true],
    ['- a\n  %% c\n  more\ntext', true], ['- a\n  %% c\n{.a}\n  more', true], ['- a\n  | a |\n  more\n^ cap', true],
    ['> q\n- a\n  more\n+', true], ['- a\n\n  %% c\n+', true], ['[^1]: n\n+', false], ['- a\n+\n```\nx\n```\n  more', true], ['- a\n+\n| a |\n  more', true],
    ['- a\n+\n***\n  more', true], ['| a |\n  more', false], ['[^1]: n\n  - a\n[^2]: m', false], ['- a\n\n%% c\n+', true], ['[^1]: n\n  - a', true], ['[^1]: n\n  - a\n  %% c', true],
    ['[^1]: n\n+\n  - a', true], ['[^1]: n\n  %% c\n  1. a\n  more', true],
    // A `+` that continues no item or quote is paragraph text.
    ['+', false], ['+\n+', false], ['text\n+', false], ['- a\n\n+', false], ['- a\n+', true], ['> q\n+', true], ['> q\ntext\n+', true], [': d\n+', false],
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
// An indented marker opens a list in a note.
for (const source of ['[^1]: n\n  - w', '[^1]: n\n+\n  - w']) assert.ok(hljs.highlight(source, { language: 'carve' }).value.endsWith('hljs-bullet">  -</span> w'), source);
for (const source of ['[^1]: n\n  b. w', '[^1]: a\n  b. x\n  c. y', '[^1]: n\n%% c\n  b) w']) assert.ok(!hljs.highlight(source, { language: 'carve' }).value.includes('hljs-bullet'), source);
assert.ok(hljs.highlight('[^1]: a\n\n  b. x', { language: 'carve' }).value.includes('hljs-bullet'));
// The text of the quotes above does not push out what is known of the document.
const quotes = (size) => Array.from({ length: size }, (_, i) => `> - q${i}\n> - | a |\n^ cap\n- z\n`).join('\n');
const time = (source) => {
    const start = process.cpuUsage().user;
    hljs.highlight(source, { language: 'carve' });
    return process.cpuUsage().user - start;
};
time(quotes(100));
const small = Math.min(time(quotes(300)), time(quotes(300)));
assert.ok(Math.min(time(quotes(2400)), time(quotes(2400))) < small * 8 * 3 + 50000, 'quotes with captions: not linear');
// Long runs neither overflow the stack nor lose the reading at their end.
for (const [above, opens] of [['- | a |\nx\n'.repeat(5000), false], ['> q\n^ c\n'.repeat(5000), true], [`text\n${'- | a |\n'.repeat(5000)}`, false]]) {
    assert.equal(hljs.highlight(`${above}- last`, { language: 'carve' }).value.endsWith('hljs-bullet">-</span> last'), opens);
}
for (const lines of ['  more\n', '  more\n\n', '# T\n  more\n', '%% c\n  more\n', '+\n', 'text\n+\n', '> q\n+\n', '- a\n  more\n+\n']) {
    time(`${lines.repeat(200)}- z`);
    const few = Math.min(time(`${lines.repeat(500)}- z`), time(`${lines.repeat(500)}- z`));
    assert.ok(Math.min(time(`${lines.repeat(4000)}- z`), time(`${lines.repeat(4000)}- z`)) < few * 8 * 3 + 50000, `not linear: ${JSON.stringify(lines)}`);
}
console.log(`List markers below a block: ${shapes.length * 3} shapes`);
