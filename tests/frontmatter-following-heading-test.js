import assert from 'node:assert/strict';
import { resolve } from 'node:path';

import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { covered, textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const textMate = await textmateLineTokenizer(resolve('textmate/carve.tmLanguage.json'));
const compact = await textmateLineTokenizer(resolve('textmate/carve.compact.tmLanguage.json'));

function prismHeading(source) {
    const html = Prism.highlight(source, Prism.languages.carve, 'carve');
    return /class="token (?:heading|title|title-on-marker-line)[^"]*"[^>]*>[^<]*<span[^>]*>[#=]<\/span>[^<]*No blank/.test(html);
}
function highlightHeading(source) {
    return /<span class="hljs-section">[#=] No blank<\/span>/.test(hljs.highlight(source, { language: 'carve' }).value);
}

for (const opener of ['---', '---yaml', '---toml', '---json', '---custom']) {
    for (const marker of ['=', '#']) {
        for (const eol of ['\n', '\r\n', '\r']) {
            for (const closer of ['---', '--- ', '---  ']) {
                for (const title of Array.from({ length: 12 }, (_, i) => `title: x${i}`)) {
                    const source = [opener, title, closer, `${marker} No blank`, ''].join(eol);
                    assert.ok(prismHeading(source), `Prism: ${JSON.stringify(source)}`);
                    assert.ok(highlightHeading(source), `highlight.js: ${JSON.stringify(source)}`);
                    assert.equal(covered(textMate, source, 'entity.name.section.carve'), 'No blank', `TextMate: ${JSON.stringify(source)}`);
                    assert.equal(covered(compact, source, 'entity.name.section.carve'), 'No blank', `compact TextMate: ${JSON.stringify(source)}`);
                }
            }
        }
    }
}
for (const eol of ['\n', '\r\n', '\r']) {
    const source = ['ordinary prose', '---', '= No blank', ''].join(eol);
    assert.ok(!highlightHeading(source), `literal delimiter stays prose: ${JSON.stringify(source)}`);
}
console.log('frontmatter following heading scopes passed');
