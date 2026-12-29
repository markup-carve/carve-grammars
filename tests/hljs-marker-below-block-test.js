// C2-B-024, C2-B-091: whether a list marker opens an item turns on the paragraph the lines above it leave open.
import assert from 'node:assert/strict';
import { parse, render } from '@markup-carve/carve';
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
// The label of an indented marker ends at the first line not indented past it (C2-B-234).
for (const [above, opens] of [[' # T\n  more', true], ['  # T\n   more\n    more', true], ['# T\n  {.a}\n  more', true], ['  # T\n  more', false], [' # T\n  more\n x', false], [' # T\n  %% c\n  more', true]]) {
    assert.equal(hljs.highlight(`${above}\n- last`, { language: 'carve' }).value.endsWith('hljs-bullet">-</span> last'), opens, JSON.stringify(above));
}
// Below open text only a bullet, a bare dot and the value 1 open a nested list (C2-B-015).
for (const wrap of [(text) => text, (text) => `::: note\n${text}\n:::`]) {
    for (const host of ['- item', '- item\nlazy', '- item\n  {.a}', '- item\n  2. x', '- - item', ...(wrap('') === '' ? ['[^1]: n'] : [])]) {
        for (const [marker, opens] of [['1.', true], ['01)', true], ['a.', true], ['i)', true], ['A. ', true], ['.', true], ['-', true], ['2.', false], ['0.', false], ['b.', false], ['c)', false], ['ii.', false], ['B. ', false]]) {
            const source = wrap(`${host}\n    ${marker} last`);
            assert.equal(/hljs-bullet"> {4}[^<]*<\/span> +last/.test(hljs.highlight(source, { language: 'carve' }).value), opens, JSON.stringify(source));
        }
    }
    // Next to an open list, below a block or a blank line any value opens one.
    for (const host of ['- item\n  1. x', '- item\n  - x\n    t', '- item\n\n', '- item\n  ***', '- # h', '- item\n    - x']) {
        const source = wrap(`${host}\n  2. last`);
        assert.ok(hljs.highlight(source, { language: 'carve' }).value.includes('hljs-bullet">  2.</span> last'), JSON.stringify(source));
    }
}
assert.ok(!hljs.highlight('[^1]: n\n  2. x\n- last', { language: 'carve' }).value.includes('hljs-bullet'));
// A definition-shaped line in a div or a quote is text and holds no list (C2-B-081).
for (const source of ['::: note\n[^1]: n\n  - x\n:::', '> [^1]: n\n>   - x']) assert.ok(!hljs.highlight(source, { language: 'carve' }).value.includes('hljs-bullet'), source);
// The lines that open a list item, by their number.
for (const [source, lines] of [
    ['::: note\nx\n:::\n[^1]: n\n  - a', [5]], ['- a\n  # T\n[^1]: n\n  - x', [1, 4]], ['*[A]: x\n{.a}\n[^1]: n\n  - a', [4]], [' {.a}\n[^1]: n\n  - a', [3]],
    ['::: a\n::::\n[^1]: n\n  - x', [4]], [':::: a\n:::\n:::\n[^1]: n\n  - x\n::::', []], ['```\n::: a\n```\n[^1]: n\n  - x', [5]], ['::: a\n- b\n  :::\n[^1]: n\n  - x', [2]], ['::: a\n  :::\n[^1]: n\n  - x', [4]],
    ['---\na: 1\n:::\nb: 2\n---\n[^1]: n\n  - x', [7]], ['---\na: "```"\n```\n---\n::: a\n[^1]: n\n  - x', []], ['[^2]: m\n  ::: b\n  y\n\n[^1]: n\n  - x', [6]],
    ['::: a\n:::: b\n:::\n\n[^1]: n\n  - x', [6]], ['::: a\n- b\n\nx\n  :::\n\n[^1]: n\n  - x', [2, 8]], ['```a```\n:::\n[^1]: n\n  - x', []], [':::{.x}\n:::\n[^1]: n\n  - x', []],
    [':: t\n: d\n\n  ::: b\n  y\n\n[^1]: n\n  - x', [8]], [':: t\n: d\n  2. x', []], ['= T\n    text\n{$v}: x\n- a', [4]],
    [' *[A]: x\n  text\n- x', []], ['  : d\n  :: t\n    : d\n  b. x', []], ['  :: t\n  {.a}\n    : d\n- a', []], ['  ^ c\n  # T\n   : 2. x\n- x', []],
    [' b. x\n *[A]: x\n[^1]: n\n   1. x', [1, 4]], ['text\n # h\n- z', []],
]) {
    const found = hljs.highlight(source, { language: 'carve' }).value.split('\n').flatMap((line, i) => (line.includes('hljs-bullet') ? [i + 1] : []));
    assert.deepEqual(found, lines, JSON.stringify(source));
}
assert.ok(hljs.highlight(':: t\n: - x\n  2. x', { language: 'carve' }).value.endsWith('hljs-bullet">  2.</span> x'));
// The lines that open a list item, as the engine reads them.
const itemLines = (source) => {
    const lines = new Set();
    (function walk(node) {
        if (node.type === 'list_item') lines.add(node.pos.startLine);
        node.children?.forEach(walk);
    })(parse(source, { positions: true }));
    return [...lines].sort((a, b) => a - b);
};
const fence = '`'.repeat(3);
for (const source of [
    // A block at column 0 ends the item above it unless a `+` attaches it, and a div holds what follows its opener.
    ...['::: b', '::: b\n:::', ':::', '***', '| x |', `${fence}\nx\n${fence}`].flatMap((block) => ['- a\n', '- a\n+\n', 'x\n', ':: t\n: d\n', ''].flatMap((above) => [`${above}${block}\n  w\n- z`, `${above}${block}\n+\n- z`])),
    '- a\n  ::: b\n+\n- z', '::: b\n# T\n+\n- z', '::: b\n- a\n# T\n+\n- z', '::: b\n  w\nb. z', ':::\nw\n\n   w\nb. z', '\t:::\n+\na. z',
    // An item that starts with a block leaves no paragraph open.
    '- ::: b\nw\n- z', '- # h\nw\n- z', `- ${fence}\nw\n- z`, '- - ::: b\nw\nb. z', '- ::: b\n  w\nx\n- z', 'x\n- ::: b\nw\n- z', '- ::: b\n+\n- z', '> q\n2. ::: b\n+\n1. z',
    // A quote line and a caption without a host are text of the open paragraph.
    '- a\n> q\n    b. z', '- a\n>\n  2. z', '- a\n> q\n  - z', '- a\n\n> q\n    2. z', '- a\n^ c\n  2. z', '- a\n  | a |\n  ^ c\n  2. z',
    // A caption stands below the lazy text of a quote, and below comments.
    '> q\nw\n^ c\n- z', '> - q\nw\n^ c\n- z', '> q\n# h\n^ c\n- z', '>\nw\n^ c\n- z', '> # h\nw\n^ c\n- z', 'x\n> q\nw\n^ c\n- z', '> q\nw\n\n^ c\n- z', '> q\n^ c\nw\n^ d\n- z',
    '| a |\n%% x\n^ c\n- z', '| a |\n\n%% x\n^ c\n- z', '> q\n^ c\n+\n- z', '- a\n+\n> q\n^ c\n+\n- z',
    // A definition line ends the note above it, lazy text included.
    '[^1]: n\n  # T\n[r]: /u\nb. z', '[^1]: n\nw\n[r]: /u\n- z', '[^1]: n\nw\n[^2]: m\n[r]: /u\n- z', '[^1]: n\n+\n[r]: /u\n- z', 'w\n[^1]: n\n= T\n[r]: /u\n- z', '- a\n+\n[^1]: n\n[r]: /u\nw\n- z',
    '[^1]: n\nw\n*[A]: b\n  - z', '- a\n+\n*[A]: b\n  - z', '::: b\n\n[^1]: n\n   a. z', '> q\n^ c\n[^1]: n\n[r]: /u\nb. z', '1. ::: b\n[^1]: n\n - z',
    '- a\n| a |\n  ^ c\n- z', `- a\n${fence}\nx\n${fence}\n  ^ c\n- z`, '= T\n  ^ c\n- z', 'x\n  ^ c\n- z', 'x\n> q\n%% x\n^ c\n- z', '> # h\n  w\n- z', '> q\n  w\n- z', '>\n  w\n- z',
    '> q\n  ^ c\n  w\n- z', '| a |\n  ^ c\n  w\n- z', '| a |\n  ^ c\n+\n- z', '> q\n  ^ c\n  > q\n- z', '| a |\n\n  ^ c\n- z', '> q\n- a\n> | a |\n  2. z', '> | a |\n[^1]: n\n*[A]: b\n- z', '> q\n[^2]: b\n[r]: /u\n- z',
    '- a\n| a |\n  ^ c\n[r]: /u\n- z', '> q\n| a |\n  ^ c\n{.a}\n- z', '| a |\n  ^ c\n%% x\n2. z', '[^1]: n\n![i](u)\n  ^ c\n- z',
    '| a |\n   ^ c\n*[A]: b\n  - z', '> q\n  ^ c\n*[A]: b\n  2. z',
    '> q\n| a | x\n+\n- z', '- a\n| a | x\n  w\n- z', '[^1]: n\n# h\n*[A]: b\n  2. z', '[^1]: n\n# h\n[r]: /u\n2. z', '[^1]: n\n{.a}\nw\n[r]: /u\n- z',
]) {
    const found = hljs.highlight(source, { language: 'carve' }).value.split('\n').flatMap((line, i) => (line.includes('hljs-bullet') ? [i + 1] : []));
    assert.deepEqual(found, itemLines(source), JSON.stringify(source));
}
// Captions, by their line.
for (const [source, line] of [
    ['> q\nw\n^ c', 3], ['> q\nw\n> # h\n^ c', 4], ['> q\nb. z\n> q\n^ c', 4], ['> q\n  ^ c\n^ c', 2], ['| a |\n%% x\n^ c', 3],
    ['x\n> q\n%% x\n^ c', 0], ['> q\nw\n\n^ c', 0], ['x\n^ c', 0], ['>\nw\n^ c', 0],
]) {
    const found = hljs.highlight(source, { language: 'carve' }).value.split('\n').findIndex((text) => text.includes('caption')) + 1;
    assert.equal(found, line, JSON.stringify(source));
    assert.equal(render(source).includes('caption>'), line > 0, `engine: ${JSON.stringify(source)}`);
}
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
for (const lines of ['  more\n', '  more\n\n', '# T\n  more\n', '%% c\n  more\n', '+\n', 'text\n+\n', '> q\n+\n', '- a\n  more\n+\n', '- a\n  2. b\n', '  2. b\n', '  t\n', '::: note\n[^1]: n\n', 'x\n  # T\n', ' # T\n  {.a}\n  more\n', '> [^1]: n\n>   - x\n\n[^1]: n\n  - x\n', '> q\nw\n^ c\n', '[^1]: n\nw\n[r]: /u\n', '::: a\n+\n:::\n', '| a |\n  w\n', '- ::: a\nw\n', '%% c\n^ c\n']) {
    time(`${lines.repeat(200)}- z`);
    const few = Math.min(time(`${lines.repeat(500)}- z`), time(`${lines.repeat(500)}- z`));
    assert.ok(Math.min(time(`${lines.repeat(4000)}- z`), time(`${lines.repeat(4000)}- z`)) < few * 8 * 3 + 50000, `not linear: ${JSON.stringify(lines)}`);
}
console.log(`List markers below a block: ${shapes.length * 3} shapes`);
