/** The inputs of the sweep: the spec corpus and the generated block shapes. */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Which strings of a JSON file of the spec repository are Carve sources. Import inputs are HTML or Markdown and stay out. */
const keysFor = (path) => {
    if (path.includes('/schemas/') || path.includes('.schema.')) return [];
    if (path.includes('/import/')) return ['carve'];
    if (path.includes('conformance/diff-render')) return ['before', 'after'];
    if (path.includes('spec/0.2/conformance/')) return ['input', 'source', 'carve'];
    if (path.includes('spec/0.2/data/lint-rules')) return ['before', 'after', 'text'];
    if (path.includes('spec/0.2/data/line-shapes')) return ['text'];
    if (path.includes('bug-replay/inputs')) return ['text'];
    if (path.includes('upgrade-replay/pack')) return ['source'];
    if (path.includes('01-assertions')) return ['input'];
    return [];
};

const labelFor = (path) => path.includes('bug-replay') ? 'bug-replay' : path.includes('upgrade-replay') ? 'upgrade-replay'
    : path.includes('01-assertions') ? 'compat-01' : 'spec';

function* files(folder) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        const path = join(folder, entry.name);
        if (entry.isDirectory()) yield* files(path);
        else yield path;
    }
}

export function* corpus(root) {
    for (const path of files(root)) {
        const name = relative(root, path);
        const shape = labelFor(name);
        if (path.endsWith('.json')) {
            const keys = keysFor(name);
            if (!keys.length) continue;
            const found = [];
            const walk = (value, key) => {
                if (typeof value === 'string') { if (keys.includes(key)) found.push(value); }
                else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, Array.isArray(value) ? key : k);
            };
            walk(JSON.parse(readFileSync(path, 'utf8')), '');
            for (const [i, input] of found.entries()) yield { shape, id: `${name}#${i}`, input };
        } else if (path.endsWith('.crv')) yield { shape, id: name, input: readFileSync(path, 'utf8') };
        else if (path.endsWith('.md') && /^(spec|docs)\//.test(name)) {
            let i = 0;
            for (const [, , , body] of readFileSync(path, 'utf8').matchAll(/^(`{3,}|~{3,})(crv|carve)\b.*\n([\s\S]*?)^\1`*$/gm)) {
                yield { shape, id: `${name}#${i++}`, input: body };
            }
        }
    }
}

const FORMS = ['-', '*', '+', '1.', '1)', '10.', '10)', '.', 'a.', 'a)', 'A.', 'A)', 'i.', 'i)', 'iv.', 'I.', 'I)', '(a)', '(1)', '(i)'];
const VARIANTS = { plain: '', attr: '{.x}', id: '{#i .x k="a b"}', open: ' [ ]', done: ' [x]', attrDone: '{.x} [x]' };
const marker = (form, variant) => {
    const text = `${form}${VARIANTS[variant]} `;
    // A task box is content, so it does not move the column of the lines below.
    const width = form.length + 1 + (variant.startsWith('attr') || variant === 'id' ? VARIANTS[variant].replace(/ \[x\]$/, '').length : 0);
    return { name: `${form}${VARIANTS[variant]}`, text, rest: ' '.repeat(width) };
};
const QUOTE = { name: '>', text: '> ', rest: '> ' };
const NOTE = { name: '[^1]:', text: '[^1]: ', rest: '      ' };
const NOTE_NARROW = { name: '[^1]: (2)', text: '[^1]: ', rest: '  ' };

