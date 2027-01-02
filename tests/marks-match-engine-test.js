// A character is colored as a cell span, task box, item marker, caption or heading mark exactly where the engine reads one.
import assert from 'node:assert/strict';
import { render } from '@markup-carve/carve';
import { engines, growth, scopeAt } from './lib/scopes.js';

const kinds = {
    span: { html: / (?:col|row)span=/, scope: /table-span|table\.(?:col|row)span/ },
    box: { html: /type="checkbox"/, scope: /constant|bullet|checkbox/ },
    caption: { html: /<(?:fig)?caption|<\/p>\s*<p>Cap<\/p>/, scope: /caption/ },
    heading: { html: /<h1/, scope: /title|section|heading/ },
};
// [kind, source, the text that carries the mark, grammars known to differ]
const cases = [
    ...['|= h |=< |', '|= h |=<|', '|= h |= < |', '|= h |={.x} < |', '| a |{.x} < |', '| a | < |', ...['{*x*}', '{^x^}', '{~x~}', '{_x_}', '{123}', '{}', '{x=1}', '{>}', '{> .c}', '{^ .c}', '{.a}{.b}', '{> .c }{ .d }', '{.a}{>}', '{_key=x}', '{_x}', '{ }', '{_a = b_}', '{_a=b_}', '{.x _a}', '{a="b c"}', '{.-foo}', '{:abcdefghi}'].map((block) => `| a |${block} < |`),
        '|=< |= a |', '|= < |= a |', '|={.x} < |= a |', '| < | a |']
        .map((source) => ['span', source, '<']),
    ...['|= a |\n|= ^ |', '|= a |\n|={.x} ^ |', '| a |\n| ^ |', '|= a |\n|=^ |', '|=^ |', '| ^ | b |', '| ^ |{k=a|b}'].map((source) => ['span', source, '^']),
    ...['-', '1.', '1)', 'a.', '- -', '- 1.', '1. -', '- - 1.', '- a.'].flatMap((marker) => ['', '{.c}'].flatMap((block) => ['', '> '].flatMap((quote) => [' ', '  ']
        .map((blank) => ['box', `${quote}${marker}${block}${blank}[x] a`, 'x', quote && marker.includes(' ') ? ['textmate', 'compact'] : []])))),
    ['box', 'A.  [x] a', 'x'], ['box', 'A. [x] a', 'x'], ['box', '> A.  [x] a', 'x'], ['box', 'A.{.c}  [x] a', 'x', ['textmate', 'compact']],
    ['box', '- a [x] b', 'x'], ['box', '- a\n  [x] b', 'x'],
    ...['{table}\n{{ a.csv @code:csv }}', '{{ a.csv @code:csv }}', '{{ a @code }}', '{{ a @code }}\n%% c', '{{ a.png }}', '{{ a @codex }}', '{{ a @Code }}', '{table}\n{{ a.csv }}',
        '{{ a @code }}\n', 'text\n{{ a @code }}', '{{ “a@code.js” }}', '{{ “a @code” }}', '{{ "a @code" }}', '{{ “a b” @code }}', '{{ a@code }}', '{{ a #r@code }}', '{{ a @k:"@code" }}', '{{ a @k:"A\\"B" @code:csv }}', '{{ a @k:"A\\" @code" }}'].map((source) => ['caption', `${source}\n^ Cap`, 'Cap']),
    ['caption', '::: note\n{{ a.csv }}\n^ Cap\n:::', 'Cap'], ...['', ' ', '  '].map((indent) => ['caption', `- {{ a @code }}\n${indent}^ Cap`, 'Cap']),
    ...['> = A', '> > = A', '> # A', '> > > = A'].map((source) => ['heading', source, source.at(-3)]),
];
for (const [kind, source, mark, differ = []] of cases) {
    const { html, scope } = kinds[kind];
    const expected = html.test(render(source));
    for (const name of Object.keys(engines)) {
        if (differ.includes(name)) continue;
        assert.equal(scope.test(scopeAt(name, source, mark)), expected, `${name}: ${kind} in ${JSON.stringify(source)}`);
    }
}

