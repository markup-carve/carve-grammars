/**
 * highlight.js: `carve` code fences nest to any depth (carve-grammars#1232).
 * The state of a document that is still being highlighted is kept, and the
 * state of a finished one is released.
 */
import assert from 'node:assert/strict';

import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

// The grammar's per-document states are the Map values that hold a `stack`.
const NativeMap = globalThis.Map;
const stores = new Set();
let most = 0;
class WatchedMap extends NativeMap {
    set(key, value) {
        super.set(key, value);
        if (value && typeof value === 'object' && Array.isArray(value.stack)) {
            stores.add(this);
            most = Math.max(most, this.size);
        }
        return this;
    }
}
const kept = () => Math.max(...[...stores].map((store) => store.size));

const instanceWith = (factory) => {
    const instance = hljs.newInstance();
    globalThis.Map = WatchedMap;
    try {
        instance.registerLanguage('carve', factory);
    } finally {
        globalThis.Map = NativeMap;
    }
    return (source) => {
        const result = instance.highlight(source, { language: 'carve' });
        assert.equal(result.errorRaised, undefined, `${result.errorRaised?.stack}\n${source.slice(0, 200)}`);
        return result.value;
    };
};

const nested = (depth, body, wrap = (fence) => fence) => {
    let source = body;
    for (let level = 0; level < depth; level++) {
        const run = '`'.repeat(3 + level);
        source = wrap(`${run}carve\n${source}\n${run}`, level);
    }
    return source;
};
const expectedNested = (depth, body) => {
    let value = body;
    for (let level = 0; level < depth; level++) {
        const run = '`'.repeat(3 + level);
        value = `<span class="hljs-code"><span class="hljs-keyword">${run}</span><span class="hljs-title">carve</span>`
            + `<span class="language-carve">\n${value}\n</span><span class="hljs-keyword">${run}</span></span>`;
    }
    return value;
};

