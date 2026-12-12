import assert from 'node:assert/strict'
import * as carve from '@markup-carve/carve'
import { proseMirrorToTree, proseMirrorToTreeWithOrigins, treeToProseMirror } from '../tiptap/tree.js'

const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] }
const tree = proseMirrorToTree(doc)
assert.equal(tree.astVersion, carve.AST_VERSION)
assert.equal(proseMirrorToTreeWithOrigins(doc).tree.astVersion, carve.AST_VERSION)
assert.equal(carve.write(tree), 'Hi\n')

const source = '= Heading\n\n- One [link](https://example.com)\n- Two `code`\n\n```js\nconst x = 1\n```\n\n|= Name |= Value |\n| A | B |\n'
const parsed = carve.parse(source, { positions: false })
const loaded = treeToProseMirror(parsed)
const saved = proseMirrorToTree(loaded)
assert.equal(saved.astVersion, carve.AST_VERSION)
assert.ok(carve.treesEqual(saved, parsed), 'AST 3.0 survives ProseMirror projection')
assert.ok(carve.treesEqual(carve.parse(carve.write(saved)), parsed), 'the writer reads back the mixed document')

console.log('tiptap AST 3.0: direct write and mixed document round trip')
