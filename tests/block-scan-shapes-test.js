// Shapes where the block scan of highlight.js and Prism follows the engine.
import assert from 'node:assert/strict';
import Prism from 'prismjs';
import { render } from '@markup-carve/carve';
import { engines, growth, scopeAt } from './lib/scopes.js';

const kinds = {
    code: { html: /<code>/, scope: /code|raw-inline|math|literal|string/ },
    heading: { html: /<h1[^>]*>h</, scope: /title important|section/ },
    comment: { html: /^(?![^]*\{%)/, scope: /comment/ },
};
const checks = (cases) => {
    for (const [kind, source, text] of cases) {
        const { html, scope } = kinds[kind];
        const expected = html.test(render(source));
        for (const name of ['highlightjs', 'prism']) assert.equal(scope.test(scopeAt(name, source, text)), expected, `${name}: ${kind} in ${JSON.stringify(source)}`);
    }
};
checks([
    // C2-I-024: a comment line is no line of the text, and no code span reaches over it.
    ['code', '> x\n> > ```\n> %% comment\n> > ```', '```'], ['code', '> x\n> > ```\n> y\n> > ```', '```'],
    ['code', 'x `abc\n%% note\nd`', 'abc'], ['code', 'x `abc\nnote\nd`', 'abc'], ['code', '> x `abc\n> %% note\n> d`', 'abc'],
    ['code', '- x `abc\n  %% note\n  d`', 'abc'], ['code', '# x `abc\n%% note\n  d`', 'abc'], ['code', ':: x `abc\n%% note\n   d`\n: y', 'abc'],
    ['code', '^[x `abc\n%% note\nd` e]', 'abc'], ['code', 'x $`abc\n%% note\nd`', 'abc'], ['code', 'x `<b>\n%% note\nd`{=html}', '<b>'],
    ['code', 'x `a\n%% note\nb` abc `d', 'abc'],
    ['comment', 'x {% abc\n%% note\nd %}', 'abc'], ['comment', 'x {% abc\nnote\nd %}', 'abc'], ['comment', 'x {% abc\n>%% note\nd %}', 'abc'],
    // C2-B-243: an indented region marker below a `+` is no plain comment line.
    ['heading', '- ```\n+\n  %% #region title\n# h', '# h'], ['heading', '- ```\n+\n%% #region title\n# h', '# h'], ['heading', '- ```\n+\n  %% note\n# h', '# h'],
    // C2-I-025: a bracket in a braced comment ends no label.
    ...['{% ] %}', '{% [ %}', '{# ] #}', '{%} ] %}', '{% ]', '{%%} ]', '` {% ` ] %}', '\\{% ] %}'].map((label) => ['heading', `![a ${label} b](dest)\n^ cap\n# h`, '# h']),
    // C2-B-204: an unquoted value may hold an apostrophe.
    ...["@a:don't @code @b:don't", "@a:'x @code y'", "@a:'x' @code @b:'y'", '@a:b:"c @code @d:e"'].flatMap((options) => [
        ['heading', `{{ x ${options} }}\n^ cap\n# h`, '# h'], ['heading', `- {{ x ${options} }}\n  ^ cap\n  # h`, '# h']]),
]);
for (const name of ['highlightjs', 'prism']) assert.match(scopeAt(name, "{{ x @a:don't @code @b:don't }}\n^ cap", '^'), /caption/, name);

// C2-B-010: a lone CR is content of a note, also where no hook masks it.
const tokens = (source) => Prism.tokenize(source, Prism.languages.carve).map((token) => token.type ?? '').join(' ').trim();
for (const [source, note] of [['Text^[a\r\rb]', true], ['Text^[a\n\r\nb]', false], ['Text^[a\n\rb]', true], ['Text^[a\n\nb]', false], ['Text^[a\r\n\r\nb]', false], ['Text^[a\\\r\\\rb]', true]]) {
    assert.equal(/fnref/.test(render(source)), note, `engine: ${JSON.stringify(source)}`);
    assert.equal(tokens(source), note ? 'inline-footnote' : '', JSON.stringify(source));
}

// One entry in several places has the colors of its own place each time. Prism keeps the matches of long texts only.
for (const lead of ['1. a\n\n', '- - a\n\n', ':: o\n: p\n\n', '  - a\n\n', '']) {
    for (const below of ['%% note\n  : ', '  more *b*\n    : ', '  : x\n: ', '  > q\n  : ']) {
        const long = 'word '.repeat(110);
        const source = (words) => `${lead}:: term\n${below}${words}\n\n- - a\n\n:: term\n${below}${words}\n\n:: term\n${below}${words}\n`;
        const scopes = (words) => {
            const text = source(words);
            const inWords = (at) => {
                const from = text.lastIndexOf(words, at);
                return from !== -1 && at < from + words.length;
            };
            return engines.prism(text).filter((scope, at) => !inWords(at));
        };
        assert.deepEqual(scopes(long), scopes('word '), `${lead}${below}`);
    }
}

for (const name of ['highlightjs', 'prism']) {
    for (const [unit, head, end] of [['{% ', '![a ', '](b)\n'], ['{% ] %}', '![a ', '](b)\n'], ['{# ', '![a ', '](b)\n'], ["@a:don't ", '{{ x ', '}}\n^ c'], ['`a\n%% b\n', '', '`'], ['{% a\n%% b\n', '', '%}']]) {
        const ratio = growth(name, (size) => head + unit.repeat(size) + end, 100);
        assert.ok(ratio < 5, `${name}: ${JSON.stringify(unit)} grows ${ratio.toFixed(1)} times faster than the text`);
    }
}
console.log('block scan shapes: comments, regions, labels, options and kept entries');
