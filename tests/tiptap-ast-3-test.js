import assert from 'node:assert/strict'
import * as carve from '@markup-carve/carve'
import { Window } from 'happy-dom'
import { proseMirrorToTree, proseMirrorToTreeWithOrigins, treeToProseMirror } from '../tiptap/tree.js'
import { serializeToCarve } from '../tiptap/source.js'

const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] }
const tree = proseMirrorToTree(doc)
assert.equal(tree.astVersion, carve.AST_VERSION)
assert.equal(proseMirrorToTreeWithOrigins(doc).tree.astVersion, carve.AST_VERSION)
assert.equal(carve.write(tree), 'Hi\n')
assert.throws(() => serializeToCarve(doc, { engine: { ...carve, AST_VERSION: '2.0' } }), /AST 3\.0 engine/)

const source = '= Heading\n\n- One [link](https://example.com)\n- Two `code`\n\n```js\nconst x = 1\n```\n\n|= Name |= Value |\n| A | B |\n'
const parsed = carve.parse(source, { positions: false })
const loaded = treeToProseMirror(parsed)
const saved = proseMirrorToTree(loaded)
assert.equal(saved.astVersion, carve.AST_VERSION)
assert.ok(carve.treesEqual(saved, parsed), 'AST 3.0 survives ProseMirror projection')
assert.ok(carve.treesEqual(carve.parse(carve.write(saved)), parsed), 'the writer reads back the mixed document')
assert.equal(serializeToCarve(loaded, { engine: carve, source }), source, 'the source-preserving writer reads the AST 3.0 layout result')

const identified = { type: 'document', astVersion: '3.0', children: [
    { type: 'paragraph', id: 'paragraph-1', children: [{ type: 'text', id: 'text-1', value: 'Hi' }] },
] }
assert.deepEqual(proseMirrorToTree(treeToProseMirror(identified)), identified, 'core AST 3.0 identities survive the editor projection')

const legacy = { type: 'document', astVersion: '3.0',
    extensions: [{ name: 'carve.identity', version: '1', required: false, slots: [] }],
    children: [{ type: 'paragraph', data: { 'carve.identity': { id: 'legacy' } }, children: [{ type: 'text', value: 'x' }] }],
}
const migrated = { type: 'document', astVersion: '3.0', children: [
    { type: 'paragraph', id: 'legacy', children: [{ type: 'text', value: 'x' }] },
] }
assert.deepEqual(proseMirrorToTree(treeToProseMirror(legacy)), migrated)
assert.deepEqual(proseMirrorToTree(treeToProseMirror(migrated)), migrated)
assert.ok(carve.treesEqual(carve.parse(carve.write(migrated)), carve.parse('x\n')))

const nestedLegacy = { type: 'document', astVersion: '2.0', children: [
    { type: 'block_quote', data: { 'carve.identity': { id: 'quote' }, note: true }, children: [
        { type: 'paragraph', children: [{ type: 'strong', data: { 'carve.identity': { id: 'mark' } }, children: [
            { type: 'text', value: 'x', data: { 'carve.identity': { id: 'text' } } },
        ] }] },
    ] },
] }
const nested = proseMirrorToTree(treeToProseMirror(nestedLegacy))
assert.equal(nested.astVersion, '3.0')
assert.equal(nested.children[0].id, 'quote')
assert.deepEqual(nested.children[0].data, { note: true })
assert.equal(nested.children[0].children[0].children[0].id, 'mark')
assert.equal(nested.children[0].children[0].children[0].children[0].id, 'text')
assert.ok(!JSON.stringify(nested).includes('carve.identity'))

const slotted = { type: 'document', astVersion: '3.0', children: [
    { type: 'block_extension', name: 'box', slots: { body: [
        { type: 'paragraph', data: { 'carve.identity': { id: 'slot' } }, children: [{ type: 'text', value: 'x' }] },
    ] } },
] }
const savedSlot = proseMirrorToTree(treeToProseMirror(slotted))
assert.equal(savedSlot.children[0].slots.body[0].id, 'slot')
assert.ok(!JSON.stringify(savedSlot).includes('carve.identity'))

for (let variant = 0; variant < 1000; variant++) {
    const id = `id-${variant}`
    const child = { type: 'paragraph', children: [{ type: 'text', value: 'x', data: { 'carve.identity': { id } } }] }
    if (variant % 2 === 0) child.data = { 'carve.identity': { id: `block-${variant}` }, other: variant }
    if (variant % 3 === 0) child.children = [{ type: 'strong', data: { 'carve.identity': { id: `mark-${variant}` } }, children: child.children }]
    const input = { type: 'document', astVersion: variant % 2 ? '2.0' : '3.0',
        extensions: [{ name: 'carve.identity', version: '1', required: false, slots: [] }],
        children: variant % 5 === 0 ? [{ type: 'block_quote', children: [child] }] : [child] }
    const output = proseMirrorToTree(treeToProseMirror(input))
    assert.equal(output.astVersion, '3.0')
    assert.ok(!JSON.stringify(output).includes('carve.identity'), `variant ${variant}`)
    assert.ok(JSON.stringify(output).includes(`"id":"${id}"`), `variant ${variant}`)
    assert.deepEqual(proseMirrorToTree(treeToProseMirror(output)), output, `variant ${variant}`)
}

const separateLoss = { type: 'document', astVersion: '3.0', children: [
    { type: 'paragraph', children: [{ type: 'link', key: 'label', href: '/u', children: [{ type: 'text', value: 'x' }] }] },
    { type: 'paragraph', children: [{ type: 'code', value: 'a\nb' }] },
] }
let writes = 0
const lossEngine = { AST_VERSION: '3.0', write: () => {
    writes++
    throw Object.assign(new Error('unspellable link key'), { diagnostics: [
        { code: 'field-unspellable', path: '/children/0/children/0/key' },
    ] })
} }
assert.throws(() => serializeToCarve(treeToProseMirror(separateLoss), { engine: lossEngine }), /unspellable link key/)
assert.equal(writes, 1, 'a link key loss must not rewrite a code span in another block')

const browser = new Window()
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'ClipboardEvent']) {
    if (globalThis[name] === undefined) Object.defineProperty(globalThis, name, {
        value: name === 'window' ? browser : browser[name], configurable: true, writable: true,
    })
}
const { Editor } = await import('@tiptap/core')
const { CarveKit } = await import('../tiptap/index.js')
const editor = new Editor({ extensions: [CarveKit] })
const editable = { type: 'document', astVersion: '3.0', children: [
    { type: 'paragraph', id: 'paragraph-1', children: [{ type: 'text', id: 'text-1', value: 'Hello' }] },
] }
editor.commands.setCarveContent(treeToProseMirror(editable), { emitUpdate: false })
editor.commands.setTextSelection(3)
editor.commands.splitBlock()
const split = proseMirrorToTree(editor.getJSON())
assert.equal(split.children[0].id, 'paragraph-1')
assert.equal(split.children[1].id, undefined)
assert.equal(split.children[0].children[0].id, 'text-1')
assert.equal(split.children[1].children[0].id, undefined)
assert.doesNotThrow(() => carve.write(split))

editor.commands.setCarveContent(treeToProseMirror(editable), { emitUpdate: false })
editor.commands.setTextSelection({ from: 2, to: 4 })
editor.commands.toggleBold()
const marked = proseMirrorToTree(editor.getJSON())
assert.equal(marked.children[0].children[0].id, 'text-1')
assert.equal(marked.children[0].children[1].children[0].id, undefined)
assert.doesNotThrow(() => carve.write(marked))
editor.destroy()

console.log('tiptap AST 3.0: direct write and mixed document round trip')
