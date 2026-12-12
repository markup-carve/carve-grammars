import assert from 'node:assert/strict'
import * as carve from '@markup-carve/carve'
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

console.log('tiptap AST 3.0: direct write and mixed document round trip')
