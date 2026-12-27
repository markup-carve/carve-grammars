import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as engine from '@markup-carve/carve'

const window = new Window()
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'KeyboardEvent', 'requestAnimationFrame']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}
const { Editor } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, proseMirrorToTreeWithOrigins, serializeToCarve } = await import('../tiptap/index.js')

/** Loads `source`, edits it, and compares what it saves as, with and without the loaded source at hand. */
function saves(source, edit, expected) {
    const element = document.createElement('div')
    document.body.append(element)
    const editor = new Editor({ element, extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    edit(editor)
    const json = editor.getJSON()
    assert.equal(serializeToCarve(json, { engine, source }), expected, source)
    assert.equal(serializeToCarve(json, { engine }), expected, `${source} (without the source)`)
    editor.destroy()
    return proseMirrorToTreeWithOrigins(json).ignored
}
const image = (attrs) => (editor) => {
    editor.commands.setNodeSelection(1)
    editor.commands.updateAttributes('image', attrs)
}
const link = (attrs) => (editor) => {
    editor.commands.setTextSelection({ from: 1, to: 4 })
    editor.commands.updateAttributes('link', attrs)
}
const type = (text) => (editor) => {
    editor.commands.setTextSelection(1)
    editor.commands.insertContent(text)
}

// A new address makes a reference image a direct one; its definition stays for other references.
saves('![cat][photo]\n\n[photo]: old.png\n', image({ src: 'new.png' }), '![cat](new.png)\n\n[photo]: old.png\n')
saves('![cat][photo]\n\n[photo]: old.png "T"\n', image({ src: 'new.png' }), '![cat](new.png "T")\n\n[photo]: old.png "T"\n')
saves('![photo][]\n\n[photo]: old.png\n', image({ src: 'new.png' }), '![photo](new.png)\n\n[photo]: old.png\n')
saves('![cat][my\nphoto]\n\n[my photo]: old.png\n', image({ src: 'n w.png' }), '![cat](n%20w.png)\n\n[my photo]: old.png\n')
saves('![cat][p]\n\n[p]: javascript:x\n', image({ src: 'new.png' }), '![cat](new.png)\n\n[p]: javascript:x\n')
// Without a new address it stays a reference.
saves('![cat][photo]\n\n[photo]: old.png\n', image({ alt: 'dog' }), '![dog][photo]\n\n[photo]: old.png\n')
saves('![cat][photo]\n\n[photo]: old.png\n', image({ src: 'old.png' }), '![cat][photo]\n\n[photo]: old.png\n')

// So does a new title, since a reference takes its title from the definition.
const old = '![cat][photo]\n\n[photo]: old.png "T"\n'
assert.deepEqual(saves(old, image({ title: 'new' }), '![cat](old.png "new")\n\n[photo]: old.png "T"\n'), [])
for (const title of ['', null]) saves(old, image({ title }), '![cat](old.png)\n\n[photo]: old.png "T"\n')
saves('![photo][]\n\n[photo]: old.png\n', image({ title: 'new' }), '![photo](old.png "new")\n\n[photo]: old.png\n')
saves(old, image({ title: 'T' }), old)
saves(old, (editor) => editor.commands.setContent(editor.getHTML()), old)
// Without a definition there is no address to write.
assert.deepEqual(saves('![cat][nope]\n', image({ title: 'new' }), '![cat][nope]\n').map(({ attribute, value }) => [attribute, value]), [['title', 'new']])
assert.deepEqual(saves(old, image({ src: null, title: '' }), old).map(({ attribute, value }) => [attribute, value]), [['title', '']])
// With the definition gone too, the image is direct, and the title is written.
const withoutDefinition = (attrs) => (editor) => {
    image(attrs)(editor)
    editor.commands.deleteRange({ from: editor.state.doc.firstChild.nodeSize, to: editor.state.doc.content.size })
}
assert.deepEqual(saves('![cat][p]\n\n[p]: javascript:x\n', withoutDefinition({ src: '', title: 'new' }), '![cat]( "new")\n').filter(({ attribute }) => attribute === 'title'), [])
saves('![cat][p]\n\n[p]: a.png "T"\n', withoutDefinition({ src: '', title: '' }), '![cat]()\n')
// Only a title that is lost counts, also when a host's mapping saves the image from another place or gives it an address.
for (const [src, title, expected] of [[null, 'new', ['title']], [null, 'a\r\nb', ['title']], ['x.png', 'new', []]]) {
    const picture = { type: 'image', attrs: { src: null, alt: 'cat', title, carve: { key: 'nope', namespace: 'link', refForm: 'full', $address: null, $title: '' } } }
    const json = { type: 'doc', content: [{ type: 'panel', content: [{ type: 'paragraph' }, { type: 'paragraph', content: [picture] }] }] }
    const saved = { type: 'paragraph', content: [{ ...picture, attrs: { ...picture.attrs, src } }] }
    const mapping = { nodes: { panel: { toTree: (pm, { blocks }) => ({ type: 'div', children: blocks([saved]) }) } } }
    assert.deepEqual(proseMirrorToTreeWithOrigins(json, { mapping }).ignored.map(({ attribute }) => attribute), expected)
}
assert.deepEqual(saves('![cat][nope]\n', () => {}, '![cat][nope]\n'), [])

// Text in a fence that was loaded empty ends its line.
saves('```js\n```\n', type('abc'), '```js\nabc\n```\n')
saves('```js\n```\n', () => {}, '```js\n```\n')

// Attribute names are case-insensitive, so a new size replaces the loaded one.
saves('![cat](a.png){Width=240}\n', image({ width: 400 }), '![cat](a.png){width=400}\n')
saves('![cat](a.png){HEIGHT=240 Width=9}\n', image({ height: 400 }), '![cat](a.png){Width=9 height=400}\n')

// The title of a loaded link can be changed and removed.
const cleared = [
    (editor) => { link({ title: 'new' })(editor); link({ title: '' })(editor) },
    link({ title: '' }),
    link({ title: null }),
]
for (const edit of cleared) assert.deepEqual(saves('[cat](url "old")\n', edit, '[cat](url)\n'), [])
saves('[cat](url "old")\n', link({ title: 'new' }), '[cat](url "new")\n')
saves('[cat](url "old")\n', link({ href: 'other' }), '[cat](other "old")\n')
assert.deepEqual(saves('[cat][r]\n\n[r]: url "old"\n', () => {}, '[cat][r]\n\n[r]: url "old"\n'), [])
saves('[cat][r]\n\n[r]: url "old"\n', link({ href: 'other' }), '[cat](other "old")\n\n[r]: url "old"\n')

// The HTML of the editor keeps both the title and its removal.
const cycle = (editor) => editor.commands.setContent(editor.getHTML())
for (const title of ['old', '001', 'true', 'false', '0']) saves(`[cat](url "${title}")\n`, cycle, `[cat](url "${title}")\n`)
for (const title of ['001', 'false']) saves('[cat](url "old")\n', (editor) => { link({ title })(editor); cycle(editor) }, `[cat](url "${title}")\n`)
saves('[cat](url "old")\n', (editor) => { cleared[0](editor); cycle(editor) }, '[cat](url)\n')
saves('![2024](a.png "007")\n', cycle, '![2024](a.png "007")\n')

console.log('tiptap loaded attributes: ok')
