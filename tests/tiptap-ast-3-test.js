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
