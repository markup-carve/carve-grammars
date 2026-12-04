import assert from 'node:assert/strict'
import { proseMirrorToTree, treeToProseMirror } from '../tiptap/tree.js'
import { carveToProseMirror, serializeToCarve } from '../tiptap/source.js'

const doc = { type: 'doc', content: [] }
const tree = { type: 'document', astVersion: '2.0', children: [] }
const engine = { parse: () => tree, write: () => '' }

for (const kind of ['nodes', 'marks']) {
    for (const attribute of ['id', 'ID', 'class', 'Class']) {
        const mapping = { [kind]: { mention: { as: 'span', class: 'mention', attributes: [attribute] } } }
        const message = `mapping: the ${kind === 'nodes' ? 'node' : 'mark'} "mention" cannot keep the attribute "${attribute}": Carve folds a key named id or class into the node's id and classes (C2-A-034). Map it with toTree and fromTree, for example as data-id.`
        for (const call of [
            () => proseMirrorToTree(doc, { mapping }),
            () => treeToProseMirror(tree, { mapping }),
            () => carveToProseMirror('', { engine, mapping }),
            () => serializeToCarve(doc, { engine, mapping }),
        ]) assert.throws(call, { name: 'TypeError', message })
    }
}

console.log('tiptap reserved mapping attributes: ok')
