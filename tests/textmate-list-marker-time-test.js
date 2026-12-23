// A line of many single-letter or Roman numeral list markers tokenizes quickly and keeps its scopes in both TextMate
// grammars.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

import { textmateLineTokenizer } from './lib/textmate-lines.js';

const LIMIT_MS = 500;
for (const grammar of ['carve', 'carve.compact']) {
    const tokenize = await textmateLineTokenizer(resolve(`textmate/${grammar}.tmLanguage.json`));

    for (const marker of ['i) ', 'i.  ', 'I) ', 'I.  ', 'i){.c} ']) {
        // Oniguruma stops at a retry limit, so one line only gets so slow: time a document of them.
        const lines = (count) => `> ${marker.repeat(16)}!\n\n`.repeat(count);
        // Compile the expressions before timing.
        tokenize(lines(1));
        const start = process.cpuUsage();
        tokenize(lines(30));
        const { user, system } = process.cpuUsage(start);
        const elapsed = (user + system) / 1000;
        const [first] = tokenize(`> ${marker.repeat(24)}x\n`);
        assert.match(first.scope, /markup\.quote/, `${grammar}: a quote of 24 "${marker}" lost its scopes`);
        assert.ok(elapsed < LIMIT_MS, `${grammar}: 30 lines of 16 "${marker}" took ${elapsed.toFixed(0)} ms`);
    }

    for (const marker of ['a)', 'i)', 'iv)', 'IV)', 'i.', 'iv.']) {
        const token = tokenize(`${marker} item\n`).find(({ text }) => text.trim() === marker);
        assert.match(token?.scope ?? '', /punctuation\.definition\.list/, `${grammar}: ${marker} is not scoped as a list marker`);
    }
}

console.log('TextMate list marker lines: scoped and quick');
