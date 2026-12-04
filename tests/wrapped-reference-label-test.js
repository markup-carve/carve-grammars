import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHighlighter } from './lib/shiki.js';
import { covered, textmateLineTokenizer } from './lib/textmate-lines.js';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const grammar = JSON.parse(readFileSync('textmate/carve.tmLanguage.json', 'utf8'));
const highlighter = await createHighlighter({ themes: ['github-light'], langs: [grammar] });
const tokenize = await textmateLineTokenizer('textmate/carve.tmLanguage.json');
const leaves = source => highlighter.codeToTokensBase(source, {
    lang: 'carve', theme: 'github-light', includeExplanation: true,
}).map(line => line.flatMap(token => (token.explanation ?? []).map(part => ({
    text: token.content, scopes: part.scopes.map(scope => scope.scopeName),
}))));
const has = (line, scope) => line.some(token => token.scopes.includes(scope));
const link = '[the HTML docs][a long\nlabel]';
const sample = `[a long label]: https://example.com\n\nSee ${link}.`;
const sampleTokens = leaves(sample);
assert.ok(has(sampleTokens[2], 'string.other.link.title.carve'));
assert.ok(has(sampleTokens[2], 'constant.other.reference.link.carve'));
assert.ok(has(sampleTokens[3], 'constant.other.reference.link.carve'));
assert.ok(has(sampleTokens[3], 'punctuation.definition.link.carve'));
assert.equal(covered(tokenize, sample, 'constant.other.reference.link.carve'), 'a long labela longlabel');
for (const source of [
    '[a][one\ntwo\nthree]',
    '![alt][a long\nlabel]',
    '![alt][one\ntwo\nthree]',
]) {
    const tokens = leaves(source);
    for (const line of tokens) assert.ok(has(line, 'constant.other.reference.link.carve'), source);
    assert.ok(has(tokens.at(-1), 'punctuation.definition.link.carve'), source);
}
assert.ok(has(leaves('![alt][a long\nlabel]')[0], 'string.other.image.alt.carve'));
const markedText = leaves('[the *HTML* docs][a long\nlabel]');
assert.ok(has(markedText[0], 'markup.bold.carve'));
assert.ok(has(markedText[1], 'constant.other.reference.link.carve'));
for (const source of ['[a][one \\] two\nthree]', '![a][one \\] two\nthree]']) {
    assert.ok(has(leaves(source)[1], 'constant.other.reference.link.carve'), source);
}
assert.ok(has(leaves('See [a][Acme\nInc. report]')[1], 'constant.other.reference.link.carve'));
for (const source of [
    'See [a][b\n| cell |',
    '- See [a][b\n  continuation\n\n- next',
    '| See [a][b |\n| --- |\n| next |',
]) {
    const tokens = leaves(source);
    assert.ok(has(tokens[0], 'constant.other.reference.link.carve'), source);
    assert.ok(!has(tokens.at(-1), 'constant.other.reference.link.carve'), source);
}
assert.equal(covered(tokenize, 'See [a][b\nstill open\n\n- item', 'constant.other.reference.link.carve'), 'bstill open');
for (const source of ['[a][foo\n# heading]', '[a][foo\n- item]', '[a][foo\n> quote]', '![alt][foo\n| row]']) {
    assert.ok(has(leaves(source)[1], 'constant.other.reference.link.carve'), source);
}
const quoted = '> [a][foo\n> bar]';
const quotedTokens = tokenize(quoted);
assert.ok(quotedTokens.some(token => token.text.includes('bar') && token.scope.includes('constant.other.reference.link.carve')));
assert.ok(tokenize('> ![alt][foo\n> bar]').some(token => token.text.includes('bar') && token.scope.includes('constant.other.reference.link.carve')));
assert.ok(has(leaves('![alt][foo\n# bar]')[1], 'constant.other.reference.link.carve'));
assert.equal(covered(tokenize, '[a][foo\n%% note\nbar]', 'constant.other.reference.link.carve'), 'foo');
assert.equal(covered(tokenize, '[a][foo\n%% note ]\nbar]', 'constant.other.reference.link.carve'), 'foo');
assert.equal(covered(tokenize, '# See [a][b\ntext *b*', 'constant.other.reference.link.carve'), '');
assert.ok(covered(tokenize, '# See [a][b\ntext *b*', 'markup.bold.carve').includes('b'));
for (const source of ['# ![alt][b\ntext *bold*', '# See [a [b] c][d\ntext *bold*', '# See [a][b and *bold*']) {
    assert.equal(covered(tokenize, source, 'constant.other.reference.link.carve'), '', source);
    assert.equal(covered(tokenize, source, 'markup.bold.carve'), 'bold', source);
}
assert.equal(covered(tokenize, '[a][^foo\nbar *b*', 'constant.other.reference.link.carve'), '');
assert.equal(covered(tokenize, '[a][one\ntwo | three | four]', 'constant.other.reference.link.carve'), 'onetwo | three | four');
for (const source of ['[see][@smith\np. 3]', '![alt][@smith\np. 3]']) {
    assert.equal(covered(tokenize, source, 'constant.other.reference.link.carve'), '', source);
}
assert.equal(covered(tokenize, '![alt][b\n| x [y] |{.c}', 'constant.other.reference.link.carve'), 'b');
for (const source of ['> [a][b\n> \n> next', '> ![alt][b\n> \n> next']) {
    assert.equal(covered(tokenize, source, 'constant.other.reference.link.carve'), 'b');
}
assert.equal(covered(tokenize, '![alt][b\n\nnext', 'constant.other.reference.link.carve'), 'b');
const rendered = spawnSync(process.execPath, ['node_modules/@markup-carve/carve/dist/cli.js', 'render', '--to', 'html'], {
    input: '[foo bar]: /x\n\n' + quoted,
    encoding: 'utf8',
});
assert.equal(rendered.status, 0, rendered.stderr);
assert.match(rendered.stdout, /<blockquote><p><a href="\/x">a<\/a><\/p><\/blockquote>/);
const tableTokens = tokenize('| See [a][b |\n| --- |\n| next |');
assert.ok(tableTokens.some(token => token.text === '|' && token.scope.includes('punctuation.separator.table.carve')));
assert.ok(!tableTokens.some(token => token.text === '|' && token.scope.includes('constant.other.reference.link.carve')));
assert.ok(has(leaves('[a][foo|bar\nbaz]')[1], 'constant.other.reference.link.carve'));
assert.ok(has(leaves('[a][foo\nbar|baz] or x | y')[1], 'constant.other.reference.link.carve'));
assert.ok(has(leaves('[a][foo\nbar|baz|qux]')[1], 'constant.other.reference.link.carve'));
assert.ok(has(leaves('[a][Smith\ncivil. report]')[1], 'constant.other.reference.link.carve'));
const fenceTokens = leaves('See [a][b\n```js\ncode\n```');
assert.ok(!has(fenceTokens[1], 'constant.other.reference.link.carve'));
assert.ok(has(fenceTokens[1], 'markup.fenced_code.block.carve'));
const commented = 'See [a][one\ntwo %% note ]\nthree]';
assert.equal(covered(tokenize, commented, 'constant.other.reference.link.carve'), 'onetwo');
assert.ok(!has(leaves(commented)[2], 'constant.other.reference.link.carve'));
const textWrap = '[the HTML\ndocs][label]';
assert.ok(!leaves(textWrap).some(line => has(line, 'constant.other.reference.link.carve')));
const prismCovered = (source, type) => {
    let out = '';
    const visit = (node, inside) => {
        if (typeof node === 'string') { if (inside) out += node; }
        else if (Array.isArray(node)) node.forEach(child => visit(child, inside));
        else visit(node.content, inside || node.type === type);
    };
    visit(Prism.tokenize(source, Prism.languages.carve), false);
    return out;
};
const image = '![alt][a long\nlabel]';
assert.equal(prismCovered(image, 'reference-image'), image);
assert.equal(prismCovered(image, 'constant'), 'a long\nlabel');
assert.match(hljs.highlight(image, { language: 'carve' }).value, /<span class="hljs-link">!\[alt\]\[a long\nlabel\]<\/span>/);
for (const newline of ['\n', '\r', '\r\n']) {
    for (const prefix of ['[text]', '![alt]']) {
        const source = `${prefix}[ref${newline}name]`;
        assert.equal(hljs.highlight(source, { language: 'carve' }).value,
            `<span class="hljs-link">${source}</span>`, JSON.stringify(source));
    }
}
for (const source of ['![alt][foo %% note\nbar]', '[a][foo %% note\nbar]']) {
    assert.equal(prismCovered(source, 'reference-image'), '', source);
    assert.equal(prismCovered(source, 'url'), '', source);
    assert.doesNotMatch(hljs.highlight(source, { language: 'carve' }).value, /hljs-link/, source);
}
for (const source of ['[see][@smith\np. 3]', '![alt][@smith\np. 3]', '![alt][b\n| x [y] |{.c}']) {
    assert.equal(prismCovered(source, 'reference-image'), '', source);
    assert.equal(prismCovered(source, 'url'), '', source);
    assert.doesNotMatch(hljs.highlight(source, { language: 'carve' }).value, /hljs-link/, source);
}
assert.equal(prismCovered('![alt][see\n--- draft]', 'reference-image'), '![alt][see\n--- draft]');
assert.ok(hljs.highlight('![alt][see\n--- draft]', { language: 'carve' }).value.startsWith('<span class="hljs-link">!'));
for (const source of [
    '![alt][unfinished\n- item [x]',
    '![alt][unfinished\n1. item [x]',
    '![alt][unfinished\n. item [x]',
    '![alt][unfinished\n$$\n[x]',
    '[a][foo\n# heading]',
    '[a][foo\n> quote]',
]) {
    assert.equal(prismCovered(source, source.startsWith('!') ? 'reference-image' : 'url'), source);
    assert.match(hljs.highlight(source, { language: 'carve' }).value, /hljs-link/, source);
}
for (const source of [
    '![alt][unfinished\n\n- item [x]',
    '![alt][unfinished\n***\n[x]',
]) {
    assert.equal(prismCovered(source, 'reference-image'), '');
    assert.ok(hljs.highlight(source, { language: 'carve' }).value.startsWith('!'));
}
assert.equal(prismCovered(textWrap, 'url'), textWrap);
assert.match(hljs.highlight(textWrap, { language: 'carve' }).value, /<span class="hljs-link">\[the HTML\ndocs\]\[label\]<\/span>/);
console.log('Wrapped reference labels: TextMate, Shiki, Prism and highlight.js passed');
