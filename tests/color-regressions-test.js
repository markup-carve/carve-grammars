// Shapes whose colors a stricter rule once took away although the engine reads them.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { render } from '@markup-carve/carve';
import Prism from 'prismjs';

// Before the Carve grammar, which embeds the languages that are registered.
globalThis.Prism = Prism;
const require = createRequire(import.meta.url);
for (const language of ['toml', 'yaml', 'json']) require(`prismjs/components/prism-${language}`);
const { engines, growth } = await import('./lib/scopes.js');

let checks = 0;
// The text of `source` whose scope has `scope`, a line break and other text between two parts shown as one blank.
const scoped = (name, source, scope) => {
    const scopes = engines[name](source);
    assert.equal(scopes.length, source.length, `${name} keeps ${JSON.stringify(source)}`);
    return [...source].map((char, i) => (scope.test(scopes[i]) && !/[\r\n]/.test(char) ? char : ' ')).join('').trim().replace(/ +/g, ' ');
};
// Each row: source, a part of the engine's HTML, and the text that `scope` covers in each grammar.
const check = (scope, rows, names = ['prism', 'highlightjs']) => {
    for (const [source, html, text] of rows) {
        assert.ok(render(source).replace(/\n\s*/g, '').includes(html), `the engine reads ${JSON.stringify(source)}: ${render(source)}`);
        for (const name of names) {
            assert.equal(scoped(name, source, scope), text, `${name}: ${JSON.stringify(source)}`);
            checks++;
        }
    }
};

// A table of TOML is no Carve row.
check(/table class-name/, [
    ['---toml\n[meta]\ntitle = "Example"\n---\n\nx\n', '<p>x</p>', 'meta'],
    ['---toml\na = 1\n[[b.c]]\nd = 2\n---\n\n| x |\n', '<td>x</td>', 'b.c'],
    ['x\n\n---toml\n[meta]\na = 1\n---\n', '<p>x</p>', 'meta'],
], ['prism']);
check(/table-boundary/, [['---toml\na = [\n  "> | b |",\n]\n---\n\n| x |\n', '<td>x</td>', '| |']], ['prism']);

// C2-B-024: a `>` of a paragraph is text, so no comment line starts behind it. Only a comment line keeps `{%` and a backtick open.
check(/comment/, [
    ['x {% a\n> %% note\nb %} c\n', '<p>x  c</p>', '{% a > %% note b %}'],
    ['- x {% a\n  > %% note\n  b %}\n', '<li>x </li>', '{% a > %% note b %}'],
    ['x {% a\n%% note\nb %}\n', '<p>x {% ab %}</p>', '%% note'],
]);
check(/comment/, [
    ['> x {% a\n> > %% note\n> b %}\n', '<blockquote><p>x </p></blockquote>', '{% a %% note'],
    ['> x {% a\n> %% note\n> b %}\n', '<p>x {% ab %}</p>', '%% note'],
], ['highlightjs']);
check(/code/, [
    ['# a `b\n  > %% note\n  c` d\n', '<code>b&gt; %% notec</code>', '`b > %% note c`'],
    ['- # a `b\n    > %% note\n    c` d\n', '<code>b&gt; %% notec</code>', '`b > %% note c`'],
    ['# a `b\n  %% note\n  c` d\n', 'a `bc` d', ''],
], ['prism']);

// C2-I-025: a backtick in an editorial comment is text, but a pipe in code still ends no cell.
for (const [scope, texts] of [
    [/comment/, ['{# stray ` #}', '{# a `|` #}', '{# a `` #}', '{# a ` #}', '{# `a #}']],
    [/code/, ['`code`', '', '`x`', '', '`c* d`']],
]) {
    const cells = [
        ['| {# stray ` #} and `code` |\n', ' and <code>code</code></td>'],
        ['| {# a `|` #} b | c |\n', ' b</td><td>c</td>'],
        ['> | {# a `` #} `x` | c |\n', ' <code>x</code></td><td>c</td>'],
        ['| {# a ` #} b ` c | d |\n', ' b ` c</td><td>d</td>'],
        ['- | {# `a #} *b `c* d` |\n', ' *b <code>c* d</code></td>'],
    ];
    check(scope, cells.map((cell, i) => [...cell, texts[i]]));
}

