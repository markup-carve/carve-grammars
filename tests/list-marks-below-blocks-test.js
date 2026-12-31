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

// Lines of the paragraph above them, whatever a quote or an item would open there.
isText('- > abc\n  > ⟦#⟧ last', 'heading');
isText('- > abc\n  > ⟦=⟧ last', 'heading');
isText(':: t\n: > abc\n  > ⟦#⟧ last', 'heading');
check('- > abc\n\n  > ⟦#⟧ last', 'heading');

// A quoted line of a note or description goes on with its code.
check('[^1]: > ⟦`⟧abc\n  last` x', 'code');
check('[^1]: > `abc\n  ⟦l⟧ast` x', 'code');
check(':: t\n: > `abc\n  ⟦l⟧ast` x', 'code');
check('> `abc\n⟦%%⟧ c\nlast` x', 'comment');
isText('[^1]: > `abc\n\n  ⟦l⟧ast` x', 'code');
check('[^1]: > `abc\n- ⟦l⟧ast` x', 'code');

// Fence runs in text are the ends of one code span, whatever quote markers stand on its lines.
for (const info of ['', 'js']) {
    check(`> He wrote:\n> > ${F}${info}\n> > ⟦*ls*⟧\n> > ${F}`, 'code');
    check(`> He wrote:\r\n> > ${F}${info}\r\n> > ⟦*ls*⟧\r\n> > ${F}\r\n`, 'code');
    check(`> - a\n>   > ${F}${info}\n>   > ⟦*ls*⟧\n>   > ${F}`, 'code');
    check(`1. a\n\n> b\n> > ${F}${info}\n> > ⟦*ls*⟧\n> > ${F}`, 'code');
    check(`> b\n> > ${F}${info}\n> > x\n> > ${F}\n> ⟦*ls*⟧`, 'strong');
}
check(`> b\n> > ${F}\n> > x\n\n⟦*ls*⟧`, 'strong');
isText('::: note\n> q\n> ⟦#⟧ r\n:::', 'heading');
// The engine opens 200 divs; a further opener is text, and so is a heading marker below it.
isText(`${'::: n\n'.repeat(200)}::: n\n⟦#⟧ b`, 'heading');
check(`${'::: n\n'.repeat(199)}::: n\n⟦#⟧ b`, 'heading');

// C2-B-243: comment lines at any indent stand between a `+` and its block.
check('> x\n+\n  %% note\n⟦-⟧ last', 'marker');
check('> x\n+\n\t%% a\n%% b\n⟦-⟧ last', 'marker');
check('- x\n+\n     %% note\n⟦#⟧ last', 'heading');
isText('- +\n  %% note\n⟦#⟧ last', 'heading');

// C2-B-147: only the option `code` lets an include take a caption.
isText('{{ "x @code" }}\n^ caption\n⟦#⟧ h', 'heading');
isText('{{ x @a:"p @code" }}\n^ caption\n⟦#⟧ h', 'heading');
isText("{{ x @a:'p @code' }}\n^ caption\n⟦#⟧ h", 'heading');
check('{{ x @code }}\n^ caption\n⟦#⟧ h', 'heading');
check('{{ "x" @a:"b" @code }}\n^ caption\n⟦#⟧ h', 'heading');

// An item below an attached term is no more of the term.
check('- +\n:: term\n    ⟦-⟧ last', 'marker');
check('- +\n:: term\n    ⟦1.⟧ last', 'marker');

// A paragraph of one image takes a caption.
check('![a](a(b(c)d)e)\n^ cap\n⟦#⟧ h', 'heading');
check('![a](b\\)c)\n^ cap\n⟦#⟧ h', 'heading');
check('![a](b "t(")\n^ cap\n⟦#⟧ h', 'heading');
check('![a [b] `]`](b){.x}\n^ cap\n⟦#⟧ h', 'heading');
isText('![a](a(b)\n^ cap\n⟦#⟧ h', 'heading');
isText('![a](b) ![c](d)\n^ cap\n⟦#⟧ h', 'heading');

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