const INNER = {
    'fence closed': ['```', 'code', '```'],
    'fence closed, markup': ['```', '# no', '- no', '> no', '', '*no*', '```'],
    'fence unclosed': ['```', '- no'],
    'fence unclosed, blank': ['```', 'code', '', '# no'],
    'fence info': ['```js', 'let a', '```'],
    'fence unknown info': ['```zig', '- no', '```'],
    'fence info attrs': ['```js {.a #b}', '- no', '```'],
    'fence attrs': ['```{.a}', '- no', '```'],
    'fence title': ['``` php "T" [L]', '- no', '```'],
    'fence info unclosed': ['```js {.a}', '# no'],
    'fence carve': ['```carve', '# no', '- no', '```'],
    'fence diff': ['```diff', '- no', '+ no', '```'],
    'fence long': ['````', '```', '- no', '````'],
    'fence tilde': ['~~~', '- no', '~~~'],
    'fence raw': ['```=html', '<b>', '```'],
    'attrs above fence': ['{.a}', '```', '- no', '```'],
    'text, fence': ['text', '```', '- no', '```'],
    'text, blank, fence': ['text', '', '```js', '- no', '```'],
    'text, blank, fence unclosed': ['text', '', '```', '- no'],
    quote: ['> q', '> r'],
    'quote lazy': ['> q', 'r'],
    'quote fence': ['> ```', '> - no', '> ```'],
    'quote fence unclosed': ['> ```js', '> - no'],
    'quote list': ['> - a', '> - b'],
    'quote quote': ['> > q', '> > r'],
    'text, blank, quote': ['text', '', '> q'],
    note: ['::: note', 'text', ':::'],
    'note list': ['::: note', '- a', '', '# h', ':::'],
    'note fence': ['::: note {.a}', '```', '- no', '```', ':::'],
    'note unclosed': ['::: warning', '- a'],
    'note title': ['::: tip "T"', '> q', ':::'],
    div: ['::: {.a}', 'text', ':::'],
    footnote: ['[^2]: text', '  more'],
    'footnote list': ['[^2]: - a', '- b'],
    'footnote fence': ['[^2]: ```', '  - no', '  ```'],
    heading: ['# h', 'text'],
    'text, blank, heading': ['text', '', '## h'],
    'wrapped text': ['text', 'more'],
    'nested list': ['text', '- a', '- b'],
    'nested list, blank': ['text', '', '- a', '', '  1. b'],
    'nested ordered': ['text', '1. a', 'b. c'],
    table: ['| a | b |', '| c | d |'],
    comment: ['%%%', '- no', '%%%'],
    rule: ['text', '', '***'],
};
const DEEP = ['fence closed', 'fence closed, markup', 'fence unclosed', 'fence info attrs', 'fence info unclosed', 'fence tilde',
    'text, blank, fence', 'quote', 'quote lazy', 'quote fence', 'quote fence unclosed', 'quote list', 'note', 'note list', 'note fence',
    'footnote list', 'heading', 'text, blank, heading', 'nested list, blank', 'wrapped text'];
const DEEPEST = ['fence closed, markup', 'fence unclosed', 'fence info attrs', 'text, blank, fence', 'quote', 'quote fence', 'note list', 'heading', 'wrapped text'];

/** Lines at column 0 behind the block. `SAME` is a second item with the outer marker. */
const AFTER = {
    end: [],
    sibling: ['SAME'],
    'blank, sibling': ['', 'SAME'],
    bullet: ['- x'],
    text: ['after'],
    'blank, text': ['', 'after'],
    heading: ['# h'],
    fence: ['```', '- no', '```'],
    quote: ['> - q'],
    'text, item': ['after', '- x'],
};

const build = (chain, inner, after) => {
    const first = chain.map(({ text }) => text).join('');
    const rest = chain.map((part) => part.rest).join('');
    const body = inner.map((line, i) => ((i ? rest : first) + line).trimEnd());
    return [...body, ...after.map((line) => (line === 'SAME' ? `${chain[0].text}same` : line))].join('\n') + '\n';
};
const pick = (record, names) => names.map((name) => [name, record[name]]);

