// A `colspan` in pasted or loaded HTML is at most 1,000, as in a browser; the editor builds an entry per column.
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as engine from '@markup-carve/carve'

const window = new Window()
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}
const { Editor } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')

const counts = (html) => {
    const editor = new Editor({ extensions: [CarveKit], content: html })
    const cells = editor.getJSON().content[0].content[0].content.map(({ type, attrs }) => [type, attrs.colspan])
    editor.destroy()
    return cells
}
const table = (cells) => `<table><tbody><tr>${cells}</tr></tbody></table>`

assert.deepEqual(counts(table('<td colspan="100000000">a</td><td>b</td>')), [['tableCell', 1000], ['tableCell', 1]])
assert.deepEqual(counts(table('<th colspan="1001">a</th><td colspan="1000">b</td>')), [['tableHeader', 1000], ['tableCell', 1000]])
assert.deepEqual(counts(table('<td colspan="3">a</td><td colspan="0">b</td><td colspan="x">c</td><td colspan="-2">d</td>')),
    [['tableCell', 3], ['tableCell', 1], ['tableCell', 1], ['tableCell', 1]])

// Only the marks of a loaded row raise the limit.
assert.deepEqual(counts(table('<td colspan="5000">a</td>').replace('<tr>', `<tr data-carve="${'x'.repeat(5000)}">`)), [['tableCell', 1000]])

// A loaded cell with more marks keeps them through the editor's own HTML.
{
    const source = `| a |${' < |'.repeat(1499)} b |\n`
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    const again = new Editor({ extensions: [CarveKit], content: editor.getHTML() })
    assert.equal(again.getJSON().content[0].content[0].content[0].attrs.colspan, 1500)
    assert.equal(serializeToCarve(again.getJSON(), { engine }), source)
}

console.log('tiptap HTML colspan: ok')
