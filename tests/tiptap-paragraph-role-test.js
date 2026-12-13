// The save derives a paragraph's `role` from its content (C2-A-136), so an inserted or edited image stays writable (#1110).
import assert from 'node:assert/strict'
import * as engine from '@markup-carve/carve'
import { proseMirrorToTree, treeToProseMirror } from '../tiptap/tree.js'
import { carveToProseMirror, serializeToCarve } from '../tiptap/source.js'

const image = (src, alt, title = null) => ({ type: 'image', attrs: { src, alt, title } })
const text = (value) => ({ type: 'text', text: value })
const paragraph = (...content) => ({ type: 'paragraph', content })
const doc = (...content) => ({ type: 'doc', content })
const save = (pm) => serializeToCarve(pm, { engine })
const load = (source) => treeToProseMirror(engine.parse(source, { positions: false }))

const lone = image('https://example.com/i.png', 'An image')
const spelled = '![An image](https://example.com/i.png)'

for (const [name, pm, expected] of [
    ['lone image', doc(paragraph(lone)), `${spelled}\n`],
    ['title', doc(paragraph(image('https://example.com/j.png', 'alt', 'Title'))), '![alt](https://example.com/j.png "Title")\n'],
    ['blank text beside it', doc(paragraph(lone, text(' '))), `${spelled}\n`],
    ['list item', doc({ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(lone)] }] }), `- ${spelled}\n`],
    ['quote', doc({ type: 'blockquote', content: [paragraph(lone)] }), `> ${spelled}\n`],
    ['text beside it', doc(paragraph(lone, text(' x'))), `${spelled} x\n`],
    ['two images', doc(paragraph(lone, lone)), `${spelled}${spelled}\n`],
]) {
    const source = save(pm)
    assert.equal(source, expected, name)
    assert.ok(engine.treesEqual(proseMirrorToTree(load(source)), engine.parse(source)), `${name}: loads back`)
}
assert.equal(proseMirrorToTree(doc(paragraph(lone))).children[0].role, 'image')
assert.equal(proseMirrorToTree(doc(paragraph(lone, text(' x')))).children[0].role, undefined)

// Typing beside a loaded image or display math takes the role away again.
for (const source of [`${spelled}\n`, '$$`x`\n']) {
    const loaded = load(source)
    assert.equal(save(loaded), source)
    loaded.content[0].content.push(text(' more'))
    assert.equal(save(loaded), source.replace('\n', ' more\n'))
}

// These paragraphs are ordinary although an image or display math is all they hold (C2-B-197).
for (const source of [
    '![a]\n\n[a]: x\n', '![a\nb](x)\n', '![a\nb][]\n\n[a b]: x\n', '![a][b\nc]\n\n[b c]: x\n', '$$`x\ny`\n',
]) {
    const loaded = carveToProseMirror(source, { engine })
    assert.ok(engine.treesEqual(proseMirrorToTree(loaded), engine.parse(source)), source)
    assert.equal(serializeToCarve(loaded, { engine, source }), source)
}

// A comment line below the image is not content.
const commented = `${spelled}\n%% note\n`
assert.ok(engine.treesEqual(proseMirrorToTree(load(commented)), engine.parse(commented)))

const cell = doc({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph(lone)] }] }] })
assert.equal(save(cell), `| ${spelled} |\n`)
console.log('tiptap-paragraph-role: ok')
