import assert from 'node:assert/strict'
import { createHighlighter } from 'shiki'
import { carveGrammar, carveStylingTransformer } from '../shiki/index.js'

const source = '= Title\n\nA *bold* text with `code`.\n\n- one\n\n|= A |= B |\n| 1 | 2 |\n'

// On a slow machine the first pass over a line compiles the grammar and runs past Shiki's limit, the second pass
// does not. A clock that jumps three seconds after a number of reads puts that moment in different lines.
for (let reads = 1; reads <= 15; reads++) {
    const highlighter = await createHighlighter({ themes: ['github-light'], langs: [carveGrammar] })
    const { now } = Date
    const start = now()
    let count = 0
    Date.now = () => (count++ < reads ? start : start + 3000)
    try {
        const html = highlighter.codeToHtml(source, { lang: 'carve', theme: 'github-light', transformers: [carveStylingTransformer] })
        assert.match(html, /Title/)
    } finally {
        Date.now = now
        highlighter.dispose()
    }
}

const own = { lang: 'carve', tokenizeTimeLimit: 250 }
carveStylingTransformer.preprocess('', own)
assert.equal(own.tokenizeTimeLimit, 250, 'a limit set by the caller is kept')

console.log('shiki time limit: ok')
