import assert from 'node:assert'
import { Window } from 'happy-dom'

const window = new Window()
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'KeyboardEvent']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}

const { Editor } = await import('@tiptap/core')
const engine = await import('@markup-carve/carve')
const { CarveKit, carveToProseMirror, serializeToCarve } = await import('../tiptap/index.js')

const paragraph = (...content) => ({ type: 'doc', content: [{ type: 'paragraph', content }] })
const link = (href) => paragraph({ type: 'text', text: 't', marks: [{ type: 'link', attrs: { href } }] })
const image = (src) => paragraph({ type: 'image', attrs: { src, alt: 'x' } })

// Whitespace is removed at the edges and percent-encoded elsewhere; what was encoded already stays.
for (const [given, saved] of [
    ['/o b', '/o%20b'],
    ['/o\tb', '/o%09b'],
    ['/o\nb', '/o%0Ab'],
    ['/o\r\nb', '/o%0D%0Ab'],
    [' \n/a\t ', '/a'],
    ['/a b%20', '/a%20b%20'],
    ['/o%20b', '/o%20b'],
    ['/o b', '/o b'],
    ['/o\rb', '/o\rb'],
    [' ', ''],
]) {
    assert.strictEqual(serializeToCarve(link(given), { engine }), `[t](${saved})\n`, JSON.stringify(given))
    assert.strictEqual(serializeToCarve(image(given), { engine }), `![x](${saved})\n`, JSON.stringify(given))
}

// A parsed destination with a lone CR and a reference to a heading whose id holds a space are saved as loaded.
for (const source of ['[t](/a\rb)\n', '[t][r]\n\n[r]: /a\rb\n', '{id="a b"}\n= Head\n\n[Head][] and [t][Head]\n']) {
    assert.strictEqual(serializeToCarve(carveToProseMirror(source, { engine }), { engine }), source)
}

// The link command takes an address with a space.
const element = document.createElement('div')
document.body.append(element)
const editor = new Editor({ element, extensions: [CarveKit], content: carveToProseMirror('word\n', { engine }) })
editor.chain().selectAll().setLink({ href: 'my page.html' }).run()
assert.strictEqual(serializeToCarve(editor.getJSON(), { engine }), '[word](my%20page.html)\n')
editor.destroy()

console.log('tiptap destination whitespace: ok')
