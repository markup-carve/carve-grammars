/**
 * TextMate: a caret line below a break, a leaf extension, a snippet line or a blank
 * line is text, and so is a list marker, a quote marker or a heading below it
 * (C2-B-015, C2-B-017, C2-B-147). Below a block that takes a caption it is one.
 */
import assert from 'node:assert/strict';

import { parse } from '@markup-carve/carve';
import { covered, textmateLineTokenizer } from './lib/textmate-lines.js';

const belows = [
    ['- c', 'list', 'punctuation.definition.list.unnumbered.carve'], ['1. c', 'list', 'punctuation.definition.list.numbered.carve'],
    ['> c', 'block_quote', 'punctuation.definition.quote.carve'], ['# c', 'heading', 'punctuation.definition.heading.carve'],
];
const opensAt = (source, at, type) => {
    const visit = (node) => node !== null && typeof node === 'object' && (node.type === type && node.pos?.startOffset === at || Object.values(node).some(visit));
    return visit(parse(source).children);
};
let count = 0;
for (const path of ['textmate/carve.tmLanguage.json', 'textmate/carve.compact.tmLanguage.json']) {
    const tokenize = await textmateLineTokenizer(path);
    for (const host of [
        '***', '::x[a]', '::x[a]{.b}', '{$a}: b', '{{ $a }}', 'hi\n', '```\nx\n```\n', '![a](b.png)\n', '| a |\n\n', '\n',
        '::: figure [label]\nhi\n:::', '::: figure "t"\nhi\n:::', '::: note\nhi\n:::', 'hi', '# h',
        '::: figure\nhi\n:::', '::: >\nhi\n:::', '```\nx\n```', '| a |', '![a](b.png)', '$$`x`', '> q',
    ]) {
        const caret = `${host}\n^ cap\n`;
        const isCaption = JSON.stringify(parse(caret)).includes('"caption"');
        assert.equal(covered(tokenize, caret, 'markup.caption.carve') !== '', isCaption, `${path}: caret line of ${JSON.stringify(caret)}`);
        count++;
        for (const [below, type, scope] of belows) {
            const source = `${caret}${below}\n`;
            const colored = covered(tokenize, source, scope).length > covered(tokenize, caret, scope).length;
            assert.equal(colored, opensAt(source, caret.length, type), `${path}: ${JSON.stringify(source)}`);
            count++;
        }
    }
    // A `:::` line ends the paragraph of the caret line, in a figure and outside of one.
    for (const caret of ['::: figure [label]\n\n^ cap\n:::\n', '\n^ cap\n:::\n']) {
        const source = `${caret}- c\n`;
        assert.ok(opensAt(source, caret.length, 'list'));
        assert.equal(covered(tokenize, source, 'punctuation.definition.list.unnumbered.carve'), '-', `${path}: ${JSON.stringify(source)}`);
        count++;
    }
    // A fence behind a quote mark is a code span over several lines here.
    const span = '\n^ cap\n> ```\n> code\n> ```\n';
    assert.ok(JSON.stringify(parse(span)).includes('"code"'));
    assert.match(covered(tokenize, span, 'markup.raw.code.carve'), /code/, `${path}: ${JSON.stringify(span)}`);
    count++;
}
console.log(`TextMate caret lines that are text: ${count} checks passed`);