// The same text again gives the same tokens: no matcher hands out a match that it keeps.
{
    const sources = [];
    JSON.parse(readFileSync(new URL('../spec/spec/0.2/conformance/examples.json', import.meta.url), 'utf8'), (key, value) => {
        if ((key === 'input' || key === 'source') && typeof value === 'string') sources.push(value);
        return value;
    });
    const page = [...new Set(sources)].slice(0, 400).join('\n\n');
    assert.ok(page.length > 10000, `${page.length} characters`);
    for (const source of ['Use `<br>`{=html} for a break and `<hr>`{=html} for a rule.', ...sources, page]) {
        for (const engine of ['highlightjs', 'prism']) {
            const first = engines[engine](source);
            assert.equal(first.length, source.length, `${engine}: ${JSON.stringify(source.slice(0, 200))}`);
            for (const call of ['second', 'third']) assert.deepEqual(engines[engine](source), first, `${engine}, ${call} call: ${JSON.stringify(source.slice(0, 200))}`);
        }
    }
}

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
    'comments between a plus and its block': (size) => `> x\n+\n${'  %% note\n'.repeat(size * 5)}- last\n\n`.repeat(5),
    'images with nested parentheses': (size) => `![a](${'(b'.repeat(size * 25)}${')'.repeat(size * 25)})\n^ cap\n`,
    'open images on a line': (size) => '![a]('.repeat(size * 25),
    'open code in quoted notes': (size) => '[^1]: > `abc\n  last` x\n\n'.repeat(size),
    'items in descriptions': (size) => ':: t\n: - d\n\nx\n\n'.repeat(size * 3),
    'headings in descriptions': (size) => ':: t\n: # h\n\nx\n\n'.repeat(size * 3),
    'items in descriptions in items': (size) => '- a\n\n  :: t\n  : - d\n\n'.repeat(size * 3),
    'items below quoted text': (size) => '> q\n> - b\n\n'.repeat(size * 3),
    'items below quoted text in a div': (size) => `::: n\n${'> q\n> - b\n\n'.repeat(size * 3)}`,
    'items below quoted text in open divs': (size) => '::: n\n> q\n> - b\n\n'.repeat(size * 3),
    'fences below quoted text': (size) => `> q\n> > ${F}\n> > *b*\n> > ${F}\n\n`.repeat(size * 3),
    'code in a quoted text line': (size) => `\`a\`\n> > ${F}\n> > *b*\n> > ${F}\n> c `.repeat(size * 3),
    'indented descriptions': (size) => ':: a\n  : b\nc\n\n'.repeat(size * 3),
    'indented terms': (size) => ':: a\n  :: b\nc\n\n'.repeat(size * 3),
    'indented descriptions behind an open fence': (size) => `${F}\n:: a\n  : - b\n`.repeat(size * 3),
    'comment fences in lazy lines': (size) => ': a\n> %%%\n'.repeat(size * 3),
    'open code above terms': (size) => 'b` c\n:: a\n'.repeat(size * 3),
    'open divs': (size) => '::: n\nb\n\n'.repeat(size * 30),
    'open fences in descriptions': (size) => `:: t\n: - ${F}\n`.repeat(size * 6),
};
for (const [name, make] of Object.entries(SOURCES)) {
    for (const engine of ['highlightjs', 'prism']) {
        const ratio = growth(engine, make, 40);
        assert.ok(ratio < 5, `${engine}: ${name} grows by ${ratio.toFixed(1)} per character`);
    }
}

// A search for the next line break stays in the span that asks, not in the text behind it.
{
    const { indexOf } = String.prototype;
    const source = '`x` $`y` !`z` '.repeat(500) + 'word '.repeat(2000);
    let searched = 0;
    String.prototype.indexOf = function (text, from = 0) {
        const found = indexOf.call(this, text, from);
        if (text === '\n') searched += (found === -1 ? this.length : found) - from;
        return found;
    };
    try {
        engines.prism(source);
    } finally {
        String.prototype.indexOf = indexOf;
    }
    assert.ok(searched < source.length * 50, `prism searched ${searched} characters for line breaks in ${source.length}`);
}

// Prism keeps what it found in a text, so these are timed with a new text in each run.
let run = 0;
for (const shape of ['    a\n:: - b\n', ':: a\n  : b\nc\n\n', '> > {{ a }}\n> - [x] b\n', '::: n\n> q\n> - b\n\n', `\`b\n[^1]: [r]: b\n~~~\n- > ${F}\n- b\n`]) {
    const time = (count) => Math.min(...[1, 2, 3].map(() => {
        const source = `${shape.repeat(count)}\n\nRun ${++run}.`;
        const start = process.cpuUsage();
        engines.prism(source);
        const { user, system } = process.cpuUsage(start);
        return (user + system) / 1000;
    }));
    time(300);
    const [few, many] = [300, 2400].map(time);
    assert.ok(many < Math.max(few, 1) * 8 * 4, `prism: ${JSON.stringify(shape)} takes ${few.toFixed(0)} ms 300 times and ${many.toFixed(0)} 2400 times`);
}

