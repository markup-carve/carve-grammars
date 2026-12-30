// A tag, mention or abbreviation behind a letter outside the Basic Multilingual Plane is text, as behind any other
// letter (carve-grammars#1246). `/[\p{L}\p{N}]$/u` misses such a letter on V8 14.6, so only Node 26 shows the bug.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { write } from '@markup-carve/carve';
import { Schema } from '@tiptap/pm/model';
import { proseMirrorToTree } from '@markup-carve/carve-grammars/tiptap';

const LETTERS = ['a', 'é', '漢', '7', '𐍈', '𠀀', '𝐀', '𝟗'];
const OTHERS = ['-', '😀', '\u{1D100}'];

const atom = (carve) => ({ type: 'carveInline', attrs: { carve } });
const doc = (...content) => ({ type: 'doc', content: [{ type: 'paragraph', content }] });
const children = (...content) => proseMirrorToTree(doc(...content)).children[0].children;

assert.deepEqual(children({ type: 'text', text: '𐍈' }, atom({ type: 'tag', name: 'tag' })).map(({ type, value }) => ({ type, value })),
    [{ type: 'text', value: '𐍈' }, { type: 'text', value: '#tag' }]);

const FORMS = [
    [{ type: 'tag', name: 'tag' }, '#tag'],
    [{ type: 'mention', kind: 'user', target: 'mark' }, '@mark'],
];
for (const [node, source] of FORMS) {
    for (const lead of ['', 'x ', '😀']) {
        for (const letter of LETTERS) {
            const content = [{ type: 'text', text: lead + letter }, atom(node)];
            assert.equal(children(...content)[1].type, 'text', `${node.type} behind ${lead}${letter}`);
            assert.equal(write(proseMirrorToTree(doc(...content))), `${lead}${letter}${source}\n`);
        }
        for (const other of OTHERS) assert.equal(children({ type: 'text', text: lead + other }, atom(node))[1].type, node.type, `${node.type} behind ${lead}${other}`);
    }
}

// An abbreviation glued to a letter, on either side, is text too.
const abbreviation = atom({ type: 'abbreviation', key: 'HTML', expansion: 'x' });
for (const letter of LETTERS) assert.equal(children({ type: 'text', text: letter }, abbreviation)[1].type, 'text', `abbreviation behind ${letter}`);
for (const other of OTHERS) assert.equal(children({ type: 'text', text: other }, abbreviation)[1].type, 'abbreviation', `abbreviation behind ${other}`);

// A quote between two letters is an apostrophe.
const quote = atom({ type: 'smart_punctuation', source: "'", kind: 'right_single', glyph: '’' });
for (const letter of LETTERS) assert.equal(children({ type: 'text', text: letter }, quote, { type: 'text', text: 's' })[1].kind, 'apostrophe', `quote behind ${letter}`);
console.log(`tiptap: ${LETTERS.length} letters inside and outside the BMP glue the tag, mention, abbreviation or quote behind them`);
