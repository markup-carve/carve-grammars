// A line of repeated unclosed `*` and `{%` openers tokenizes in linear time in TextMate, in Oniguruma and in the JavaScript engine.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { Registry, INITIAL } from '@shikijs/vscode-textmate';
import { createJavaScriptRegexEngine } from '@shikijs/engine-javascript';

import { textmateLineTokenizer } from './lib/textmate-lines.js';

const path = resolve('textmate/carve.tmLanguage.json');
const oniguruma = await textmateLineTokenizer(path);

const grammar = JSON.parse(readFileSync(path, 'utf8'));
const engine = createJavaScriptRegexEngine({ forgiving: true });
const registry = new Registry({
    onigLib: { createOnigScanner: (sources) => engine.createScanner(sources), createOnigString: (source) => engine.createString(source) },
    loadGrammar: (name) => (name === grammar.scopeName ? grammar : null),
});
const textmate = await registry.loadGrammar(grammar.scopeName);
const javascript = (source) => {
    let state = INITIAL;
    for (const line of source.split('\n')) state = textmate.tokenizeLine(line, state).ruleStack;
};

function cpuMs(run, source) {
    const start = process.cpuUsage();
    run(source);
    const elapsed = process.cpuUsage(start);
    return (elapsed.user + elapsed.system) / 1000;
}
const best = (run, source, rounds) => Math.min(...Array.from({ length: rounds }, () => cpuMs(run, source)));

// Each repeat once doubled the time, so 20 repeats cost about 1,000 times 10. This runs first: the long lines below would not return.
for (const unit of ['a *b {% ', '*b {% ', 'a *b {%*c ', 'a {/b *c {% ']) {
    for (const prefix of ['', '> ', '- ', '= ']) {
        const line = (repeats) => `${prefix}${unit.repeat(repeats)}\n`;
        javascript(line(10));
        const floor = Math.max(1, best(javascript, line(10), 3));
        const ratio = best(javascript, line(20), 3) / floor;
        assert.ok(ratio < 20, `JavaScript engine on ${JSON.stringify(prefix + unit)}: 20 repeats took ${ratio.toFixed(1)} times 10 repeats`);
    }
}

// The JavaScript engine searches a heading again from every token, so only Oniguruma is held to linear time there.
for (const [name, run, prefixes] of [['Oniguruma', oniguruma, ['', '> ', '- ', '= ']], ['JavaScript engine', javascript, ['', '> ']]]) {
    for (const unit of ['a *b {% ', '*b {% ']) {
        for (const prefix of prefixes) {
            const shape = (size) => `${prefix}${unit.repeat(size / unit.length)}\n`;
            const [short, long] = [shape(4800), shape(38400)];
            run(short);
            let ratio = Infinity;
            for (let retry = 0; retry < 3 && ratio >= 3; retry++) ratio = best(run, long, 2) / (8 * best(run, short, 4));
            assert.ok(ratio < 3, `${name} on ${JSON.stringify(prefix + unit)}: tokenization took ${ratio.toFixed(2)} times a linear baseline`);
            console.log(`TextMate ${name} ${JSON.stringify(prefix + unit)}: ${ratio.toFixed(2)} times linear baseline`);
        }
    }
}

// Closed comments cost nothing toward the bound, so a line of them must be linear on its own.
// Runs of `/` or `=` are scanned for a bold closer only inside bold.
for (const [prefix, unit] of [...['a *b {% x*y %} ', 'a *b {% *c %} ', 'a *b {# x*y #} ', '({# *b #}) ', '*b %} {% *c %} '].map((unit) => ['', unit]), ['*q ', '/a/ {% x*y %} '], ['*q ', '=a= {# x*y #} '],
    ['*q ', '/a {% {*d x*y %} b/ '], ['*q ', 'b= {# {*d #} b/} '], ['*q ', '{/c `{/ *b` '], ['*q ', '{/c {*b x*y *} '], ['', '` *b` ']]) {
    const [short, long] = [4800, 38400].map((size) => `${prefix}${unit.repeat(size / unit.length)}\n`);
    oniguruma(short);
    let ratio = Infinity;
    for (let retry = 0; retry < 3 && ratio >= 3; retry++) ratio = best(oniguruma, long, 2) / (8 * best(oniguruma, short, 4));
    assert.ok(ratio < 3, `Oniguruma on ${JSON.stringify(prefix + unit)}: tokenization took ${ratio.toFixed(2)} times a linear baseline`);
    console.log(`TextMate Oniguruma ${JSON.stringify(prefix + unit)}: ${ratio.toFixed(2)} times linear baseline`);
}