const has = (name, source, text, scope) => assert.match(scopeAt(name, source, text), scope, `${name}: ${text} in ${JSON.stringify(source)}`);
const plain = (name, source, text) => assert.doesNotMatch(scopeAt(name, source, text), /attr|class-name|link-text/, `${name}: ${text} in ${JSON.stringify(source)}`);
for (const name of Object.keys(engines)) {
    for (const source of ['- -{scope=row} a', '1. -{.c} a', '- 1.{.c} a', '> -{.c} a', '-{.c} a']) has(name, source, '{', /attr/);
    for (const source of ['- 1. a', '1. - a', '1. [x] - a']) has(name, source, source.at(-3) === '.' ? '1.' : '- a', /list|bullet/);
    for (const source of ['| a | {.x}', '| a |{.x}', '| a | {.x}{.y}']) has(name, source, '.x', /attr|class-name|meta/);
    // A name in an attribute block is ASCII.
    for (const source of ['[a](b){#café}', '![a](b){#café}', '[a]{.café}', '*a*{#café}', '{#café}\na']) plain(name, source, '{');
    has(name, '[a](b){#cafe}', '{', /attr|link/);
}
for (const name of Object.keys(engines)) {
    assert.doesNotMatch(scopeAt(name, '1.  [x] - a', '- a'), /list|bullet/, `${name}: a marker behind text`);
}
for (const name of ['textmate', 'compact']) {
    const cell = '|{> .e k="v"} c |';
    for (const [text, scope] of [['.e', /attribute-name\.class/], ['k', /attribute-name/], ['"v"', /string/], ['}', /definition\.attributes/]]) has(name, cell, text, scope);
    has(name, '![a](b.png "T")', '"', /string\.begin/);
    has(name, '![a](b.png "T")', 'T', /link\.title/);
}
for (const source of ['a `code`, b\n\nand `<b>`{=html} c', 'a `code`, b `<b>`{=html} c', '| `code` | `<b>`{=html} |', '# `code` b `<b>`{=html}']) {
    has('prism', source, 'code', /(?:^| )code/);
    assert.doesNotMatch(scopeAt('prism', source, 'code'), /raw-inline/, source);
    has('prism', source, '<b>', /raw-inline/);
}

for (const before of ['%% a ` b\n\n', '%% a ` b\n', '# a ` b\n', 'a {% ` %} ', 'a %% ` b\n', '```\na ` b\n```\n', '| a ` b |\n\n', '``a` b`` ', '- a ` b\n\n', 'a \\` ']) {
    has('prism', `${before}\`<b>\`{=html} c`, '<b>', /raw-inline/);
}

for (const source of ['hello `abc\nword. <b>`{=html}', 'a `b\n- <b>`{=html}', 'a `b\n| x <b>`{=html}', '- a `b\n  <b>`{=html}', '> a `b\n> <b>`{=html}', 'a `b\n>\n<b>`{=html}']) has('prism', source, '<b>', /raw-inline/);

