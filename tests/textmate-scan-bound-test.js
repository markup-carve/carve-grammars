// Each bounded lookahead in front of a closer scan answers as the scan does, however much opaque content stands on the line.
// Every bound is removed on its own, and the pattern must match the same with and without it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { createOnigurumaEngine } from '@shikijs/engine-oniguruma';

const engine = await createOnigurumaEngine(import('shiki/wasm'));

/** The groups of a pattern as `[start, end]`, inner groups first. */
function groups(source) {
    const open = [];
    const found = [];
    let depth = 0;
    for (let index = 0; index < source.length; index++) {
        const char = source[index];
        if (char === '\\') index++;
        else if (depth > 0) depth += char === '[' ? 1 : char === ']' ? -1 : 0;
        else if (char === '[') {
            depth = 1;
            if (source[index + 1] === '^') index++;
            if (source[index + 1] === ']') index++;
        } else if (char === '(') open.push(index);
        else if (char === ')') found.push([open.pop(), index + 1]);
    }
    return found;
}

const bounded = /\{[01],3[123]\}/;
// The bound of a run guard, which has a bounded lookahead inside it.
const runBound = /\{0,32\}\?/;
/** Each innermost lookahead that holds a bound, and each that holds a run bound, with the scan behind it. */
function guards(source) {
    const all = groups(source);
    const innermost = (bound) => {
        const looks = all.filter(([start, end]) => /^\(\?[=!]/.test(source.slice(start, end)) && bound.test(source.slice(start, end)));
        return looks.filter(([start, end]) => !looks.some(([a, b]) => a > start && b < end));
    };
    return [...innermost(bounded), ...innermost(runBound)].map(([start, end]) => {
        const outer = all.filter(([a, b]) => a < start && b > end).sort((a, b) => b[0] - a[0])[0];
        const scan = source.slice(end, outer ? outer[1] - 1 : source.length);
        // The negative one is itself the scan for a `%}`.
        const unbounded = source.startsWith('(?!', start) ? '(?![^\\n]*%\\})' : '';
        return { guard: source.slice(start, end), scan, without: source.slice(0, start) + unbounded + source.slice(end) };
    });
}

// What a scan steps over as a whole. Closed comments are free for every one.
const opaque = ({ guard, scan }) => ({
    code: scan.includes('`') || scan.includes('\\x60'),
    longCode: scan.includes('``('),
    escape: scan.includes('\\\\') && !scan.includes('{1,4096}'),
    span: /\{1,4096\}|\{0,512\}\?\\\*\\\}/.test(scan),
    whole: /\{1,4096\}|\{0,512\}\?\\\*\\\}/.test(scan) || runBound.test(guard),
    // The scan for a glued attribute block reads links as text.
    link: scan.includes('\\]\\(') && !guard.endsWith('\\*\\{)'),
    group: scan.includes('\\]\\(') && !guard.endsWith('\\*\\{)'),
});

function* patterns(value, path = '') {
    if (!value || typeof value !== 'object') return;
    for (const [name, child] of Object.entries(value)) {
        const here = `${path}.${name}`;
        if (typeof child === 'object') yield* patterns(child, here);
        else if (['match', 'begin', 'end', 'while'].includes(name) && bounded.test(child) && !child.includes('[ \\t]{31}') && !child.includes('.{31}')) yield [here, child];
    }
}

