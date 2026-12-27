import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as carve from '@markup-carve/carve'

const window = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}
const { Editor } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, proseMirrorToTree, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')

const engine = carve

/** The editor's own HTML cycle: `getHTML()` back into `setContent()`. */
function cycled(source) {
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    editor.commands.setContent(editor.getHTML())
    const json = editor.getJSON()
    editor.destroy()
    return json
}

// Port of carve-grammars v0.1.24 tests/attribute-slot-reservation-test.js: the editor's own HTML keeps what it
// carries. A link or image without a destination (C2-A-108: an unresolved reference stays a link), and every
// kit node that renders a <p>, <pre>, <del> or <sup> a stock rule would otherwise claim.
for (const source of [
    '[t][nope]\n',
    '[t][]\n',
    '[t][nope]{.k}\n',
    '[t][d]\n\n[d]: javascript:alert(1)\n',
    '![x][nope]\n',
    '![x](data:image/svg+xml,%3Csvg%2F%3E)\n',
    '```=html\n<x>\n```\n',
    '```=html\na\n\n  b\n```\n',
    '```=html\n\n```\n',
    '---\n\n---\n',
    '```js\n\n  \n```\n',
    '```\n\n\t \n```\n',
    '```\n\n\n\n```\n',
    '%%%\n\n\n%%%\n',
    '%%%\nblock\n%%%\n',
    '---\ntitle: x\n---\n\nBody.\n',
    '{-old-}{+new+}\n',
    '::: |\na\nb\n:::\n',
    'Text[^n].\n\n[^n]: The note.\n',
]) {
    assert.equal(serializeToCarve(cycled(source), { engine }), source, `${JSON.stringify(source)} through getHTML and setContent`)
}

const link = proseMirrorToTree(cycled('[t][nope]\n')).children[0].children[0]
assert.equal(link.type, 'link')
assert.deepEqual([link.key, link.namespace, link.refForm, link.children], ['nope', 'link', 'full', [{ type: 'text', value: 't' }]])
assert.equal(cycled('```=html\n<x>\n```\n').content[0].type, 'carveRawBlock')

console.log('✓ The kit HTML survives the editor\'s own HTML cycle')