// Prism runs its rules again for each token that a later rule takes back. They must not read the text to its end each time.
{
    const { exec } = RegExp.prototype;
    const searched = (source) => {
        let total = 0;
        RegExp.prototype.exec = function (text) {
            const from = this.global || this.sticky ? this.lastIndex : 0;
            const match = exec.call(this, text);
            if (text === source && !this.sticky) total += (match ? match.index + match[0].length : text.length) - from;
            return match;
        };
        try {
            engines.prism(source);
        } finally {
            RegExp.prototype.exec = exec;
        }
        return total / source.length;
    };
    const shapes = [
        ':: a\n  : b\nc\n\n', ':: a\n  :: b\nc\n\n', `${F}\n:: a\n  : - b\n`, `1. a\n    ${F}\n${F}\n%% b\n`, ': a\n> %%%\n', 'b` c\n:: a\n',
        ':: %%%\n> ~~~\n', '> q\n> - b\n\n', '`a` b\n$`c\n', '  %%%\na. *b\n', '*a `x` b*\n', '> > {{ a }}\n> - [x] b\n', '| a %% c | b |\n\n',
    ];
    for (const shape of shapes) {
        const [few, many] = [50, 400].map((count) => searched(shape.repeat(count)));
        assert.ok(many < few * 2, `prism searches ${few.toFixed(0)} characters per character of 50 times ${JSON.stringify(shape)}, and ${many.toFixed(0)} of 400 times`);
    }
}

// The kept matches do not carry the quote depth of one text into the next.
{
    const tokens = (quote, letter) => JSON.stringify(Prism.tokenize(`${quote} a\n> > > - ${letter.repeat(504)}`, Prism.languages.carve)).replaceAll(letter, 'X');
    const alone = tokens('> >', 'Y');
    tokens('>', 'X');
    assert.equal(tokens('> >', 'X'), alone, 'prism colors a quote as it does in a new process');
}

// Nor are they compared to the end of an equal text on every call.
{
    let highlight;
    const copy = (count) => Buffer.from('`a` b '.repeat(count)).toString();
    const time = (source) => {
        const start = performance.now();
        highlight(source);
        return performance.now() - start;
    };
    for (const run of [(source) => Prism.tokenize(source, Prism.languages.carve), engines.prism]) {
        highlight = run;
        const [few, many] = [8000, 64000].map((count) => {
            const source = copy(count);
            for (const text of [source, 'short', copy(count)]) run(text);
            return Math.min(time(source), time(source));
        });
        assert.ok(many < few * 20 + 100, `prism takes ${few.toFixed(0)} ms for a copy of 8,000 code spans and ${many.toFixed(0)} for 64,000`);
    }
}

// A CRLF is one line end. Read as two, it doubles the time with each line below an open block.
for (const opener of [F, '::: note', '%%%', '> q', `> ${F}`, `- ${F}`, 'Text^[a note', 'Text [a link']) {
    for (const line of ['some words', 'a\n', '> b', '>']) {
        for (const engine of ['highlightjs', 'prism']) {
            const time = (count) => Math.min(...[1, 2, 3].map((run) => {
                const source = `Text ${run}.\n\n${opener}\n${`${line}\n`.repeat(count)}`.replaceAll('\n', '\r\n');
                const start = performance.now();
                engines[engine](source);
                return performance.now() - start;
            }));
            const name = `${engine}: ${JSON.stringify(opener)} above lines of ${JSON.stringify(line)}`;
            // Ends a broken run before the sizes that would not finish.
            const [short, longer] = [16, 21].map(time);
            assert.ok(longer < short * 5 + 30, `${name} takes ${short.toFixed(0)} ms for 16 lines and ${longer.toFixed(0)} for 21`);
            const [few, many] = [30, 300].map(time);
            assert.ok(many < few * 60 + 100, `${name} takes ${few.toFixed(0)} ms for 30 lines and ${many.toFixed(0)} for 300`);
        }
    }
}
console.log(`${checked} item, fence and heading checks passed`);
