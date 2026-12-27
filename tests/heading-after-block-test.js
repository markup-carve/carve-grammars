// C2-B-024, C2-B-091: a heading stands below every line that leaves no paragraph open.
import assert from 'node:assert/strict';
import { parse } from '@markup-carve/carve';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const run = (source) => hljs.highlight(source, { language: 'carve' }).value;

const above = [
    '{#a}', '{.a}', '{key=value}', '{ .a }', '{#a}\n{.b}', '# T\n{.a}', '| a |\n{.a}', '| a |\n^ Caption', '| a |\n^ Caption\n  more',
    '![a](b)\n^ Caption', ':: term', ':: term\n  more', ':: a\n:: b', '::: note', '::: note\nx\n:::', 'text\n:::', '# T\n  more', '= T\n  more',
    '[a]: /u', '[a]: /u {.c}', '[a]: /u "T \\" x" {.c}', '*[HT]: x', '*[HT]: Hyper\n  Text',
    '![a](b)\n^ c\n![d](e)\n^ f', '::: -note', '::: *', "{{ a @cols:'x y' }}", '{key={x}', '{k=a\u00a0b}', '{:abcdefghi}', '{{ a @code:"js"#intro }}', '{{ a @cols:A\u00a0B }}', "{{ a @cols:O'Reilly }}", '{{ a.crv }}', '---\na: 1\n---', '%% c', '***',
    // A paragraph is open below these.
    'text', '  text', 'text\n{.a}', '{}', '{_a}', '{key=a|b}', '{:a_}', '[a]: /u  {.c}', '[[]: /u', '{{ a“ }}', ':::"x"', '{=a=}', '{+a+}', '{% c %}', 'text\n^ Caption', '^ Caption', ': d', ':: t\n: d', '- a\n  b', '![a](b)',
    '{.a} {.b}', '{{ a b }}', '{{ a #-s }}', '[a]: /u extra text', '  [a]: /u', '  *[HT]: x', 'text\n![a](b)\n^ Caption', '--- some words\n---', ':::|',
    '*[A]: x\n  %% note\n  more', '{.a}\n  x', '| a |\n  more', 'text\n:: t', 'text\n[a]: /u', '[^1]: note', '{{ "" }}',
];
let headings = 0;
for (const lines of above) {
    for (const mark of ['#', '=']) {
        const source = `${lines}\n${mark} Head`;
        const types = [];
        (function walk(node) {
            if (node.type === 'heading' && node.children[0].value === 'Head') types.push(node.type);
            node.children?.forEach(walk);
        })(parse(source));
        const expected = types.length > 0;
        headings += expected;
        assert.equal(run(source).includes(`hljs-section">${mark} Head`), expected, `highlight.js: ${JSON.stringify(source)}`);
        assert.equal(run(source.replaceAll('\n', '\r\n')), run(source).replaceAll('\n', '\r\n'), `CRLF: ${JSON.stringify(source)}`);
        const prism = Prism.highlight(source, Prism.languages.carve, 'carve').replace(/<[^>]*punctuation[^>]*>([#=])<\/span>/g, '$1');
        assert.equal(new RegExp(`token title[^>]*>${mark} Head`).test(prism), expected, `Prism: ${JSON.stringify(source)}`);
    }
}
assert.equal(headings, 74);

// The walk is a loop, and nothing of one document reaches the next.
const images = `${'![a](b)\n^ c\n'.repeat(5000)}# Head`;
assert.ok(run(images).endsWith('hljs-section"># Head</span>'));
assert.ok(Prism.tokenize(images, Prism.languages.carve).length > 0);
run('---\nx: t\n---\n# Head');
assert.ok(!run('abcdefgh\n---\n# Head').includes('hljs-section'));

for (const source of ['text\na. first', 'This is a test.\nA.  Einstein', 'text\nii. x']) {
    assert.ok(!run(source).includes('hljs-bullet'), source);
}
for (const source of ['a. first', '- a\nb. x', '# T\na. first', '= T\na. first', '{{ a.crv }}\na. first']) assert.ok(run(source).includes('hljs-bullet'), source);
for (const source of ['a. one\nb. two', 'a. one\n  more\nb. two', 'i. one\nii. two\n\niii. x']) {
    assert.ok(!/^(?:[a-z]+\.)/m.test(run(source)), source);
}
console.log(`Headings below a block: ${above.length * 2} shapes`);
