import assert from 'node:assert/strict';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { covered, textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const tokenize = await textmateLineTokenizer('textmate/carve.tmLanguage.json');

function prismLeaves(source) {
    const leaves = [];
    function visit(node, path = []) {
        if (typeof node === 'string') leaves.push({ text: node, path });
        else if (Array.isArray(node)) node.forEach((child) => visit(child, path));
        else visit(node.content, [...path, node.type]);
    }
    visit(Prism.tokenize(source, Prism.languages.carve));
    return leaves;
}
function prismCovered(source, scope) {
    return prismLeaves(source).filter(({ path }) => path.includes(scope)).map(({ text }) => text).join('');
}
function hljsCovered(source, scope) {
    const html = hljs.highlight(source, { language: 'carve' }).value;
    const fragments = html.matchAll(/<span class="([^"]*)">|<\/span>|([^<]+)/g);
    const stack = [];
    let out = '';
    for (const [, open, text] of fragments) {
        if (open !== undefined) stack.push(open);
        else if (text === undefined) stack.pop();
        else if (stack.some((name) => name.split(' ').includes(`hljs-${scope}`))) {
            out += text.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
        }
    }
    return out;
}
const textmate = (source, scope) => covered(tokenize, source, scope);

// C2-B-238 and C2-B-239: the label ends after the matching bracket, including
// brackets inside code spans, and the same line owns its glued attributes.
for (const [source, label] of [
    ['::youtube[dQw4w9WgXcQ]{title="Intro" width=640}\n', 'dQw4w9WgXcQ'],
    ['::embed[`a]b`]\n', '`a]b`'],
    ['::embed[``a]b``]\n', '``a]b``'],
    ['::embed[````a]b````]\n', '````a]b````'],
    ['::embed[````````a]b````````]\n', '````````a]b````````'],
    ['::_embed[a [b] c]{.wide}\n', 'a [b] c'],
    ['::x[]\n', ''],
]) {
    const line = source.trimEnd();
    assert.equal(prismCovered(source, 'leaf-extension'), line, `Prism ${JSON.stringify(source)}`);
    assert.equal(hljsCovered(source, 'function'), line.match(/^.*?\](?=\{|$)/)?.[0], `highlight.js ${JSON.stringify(source)}`);
    assert.equal(textmate(source, 'entity.name.function.extension.carve').length > 0, true, `TextMate name ${JSON.stringify(source)}`);
    assert.equal(textmate(source, 'string.unquoted.extension.carve'), label, `TextMate label ${JSON.stringify(source)}`);
}
for (const source of ['::a-[x]\n', '::a_[x]\n', '::x[y] trailing\n', '::x[a]b]\n']) {
    assert.equal(prismCovered(source, 'leaf-extension'), '', `Prism refuses ${JSON.stringify(source)}`);
    assert.equal(textmate(source, 'meta.leaf-extension.carve'), '', `TextMate refuses ${JSON.stringify(source)}`);
    assert.equal(hljsCovered(source, 'function').startsWith('::'), false, `highlight.js refuses leaf ${JSON.stringify(source)}`);
}
// The leaf is a block at a container's content column and on its marker line.
for (const source of [
    '- ::x[y]\n', '> ::x[y]\n', '> > ::x[y]\n', '- > ::x[y]\n',
    '1. > ::x[y]\n', '- item\n\n  ::x[y]\n', '::: note\n::x[y]\n:::\n',
]) {
    assert.ok(prismCovered(source, 'leaf-extension').includes('::x[y]'), `Prism container ${JSON.stringify(source)}`);
    assert.ok(hljsCovered(source, 'function').includes('::x[y]'), `highlight.js container ${JSON.stringify(source)}`);
    assert.equal(textmate(source, 'entity.name.function.extension.carve'), 'x', `TextMate container ${JSON.stringify(source)}`);
}
for (const source of ['text ::x[y]\n', 'text\n::x[y]\n', '- item\n  ::x[y]\n']) {
    assert.equal(prismCovered(source, 'leaf-extension'), '', `Prism line boundary ${JSON.stringify(source)}`);
    assert.equal(hljsCovered(source, 'function'), '', `highlight.js line boundary ${JSON.stringify(source)}`);
    assert.equal(textmate(source, 'meta.leaf-extension.carve'), '', `TextMate line boundary ${JSON.stringify(source)}`);
}
// Name, label, container, and attribute variants exercise the same line rule.
let leafVariants = 0;
for (const name of ['x', '_embed', 'video-player', 'a1']) {
    for (const label of ['a', '', 'a [b] c', '`a]b`', '``a]b``', '````a]b````', 'a\\]b', 'a [b [c]] d']) {
        for (const prefix of ['', '- ', '> ', '::: note\n']) {
            for (const attrs of ['', '{}', '{.wide}', '{#id}', '{k=v}', '{title="hi"}', '{.wide}{#id}', '{k="a]b"}', '{k="a}b"}', "{k='a}b'}", '{k="a\\"}b"}']) {
                const leaf = `::${name}[${label}]${attrs}`;
                const source = `${prefix}${leaf}\n${prefix === '::: note\n' ? ':::\n' : ''}`;
                assert.ok(prismCovered(source, 'leaf-extension').includes(leaf), `Prism variant ${JSON.stringify(source)}`);
                assert.ok(hljsCovered(source, 'function').includes(`::${name}[`), `highlight.js variant ${JSON.stringify(source)}`);
                assert.equal(textmate(source, 'entity.name.function.extension.carve'), name, `TextMate variant ${JSON.stringify(source)}`);
                leafVariants++;
            }
        }
    }
}
assert.equal(leafVariants, 1408);
for (const source of ['::x[a`b]\n', '::x[`a]b`]\n']) {
    assert.ok(prismCovered(source, 'leaf-extension').includes('::x['), `Prism backticks ${JSON.stringify(source)}`);
    assert.ok(hljsCovered(source, 'function').startsWith('::x['), `highlight.js backticks ${JSON.stringify(source)}`);
}
for (const count of [30, 60, 120]) {
    const source = `::x[${'`a`'.repeat(count)}] trailing\n`;
    assert.equal(prismCovered(source, 'leaf-extension'), '', `Prism malformed ticks ${count}`);
    assert.equal(hljsCovered(source, 'function').startsWith('::'), false, `highlight.js malformed ticks ${count}`);
}
const quotedBrace = '::x[y]{k="a}b"}\n';
assert.equal(prismCovered(quotedBrace, 'attributes'), '{k="a}b"}');
assert.equal(hljsCovered(quotedBrace, 'attr'), '{k="a}b"}');
assert.equal(textmate(quotedBrace, 'meta.attributes.carve'), '{k="a}b"}');
// C2-B-238 and C2-I-040: an empty glued block belongs to the leaf and adds no attributes.
const emptyLeafBlock = '::x[y]{}\n';
assert.equal(prismCovered(emptyLeafBlock, 'attributes'), '');
assert.equal(hljsCovered(emptyLeafBlock, 'attr'), '');
assert.equal(textmate(emptyLeafBlock, 'meta.attributes.carve'), '');
for (const source of ['- ::x[y]{}\n', '> ::x[y]{}\n', '- > ::x[y]{}\n']) {
    assert.equal(hljsCovered(source, 'attr'), '', `highlight.js empty leaf block ${JSON.stringify(source)}`);
}
assert.equal(hljsCovered('text ::x[y]{}\n', 'attr'), '{}');
assert.equal(hljsCovered('::x[y]\r\n', 'function'), '::x[y]');
assert.equal(hljsCovered('::x[y]{}\r\n', 'attr'), '');
assert.equal(prismCovered('::x[*hi*]{k="a}b"}\n', 'extension-content'), '*hi*');
assert.equal(prismCovered('  ::x[y]\n', 'function'), '::x');
assert.equal(hljsCovered(':kbd[y]{} [z]{}\n', 'attr'), '{}');
const nestedQuotedBrace = '::x[a [b] c]{k="a}b"}\n';
assert.equal(prismCovered(nestedQuotedBrace, 'extension-content'), 'a [b] c');
assert.equal(hljsCovered(nestedQuotedBrace, 'function'), '::x[a [b] c]');
assert.equal(textmate(nestedQuotedBrace, 'string.unquoted.extension.carve'), 'a [b] c');
for (const run of [1, 3, 5, 65]) {
    const source = `${'\\'.repeat(run)}::x[y]\n`;
    assert.equal(prismCovered(source, 'extension'), ':x[y]', `Prism odd escape ${run}`);
    assert.equal(hljsCovered(source, 'function'), ':x[y]', `highlight.js odd escape ${run}`);
    assert.equal(textmate(source, 'entity.name.function.extension.carve'), 'x', `TextMate odd escape ${run}`);
}
for (const run of [2, 4, 6, 66]) {
    const source = `${'\\'.repeat(run)}::x[y]\n`;
    assert.equal(prismCovered(source, 'extension'), '', `Prism even escape ${run}`);
    assert.equal(hljsCovered(source, 'function'), '', `highlight.js even escape ${run}`);
    assert.equal(textmate(source, 'entity.name.function.extension.carve'), '', `TextMate even escape ${run}`);
}