// With the instance passed, as `registerLanguage` does, and without it.
for (const [name, factory] of [['instance', carve], ['no instance', () => carve()]]) {
    const highlight = instanceWith(factory);
    for (const depth of [1, 4, 5, 6, 12, 40]) {
        assert.equal(highlight(nested(depth, 'x')), expectedNested(depth, 'x'), `${name}: ${depth} levels`);
        assert.ok(kept() <= 4, `${name}: ${kept()} documents kept after ${depth} levels`);
    }

    // The outer documents go on after the nested ones: text, a second nest and the div around it.
    const twice = `${nested(6, 'x')}\n\n*b*\n\n${nested(6, 'y')}\n`;
    assert.equal(highlight(twice), `${expectedNested(6, 'x')}\n\n<span class="hljs-strong">*b*</span>\n\n${expectedNested(6, 'y')}\n`, name);
    // Every level's fence stands in a div of its own width, whose closer is no opener.
    const inDivs = nested(7, 'x', (fence, level) => `${':'.repeat(3 + level)} note\n${fence}\n${':'.repeat(3 + level)}\n\n# H`);
    const levels = highlight(inDivs);
    assert.equal(levels.match(/<span class="hljs-section"># H<\/span>/g)?.length, 7, `${name}: the heading below each div`);
    for (let level = 0; level < 7; level++) {
        const colons = ':'.repeat(3 + level);
        assert.ok(levels.includes(`\n<span class="hljs-keyword">${colons}</span>\n\n`), `${name}: closer ${colons}`);
    }
    // Fences on a marker line and fences left open.
    const items = nested(6, 'x', (fence) => `- ${fence.replace(/\n(?=[^\n])/g, '\n  ')}`);
    assert.equal(highlight(items).match(/<span class="hljs-title">carve<\/span>/g).length, 6, `${name}: marker lines`);
    highlight(Array.from({ length: 8 }, (_, level) => '`'.repeat(10 - level) + 'carve').join('\n') + '\nx\n');

    // Many fences in one document, and many documents, leave a few states behind.
    most = 0;
    const count = 600;
    const long = Array.from({ length: count }, (_, i) => `\`\`\`carve\n::: note\nx${i}\n:::\n\`\`\`\n`).join('\n');
    const value = highlight(long);
    assert.equal(value.match(/<span class="hljs-title">carve<\/span>/g).length, count, name);
    for (let i = 0; i < 100; i++) highlight(`${nested(3, `x${i}`)}\n${'text '.repeat(100 - i)}`);
    // Unclosed ones too, each document shorter than the one before.
    for (let i = 0; i < 100; i++) highlight(`\`\`\`\`carve\n\`\`\`carve\n${'x'.repeat(200 - i)}`);
    assert.ok(most <= 5, `${name}: ${most} documents at once`);
    assert.ok(kept() <= 4, `${name}: ${kept()} documents kept`);
}

// In debug mode an error in an embedded language ends the whole call; its documents are released too.
{
    const instance = hljs.newInstance();
    instance.debugMode();
    stores.clear();
    globalThis.Map = WatchedMap;
    try {
        instance.registerLanguage('carve', carve);
    } finally {
        globalThis.Map = NativeMap;
    }
    instance.registerLanguage('javascript', () => ({
        contains: [{ begin: /x/, 'on:begin': () => { throw new Error('broken language'); } }],
    }));
    for (let i = 0; i < 100; i++) {
        const source = `${nested(3, 'x').replace('```carve\nx', '```js\nx')}\n${'t'.repeat(500 - i)}`;
        assert.throws(() => instance.highlight(source, { language: 'carve' }), /broken language/);
    }
    assert.ok(kept() <= 4, `debug mode: ${kept()} documents kept`);
    const deep = nested(40, 'x').replace('```carve\nx', '```js\nx');
    assert.throws(() => instance.highlight(deep, { language: 'carve' }), /broken language/);
    assert.ok(kept() <= 4, `debug mode, 40 levels: ${kept()} documents kept`);
}
// One instance highlights a document, then a part of it: each result is a fresh instance's.
for (const factory of [carve, () => carve()]) {
    const highlight = instanceWith(factory);
    const block = (text) => `\`\`\`carve\n::: note\n${text}\n:::\n\`\`\``;
    const part = `\`\`\`\`\`carve\n\`\`\`\`carve\n${block('x')}\n\n${block('y')}\n\`\`\`\`\n\`\`\`\`\``;
    const fresh = instanceWith(factory)(part);
    for (let round = 0; round < 3; round++) {
        highlight(`\`\`\`\`\`\`carve\n${part}\n\`\`\`\`\`\``);
        assert.equal(highlight(part), fresh, 'a part of an earlier document');
    }
}
// Another language in the fence embeds Carve several times.
for (const factory of [carve, () => carve()]) {
    const instance = hljs.newInstance();
    instance.registerLanguage('carve', factory);
    instance.registerLanguage('markdown', () => ({
        contains: [{ begin: /<</, end: />>/, excludeBegin: true, excludeEnd: true, subLanguage: 'carve' }],
    }));
    for (const body of ['::: note\nx\n:::', '```carve\nx\n```']) {
        const pieces = Array.from({ length: 8 }, (_, i) => `<<\n${body}\n${i}\n>>`).join('\n');
        const result = instance.highlight(`\`\`\`\`markdown\n${pieces}\n\`\`\`\``, { language: 'carve' });
        assert.equal(result.errorRaised, undefined);
        assert.ok(result.value.endsWith('<span class="hljs-keyword">````</span></span>'), result.value.slice(-200));
    }
}
// A language that fails in a metadata block or an unclosed fence leaves the documents around it alone.
for (const failing of ['---yaml\nq: 1\n---', '```yaml\nq']) {
    const instance = hljs.newInstance();
    instance.registerLanguage('carve', () => carve(hljs.newInstance()));
    instance.registerLanguage('yaml', () => ({ contains: [{ begin: '(' }] }));
    instance.registerLanguage('markdown', () => ({
        contains: [{ begin: /<</, end: />>/, excludeBegin: true, excludeEnd: true, subLanguage: ['carve'] }],
    }));
    const pieces = [failing, ...Array.from({ length: 6 }, (_, i) => `\n::: note\n${i}\n:::`)];
    const source = `# T\n\n\`\`\`\`markdown\n${pieces.map((piece) => `<<${piece}\n>>`).join('\n')}\n\`\`\`\``;
    const result = instance.highlight(source, { language: 'carve' });
    assert.equal(result.errorRaised, undefined);
    assert.ok(result.value.startsWith('<span class="hljs-section"># T</span>'), result.value);
}
// Sibling fences with fences of their own, fewer than five levels deep.
{
    const inner = (i) => `\`\`\`\`carve\n\`\`\`carve\nx${i}\n\`\`\`\n\`\`\`\``;
    const value = instanceWith(carve)(`\`\`\`\`\`carve\n${[1, 2, 3, 4].map(inner).join('\n\n')}\n\`\`\`\`\``);
    assert.equal(value.match(/<span class="hljs-title">carve<\/span>/g).length, 9, 'siblings');
}
console.log('highlight.js nested fences: every level is colored and finished documents are released');
