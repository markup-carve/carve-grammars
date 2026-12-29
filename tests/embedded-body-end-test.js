// A comment or string left open in one embedded body (a code fence, a metadata block) ends with
// that body, in every grammar: what follows is colored as after a body that leaves nothing open.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import hljs from 'highlight.js';
import Prism from 'prismjs';
import { createOnigurumaEngine } from '@shikijs/engine-oniguruma';
import { INITIAL, Registry } from '@shikijs/vscode-textmate';
import { bundledLanguages } from 'shiki/langs';
import carve from '../highlightjs/carve.mjs';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);

const F = '```';
const fence = (language, body) => `${F}${language}\n${body}\n${F}\n`;
const highlight = (source) => hljs.highlight(source, { language: 'carve' });
const run = (source) => highlight(source).value;

// The issue's two fences.
assert.equal(run(`${fence('js', '/*')}\n${fence('js', 'const a = 1')}`),
    '<span class="hljs-code"><span class="hljs-keyword">```</span><span class="hljs-title">js</span><span class="language-javascript">\n'
    + '<span class="hljs-comment">/*\n</span></span><span class="hljs-keyword">```</span></span>\n\n'
    + '<span class="hljs-code"><span class="hljs-keyword">```</span><span class="hljs-title">js</span><span class="language-javascript">\n'
    + '<span class="hljs-keyword">const</span> a = <span class="hljs-number">1</span>\n</span><span class="hljs-keyword">```</span></span>\n');

const open = [
    ['js', '/*'], ['js', '`${'], ['js', '`a'], ['ts', '/*'], ['html', '<!--'], ['html', '<script>\n/*'], ['=html', '<!--'], ['css', '/*'],
    ['php', '<?php /*'], ['python', '"""'], ['ruby', '=begin'], ['bash', '"'], ['yaml', 'a: "x'], ['json', '/*'], ['md', '<!--'],
    ['carve', '%%%'], ['carve', '::: note'], ['carve', `${F}js\n/*`.replaceAll('```', '~~~')],
];
const languages = hljs.listLanguages();
for (const [language, body] of open) {
    const first = fence(language, body);
    const second = fence(language, 'const a = 1 # "b"');
    assert.equal(run(`${first}\n${second}`), `${run(first)}\n${run(second)}`, `highlight.js ${language} ${JSON.stringify(body)}`);
    const tokens = (source) => JSON.stringify(Prism.tokenize(source, Prism.languages.carve).slice(-2));
    assert.equal(tokens(`${first}\n${second}`), tokens(`${fence(language, 'x')}\n${second}`), `Prism ${language} ${JSON.stringify(body)}`);
}
for (const [format, body] of [['yaml', 'a: "x'], ['json', '/*'], ['toml', "a = '''"]]) {
    const block = `---${format}\n${body}\n---\n`;
    const after = `\n${fence(format, 'a = "1"')}`;
    assert.equal(run(block + after), run(block) + run(after), `highlight.js metadata ${format}`);
}

// A body the language calls illegal keeps its colors, and a body counts toward the relevance.
assert.match(run(fence('python', 'def f(): => 1')), /<span class="language-python">\n<span class="hljs-keyword">def<\/span>/);
const code = 'const a = 1; /* x */ let b = `x`';
assert.ok(highlight(fence('js', code)).relevance > highlight(fence('txt', code)).relevance);

// No helper language stays registered, and plugins see the document alone.
assert.deepEqual(hljs.listLanguages(), languages);
// A consumer's language under the helper's name, or an alias of it, stays.
const taken = hljs.newInstance();
taken.registerLanguage('javascript', hljs.getLanguage('javascript').rawDefinition);
taken.registerLanguage('carve', carve);
taken.registerLanguage('carve-embedded-body', () => ({ name: 'Mine', aliases: ['carve-embedded-body-'], contains: [] }));
const mine = taken.getLanguage('carve-embedded-body');
const nestedOpen = `\`${F}carve\n${fence('js', '/*')}\`${F}\n\n${fence('js', 'const a = 1')}`;
for (const source of [fence('js', 'const a = 1'), `${fence('js', '/*')}\n${fence('js', 'const a = 1')}`, nestedOpen]) {
    assert.equal(taken.highlight(source, { language: 'carve' }).value, run(source), source);
    assert.equal(taken.getLanguage('carve-embedded-body'), mine);
    assert.equal(taken.getLanguage('carve-embedded-body-'), mine);
    assert.deepEqual(taken.listLanguages(), ['javascript', 'carve', 'carve-embedded-body']);
}
// Nor does a lookup that always finds something keep the search for a free name going.
const lookup = taken.getLanguage;
taken.getLanguage = (name) => lookup(name) ?? lookup('carve-embedded-body');
assert.equal(taken.highlight(fence('js', 'const a = 1'), { language: 'carve' }).value, run(fence('js', 'const a = 1')));
const seen = [];
const plugin = { 'before:highlight': ({ language }) => seen.push(language) };
hljs.addPlugin(plugin);
run(fence('js', '# 1'));
hljs.removePlugin?.(plugin);
assert.deepEqual(seen, ['carve']);

