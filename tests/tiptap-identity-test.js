import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { Node as PMNode } from '@tiptap/pm/model'

const window = new Window()
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'ClipboardEvent']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}
const { Editor, getSchema } = await import('@tiptap/core')
const { CarveKit, proseMirrorToTree, treeToProseMirror } = await import('@markup-carve/carve-grammars/tiptap')

const identity = (id) => ({ 'carve.identity': { id } })
const tree = {
    type: 'document',
    astVersion: '2.0',
    extensions: [{ name: 'carve.identity', version: '1', required: false, slots: [] }],
    children: [
        { type: 'paragraph', data: identity('p-1'), children: [{ type: 'text', value: 'First.', data: identity('t-1') }] },
        { type: 'paragraph', data: identity('p-2'), children: [{ type: 'strong', data: identity('strong-2'), children: [{ type: 'text', value: 'Second.', data: identity('t-2') }] }] },
    ],
}

const json = treeToProseMirror(tree)
const schema = getSchema([CarveKit])
PMNode.fromJSON(schema, json).check()
const migrated = { type: 'document', astVersion: '3.0', children: [
    { type: 'paragraph', id: 'p-1', children: [{ type: 'text', value: 'First.', id: 't-1' }] },
    { type: 'paragraph', id: 'p-2', children: [{ type: 'strong', id: 'strong-2', children: [{ type: 'text', value: 'Second.', id: 't-2' }] }] },
] }
assert.deepEqual(proseMirrorToTree(json), migrated, 'legacy identity migrates on blocks, marks and text')

const future = structuredClone(tree)
future.extensions[0].version = '2'
future.children[0].children[0].data = { 'carve.identity': { opaque: 12 } }
assert.deepEqual(proseMirrorToTree(treeToProseMirror(future)), { ...migrated, children: [
    { ...migrated.children[0], children: [{ type: 'text', value: 'First.' }] }, migrated.children[1],
] }, 'the removed namespace is dropped even with an unknown version')

// C2-A-161: the kit takes out its own entry, and the list only with it.
const other = { name: 'acme.note', version: '1', required: false, slots: [] }
for (const [given, kept] of [
    [[], { extensions: [] }], [undefined, {}], [[other], { extensions: [other] }],
    [tree.extensions, {}], [[...tree.extensions, other], { extensions: [other] }],
]) {
    const supplied = { type: 'document', astVersion: '3.0', ...(given && { extensions: given }), children: [{ type: 'paragraph', children: [{ type: 'text', value: 'a' }] }] }
    const { extensions, ...rest } = supplied
    assert.deepEqual(proseMirrorToTree(treeToProseMirror(supplied)), { ...rest, ...kept }, `extensions ${JSON.stringify(given)}`)
}

const editor = new Editor({ extensions: [CarveKit] })
editor.commands.setCarveContent(json, { emitUpdate: false })
assert.deepEqual(proseMirrorToTree(editor.getJSON()), migrated, 'the Tiptap schema keeps migrated identities')

const html = editor.getHTML()
assert.match(html, /data-carve-type="text-data"/, 'the internal text metadata mark survives the HTML cycle')
editor.commands.setContent(html, { emitUpdate: false })
assert.equal(proseMirrorToTree(editor.getJSON()).children[0].children[0].id, 't-1')

editor.commands.setCarveContent(json, { emitUpdate: false })
editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'paragraph', content: [{ type: 'text', text: 'New.' }] })
const inserted = proseMirrorToTree(editor.getJSON())
assert.equal(inserted.children[0].id, 'p-1')
assert.equal(inserted.children[1].id, 'p-2')
assert.equal(inserted.children[2].data, undefined, 'a new node gets no borrowed id')

editor.commands.setCarveContent(json, { emitUpdate: false })
editor.commands.setTextSelection({ from: 4, to: 7 })
editor.commands.toggleBold()
const split = proseMirrorToTree(editor.getJSON())
const first = split.children[0].children
assert.equal(first[0].id, 't-1', 'the first text fragment keeps its id')
assert.equal(first[1].children[0].data, undefined, 'another fragment does not duplicate that id')
assert.equal(split.children[1].children[0].children[0].id, 't-2')

const clearTree = {
    ...tree,
    children: [{ type: 'paragraph', children: [{ type: 'strong', children: [{ type: 'text', value: 'First.', data: identity('clear-1') }] }] }],
}
editor.commands.setCarveContent(treeToProseMirror(clearTree), { emitUpdate: false })
editor.commands.setTextSelection({ from: 1, to: 7 })
editor.commands.unsetAllMarks()
assert.deepEqual(proseMirrorToTree(editor.getJSON()).children[0].children,
    [{ type: 'text', id: 'clear-1', value: 'First.' }],
    'clearing formatting keeps the text identity')

const codeTree = { ...tree, children: [{ type: 'paragraph', children: [{ type: 'text', value: 'First.', data: identity('text-before-code') }] }] }
editor.commands.setCarveContent(treeToProseMirror(codeTree), { emitUpdate: false })
editor.commands.setTextSelection({ from: 1, to: 7 })
editor.commands.toggleCode()
assert.deepEqual(proseMirrorToTree(editor.getJSON()).children[0].children,
    [{ type: 'code', value: 'First.' }], 'a code node replaces the text node and gets no old id')

editor.destroy()
console.log('tiptap identity: host ids survive projection, editor edits and HTML; split text keeps one id')
