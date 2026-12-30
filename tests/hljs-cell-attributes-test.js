// C2-B-169, C2-B-182: the block glued to a cell's marker is attributes, one behind a space is text.
import assert from 'node:assert/strict';
import { render } from '@markup-carve/carve';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';

hljs.registerLanguage('carve', carve);
const decode = (text) => text.replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&');
const block = (source) => decode([...hljs.highlight(source, { language: 'carve' }).value
    .matchAll(/<span class="hljs-(?:attr|table-alignment)">([^<]*)<\/span>/g)].map(([, text]) => text).join(''));
const shapes = [
    ['|= Change |={>} Count |', '{>}'], ['|{>} b |', '{>}'], ['|{>}b |', '{>}'], ['|={.c} A |', '{.c}'], ['|{.c} b |', '{.c}'],
    ['|{ .c } b |', '{ .c }'], ['|{.c}|', '{.c}'], ['|{> .c} b |', '{> .c}'], ['|{>.c} b |', '{>.c}'], ['|{?^ .c} b |', '{?^ .c}'],
    ['|{.c .d x="1"} b |', '{.c .d x="1"}'], ['|{a="}"} b |', '{a="}"}'], ['|{> a="}"} b |', '{> a="}"}'], ['|{:de} b |', '{:de}'],
    ['- |{.c} b |', '{.c}'], ['> |={>} b |', '{>}'],
    ['|{> k="`x|y`"} b |', '{> k="`x|y`"}'], ['|{k="`x|y`"} b |', '{k="`x|y`"}'],
    ['|{.a}{.b} x |', '{.a}{.b}'], ['|={>}{.b} x |', '{>}{.b}'], ['|{.a}{>} x |', '{.a}'], ['|{.a} {.b} x |', '{.a}'],
    ['|{a="``x|`y``"} b |', '{a="``x|`y``"}'], ['|{a="`"} b |', '{a="`"}'], ['|{a="`x`|`y`"} b |', ''], ['|{> a="`x`|`y`"} b |', ''],
    ['|{a="```x|y```"} b |', '{a="```x|y```"}'], ['|{a="``x`|y``"} b |', '{a="``x`|y``"}'],
    ['|{a="`x"}{b="`y|z`"} b |', '{a="`x"}'], ['| x }{.b} y |', ''],
    ["|{k='\\``||`'} b |", "{k='\\``||`'}"],
    ['|{a="`x"} b |{> b="y|z`"} c |', '{a="`x"}'], ['|{a="`x\u2028z|y`"} b |', '{a="`x\u2028z|y`"}'],
    ['|{> 123} b |', ''], ['|{> .x=y} b |', ''], ['|{123} b |', ''],
    ['|{> a="x\\|y"} b |{k=a{b}', '{> a="x\\|y"}'],
    ['| {.c} b |', ''], ['|{} b |', ''], ['|{!} b |', ''], ['|{a="x|y"} b |', ''], ['|{> a="x|y"} b |', ''], ['| a \\|{.c} b |', ''],
];
for (const [source, expected] of shapes) {
    assert.equal(block(source), expected, source);
    const cells = [...render(source).matchAll(/<t[dh](?: scope="col")?( [^>]*)?>/g)];
    assert.equal(cells.some(([, attributes]) => attributes), expected !== '', `engine: ${source}`);
}
// The pipes of a cell whose quoted value holds one keep their scope.
assert.equal(hljs.highlight('|{> a="x|y"} b |', { language: 'carve' }).value.match(/hljs-table-boundary/g).length, 3);
// Backticks in the attributes of a list marker pair with none in the row.
assert.match(hljs.highlight('-{a="`"} |{> b="`x|y`"} z |', { language: 'carve' }).value, /table-alignment">&gt;</);
assert.equal(hljs.highlight('-{k="}"} |{> a="x|y"} b |', { language: 'carve' }).value.match(/hljs-table-boundary/g).length, 3);
assert.match(hljs.highlight('-{k="}"} |{> a="`x|y`"} b |', { language: 'carve' }).value, /table-alignment">&gt;</);
// What ends a row decides whether a `^` below it joins.
for (const [end, joins] of [['{k=a{b q="x|y"}', true], ['{k=a{b}', true], ['{k="oops}', false], ['{{b}', false], ['{k=a{b|c}', false],
    [`{k=${'a'.repeat(257)}{b}`, true], ['{k=a\u00a0{b}', true], ['{k="a\\\u2028b"}', true], ['{k=a\u00a0{b\\x}', false]]) {
    const source = `| a |${end}\n| ^ |{k=a{b}`;
    assert.equal(hljs.highlight(source, { language: 'carve' }).value.includes('table-span'), joins, source);
    assert.equal(render(source).includes('rowspan'), joins, `engine: ${source}`);
}
// Attribute blocks of nested markers are read one way each: 30 took minutes when two patterns took them.
const nested = `${'-{.x} '.repeat(30)}text\n|{.c} b |`;
const start = performance.now();
hljs.highlight(nested, { language: 'carve' });
assert.ok(performance.now() - start < 2000, 'nested markers above a row');