// A language highlight.js does not know leaves its body plain.
const bare = hljs.newInstance();
bare.registerLanguage('carve', carve);
assert.equal(bare.highlight(fence('js', 'const a = 1'), { language: 'carve' }).value,
    '<span class="hljs-code"><span class="hljs-keyword">```</span><span class="hljs-title">js</span>\nconst a = 1\n<span class="hljs-keyword">```</span></span>\n');

// A definition built with one instance also works in another.
const other = hljs.newInstance();
other.registerLanguage('javascript', hljs.getLanguage('javascript').rawDefinition);
other.registerLanguage('carve', () => carve(bare));
for (const source of [`${fence('js', '/*')}\n${fence('js', 'const a = 1')}`, fence('py', 'x = 1')]) {
    const expected = source.includes('py') ? '\nx = 1\n' : run(source);
    assert.ok(other.highlight(source, { language: 'carve' }).value.includes(expected), source);
}
assert.ok(other.highlight(fence('js', '# const a'), { language: 'carve' }).value.includes('\n# const a\n'));
other.registerLanguage('second', carve);
const nested = `\`${F}carve\n${fence('js', 'const a = 1')}\`${F}\n`;
assert.match(other.highlight(nested, { language: 'second' }).value, /language-javascript/);

const embedded = new Map();
for (const name of ['javascript', 'html', 'css', 'php', 'python', 'yaml', 'json', 'toml']) {
    for (const language of (await bundledLanguages[name]()).default) embedded.set(language.scopeName, language);
}
const engine = await createOnigurumaEngine(import('shiki/wasm'));
for (const name of ['carve', 'carve.compact']) {
    const grammar = JSON.parse(readFileSync(resolve(`textmate/${name}.tmLanguage.json`), 'utf8'));
    const registry = new Registry({
        onigLib: {
            createOnigScanner: (sources) => engine.createScanner(sources),
            createOnigString: (source) => engine.createString(source),
        },
        loadGrammar: (scope) => (scope === grammar.scopeName ? grammar : embedded.get(scope) ?? null),
    });
    const loaded = await registry.loadGrammar(grammar.scopeName);
    const after = `\n# After\n\n${fence('js', 'const a = 1')}`;
    // The scopes of `after` below `source`.
    const below = (source) => {
        let state = INITIAL;
        return (source + after).split('\n').map((line) => {
            const result = loaded.tokenizeLine(line, state);
            state = result.ruleStack;
            return result.tokens.map((token) => token.scopes.join(' ')).join('\n');
        }).slice(-after.split('\n').length);
    };
    for (const [language, body] of open) {
        // An embedded Carve body has a rule of its own, see #fenced_code_languages.
        if (language === 'carve') continue;
        assert.deepEqual(below(fence(language, body)), below(fence(language, 'x')), `${name} ${language} ${JSON.stringify(body)}`);
    }
    for (const lead of ['', 'Text\n\n']) {
        for (const [format, body] of [['yaml', 'a: "x'], ['yaml', "a: 'x\n\nb: 1"], ['json', '/*'], ['json', '{"a": "x'], ['toml', 'x = [']]) {
            const block = (text) => `${lead}---${format}\n${text}\n---\n`;
            const scopes = below(block(body));
            assert.ok(scopes[1].includes('markup.heading.carve'), `${name} metadata ${format} ${JSON.stringify(body)}`);
            assert.deepEqual(scopes, below(block('')), `${name} metadata ${format} ${JSON.stringify(body)}`);
        }
    }
}
console.log('Embedded bodies: what one leaves open ends with it');
