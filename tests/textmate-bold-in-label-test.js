/**
 * TextMate: a bold opener that nothing closes inside a label ends with the
 * label, also when a `*` with an attribute block follows outside of it. The
 * expected reading of every case is the one of carve-js.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { render } from '@markup-carve/carve';
import { INITIAL, Registry } from '@shikijs/vscode-textmate';
import { createJavaScriptRegexEngine } from '@shikijs/engine-javascript';

import { textmateLineTokenizer } from './lib/textmate-lines.js';

const END = '\n\n= End';
const LINK = 'markup.underline.link';
const BOLD = 'markup.bold.carve';
const ATTRIBUTES = 'meta.attributes.carve';

const javascript = createJavaScriptRegexEngine();
async function javascriptTokenizer(path) {
    const grammar = JSON.parse(readFileSync(path, 'utf8'));
    const registry = new Registry({
        onigLib: { createOnigScanner: (sources) => javascript.createScanner(sources), createOnigString: (source) => javascript.createString(source) },
        loadGrammar: () => grammar,
    });
    const textmate = await registry.loadGrammar(grammar.scopeName);
    return (source) => {
        let state = INITIAL;
        return source.split('\n').flatMap((line) => {
            const result = textmate.tokenizeLine(line, state);
            state = result.ruleStack;
            return result.tokens.map(({ startIndex, endIndex, scopes }) => ({ text: line.slice(startIndex, endIndex), scope: scopes.join(' ') }));
        });
    };
}

const unclosed = ['*a b', '*a [b] c', '*a [b [c]] d', '*a \\] b', '*a `]` b', '*a `](` b', '*a ![i](p) b', '*a *b c'];
const labels = [
    { open: '[', close: '](url)', body: 'string.other.link.title.carve', url: true },
    { open: '[', close: '][ref]', body: 'string.other.link.title.carve' },
    { open: '[', close: ']{.y}', body: 'string.other.link' },
    { open: '![', close: '](url)', body: 'string.other.link', url: true },
    { open: '^[', close: ']', body: 'string.other.footnote.inline.carve' },
    { open: ':kbd[', close: ']', body: 'string.unquoted.extension.carve' },
    { open: '= [', close: '](url)', body: 'string.other.link.title.carve', url: true },
    { open: '- [', close: '](url)', body: 'string.other.link.title.carve', url: true },
    { open: '=[', close: '](url)=', body: 'string.other.link.title.carve', url: true },
    { open: '{=[', close: '](url)=}', body: 'string.other.link.title.carve', url: true },
];

for (const path of ['textmate/carve.tmLanguage.json', 'textmate/carve.compact.tmLanguage.json']) {
    for (const [engine, tokenize] of [['oniguruma', await textmateLineTokenizer(path)], ['javascript', await javascriptTokenizer(path)]]) {
        const inScope = (source, scope) => tokenize(source).filter((token) => token.scope.includes(scope)).map((token) => token.text).join('');
        const headed = (source, at) => {
            assert.match(render(source), /<h1>End<\/h1>/, at);
            assert.equal(tokenize(source).filter((token) => token.text.includes('End')).map((token) => token.scope).join(), 'source.carve markup.heading.carve entity.name.section.carve', at);
        };

        for (const { open, close, body, url } of labels) for (const text of unclosed) {
            const source = `${open}${text}${close} z*{.x}${END}`;
            const at = `${path}, ${engine}: ${JSON.stringify(source)}`;
            assert.ok(render(source).includes('z*{.x}'), at);
            headed(source, at);
            assert.ok(!inScope(source, ATTRIBUTES).includes('.x'), at);
            assert.ok(!inScope(source, body).includes('z'), at);
            assert.ok(!inScope(source, BOLD).includes('z'), at);
            if (url) assert.ok(inScope(source, LINK).includes('url'), at);
        }

        // A closer inside the label keeps its block, whatever brackets stand in front of it or in its values.
        for (const { open, close, url } of labels) for (const text of ['*a*', '*a [n]*', '*a \\]*', '*a [n](v)*', '*a [b [c]]*']) {
            const source = `${open}${text}{.x} b${close} z${END}`;
            const at = `${path}, ${engine}: ${JSON.stringify(source)}`;
            if (open === '![') continue;
            assert.match(render(source), /<strong class="x">/, at);
            headed(source, at);
            assert.ok(inScope(source, ATTRIBUTES).includes('.x'), at);
            if (url) assert.ok(inScope(source, LINK).includes('url'), at);
        }
        for (const [open, close] of [['^[', ']'], [':kbd[', ']']]) {
            for (const text of ['*a [b]{k="]"} c', '*a {k="]"} b']) headed(`${open}${text}${close} z*{.x}${END}`, `${path}, ${engine}: ${open}${text}`);
        }
        for (const [open, close] of [['[', '](url)'], ['^[', ']'], [':kbd[', ']'], ['*c [', '](url)*']]) {
            for (const text of ['*a*{k="]"} b', '*a*{k="](u"} b', '*a\nb', '*a [n] b\nc [d] e', '*a\nb*{.x} c']) headed(`${open}${text}${close} z*{.x}${END}`, `${path}, ${engine}: ${open}${text}`);
        }

        // Outside of a label too, that star can be no closer: here it is part of a destination.
        headed(`*a [x](u*{.x}) b${END}`, `${path}, ${engine}: destination in an unclosed run`);
        headed(`*a [x](u*{.x}) b*{.y} c${END}`, `${path}, ${engine}: destination`);
        // A comment behind such a run stays a comment.
        assert.equal(inScope('*a {*{.x}*}*{% c %} z', 'comment'), '{% c %}', `${path}, ${engine}`);
        // Neither is a brace in front of the run the end of its block.
        headed(`{%c%}*a*{.x} b${END}`, `${path}, ${engine}: comment in front`);
        assert.equal(inScope('{%c%}*a*{.x} b', BOLD) + inScope('{%c%}*a*{.x} b', ATTRIBUTES), 'a{.x}', `${path}, ${engine}`);
        assert.equal(inScope('*a [b](u) c*{.x} d', ATTRIBUTES), '{.x}', `${path}, ${engine}`);
        assert.equal(inScope('*a*{.x}{.y} d', BOLD), 'a', `${path}, ${engine}`);
    }
}
console.log('TextMate bold openers end with their label');
