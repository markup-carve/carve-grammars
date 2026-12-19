// The save derives a paragraph's `role` from its content (C2-A-136), so an inserted or edited image stays writable (#1110).
import assert from 'node:assert/strict'
import * as engine from '@markup-carve/carve'
import { proseMirrorToTree, treeToProseMirror } from '../tiptap/tree.js'
import { carveToProseMirror, serializeToCarve } from '../tiptap/source.js'

const image = (src, alt, title = null) => ({ type: 'image', attrs: { src, alt, title } })
const text = (value) => ({ type: 'text', text: value })
const paragraph = (...content) => ({ type: 'paragraph', content })
const doc = (...content) => ({ type: 'doc', content })
const comment = (form, value) => [{ type: 'carveSoftBreak' }, { type: 'carveInline', attrs: { carve: { type: 'comment', form, value } } }]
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
    ['comment lines behind it', doc(paragraph(lone, ...comment('line', 'one'), ...comment('line', 'two'))), `${spelled}\n%% one\n%% two\n`],
    ['braced comment behind it', doc(paragraph(lone, ...comment('braced', 'c'))), `${spelled}\n{% c %}\n`],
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
    const commented = load(source)
    commented.content[0].content.push(...comment('braced', 'c'))
    assert.equal(save(commented), `${source}{% c %}\n`)
}

// These paragraphs are ordinary although an image or display math is all they hold (C2-B-197).
for (const source of [
    '![a]\n\n[a]: x\n', '![a\nb](x)\n', '![a\nb][]\n\n[a b]: x\n', '![a][b\nc]\n\n[b c]: x\n', '$$`x\ny`\n',
]) {
    const loaded = carveToProseMirror(source, { engine })
    assert.ok(engine.treesEqual(proseMirrorToTree(loaded), engine.parse(source)), source)
    assert.equal(serializeToCarve(loaded, { engine, source }), source)
}

// An unedited tree comes back as it was, also one that no source spells.
const tree = (role, ...children) => ({ type: 'document', astVersion: '2.0', children: [{ type: 'paragraph', ...(role && { role }), children }] })
const node = { type: 'image', src: 'x', alt: 'a' }
for (const loaded of [
    tree(undefined, node, { type: 'text', value: ' ' }),
    tree(undefined, node, { type: 'text', value: ' ', id: 'n' }),
    tree(undefined, { type: 'text', value: ' ' }, node),
    tree('image', node, { type: 'soft_break' }, { type: 'comment', form: 'braced', value: 'c' }),
    tree(undefined, { type: 'text', value: ' ' }, node, { type: 'soft_break' }, { type: 'comment', form: 'braced', value: 'c' }),
    tree(undefined, { type: 'math', display: true, value: 'x' }),
]) assert.deepEqual(proseMirrorToTree(treeToProseMirror(loaded)).children, loaded.children)

// Over several lines an image or formula is inline content, whatever role the paragraph had (C2-B-197, C2-B-198).
for (const [role, child] of [['image', { ...node, alt: 'a\nb' }], ['math', { type: 'math', display: true, value: 'x\ny' }]]) {
    assert.deepEqual(proseMirrorToTree(treeToProseMirror(tree(role, child))).children, tree(undefined, child).children)
}
assert.equal(save(doc(image('x', 'a \r\n\n\tb'))), '![a\nb](x)\n')
// A caption needs the role, also above a block image.
const underCaption = (child) => doc({ type: 'carveCaptioned', content: [child, { type: 'carveCaption', content: [paragraph(text('C'))] }] })
assert.equal(save(underCaption(image('x', 'a\nb'))), '![a b](x)\n^ C\n')
// Blank text beside an image goes, also when a line of its alt text needs an escape.
assert.equal(save(doc(paragraph(image('x', 'a\n| q |\nb'), text(' ')))), '![a\n\\| q |\nb](x)\n')
// An escaped space stays.
assert.equal(save(load('![a\\ \nb](x)\n')), '![a\\ \nb](x)\n')

// The rest of such a paragraph is tidied like any other.
const replaced = treeToProseMirror(tree('image', node, { type: 'soft_break' }, { type: 'comment', form: 'braced', value: 'c' }))
replaced.content[0].content.splice(2, 1, { type: 'text', text: ' more' })
assert.equal(save(replaced), '![a](x)\nmore\n')

// A caption needs the role, also in JSON saved by an earlier version.
const captioned = tree('image', node, { type: 'soft_break' }, { type: 'comment', form: 'braced', value: 'c' })
captioned.children[0].caption = { type: 'caption', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'C' }] }] }
const figure = treeToProseMirror(captioned)
assert.deepEqual(proseMirrorToTree(figure).children, captioned.children)
delete figure.content[0].content[0].attrs.carve.$anyForm
assert.deepEqual(proseMirrorToTree(figure).children, captioned.children)
// Only the line the caption stands under needs it.
const [body] = figure.content[0].content
assert.equal(proseMirrorToTree({ ...figure, content: [...figure.content, body] }).children[1].role, undefined)

// A host's own image node keeps the same roles.
const mapping = {
    nodes: {
        photo: {
            fromTree: (tree) => tree.type === 'image' ? { type: 'photo', attrs: { tree } } : undefined,
            toTree: (pm) => pm.attrs.tree,
        },
    },
}
for (const source of ['![a][b\nc]\n\n[b c]: x\n', `${spelled}\n`]) {
    const loaded = carveToProseMirror(source, { engine, mapping })
    assert.ok(JSON.stringify(loaded).includes('"photo"'))
    assert.equal(serializeToCarve(loaded, { engine, mapping, source }), source)
}

// A comment line below the image is not content.
const commented = `${spelled}\n%% note\n`
assert.ok(engine.treesEqual(proseMirrorToTree(load(commented)), engine.parse(commented)))

const cell = doc({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph(lone)] }] }] })
assert.equal(save(cell), `| ${spelled} |\n`)
console.log('tiptap-paragraph-role: ok')