// C2-B-119: a div name may be glued to the fence, also on a marker line.
const gluedDiv = ':::note\nBody.\n:::\n';
assert.equal(prismCovered(gluedDiv, 'class-name'), 'note');
assert.equal(hljsCovered(gluedDiv, 'keyword'), ':::note:::');
assert.equal(textmate(gluedDiv, 'entity.name.tag.admonition.carve'), 'note');
assert.equal(textmate('> :::note\n> Body.\n> :::\n', 'entity.name.tag.admonition.carve'), 'note');
assert.equal(textmate('- :::note\n  Body.\n  :::\n', 'entity.name.tag.admonition.carve'), 'note');

// C2-I-129, C2-I-094 and C2-I-040: an unescaped colon before a colon
// refuses an inline extension; an escaped colon frees the following colon.
const inline = 'std::vec[0] and \\::name[x] and :a-[x] and :kbd[Ctrl]{}\n';
assert.equal(prismCovered(inline, 'extension'), ':name[x]:kbd[Ctrl]');
assert.equal(hljsCovered(inline, 'function'), ':name[x]:kbd[Ctrl]');
assert.equal(textmate(inline, 'entity.name.function.extension.carve'), 'namekbd');
assert.equal(textmate(inline, 'meta.attributes.carve'), '');
assert.equal(hljsCovered(inline, 'attr'), '');
for (const source of [':a_[x]\n', ':a-[x]\n', 'std::vec[0]\n']) {
    assert.equal(prismCovered(source, 'extension'), '', `Prism refuses ${JSON.stringify(source)}`);
    assert.equal(hljsCovered(source, 'function'), '', `highlight.js refuses ${JSON.stringify(source)}`);
    assert.equal(textmate(source, 'entity.name.function.extension.carve'), '', `TextMate refuses ${JSON.stringify(source)}`);
}
console.log(`Leaf extension, glued div, and inline name scopes: ticket shapes and ${leafVariants} variants passed`);
