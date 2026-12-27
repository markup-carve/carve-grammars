// C2-I-115, C2-I-117: operators in front of a span's closer leave the closer whole.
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

/** Whether ` tail` stands outside the span. */
const engines = {
    Prism: (source) => Prism.tokenize(source, Prism.languages.carve).at(-1) === ' tail',
    'highlight.js': (source) => hljs.highlight(source, { language: 'carve' }).value.endsWith('</span> tail'),
};
for (const name of ['carve', 'carve.compact']) {
    const tokenize = await textmateLineTokenizer(resolve(`textmate/${name}.tmLanguage.json`));
    engines[name] = (source) => tokenize(source).at(-1).text === ' tail';
}

const runs = [''];
for (let at = 0, size = 0; size < 4; size++) {
    for (const end = runs.length; at < end; at++) runs.push(...[...'-<>=!'].map((c) => runs[at] + c));
}
const wrong = [];
let checked = 0;
for (const run of [...runs, '---->=', '<---->=', '-->!=-']) {
    for (const mark of '-+=~') {
        for (const word of ['x', '']) {
            const source = `{${mark}${word}${run}${mark}} tail`;
            const [span, tail, more] = parse(source).children[0].children;
            if (span.type === 'text' || tail?.value !== ' tail' || more) continue;
            checked += 1;
            for (const [name, closes] of Object.entries(engines)) if (!closes(source)) wrong.push(`${name}: ${source}`);
        }
    }
}
assert.ok(checked > 6000, `${checked} spans`);
assert.deepEqual(wrong, []);
// An opener in front of a `}` is not the closer.
for (const [source, end] of [['{-a {-}x-} b-} tail', 'x-}</span>'], ['{=a {=}x=} b=} tail', 'x=}</span>']]) {
    assert.ok(hljs.highlight(source, { language: 'carve' }).value.includes(end), source);
}
console.log(`Span closers: ${checked} spans end where the engine ends them`);
