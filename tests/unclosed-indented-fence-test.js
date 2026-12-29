// C2-B-111: an unclosed code fence is code to the end of its container at any indent.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { parse } from '@markup-carve/carve';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const run = (source) => hljs.highlight(source, { language: 'carve' }).value;
const prism = (source) => Prism.highlight(source, Prism.languages.carve, 'carve');

/** Whether the last line, `# Head`, reads as a heading. */
const engines = {
    'highlight.js': (source) => run(source).includes('<span class="hljs-section"># Head'),
    Prism: (source) => /token title[^>]*><span class="token punctuation">#<\/span> Head/.test(prism(source)),
};
const textmate = {};
for (const name of ['carve', 'carve.compact']) {
    const tokenize = await textmateLineTokenizer(resolve(`textmate/${name}.tmLanguage.json`));
    textmate[name] = (source) => tokenize(source).some((token) => token.scope.includes('markup.heading') && token.text.includes('Head'));
}
const isHeading = (source) => {
    let found = false;
    (function walk(node) {
        if (node.type === 'heading' && node.children[0].value === 'Head') found = true;
        node.children?.forEach(walk);
    })(parse(source));
    return found;
};

const F = '```';
// In every grammar: the heading below an attribute line is code in the fence and a heading outside.
const everywhere = [`{#x}\n# Head`];
for (const indent of ['', ' ', '  ', '   ', '    ', '\t']) {
    for (const body of ['', '{#x}\n', '- b\n', '\n']) everywhere.push(`${indent}${F}\n${body}# Head`);
    everywhere.push(`${indent}${F}\nx\n${indent}${F}\n{#x}\n# Head`, `text\n${indent}${F}js\n{#x}\n# Head`);
}
// The container walk reads these. TextMate sees one line at a time and does not.
const containers = [];
for (const above of [
    '- a\n', '- a\n\n', '1. a\n', '- a\n# b\n', '- a\n---\n', '- a\n> q\n', '- a\n  - b\n', '[^1]: n\n', ':: t\n: d\n', // the item holds the fence
    '1. a\n  - b\n\n ', '1. a\n  - b\n ', '- a\n^ c\n  - b\n', '*[HTML]: x\n- b\n ', // a sub-list short of the content, a list under a definition
    '- a\n> q\n>\n> q\n\n ', '1. a\n  [^1]: n\n\n    b\n', '- \ta\n\n\t', '  - a\n> q\n- b\n\n ', '> > q\n+  \n- a\n',
    '- a\n\ntext\n\n', '- a\n\n# b\n', '> q\n', '# b\n', '::: note\n', '> - a\n', // the document or div holds it
]) {
    for (const body of ['', '{#x}\n']) containers.push(`${above} ${F}\n${body}# Head`);
}
containers.push(
    // An item with attributes on its marker holds the fence; a word before a period opens none.
    `-{.red} item\n ${F}\n# Head`, `1.{.r} item\n\n text\n  ${F}\n# Head`, `Hello. World\n\n ${F}\n# Head`,
    // A fence that closes inside its item says nothing about the next one.
    `- a\n    ${F}\n    b\n    ${F}\n\nText\n\n ${F}\n# Head`,
    // The parser closes these at a line the walk could take for an opener.
    `\t[^1]: n\n      ${F}\nz\n\t${F}\n\n# Head`, `\t-\n      ${F}\nz\n\t${F}\n\n# Head`, `[^ab]:\n  ${F}\n${F}\n ${F}\n\nx\n  ${F}\`\n# Head`,
    // A closed div before the fence, and one whose closer the fence takes.
    ` ::: note\n :::\n\n ${F}\n# Head`, `::: note\n ${F}\n  x\n:::\n\n# Head`, `:::: note\n::: tip\n  ${F}js\n:::\n::::\n\n# Head`,
);
let headings = 0;
for (const source of [...everywhere, ...containers]) {
    for (const text of [source, source.replaceAll('\n', '\r\n')]) {
        const expected = isHeading(source);
        headings += expected;
        const checked = everywhere.includes(source) ? { ...engines, ...textmate } : engines;
        for (const [name, heading] of Object.entries(checked)) assert.equal(heading(text), expected, `${name}: ${JSON.stringify(text)}`);
    }
}
assert.ok(headings > 0 && headings < 2 * (everywhere.length + containers.length));

// Colored as the fence at column 0 is, info string and body language included.
for (const info of ['', 'js', '=html', 'js "T" [L] {.a}', ' js']) {
    const flush = `${F}${info}\nlet a\n{#x}\n# Head`;
    for (const indent of [' ', '   ', '\t']) {
        assert.equal(run(indent + flush), run(flush).replace(F, indent + F), info);
        assert.equal(prism(indent + flush).replace('code-block-unclosed-indented', 'code-block-unclosed'),
            prism(flush).replace('<span class="token punctuation">', `${indent}$&`), info);
    }
}
assert.equal(run(` ${F}\n# b`), `<span class="hljs-code"><span class="hljs-keyword"> ${F}</span>\n# b</span>`);

// A label in a div is text, so its `%%%` opens a comment to the end and no fence follows.
const comment = `::: tip\n[^a]: %%%\n    x\n    %%%\n\nt\n\n ${F}\ny`;
assert.ok(!run(comment).includes('hljs-code') && !prism(comment).includes('code-block'));

// Prism reads a div apart from its item, whose end it does not see there.
assert.match(prism(`- a\n  ::: note\n  ${F}js\n  x\n- b\n:::\n\n# Head`), /token list punctuation">- <\/span>b/);

// A closer past the lookahead still ends the fence.
const long = run(` ${F}\n${'x y z\n'.repeat(8000)}${F}\n\n# Head`);
assert.ok(long.endsWith('<span class="hljs-section"># Head</span>'));
console.log(`Unclosed indented fences: ${everywhere.length + containers.length} shapes`);