// The scopes stay: nothing closes on the slow line, and a real closer behind lone stars and comments is still found.
const bold = (source) => oniguruma(source).filter((token) => token.scope.includes('markup.bold')).map((token) => token.text).join('');
assert.equal(bold(`= ${'a *b {% '.repeat(24)}\n`), '');
assert.equal(bold('= a *b {% x* %} c* d\n'), 'b {% x* %} c');
assert.equal(bold('= a *b {% * %} c* d\n'), 'b {% * %} c');
assert.equal(bold('= a *b {% %*c %}* d* e\n'), 'b {% %*c %}* d');
assert.equal(bold(`= a *b${' * c'.repeat(31)}* d\n`), `b${' * c'.repeat(31)}`);
const hashes = oniguruma(`= a {# ${'#1 '.repeat(40)}#} b\n`).filter((token) => token.scope.includes('comment')).map((token) => token.text).join('');
assert.equal(hashes, `{# ${'#1 '.repeat(40)}#}`);
// Ordinary braces, percent signs and closed comments do not count toward the bound.
const boldLater = (source) => oniguruma(`${source}\nplain\n`).some((token) => token.text.includes('plain') && token.scope.includes('markup.bold'));
assert.equal(boldLater(`a *b {% ${'{}'.repeat(40)} c* d`), false);
assert.equal(boldLater(`a *b {# ${'{}'.repeat(40)} c* d`), false);
assert.equal(bold(`a *b ${'10% '.repeat(40)}%% note\nplain\n`), '');
assert.equal(bold(`= a *b ${'{% c %}'.repeat(40)}* d* e\n`), `b ${'{% c %}'.repeat(40)}* d`);
assert.equal(bold(`a *b ${'{% c %}'.repeat(40)}* d* e\n`), `b ${'{% c %}'.repeat(40)}* d`);
assert.equal(bold('a *b {% x {%}* c* d\n'), 'b {% x {%}* c');
// Stars in closed comments do not count, whichever scan the comment stands in front of.
for (const [open, close] of [['{%', '%}'], ['{#', '#}']]) {
    for (const count of [31, 32, 33, 80]) {
        const words = `${open} ${'x*y '.repeat(count)}${close}`;
        assert.equal(bold(`= a *b ${words} c* d\n`), `b ${words} c`);
        assert.equal(bold(`a *b ${words} c* d\n`), `b ${words} c`);
        assert.equal(bold(`a *b ${words} %% note\nplain\n`), '');
        assert.equal(bold(`a *b ${`${open} x*y ${close} `.repeat(count)}%% note\nplain\n`), '');
        assert.equal(bold(`= a *b ${`${open} x*y ${close} `.repeat(count)}c* d\n`), `b ${`${open} x*y ${close} `.repeat(count)}c`);
        const openers = `${open}${' *b'.repeat(count)} ${close}`;
        assert.equal(bold(`a *b ${openers} c*d e* f\nplain\n`), '');
        assert.equal(bold(`a *b ${openers} c*{.x} f\n`), `b ${openers} c`);
        // A closer, a mid-word star or a trailing comment inside the comment is still seen.
        assert.equal(bold(`= a *b ${open} ${'x*y '.repeat(count)}x* ${close} d\n`), bold(`= a *b ${open} x*y x* ${close} d\n`).replace('x*y ', 'x*y '.repeat(count)));
    }
}
// A `{*` in a closed comment that closes behind the end of a `/` run lets the bold closer past that run.
for (const line of ['*b /c {% {*d %} e/ f*} g*', '*b /{%{*c%}/*}*']) assert.ok(!oniguruma(`${line}\n`).some((token) => token.scope.includes('markup.italic')), line);
// Neither does a star behind a `{*` in a closed comment, nor an opener or a star in inline code.
for (const count of [32, 80]) {
    for (const [open, close] of [['{%', '%}'], ['{#', '#}']]) {
        const comment = `${open} {*d ${'x*y '.repeat(count)}${close}`;
        assert.equal(bold(`a *b /c ${comment} d* f/\nplain\n`), `b /c ${comment} d`);
    }
    for (const body of ['{/'.repeat(count), `c${' *b'.repeat(count)}`]) {
        const code = '`' + body + '`';
        assert.equal(bold(`a *b {/c ${code} d* f/}\nplain\n`), `b {/c ${code} d`);
    }
    // A link or a braced group counts once, whatever it holds.
    for (const group of [(body) => `[c${body}](u)`, (body) => `{.a k="${body}"}`]) {
        assert.equal(boldLater(`a *b ${group(' *b'.repeat(count))} x*y`), boldLater(`a *b ${group('')} x*y`));
    }
}
// A star in front of a combining mark closes, also in a comment (the keycap `*`).
assert.ok(!oniguruma('*b /c {% c*\ufe0f\u20e3 %} d/\n').some((token) => token.scope.includes('markup.italic')));
// An escaped star does not close a `{*`, and complete bold spans behind the end of a run do not count.
for (const line of ['*b /c {*d\\*} e/', '*/{*\\*}/', `*b /c ${'{*b*} '.repeat(40)}d* e/`]) assert.ok(!oniguruma(`${line}\n`).some((token) => token.scope.includes('markup.italic')), line);
// Complete bold links and spans in front of a mid-word star do not count either.
for (const run of ['[*b*](u) ', '{*b*} ']) assert.equal(bold(`a *b ${run.repeat(40)}c*d e* f\n`), run === '{*b*} ' ? 'b'.repeat(40) : bold(run.repeat(40)));
console.log('TextMate repeated bold and comment openers: scopes unchanged');
