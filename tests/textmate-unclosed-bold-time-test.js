/**
 * TextMate: a line of unclosed bold, braced bold and comment openers tokenizes
 * in linear time. Two readings of one `*` once doubled the work per `a *b {% `,
 * and each opener searched the rest of the line for a closer.
 *
 * The JavaScript engine searches the line again from every token, so there the
 * same line is held to a line of closed spans, which has as many tokens.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { Registry, INITIAL } from '@shikijs/vscode-textmate';
import { createOnigurumaEngine } from '@shikijs/engine-oniguruma';
import { createJavaScriptRegexEngine } from '@shikijs/engine-javascript';

const engines = { oniguruma: await createOnigurumaEngine(import('shiki/wasm')), javascript: createJavaScriptRegexEngine() };

async function tokenizer(engine, path = 'textmate/carve.tmLanguage.json') {
    const grammar = JSON.parse(readFileSync(path, 'utf8'));
    const registry = new Registry({
        onigLib: { createOnigScanner: (sources) => engine.createScanner(sources), createOnigString: (source) => engine.createString(source) },
        loadGrammar: () => grammar,
    });
    const textmate = await registry.loadGrammar(grammar.scopeName);
    return (source) => {
        let state = INITIAL;
        return source.split('\n').map((line) => {
            const result = textmate.tokenizeLine(line, state);
            state = result.ruleStack;
            return result.tokens.map(({ startIndex, endIndex, scopes }) => ({ text: line.slice(startIndex, endIndex), scope: scopes.join(' ') }));
        });
    };
}

function cpuMs(run, source, times = 1) {
    const start = process.cpuUsage();
    for (let i = 0; i < times; i++) run(source);
    const elapsed = process.cpuUsage(start);
    return (elapsed.user + elapsed.system) / 1000;
}

// The best of a few rounds, repeated while another job on the machine disturbs them.
function growth(run, short, long, limit, times = 1, shortTimes = times, rounds = 2) {
    run(short);
    let ratio = Infinity;
    for (let retry = 0; retry < 3 && ratio >= limit; retry++) {
        const samples = { short: [], long: [] };
        for (let round = 0; round < rounds; round++) {
            samples.short.push(cpuMs(run, short, shortTimes) / shortTimes);
            samples.long.push(cpuMs(run, long, times) / times);
        }
        ratio = Math.min(...samples.long) / Math.min(...samples.short);
    }
    return ratio;
}

const line = (prefix, unit, size) => prefix + unit.repeat(Math.ceil(size / unit.length));
const units = ['a *b {% ', 'a {* *b {% ', 'a *b '];
const prefixes = ['', '> ', '- ', '= ', '| '];

for (const [name, engine] of Object.entries(engines)) {
    const run = await tokenizer(engine);
    // 8 more repeats once took about 256 times as long.
    for (const prefix of prefixes) {
        const unit = 'a *b {% ';
        const ratio = growth(run, prefix + unit.repeat(12), prefix + unit.repeat(20), 10, 10);
        assert.ok(ratio < 10, `${name}: 20 instead of 12 of ${JSON.stringify(prefix + unit)} took ${ratio.toFixed(1)} times as long`);
    }
}

const oniguruma = await tokenizer(engines.oniguruma);
const measure = (prefix, unit, closer = '') => {
    // Higher for the one shape where each short bold span has to check the rest of the line for a closer.
    // Its short line repeats until it takes as long as the long one, so load on the machine slows both.
    const [limit, shortTimes, rounds] = unit === 'a {* *b {% ' ? [3.6, 24, 4] : [2.5, 1, 2];
    const ratio = growth(oniguruma, line(prefix, unit, 6000) + closer, line(prefix, unit, 48000) + closer, limit * 8, 1, shortTimes, rounds) / 8;
    assert.ok(ratio < limit, `oniguruma: ${JSON.stringify(prefix + unit)} before ${JSON.stringify(closer)} took ${ratio.toFixed(2)} times a linear baseline`);
};
for (const unit of units) for (const prefix of ['', '= ']) measure(prefix, unit);
// A closer at the very end is what every opener in front of it looks for.
measure('', 'a *b {% ', 'x*');
measure('= ', 'a *b {% ', 'x*');
measure('= ', 'a *b ', 'x*');
measure('= ', 'a {% ', '%}');
measure('*a ', '{% b ', 'c*');
// Punctuation or a tab between the openers starts no new search.
for (const gap of ['. ', '\t', '? "']) {
    measure('= ', `a *b${gap}`);
    measure('![a](u)\n^ ', `a *b${gap}`);
    measure('*a ', `{% b${gap}`, 'c*');
}
// Behind a rule that no opener takes along, a title costs about as much as the same line without the `*`.
for (const [unit, plain] of [['a *b {% /x ', 'a {% /x '], ['a *b {% [x ', 'a {% [x ']]) {
    const ratio = growth(oniguruma, line('= ', plain, 12000), line('= ', unit, 12000), 4);
    assert.ok(ratio < 4, `oniguruma: ${JSON.stringify(unit)} took ${ratio.toFixed(2)} times ${JSON.stringify(plain)}`);
}

const javascript = await tokenizer(engines.javascript);
for (const unit of units) {
    const ratio = growth(javascript, line('', 'a *b* c ', 3000), line('', unit, 3000), 2.4);
    assert.ok(ratio < 2.4, `javascript: ${JSON.stringify(unit)} took ${ratio.toFixed(2)} times closed spans of the same length`);
}
// A rule that matches without taking text along makes this engine search the line again.
for (const unit of [' *}x ', 'x{*/', '{*[[', '{**}{*', '*}{*{*', '*a*b c* ']) for (const prefix of ['= ', '![a](u)\n^ ']) {
    const ratio = growth(javascript, line('', 'a *b* c ', 3000), line(prefix, unit, 3000), 1);
    assert.ok(ratio < 1, `javascript: ${JSON.stringify(prefix + unit)} took ${ratio.toFixed(2)} times closed spans of the same length`);
}
// An unclosed `{*` in front of an empty `{**}` or a closed span is passed over in one search.
{
    const empty = growth(oniguruma, '{* %% {**}'.repeat(600), '{* %% {**}'.repeat(4800), 20) / 8;
    assert.ok(empty < 2.5, `oniguruma: "{* %% {**}" took ${empty.toFixed(2)} times a linear baseline`);
    const plain = `{*x*}${'a '.repeat(10000)}`;
    const closed = growth(javascript, plain, '{*b '.repeat(120) + plain, 20);
    assert.ok(closed < 20, `javascript: "{*b " in front of a closed span took ${closed.toFixed(2)} times the line without it`);
}
console.log('TextMate unclosed bold openers: linear in Oniguruma, no slower than closed spans in JavaScript');

// Longer than any window a bounded search would use.
const words = 'b '.repeat(3000);
// The rules that end those searches leave the scopes as the engine reads the text.
for (const path of ['textmate/carve.tmLanguage.json', 'textmate/carve.compact.tmLanguage.json']) for (const [name, engine] of Object.entries(engines)) {
    const run = await tokenizer(engine, path);
    const textIn = (source, scope) => run(source).map((tokens) => tokens.filter((token) => token.scope.includes(scope)).map((token) => token.text).join('')).join('\n');
    for (const [source, scope, expected] of [
        // A `{%` that nothing closes is text in front of the closing `*`, and only there.
        ['*a {% b* c', 'markup.bold.carve', 'a {% b'],
        ['*a {% b* c', 'comment', ''],
        ['*a {% b %} c* d', 'comment', '{% b %}'],
        ['*a {% b %}* c*', 'markup.bold.carve', 'a {% b %}* c'],
        ['*a {%\\* b* {*c*} d', 'markup.bold.carve', 'a {%\\* bc'],
        // An unclosed `{*` stays text and hides no later one.
        ['*a {*b c* d', 'markup.bold.carve', 'a {*b c'],
        ['a {* b {*c*} d', 'markup.bold.carve', 'c'],
        ['a {* b /c/ d', 'markup.italic.carve', 'c'],
        // Behind a `*` with no closer, a title still reads everything but bold.
        ['= a *b /c/ `d` *e', 'markup.bold.carve', ''],
        ['= a *b /c/ `d` *e', 'markup.italic.carve', 'c'],
        ['= a *b /c/ `d` *e', 'markup.raw.inline.carve', '`d`'],
        ['= a *b c* d *e', 'markup.bold.carve', 'b c'],
        ['= a *b\n  *c* d', 'markup.bold.carve', '\nc'],
        ['![a](u)\n^ a *b {*c*} /d/', 'markup.italic.carve', '\nd'],
        // An unclosed comment behind a title's text goes on over the line break, and bold with it.
        ['= a *b *{% x\ny %} *c* d', 'markup.bold.carve', '\nc'],
        // `{%}` ends a comment and opens none, so the star behind it is glued to a comment.
        ['= *a {% {%}* d', 'markup.bold.carve', ''],
        ['a *b =} {%%% %%%}*c', 'markup.bold.carve', 'b =} {%%% %%%}*c'],
        // The text taken along with an opener ends in front of anything with a scope of its own.
        ['= a *b. c... *d', 'constant', '...'],
        ['= a *b\t{% c %} d', 'comment', '{% c %}'],
        ['= a *b. %% c', 'comment', '%% c'],
        // In a title, an unclosed `*` comes before bold italic, and bold italic before bold.
        ['= */i/*{%%}b', 'markup.bold.italic', ''],
        ['= {% z %}*/i/*', 'markup.bold.italic', 'i'],
        // A `*` in front of a letter does not close, with a comment between them or without.
        ['= *a*{%%}b c', 'markup.bold.carve', ''],
        ['= *a*b* c', 'markup.bold.carve', ''],
        // A run with an attribute block can end early, and another one opens in the same region.
        ['*a {*{.x}*}*{%*e* z', 'markup.bold.carve', 'a {*{.x}*}e'],
        // No distance to a closer changes the reading.
        [`*a {% ${words}c* d\nnext *line*`, 'markup.bold.carve', `a {% ${words}c\nline`],
        [`*a {% ${words}c* d\nnext *line*`, 'comment', '\n'],
        [`= *a ${words}c* d *e*`, 'markup.bold.carve', `a ${words}ce`],
        [`![a](u)\n^ *a ${words}c* d *e*`, 'markup.bold.carve', `\na ${words}ce`],
        [`= title {% *hidden* ${words} %} end`, 'markup.bold.carve', ''],
        [`= title {% *hidden* ${words} %} end`, 'comment', `{% *hidden* ${words} %}`],
        [`*a {% x* ${words} %} c* d`, 'markup.bold.carve', `a {% x* ${words} %} c`],
        [`*a${' * '.repeat(256)}b*{.x}`, 'meta.attributes', '{.x}'],
        [`*a${' * '.repeat(3000)}b*{.x}`, 'meta.attributes', '{.x}'],
    ]) assert.equal(textIn(source, scope), expected, `${path}, ${name}: ${JSON.stringify(source.slice(0, 60))} in ${scope}`);
}
console.log('TextMate unclosed bold openers: scopes unchanged');