export function* generated() {
    const singles = FORMS.flatMap((form) => Object.keys(VARIANTS).map((variant) => marker(form, variant)));
    const attributed = singles.filter(({ name }) => name.includes('{')).map((part) => ({ ...part, name: `${part.name} (2)`, rest: '  ' }));
    const case1 = function* (depth, chain, inners, afters) {
        for (const [inner, lines] of inners) for (const [after, tail] of afters) {
            yield { shape: `generated ${depth}`, id: `${chain.map(({ name }) => name).join(' ')} | ${inner} | ${after}`, input: build(chain, lines, tail) };
        }
    };
    for (const part of [...singles, ...attributed, QUOTE, NOTE, NOTE_NARROW]) yield* case1(1, [part], Object.entries(INNER), Object.entries(AFTER));
    const two = [...['-', '*', '+', '1.', '1)', '10.', '.', 'a.', 'A.', 'i.', 'I.', '(a)'].map((form) => marker(form, 'plain')),
        marker('-', 'attr'), marker('a.', 'attr'), marker('1.', 'attr'), marker('-', 'done'), marker('1.', 'open'), QUOTE, NOTE, NOTE_NARROW];
    for (const a of two) for (const b of two) yield* case1(2, [a, b], pick(INNER, DEEP), pick(AFTER, ['end', 'sibling', 'bullet', 'blank, text']));
    const three = [...['-', '1.', 'a.', 'i.'].map((form) => marker(form, 'plain')), marker('-', 'attr'), marker('-', 'done'), QUOTE, NOTE];
    for (const a of three) for (const b of three) for (const c of three) yield* case1(3, [a, b, c], pick(INNER, DEEPEST), pick(AFTER, ['end', 'bullet']));
    // Lists nested on lines of their own, two and three levels deep.
    for (const a of three) for (const b of two) for (const [inner, lines] of pick(INNER, DEEPEST)) for (const [after, tail] of pick(AFTER, ['end', 'sibling', 'bullet', 'text'])) {
        for (const c of [null, marker('-', 'plain'), marker('a.', 'plain')]) for (const gap of [[], ['']]) {
            const nested = c ? build([c], lines, []) : `${lines.join('\n')}\n`;
            const child = build([b], ['text', ...gap, ...nested.trimEnd().split('\n')], []);
            const whole = c ? child : build([b], lines, []);
            yield { shape: `generated own line ${c ? 3 : 2}`, id: `${a.name} / ${b.name}${c ? ` / ${c.name}` : ''} | ${inner} | ${after}${gap.length ? ' | gap' : ''}`,
                input: build([a], ['text', ...gap, ...whole.trimEnd().split('\n')], tail) };
        }
    }
    // An item directly below a footnote or another container that starts with a list.
    for (const head of [NOTE, QUOTE]) for (const a of singles) for (const b of ['-', '*', '1.', 'a.', 'i.', '-{.x}', '- [x]', '  -', '  1.', '> -', '[^2]: -', '#', '```\n']) {
        for (const middle of [[], [''], ['  more'], ['', '  more'], ['more']]) {
            yield { shape: 'generated below list note', id: `${head.name} ${a.name} | ${middle.join('/') || (middle.length ? 'blank' : 'direct')} | ${b.trim()}`,
                input: [`${head.text}${a.text}a`, ...middle, `${b} x`, 'tail'].join('\n') + '\n' };
        }
    }
}

