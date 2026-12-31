/**
 * TextMate: a task box behind a quoted or nested marker keeps the scopes of
 * its container, and a box that is text gets no task scope. A `>` line that
 * goes on with the text of a list item is no quote. Each case follows the tree
 * of carve-js, for the full and the compact grammar.
 */
import assert from 'node:assert/strict';

import { covered, textmateLineTokenizer } from './lib/textmate-lines.js';

const BOX = 'constant.language.checkbox';
const inScope = (tokenize, source, part) => tokenize(source).filter((token) => token.scope.includes(part)).map((token) => token.text).join('');

for (const path of ['textmate/carve.tmLanguage.json', 'textmate/carve.compact.tmLanguage.json']) {
    const tokenize = await textmateLineTokenizer(path);
    const at = (source) => `${path}: ${JSON.stringify(source)}`;

    // The box and the attributes of a quoted marker are in the quote.
    for (const line of [
        '> 1. [x] a', '> . [x] a', '> 10) [x] a', '> a. [ ] a', '> iv. [x] a', '> I.  [ ] a', '> - - [x] a', '> - [ ] {.a}',
        '> -{.x} [x] a', '> *{.x} [ ] a', '> 1.{#i k="v"} [x] a', '> > 1. [x] a',
    ]) {
        assert.equal(covered(tokenize, line, 'markup.quote.carve'), line, at(line));
        assert.equal(inScope(tokenize, line, BOX), line.match(/\[(.)\]/)[1], at(line));
    }

    // Only the first box behind a marker is a task box.
    for (const line of [
        '> - [x] [ ] x', '> 1. [x] [ ] x', '> -{.x} [x] [ ] x', '- - [x] [ ] x',
        'a.{.x} - [x] [ ] x', 'a.{.x} 1. [x] [ ] x', '-{.x} [x] [ ] x',
    ]) assert.equal(inScope(tokenize, line, BOX), 'x', at(line));

    // Two blanks belong to a nested upper case marker, with attributes too.
    for (const marker of ['A.', 'I.', 'IV.']) for (const attributes of ['{.x}', '{#i .x k="a! b"}']) {
        const head = `- ${marker}${attributes}  [ ] `;
        assert.equal(inScope(tokenize, `${head}a`, BOX), ' ', at(head));
        assert.equal(inScope(tokenize, `${head}# h`, 'markup.heading.carve'), '# h', at(head));
        assert.equal(inScope(tokenize, `${head}> q`, 'markup.quote.carve'), '> q', at(head));
        assert.equal(inScope(tokenize, `${head}\`\`\`\n   - no`, 'markup.raw.code.carve').trim(), '- no', at(head));
        assert.equal(inScope(tokenize, `${head}[x] a`, BOX), ' ', at(head));
    }
    for (const line of ['- -{.x}  [x] a', '- A.{.x}   [x] a', '- A.{bad!}  [x] a', '- A.{=}  [x] a']) {
        assert.equal(inScope(tokenize, line, BOX), '', at(line));
    }

    // A `>` line below the text of an item, or below a label with no note, is text.
    for (const head of ['- x', '* x', '1. x y', 'b. x', '-{.x} x', '- - x', '10) Größe, x.', '[^2]: ']) {
        for (const line of ['> 1. [x] y', '> - [x] y', '> -{.x} [x] y', '> q', '>']) {
            const source = `${head}\n${line}\n> more`;
            assert.equal(inScope(tokenize, source, 'markup.quote.carve'), '', at(source));
            assert.equal(tokenize(source).filter((token) => token.scope.includes(BOX)).length, 0, at(source));
        }
    }
    assert.equal(inScope(tokenize, '- x\n> *b*', 'markup.bold.carve'), 'b', path);
    assert.equal(inScope(tokenize, '[^f]: \tnote\n\n  # h', 'markup.heading.carve').trim(), '# h', path);
    // Without an open paragraph above it, the same line is a quote.
    for (const head of ['- x\n', '- # h', '- ```', '- > q\n  r', '- > - a\n  > - b', '[^2]: x\n']) {
        const source = `${head}\n> 1. [x] y`;
        assert.ok(inScope(tokenize, source, 'markup.quote.carve').endsWith('> 1. [x] y'), at(source));
        assert.equal(inScope(tokenize, source, BOX), 'x', at(source));
    }

    // An escaped pipe stays inside the attributes of a cell.
    for (const row of ['|{#c data-x="a\\|b"} t |', '|={#c data-x="a\\|b"} t |', '|{#c .x data-x=\'\\|\'} t | u |']) {
        assert.equal(covered(tokenize, row, 'meta.attributes.carve'), row.match(/\{.*\}/)[0], at(row));
    }
}
console.log('TextMate task boxes and lazy quote lines follow their container');