// C2-B-174: no span mark joins over the edge of the head, a body or the foot, and a `<` beside such a `^` joins it.
check(/table-span/, [
    ['{footer-rows=1}\n| a | b |\n| ^ | < |\n', '<td colspan="2">^</td>', '<'],
    ['> {footer-rows=1}\n> | a | b |\n> | ^ | < |\n', '<td colspan="2">^</td>', '<'],
    ['- {footer-rows=1}\n  | a | b |\n  | ^ | < |\n', '<td colspan="2">^</td>', '<'],
    ['{footer-rows=2}\n| a | b |\n| c | d |\n%% x\n| ^ | < |\n+ | |\n', '<td rowspan="2">c</td><td>d</td>', '^'],
    ['{footer-rows=5}\n|= a | b |\n|= a |= b |\n| ^ | < |\n', '<tfoot><tr><th scope="row">a</th><td>b</td></tr><tr><th rowspan="2" scope="row">a</th>', '^'],
    ['{footer-rows=x}\n| a | b |\n| ^ | < |\n', '<td rowspan="2">a</td>', '^'],
    ['{footer-rows=1 body-rows}\n|= a |= b |\n|= ^ | < |\n', '<tfoot><tr><th colspan="2" scope="row">^</th></tr></tfoot>', '<'],
    ['{body-rows="1,1"}\n| a | b |\n| ^ | < |\n', '<td colspan="2">^</td>', '<'],
    ['{body-rows="1, 2"}\n| a | b |\n| ^ | < |\n', '<td rowspan="2">a</td>', '^'],
    ['{body-rows="1,0" body-header-rows="0,1"}\n| a | b |\n| ^ | < |\n', '<th colspan="2" scope="row">^</th>', '<'],
]);

// C2-B-166: a `>` in a task box or an attribute value is no quote marker.
check(/table-boundary/, [
    ['- [>] | a |\n', '<td>a</td>', '| |'],
    ['-{title=">"} | a |\n', '<td>a</td>', '| |'],
    ['1. - [>] | a |\n', '<td>a</td>', '| |'],
    ['> - [>] | a |\n', '<td>a</td>', '| |'],
    [':: t\n: - [>] | a |\n', '<td>a</td>', '| |'],
    ['- [>] > | a |\n', '<blockquote><table>', '| |'],
]);

// C2-I-043: a valid attribute block in a label is no comment, so its image takes the caption and the heading below is one.
check(/title\.important|important|section/, [
    ['![{#id}](dest "#}")\n^ cap\n# h\n', '<h1>h</h1>', '# h'],
    ['![{#a b="c" }](dest "#}")\n^ cap\n# h\n', '<h1>h</h1>', '# h'],
    ['![{t="{#"}](dest "#}")\n^ cap\n# h\n', '<h1>h</h1>', '# h'],
    ['![{#id} {# ] #}](dest)\n^ cap\n# h\n', '<h1>h</h1>', '# h'],
    ['![{#id=}](dest "#}")\n^ cap\n# h\n', '^ cap# h</p>', ''],
]);
for (const name of ['prism', 'highlightjs']) {
    for (const unit of ['{#a=', '{a=', '{#a ', '{#a="b" ', '{#id}']) {
        const ratio = growth(name, (size) => `![${unit.repeat(size)}](u)\n`, 300);
        assert.ok(ratio < 5, `${name}: ${unit} grows ${ratio.toFixed(1)} times faster than the text`);
        checks++;
    }
}