let seed = Number(process.env.SEED ?? 1254);
const random = (count) => {
    seed ^= seed << 13;
    seed >>>= 0;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    seed >>>= 0;
    return seed % count;
};
const pick = (items) => items[random(items.length)];
const repeats = () => pick([0, 1, 2, 31, 32, 33, 34, 40, 70]);
const units = ['x*y ', 'é*ü ', ' *ß', ' *b', '{*d ', '{/c ', '{_', 'a ', '{} ', '10% ', '"*b ', '%% ', '# '];
const fill = (extra = []) => {
    const many = pick([...units, ...extra]).repeat(repeats());
    return `${pick(['', '', ' ', 'c ', '{*d ', '{/c ', 'x*y '])}${many}${pick(['', '', ' ', 'c', '{*d', 'x*y'])}`;
};
// A space ends each code span: two adjacent ones would share a backtick run.
const pieces = {
    comment: () => pick([(body) => `{% ${body} %}`, (body) => `{# ${body} #}`, (body) => `{%${body}%}`, (body) => `{#${body}#}`])(fill(['`c` ', '{*b*} '])),
    code: () => '`' + `c${fill(['{% ', '{# ', 'c* '])}c` + '` ',
    longCode: () => '``' + `c${fill(['{% ', '{# ', 'c* '])}c` + '`` ',
    escape: () => pick(['\\a', '\\{%', '\\{#', '\\`']).repeat(repeats()),
    span: () => `{*c${pick(['x*y ', ' *b', '*b ', 'x*y', 'a ']).repeat(repeats())}c*}`,
    group: () => pick(['[*b*](u) ', '{*b*} ', '[a](u) ', '{.a} ', '<a> ']).repeat(repeats()),
    whole: () => pick(['{*b*} ', '{*b*}', '{**} ', '{*b c*} ']).repeat(repeats()),
    link: () => pick([(body) => `[${body}](u)`, (body) => `[${body}][r]`, (body) => `[a](${body})`, (body) => `{.a k="${body}"}`, (body) => `<${body.replaceAll(' ', '')}>`])(`c${pick(['*b ', ' *b', 'a ']).repeat(repeats())}c`),
};
const plain = ['a ', 'b ', ' ', 'c* ', 'c* ', 'd*', '*b ', ' *b', 'x*y ', 'e/ ', 'f* ', '/c ', '_', 'w*} ', 'e/}', 'g*{.x}', ' %% n', '*{.x}', '{_', '{/c ', '{*b*} ', '[t](u) ', '`c` ', '{*d ', '\\*x ', '\\{/c ', '*'];
// Behind these every star counts, so they stand only in lines without repeats.
const odd = ['*} ', '\\*} ', '{*d\\*} ', '{*\\*}', '{*\\\\*} ', '*}', '](u) ', '`', '%}', '{%', '{#', '#}', '{', '}', '\\', '*\u0301', '*\ufe0f\u20e3', 'c*\u0e31 ', 'x²', '*², ', '*_ '];
const starts = ['a *b ', '*b ', 'a *b /c ', 'a *b {/c ', 'a *b {_c ', '*b =c ', '= a *b ', '*} ', '*b* {*', '*b {% c ', '*b {# c '];

/** A line, and its opaque pieces. An opener inside one sees the rest of that piece as plain content, so it is not compared. */
function line(kinds) {
    // Up to 16 lone stars, below the bound together with the pieces.
    let text = pick(starts) + pick(['', '', ' *b'.repeat(16), 'x*y '.repeat(16)]);
    const closed = [];
    // Behind an unclosed comment every star counts.
    const used = /\{[%#] c (?: \*b|x\*y )*$/.test(text) ? ['comment'] : kinds;
    // Every third line is short pieces only, more of them.
    const short = random(3) === 0;
    for (let count = short ? 3 + random(8) : 1 + random(5); count > 0; count--) {
        const kind = !short && random(2) ? pick(used) : '';
        const piece = kind ? pieces[kind]() : pick(short && random(3) === 0 ? odd : plain);
        if (kind) closed.push([text.length, text.length + piece.length]);
        text += piece;
        if (random(2)) text += pick(plain);
    }
    return { text, closed };
}

const matches = (scanner, { text, closed }) => {
    const string = engine.createString(text);
    const found = [];
    for (let position = 0; position <= text.length;) {
        const match = scanner.findNextMatchSync(string, position, 0);
        if (!match) break;
        const at = match.captureIndices[0].start;
        if (!closed.some(([start, end]) => at > start && at < end)) found.push(match.captureIndices.map(({ start, end }) => `${start}-${end}`).join());
        position = at + 1;
    }
    return found.join(' ');
};

const count = Number(process.env.LINES ?? 400);
const seen = new Set();
const wrong = [];
let checked = 0;
for (const path of (process.env.GRAMMARS ?? 'textmate/carve.tmLanguage.json,textmate/carve.compact.tmLanguage.json').split(',')) {
    for (const [name, source] of patterns(JSON.parse(readFileSync(resolve(path), 'utf8')))) {
        for (const bound of guards(source)) {
            const { without } = bound;
            if (seen.has(`${source}\n${without}`)) continue;
            seen.add(`${source}\n${without}`);
            const kinds = ['comment', 'comment', ...Object.entries(opaque(bound)).filter(([, value]) => value).map(([kind]) => kind)];
            const [guarded, plainScan] = [source, without].map((pattern) => engine.createScanner([pattern]));
            const own = [];
            for (let index = 0; index < count; index++) {
                const sample = line(kinds);
                checked++;
                if (matches(guarded, sample) !== matches(plainScan, sample)) own.push(sample.text);
            }
            own.sort((a, b) => a.length - b.length);
            if (own.length) wrong.push(`${name} (${kinds.slice(1).join(', ')}): ${own.length} of ${count} lines, first ${JSON.stringify(own[0])}`);
        }
    }
}
assert.equal(wrong.length, 0, `a bound hides what its scan finds:\n${wrong.join('\n')}`);
assert.equal(seen.size, 74, 'the number of bounds changed');
console.log(`TextMate scan bounds: ${seen.size} bounds agree with their scans on ${checked} lines`);
