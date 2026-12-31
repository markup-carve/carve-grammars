/**
 * TextMate: a task box behind a quoted or nested marker keeps the scopes of
 * its container, and a box that is text gets no task scope. Each case follows
 * the tree of carve-js, for the full and the compact grammar.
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

    // An escaped pipe stays inside the attributes of a cell.
    for (const row of ['|{#c data-x="a\\|b"} t |', '|={#c data-x="a\\|b"} t |', '|{#c .x data-x=\'\\|\'} t | u |']) {
        assert.equal(covered(tokenize, row, 'meta.attributes.carve'), row.match(/\{.*\}/)[0], at(row));
    }
}
console.log('TextMate task boxes keep the scopes of their container');