// C2-B-169: a cell on a marker line keeps the colors of its links, and a cell elsewhere has the same.
const links = [
    ['| <https://x.y> |\n', '<https://x.y>', ''],
    ['- | <https://x.y> b |\n', '<https://x.y>', ''],
    ['- | [ab](u "t v") |\n', '[ab](u "t v")', 'ab'],
    [':: t\n: | [ab](u) |\n', '[ab](u)', 'ab'],
    ['> | [ab](u) | c |\n', '[ab](u)', 'ab'],
    ['| a |\n+ [ab](u) |\n', '[ab](u)', 'ab'],
];
check(/url/, links.map(([source, link]) => [source, '<a href', link]), ['prism']);
check(/link-text/, links.map(([source, , text]) => [source, '<a href', text]), ['prism']);

// C2-I-122, C2-I-123: no autolink holds a backslash or a control character, so an escaped pipe stays text.
check(/url/, [
    ['| <https://x.y/a\\|b> | z |\n', '<td>&lt;https://x.y/a|b&gt;</td><td>z</td>', ''],
    ['| <h:\u0007> |\n', '<td>&lt;h:', ''],
    ['| <a.b+c@d-e.fg> <a@b> |\n', '<a href="mailto:', '<a.b+c@d-e.fg>'],
    ['| [^a [b]](u) |\n', '<td>[^a [b]](u)</td>', ''],
    ['| [{# ](u) #} |\n', '<td>[<span class="critic-comment"> ](u) </span></td>', ''],
    ['| [{#id}](u) #} |\n', '<a href="u">{#id}</a>', '[{#id}](u)'],
    // A backtick in a destination may open code, whose pipe ends no cell.
    ['| [x](a`b) | `x|y` |\n', '<td><a href="a`b">x</a> | `x</td><td>y`</td>', ''],
    ['| [`](u) a` | c |\n', '<td>[<code>](u) a</code></td>', ''],
    ['| [x](a`b) | c |\n', '<a href="a`b">x</a>', '[x](a`b)'],
], ['prism']);
check(/image/, [
    ['| [![b](i.png)](u) |\n', '<a href="u"><img', '![b](i.png)'],
    ['- | [![b](i.png "t")](u) c |\n', '<a href="u"><img', '![b](i.png "t")'],
], ['prism']);
// C2-B-069: text takes a term and its description, so their pipes are no table.
check(/table-boundary/, [
    ['a\n:: t\n:  | b |\n', '<p>a:: t:  | b |</p>', ''],
    ['a\n\n:: t\n:  | b |\n: | c |\n', '<td>c</td>', '| | | |'],
]);
// What looks like a marker behind a second quote may open a span.
check(/bold|strong/, [['- > -{} *{} a*\n', '<strong>{} a</strong>', '*{} a*']], ['highlightjs']);
// A braced comment ends with its paragraph.
check(/table-boundary/, [
    ['a {# b\n| c #} |\n', '<p>a {# b</p><table>', '| |'],
    ['a {% b\n| c %} |\n', '<p>a {% b</p><table>', '| |'],
]);
check(/comment/, [['a {# b\nc #} d\n', '<span class="critic-comment"> bc </span>', '{# b c #}']]);
check(/comment/, [['# a {# b\n  c #} d\n', 'critic-comment', '{# b c #}']], ['prism']);

