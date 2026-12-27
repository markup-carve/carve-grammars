// C2-B-201, C2-B-202, C2-B-206: an include has its line to itself and a path that is not empty.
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

const engines = {
    'highlight.js': (source) => (hljs.highlight(source, { language: 'carve' }).value.match(/hljs-meta">\{\{/g) ?? []).length,
    Prism: (source) => (Prism.highlight(source, Prism.languages.carve, 'carve').match(/token include-directive/g) ?? []).length,
};
for (const name of ['carve', 'carve.compact']) {
    const tokenize = await textmateLineTokenizer(resolve(`textmate/${name}.tmLanguage.json`));
    engines[name] = (source) => tokenize(source).filter(({ scope, text }) => /directive\.begin/.test(scope) && text === '{{').length;
}
const count = (node) => (node.type === 'include' ? 1 : 0) + (node.children ?? []).reduce((sum, child) => sum + count(child), 0);

let includes = 0;
for (const source of [
    '{{ a.crv }}', '{{ a.crv }}  ', '\ufeff{{ a.crv }}', '{{ a.crv }}\n{{ b.crv }}\n{{ c.crv }}', '::: n\n{{ a.crv }}\n{{ b.crv }}\n:::', '  {{ a.crv }}',
    '{{ "a b.crv" }}', '{{ “chapter one.crv” }}', '{{ “a b” #s @k:v }}', '{{ a.crv #s @k:v }}', '{.a}\n{{ a.crv }}', '{{ a.crv }}\ntext',
    '- {{ a.crv }}', '- [ ] {{ a.crv }}', '- - {{ a.crv }}', '1. {{ a.crv }}', 'a. {{ a.crv }}', '- a\n\n  {{ a.crv }}', ':: t\n: {{ a.crv }}',
    '* {{ a.crv }}', '-{.c} {{ a.crv }}', 'A.  {{ a.crv }}', 'IV) {{ a.crv }}', '-{.a}{.b} {{ a.crv }}', '-{title="x}"} {{ a.crv }}', '- [ ] \t{{ a.crv }}', 'A.  [x] {{ a.crv }}', '-{k=a\u00a0b} {{ a.crv }}',
    'See: {{ “a b.crv” }}', 'See  {{ “a b.crv” }}',
    'Inline {{ a.crv }} now', 'See {{ a.crv }}', 'one, {{ a.crv }}', '{{ a.crv }} after', '{{ a.crv }} %% c', '{{ a.crv }}{.x}', '{{ "" }}', '{{ “” }}',
    '# {{ a.crv }}', '| {{ a.crv }} |', '*{{ a.crv }}*', '{{ a b }}', '{{a.crv}}', '{{ a.crv }} {{ b.crv }}',
]) {
    const expected = count(parse(source));
    includes += expected;
    for (const [name, found] of Object.entries(engines)) assert.equal(found(source), expected, `${name}: ${JSON.stringify(source)}`);
}
assert.equal(includes, 31);
// A line of a paragraph makes no include possible below it. TextMate cannot see the line above.
for (const name of ['highlight.js', 'Prism']) {
    for (const source of ['text\n{{ a }}\n{{ b }}', '{{ a b }}\n{{ c }}', '- [y] {{ a }}', '-{.a}{#} {{ a }}', '-{.a}{foo=} {{ a }}', '-\t{{ a }}', '{{ a }}\u00a0\n{{ b }}']) assert.equal(engines[name](source), 0, `${name}: ${JSON.stringify(source)}`);
}
// A second registration leaves the first one alone.
hljs.newInstance().registerLanguage('carve', carve);
assert.equal(engines['highlight.js']('---\nk: v\n---\n{{ a }}\n{{ b }}'), 2);
console.log('Include lines: 46 shapes');
