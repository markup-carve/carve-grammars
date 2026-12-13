import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as engine from '@markup-carve/carve'

const window = new Window()
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'ClipboardEvent']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}
const { Editor } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')

const source = '![Liste](offices-list.png)\n'
const loaded = carveToProseMirror(source, { engine })
const makeEditor = (image) => new Editor({ extensions: [CarveKit.configure({ image })] })

const editor = makeEditor({ resolveSrc: (src) => `https://host/${src}` })
editor.commands.setCarveContent(loaded, { emitUpdate: false })
let img = editor.view.dom.querySelector('img[src]')
assert.equal(img.getAttribute('src'), 'https://host/offices-list.png')
assert.equal(img.getAttribute('data-carve-src'), 'offices-list.png')

// The resizable view never puts the original destination on an img, so it is never requested.
const srcWrites = []
const { setAttribute } = window.Element.prototype
window.Element.prototype.setAttribute = function (name, value) {
    if (name === 'src') srcWrites.push(String(value))
    return setAttribute.call(this, name, value)
}
const resized = makeEditor({ resolveSrc: (src) => `https://host/${src}`, resize: { enabled: true } })
resized.commands.setCarveContent(loaded, { emitUpdate: false })
img = resized.view.dom.querySelector('img[src]')
assert.equal(img.getAttribute('src'), 'https://host/offices-list.png')
assert.equal(img.getAttribute('data-carve-src'), 'offices-list.png')
assert.equal(resized.getJSON().content[0].content[0].attrs.src, 'offices-list.png')
resized.view.dispatch(resized.state.tr.setNodeMarkup(1, undefined, { ...resized.state.doc.nodeAt(1).attrs, src: 'changed.png' }))
assert.equal(img.getAttribute('src'), 'https://host/changed.png')
assert.equal(img.getAttribute('data-carve-src'), 'changed.png')
assert.equal(resized.getJSON().content[0].content[0].attrs.src, 'changed.png')
window.Element.prototype.setAttribute = setAttribute
assert.deepEqual(srcWrites.filter((value) => !value.startsWith('https://host/')), [])

const dataUrl = 'data:image/png;base64,AAAA'
const embedded = makeEditor({ resolveSrc: () => dataUrl })
embedded.commands.setCarveContent(loaded, { emitUpdate: false })
assert.match(embedded.getHTML(), /data-carve-src="offices-list\.png"/)
embedded.commands.setContent(embedded.getHTML())
assert.equal(embedded.getJSON().content[0].content[0].attrs.src, 'offices-list.png')
assert.equal(embedded.view.dom.querySelector('img[src]').getAttribute('src'), dataUrl)
assert.match(editor.getHTML(), /src="https:\/\/host\/offices-list\.png"/)
assert.equal(editor.getJSON().content[0].content[0].attrs.src, 'offices-list.png')
assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), source)

editor.commands.insertContentAt(editor.state.doc.content.size, '<p>More.</p>')
assert.equal(editor.getJSON().content[0].content[0].attrs.src, 'offices-list.png')
assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), `${source}\nMore.\n`)

const plain = makeEditor({})
plain.commands.setCarveContent(loaded, { emitUpdate: false })
img = plain.view.dom.querySelector('img[src]')
assert.equal(img.getAttribute('src'), 'offices-list.png')
assert.equal(img.hasAttribute('data-carve-src'), false)
assert.doesNotMatch(plain.getHTML(), /data-carve-src/)

plain.commands.setContent('<p><img src="https://host/x.png" data-carve-src="offices-list.png" alt="A"></p>')
assert.equal(plain.getJSON().content[0].content[0].attrs.src, 'offices-list.png')
plain.commands.setContent('<p><img data-carve="{}" alt="A"></p>')
assert.equal(plain.getJSON().content[0].content[0].attrs.src, null)

// allowBase64 still guards the original destination: a data: original is refused, as without data-carve-src.
plain.commands.setContent('<p><img src="data:image/png;base64,AAAA" data-carve-src="data:image/png;base64,AAAA" alt="A"></p>')
assert.equal(JSON.stringify(plain.getJSON()).includes('"type":"image"'), false)

plain.commands.setContent('<p><img src="https://host/x.png" data-carve-src="data:image/png;base64,AAAA" alt="A"></p>')
assert.equal(plain.getJSON().content[0].content[0].attrs.src, 'https://host/x.png')

const unresolved = makeEditor({ resolveSrc: () => null })
unresolved.commands.setCarveContent(loaded, { emitUpdate: false })
img = unresolved.view.dom.querySelector('img[src]')
assert.equal(img.getAttribute('src'), 'offices-list.png')
assert.equal(img.getAttribute('data-carve-src'), 'offices-list.png')

for (const instance of [editor, plain, unresolved, resized, embedded]) instance.destroy()
console.log('tiptap-image-display-src: ok')