// A link in a cell keeps the comments and attributes in its text, and what is no link stays text.
check(/comment/, [
    ['| [p {%a%} q](u) |\n', '<a href="u">p  q</a>', '{%a%}'],
    ['| [{% ](u) %} |\n', '<td>[</td>', '{% ](u) %}'],
    ['| [{# ](u) \\| #} |\n', '<td>[<span class="critic-comment"> ](u) \\| </span></td>', '{# ](u) \\| #}'],
], ['prism']);
check(/attributes attr-value class-name/, [
    ['| [p *b*{.a} q](u) |\n', '<strong class="a">b</strong>', '.a'],
    ['| [p [s]{.a} q](u) |\n', '<span class="a">s</span>', '.a'],
    ['| [p {.a} q](u) |\n', '<a href="u">p {.a} q</a>', ''],
], ['prism']);
check(/url/, [
    ['| [[^]](u) |\n', '<td>[[^]](u)</td>', ''],
    ['| [{# a](u) | #} |\n', '<td><a href="u">{# a</a></td>', '[{# a](u)'],
    ['| [{# a](u) |\n\n#}\n', '<td><a href="u">{# a</a></td>', '[{# a](u)'],
    ['| [a[^] b](u) |\n', '<td>[a[^] b](u)</td>', ''],
], ['prism']);
// A destination and a title hold footnote openers and comment openers as text.
check(/url/, [
    ['| [x](a[^]b) |\n', '<td><a href="a[^]b">x</a></td>', '[x](a[^]b)'],
    ['| [x](a "t[^]") |\n', '<td><a href="a" title="t[^]">x</a></td>', '[x](a "t[^]")'],
    ['| [x [b] y](a[^]b) |\n', '<td><a href="a[^]b">x [b] y</a></td>', '[x [b] y](a[^]b)'],
    ['| [x](a "b]( c](") |\n', '<td><a href="a" title="b]( c](">x</a></td>', '[x](a "b]( c](")'],
    ['| [x](a{#b) #} |\n', '<td><a href="a{#b">x</a> #}</td>', '[x](a{#b)'],
    ['| [x [^] ](a[^]b) |\n', '<td>[x [^] ](a[^]b)</td>', ''],
], ['prism']);
check(/bold/, [['| [[]( *a*](u) |\n', '<strong>a</strong></a>', '*a*']], ['prism']);
// C2-I-025: a backtick in a comment of a quote opens no code, nor does the end of a span behind an escaped one.
check(/code/, [
    ['> {#`\n>#}`\n', '<span class="critic-comment">`&gt;</span>`', ''],
    ['> {#`\n> #}`\n', '<span class="critic-comment">`</span>`', ''],
    ['> {#id} `a\n> b`\n', '<code>ab</code>', '`a > b`'],
    ['> a `b\n> c` d\n', '<code>bc</code>', '`b > c`'],
], ['highlightjs']);
check(/code/, [['> \\``a`\n>`\n', '`<code>a</code>&gt;`', '']], ['highlightjs']);

for (const name of ['prism', 'highlightjs']) {
    for (const [head, unit, tail] of [['| ', '[x](a`b) ', '` |'], ['| ', '{# a `|` #} ', '|'], ['{footer-rows=2}\n', '| ^ | < |\n', ''], ['{body-rows="1,1"}\n', '| a | ^ |\n', ''], [':: t\n', ': - [>] | a |\n', ''], ['- > ', '-{} ', 'a'], ['| ', '[{# a](u) ', '|'], ['| ', '[{# a', '](u) |'], ['> ', '{# ` ', 'a\n> b'], ['> ', '\\`` a ', 'a\n> b']]) {
        const ratio = growth(name, (size) => head + unit.repeat(size) + tail, 100);
        assert.ok(ratio < 5, `${name}: ${JSON.stringify(unit)} grows ${ratio.toFixed(1)} times faster than the text`);
        checks++;
    }
}

// Work for each row or entry that reads all bodies or rows of the document. `run` makes each text a new one.
for (const name of ['prism', 'highlightjs']) {
    for (const [what, make, size] of [
        ['bodies', (rows, run) => `x${run}\n\n{body-rows="${Array(rows).fill('0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1').join(',')}"}\n${'| ^ |\n'.repeat(rows)}`, 400],
        ['descriptions', (entries, run) => `x${run}\n\n${'|x|\n'.repeat(entries * 6)}\n${':: t\n: |x|\n\np\n\n'.repeat(entries)}`, 400],
    ]) {
        const ratio = growth(name, make, size);
        assert.ok(ratio < 3, `${name}: a text of many ${what} takes ${ratio.toFixed(1)} times longer per character`);
        checks++;
    }
}

console.log(`color-regressions: ${checks} checks passed`);