/** Spacing that the tables above hold constant: gaps behind the marker, indents, double boxes and the columns of the lines below. */
export function* spacing() {
    const outer = [['', ''], ['> ', '> '], ['[^1]: ', '      '], ['- ', '  ']];
    for (const [first, rest] of outer) for (const form of FORMS) for (const attrs of ['', '{.x}']) for (const gap of ['  ', '   ', '    ', '\t']) {
        for (const box of ['', '[ ] ', '[x] ', '[x] [ ] ', '[ ]  ']) for (const [body, below, tail] of [
            ['a', '# h'], ['a', '- b'], ['a', '```\n- no\n```'], ['a', '\n# h'], ['# h', 'b'], ['```', '- no\n```', 'after'], ['> q', '> r'], ['a', '1. b'],
        ]) for (const indent of [2, form.length + gap.length]) {
            const lines = [`${form}${attrs}${gap}${box}${body}`, ...below.split('\n').map((line) => line && ' '.repeat(indent) + line), ...(tail ? [tail] : [])];
            yield { shape: 'generated spacing', id: `${first}${form}${attrs} | gap ${JSON.stringify(gap)} | ${box}${body} | ${below} at ${indent}`,
                input: lines.map((line, i) => ((i ? rest : first) + line).trimEnd()).join('\n') + '\n' };
        }
    }
    // The indent of the opener, the content and the closer of a fence.
    for (const [first, rest] of [...outer, ['1. ', '   '], ['a. ', '   '], ['-{.x} ', '  '], ['- [x] ', '  '], ['> - ', '>   '], ['text\n\n', '']]) {
        for (const info of ['', 'js', '{.a}', '=html']) for (const open of [0, 1, 2, 3, 4]) for (const content of [0, 1, 3, 5]) for (const close of [0, 1, 2, 3, 4, 5, 6]) {
            for (const lead of ['', 'a']) for (const tail of ['after', '- x']) {
                const fence = [' '.repeat(open) + '```' + info, ' '.repeat(content) + '- no', ' '.repeat(close) + '```'];
                const body = lead ? [first + lead, '', ...fence.map((line) => rest + line)] : fence.map((line, i) => (i ? rest : first) + line);
                yield { shape: 'generated fence indent', id: `${first.trim()} | ${info} | ${open},${content},${close} | ${lead} | ${tail}`, input: [...body, tail].join('\n') + '\n' };
            }
        }
    }
}

/** Seeded documents of two to six lines, built from container prefixes and block starts. */
export function* random(count = 60000) {
    let seed = 20261231;
    const next = (limit) => {
        seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0;
        const mixed = Math.imul(seed ^ (seed >>> 13), 0x297a2d39);
        return ((mixed ^ (mixed >>> 16)) >>> 0) % limit;
    };
    const one = (list) => list[next(list.length)];
    const prefixes = ['- ', '* ', '+ ', '1. ', '1) ', 'a. ', 'A. ', 'i. ', 'I. ', '. ', '- [ ] ', '- [x] ', '1. [x] ', '-{.x} ', 'a.{.x} ', '-{.x} [x] ', '> ', '> ', '[^1]: ', '[^2]: ', ': ', '-   ', '(a) '];
    const indents = ['', '', '', ' ', '  ', '  ', '   ', '    ', '      ', '\t', '> ', '> ', '>   ', '>  > '];
    const bodies = ['a', 'b c', '# h', '## h {.a}', '```', '```', '```js', '```js {.a}', '~~~', '````', '::: note', ':::', '::: {.a}', '> q', '- x', '* x', '1. x', 'b. x', '| a |', '***', '{.k}', '%%%', '`a`', '*b*', '[ ] x', '+', ':: t', '^ c', ''];
    for (let i = 0; i < count; i++) {
        const lines = Array.from({ length: 2 + next(5) }, () => {
            let line = one(indents);
            for (let depth = [0, 0, 0, 1, 1, 1, 2, 3][next(8)]; depth > 0; depth--) line += one(prefixes);
            return (line + one(bodies)).trimEnd();
        });
        yield { shape: 'generated random', id: `random ${i}`, input: lines.join('\n') + '\n' };
    }
}

/** Every distinct input once, the corpus first. */
export function* cases(root) {
    const seen = new Set();
    for (const source of (process.env.SWEEP_EXTRA ? [spacing(), random()] : [corpus(root), generated(), spacing(), random()])) for (const entry of source) {
        if (!entry.input.trim() || seen.has(entry.input) || entry.input.length > 60000) continue;
        seen.add(entry.input);
        yield entry;
    }
}
