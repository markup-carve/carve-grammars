// C2-I-111: a hyphen run between operator characters is still dashes, unless an arrow
// takes it or it is four or more hyphens beside `<` or `>` (C2-I-115).
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import * as carveJs from '@markup-carve/carve';
import carve from '../highlightjs/carve.mjs';
import { covered, textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const textmate = await textmateLineTokenizer(resolve('textmate/carve.tmLanguage.json'));
const compact = await textmateLineTokenizer(resolve('textmate/carve.compact.tmLanguage.json'));

function engine(source) {
    const found = [];
    (function walk(node) {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node.type === 'smart_punctuation') found.push(node.source);
        if (node.children) walk(node.children);
    })(carveJs.parse(source));
    return found.join('');
}
function prism(source) {
    const found = [];
    (function walk(node) {
        if (typeof node === 'string') return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node.type === 'typography' && typeof node.content === 'string') found.push(node.content);
        else walk(node.content);
    })(Prism.tokenize(source, Prism.languages.carve));
    return found.join('');
}
const highlight = (source) => [...hljs.highlight(source, { language: 'carve' }).value
    .matchAll(/<span class="hljs-literal">([^<]*)<\/span>/g)]
    .map((match) => match[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>')).join('');

const cases = [
    ['a <!-- b', '--'], ['x <!-- c --> y', '---->'], ['a >--< b', '--'], ['a =--= b', '--'],
    ['a =---! b', '---'], ['a >---= b', '---'], ['a!--<b', '--'], ['a =----= b', '----'],
    ['{=a >--=}', '--'], ['{=a !---=} b=}', '---'], ['{=a =--=}', '--'],
    ['a ----> b', ''], ['a <---- b', ''], ['a =----> b', ''], ['a <----= b', ''],
];
let checks = 0;
for (const [source, expected] of cases) {
    assert.equal(engine(source), expected, `carve-js ${source}`);
    assert.equal(prism(source), expected, `Prism ${source}`);
    assert.equal(highlight(source), expected, `highlight.js ${source}`);
    assert.equal(covered(textmate, source, 'constant.other.smart_typography.carve'), expected, `TextMate ${source}`);
    assert.equal(covered(compact, source, 'constant.other.smart_typography.carve'), expected, `compact TextMate ${source}`);
    checks += 5;
}
// A refused shaft stays text beside a dash, and so does what it owns; the dash itself is #1182.
for (const source of ['a <------=-- b', 'a >--!---->= b']) {
    assert.equal(prism(source), '', `Prism ${source}`);
    assert.equal(highlight(source), '', `highlight.js ${source}`);
    assert.equal(covered(textmate, source, 'constant.other.smart_typography.carve'), '', `TextMate ${source}`);
    checks += 3;
}
// The rule looks only at the run's leading operator characters, so long mixed runs stay linear.
const highlighters = {
    Prism: (source) => Prism.tokenize(source, Prism.languages.carve),
    'highlight.js': (source) => hljs.highlight(source, { language: 'carve' }),
    TextMate: (source) => textmate(source),
};
function cpuMs(run, source) {
    const start = process.cpuUsage();
    run(source);
    const elapsed = process.cpuUsage(start);
    return (elapsed.user + elapsed.system) / 1000;
}
for (const [name, run] of Object.entries(highlighters)) {
    const shapes = [['a ', '<----', '!-- b', 4000], ['a ', '>--<', ' b', 4000], ['a ', '=!', '!-- b', 4000],
        ['a >--!', '-', '> b', 4000], ['a >--', '<', ' b', 4000]];
    // Inside braced spans; TextMate's cost steps up at a 1,000-character line on main too, so stay below it.
    for (const mark of ['-', '=', '*']) for (const unit of ['<', '=']) shapes.push([`{${mark}a >--`, unit, ` b${mark}}`, 800]);
    for (const [head, unit, tail, count] of shapes) {
        const short = `${head}${unit.repeat(count / 4)}${tail}`;
        const long = `${head}${unit.repeat(count)}${tail}`;
        run(short);
        run(long);
        let ratio = Infinity;
        for (let retry = 0; retry < 3 && ratio >= 3; retry++) {
            const samples = { short: [], long: [] };
            for (let round = 0; round < 2; round++) {
                const order = round % 2 ? [['long', long], ['short', short]] : [['short', short], ['long', long]];
                for (const [size, source] of order) samples[size].push(cpuMs(run, source));
            }
            ratio = Math.min(...samples.long) / (4 * Math.min(...samples.short));
        }
        assert.ok(ratio < 3, `${name} on ${JSON.stringify(unit)} took ${ratio.toFixed(2)} times a linear baseline`);
    }
}
console.log(`Dash runs between operator characters: ${checks} checks passed`);