// A heading below a marker line stands unless a paragraph is open there (C2-B-024, C2-B-025).
for (const source of ['- == Intro\n== Head\n\n*after*', '- == Intro\n  == Head', '- == Intro\n  more\n== Head', '- text\n== Head', ':: t\n: text\n== Head\n\n*after*', ':: t\n: text\n  == Head', ':: t\n: text\n\n== Head', ':: t\n: ***\n== Head', ':: t\n: %% c\n== Head', ':: t\n: {.a}\n== Head', ':: t\n: == B\n== Head', ':: t\n: | a |\n== Head', ':: t\n: ![a](b)\n== Head', ':: t\n: [a]: /u\n== Head', ':: t\n: - == B\n== Head', ':: t\n: %% c\n  text\n== Head', ':: t\n: {*b*}\n== Head', ':: t\n: ```c```\n== Head', ':: t\n: {{ a.crv }}\n== Head', ':: t\n: $$`x`\n== Head',
    'text\n:::note\ninside\n:::\n\n== Head', 'text\n::: note\ninside\n:::\n\n== Head', ':: t\n: *b* c\n== Head', ':: t\n: [a](b) c\n== Head', '- :: t\n  : text\n  == Head']) {
    const expected = /<h[12][^>]*>Head/.test(render(source));
    for (const name of Object.keys(engines)) {
        // highlight.js and Prism take every line below a description as its text.
        if (expected && /^: (?!text)/m.test(source) && !/textmate|compact/.test(name)) continue;
        assert.equal(kinds.heading.scope.test(scopeAt(name, source, 'Head')), expected, `${name}: Head in ${JSON.stringify(source)}`);
    }
}
for (const name of Object.keys(engines)) assert.doesNotMatch(scopeAt(name, ':: t\n: text\n> Lazy', 'Lazy'), /quote/, name);
for (const name of Object.keys(engines)) has(name, ':: t\n: %% c\n> Head', 'Head', /quote/);
// An include stands alone on its line (C2-B-201).
for (const source of ['= {{ a.crv }}', 'text\n{{ a.crv }}', 'text\n{{ a.crv }}\n{{ b.crv }}']) {
    for (const name of Object.keys(engines)) assert.doesNotMatch(scopeAt(name, source, 'a.crv'), /include|meta/, `${name}: ${JSON.stringify(source)}`);
}
for (const source of ['{{ a.crv }}', '= T\n{{ a.crv }}', 'text\n\n{{ a.crv }}', '- a\n\n  {{ a.crv }}', 'text\n::: note\n{{ a.crv }}\n:::']) {
    for (const name of Object.keys(engines)) has(name, source, 'a.crv', /include|meta/);
}
for (const source of ['= Use {{ $name }}', 'text\n{{ $name }}']) for (const name of ['textmate', 'compact']) has(name, source, 'name', /snippet/);
// A mark in a heading goes on over the heading's own lines (C2-B-234).
for (const [source, text, expected] of [
    ['= *one\n  two* b', 'two', true], ['= {*one\n  two*} b', 'two', true], ['- = *one\n    two* b', 'two', true],
    ['= *one\n  two\\*\n== next*', 'one', false], ['= *one\n  *two* b', 'two', true], ['= *one `*`\n  two', 'one', false],
    ['= *one -10\n  two* b', 'one', true], ['= *one https://example.com\n  two* b', 'one', true], ['= *one\n  a * b end* tail', 'one', true], ['= *one {% hidden %}\n  two* b', 'one', true], ['= {*one {+x+} *\n  two*} b', 'one', true],
    ['= *one\ntwo* b', 'one', false], ['= *one\n\n  two* b', 'one', false], ['= *one\n  two b', 'one', false], ['| *one |\n| two* |', 'one', false],
]) for (const name of ['prism', 'highlightjs']) assert.equal(/strong|bold bold/.test(scopeAt(name, source, text)), expected, `${name}: ${text} in ${JSON.stringify(source)}`);
assert.doesNotMatch(scopeAt('highlightjs', '= *one\n  *two* b', 'one'), /strong/);
assert.equal(scopeAt('highlightjs', '= *one /two\n  three* x/ b\n\nnext', 'next'), '');
assert.match(scopeAt('highlightjs', '= *one /two/\n  three* b', 'three'), /strong/);
for (const source of ['= *one %% hidden\n  two*', '= {*one %% hidden\n  two*}', '= *one\n  %% hidden\n  two*']) has('highlightjs', source, 'hidden', /comment/);

const shapes = [
    ['- ', 'a'], ['1. - ', 'a'], ['-{.c} ', 'a'], ['`a` ', '`b`{=html}'], ['`a ', 'b'], ['`a`{=html} ', 'b'], ['{% ', 'b'], ['| a |{.x} < ', '|'], ['{.x }', ' < |'], ['{{ a @code }}\n', '^ Cap'], ['{{ a }}\n', '^ Cap'], ['= *a\n  ', 'b'], ['= a\n  {_b /c `d` ', 'b'], ['= a\n  /b * c ', 'b'], ['= a\n  _b ', 'b'], ['= a {% b ', 'c'], [':: t\n: %% c\n', 'b'], ['  *a\n', '*'], [':: t\n: d\n== h\n', 'b'], ['- = a\n= b\n', 'c'], ['|= < ', '|'], ['| a ', '| {.x}'], ['> ', '= A'],
];
for (const name of ['prism', 'highlightjs', 'textmate']) {
    for (const [unit, end] of shapes) {
        const ratio = growth(name, (size) => (end === ' < |' ? '| a | text' : '') + unit.repeat(size) + end, 60);
        assert.ok(ratio < 5, `${name}: ${JSON.stringify(unit)} grows ${ratio.toFixed(1)} times faster than the text`);
    }
}
console.log(`marks match the engine: ${cases.length} shapes in every grammar`);
