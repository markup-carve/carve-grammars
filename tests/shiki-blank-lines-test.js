import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHighlighter } from './lib/shiki.js'
import { carveBlankLineTransformer, sourceForShiki } from '../shiki/themes.js'

// Shiki registers a TextMate grammar under its `name`, so consumers load it as `carve`.
const grammars = ['carve'].map(name => JSON.parse(readFileSync(new URL(`../textmate/${name}.tmLanguage.json`, import.meta.url), 'utf8')))
assert.deepStrictEqual(grammars.map(grammar => grammar.name), ['carve'])
const highlighter = await createHighlighter({ themes: ['github-light'], langs: grammars })

function scopes(source, lang) {
    return highlighter.codeToTokens(sourceForShiki(source), {
        lang, theme: 'github-light', includeExplanation: true,
    }).tokens.flatMap(line => line.flatMap(token =>
        (token.explanation ?? []).flatMap(entry => entry.scopes.map(scope => scope.scopeName))))
}

for (const lang of ['carve']) {
    const heading = '= Heading'
    for (const [block, scope] of [
        [heading, 'markup.heading.carve'],
        ['- [x] done', 'punctuation.definition.checkbox.carve'],
        ['- item', 'punctuation.definition.list.unnumbered.carve'],
        ['> quote', 'markup.quote.carve'],
    ]) {
        const separated = `Paragraph.\n\n${block}\n`
        assert.ok(scopes(separated, lang).includes(scope), `${lang}: ${block} after blank line`)
        const html = highlighter.codeToHtml(separated, {
            lang, theme: 'github-light', transformers: [carveBlankLineTransformer],
        })
        assert.match(html, /<span class="line"><\/span>/, `${lang}: blank line stays empty in HTML`)
    }
    {
        assert.ok(!scopes(`Paragraph.\n${heading}\n`, lang).includes('markup.heading.carve'),
            `${lang}: heading without separator stays paragraph text`)
    }
}

assert.equal(sourceForShiki('a\r\n\r\n- b\n'), 'a\r\n \r\n- b\n ')
// A lone carriage return is text, not a line end.
for (const source of ['one\rtwo\n\n= Title', '\rx']) {
    const html = highlighter.codeToHtml(source, { lang: 'carve', theme: 'github-light', transformers: [carveBlankLineTransformer] })
    const plain = highlighter.codeToHtml(source, { lang: 'carve', theme: 'github-light' })
    const text = (markup) => markup.replace(/<[^>]*>/g, '')
    assert.equal(text(html), text(plain), JSON.stringify(source))
}
console.log('Shiki blank-line state: 0.2 block scopes passed')
