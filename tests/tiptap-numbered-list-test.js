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
const { CarveKit, carveToProseMirror, proseMirrorToTreeWithOrigins, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')


const editedAtFirstEnd = (source, text) => {
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    let at = null
    editor.state.doc.descendants((node, pos) => { if (node.isTextblock && at === null) at = pos + 1 + node.content.size })
    editor.chain().setTextSelection(at).insertContent(text).run()
    const saved = serializeToCarve(editor.getJSON(), { engine, source })
    editor.destroy()
    return saved
}

// The writer's `.` markers become the source's numbers again, with the item content kept at its column.
for (const [source, saved] of [
    ['1. eins\n2. zwei\n', '1. eins!\n2. zwei\n'],
    ['1. Erster Punkt\n\n   Mit zweitem Absatz.\n\n2. Zweiter Punkt\n   - verschachtelt\n', '1. Erster Punkt!\n\n   Mit zweitem Absatz.\n\n2. Zweiter Punkt\n\n   - verschachtelt\n'],
    ['9. neun\n10. zehn\n\n    Absatz.\n', '9. neun!\n10. zehn\n\n    Absatz.\n'],
    ['1. a\n   1. inner\n   2. inner2\n2. b\n', '1. a!\n   1. inner\n   2. inner2\n2. b\n'],
    ['- x\n  1. eins\n  2. zwei\n', '- x!\n  1. eins\n  2. zwei\n'],
]) {
    assert.equal(editedAtFirstEnd(source, '!'), saved)
}

// Numbers the source spelled stay as written, a mixed block keeps each list's own spelling.
assert.equal(editedAtFirstEnd('1. a\n3. b\n', '!'), '1. a!\n3. b\n')
assert.equal(editedAtFirstEnd('01. a\n02. b\n', '!'), '01. a!\n02. b\n')
assert.equal(editedAtFirstEnd('- a\n  1. inner\n- b\n\n  . bare\n', '!'), '- a!\n  1. inner\n- b\n  . bare\n')

// Two nested lists apart from each other count from their own start.
{
    const source = '- x\n  1. a\n  2. b\n\n  Absatz.\n\n  1. c\n'
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    let at = null
    editor.state.doc.descendants((node, pos) => { if (node.isTextblock && node.textContent === 'b') at = pos + 1 + node.content.size })
    editor.chain().setTextSelection(at).splitListItem('listItem').insertContent('b2').run()
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), '- x\n  1. a\n  2. b\n  3. b2\n\n  Absatz.\n\n  1. c\n')
    editor.destroy()
}

// A numbered-looking line of fenced code is no marker.
assert.equal(editedAtFirstEnd('1. a\n\n   ```\n   1. code\n   ```\n2. b\n', '!'), '1. a!\n\n   ```\n   1. code\n   ```\n2. b\n')

// A bullet list between two numbered sublists ends the first; each counts from its own start.
{
    const source = '- x\n  1. a\n  - separator\n  1. b\n'
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    let at = null
    editor.state.doc.descendants((node, pos) => { if (node.isTextblock && node.textContent === 'a') at = pos + 1 + node.content.size })
    editor.chain().setTextSelection(at).splitListItem('listItem').insertContent('a2').run()
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), '- x\n  1. a\n  2. a2\n\n  - separator\n\n  1. b\n')
    editor.destroy()
}

// An item added with Enter is counted on.
{
    const source = '1. eins\n2. zwei\n'
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    let at = null
    editor.state.doc.descendants((node, pos) => { if (node.isTextblock) at = pos + 1 + node.content.size })
    editor.chain().setTextSelection(at).splitListItem('listItem').insertContent('drei').run()
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), '1. eins\n2. zwei\n3. drei\n')
    editor.destroy()
}

// A list its source spelled with `.` markers keeps them.
assert.equal(editedAtFirstEnd('. eins\n. zwei\n', '!'), '. eins!\n. zwei\n')

// A pasted list keeps the style and start of its HTML (C2-M-031), and reads back the same.
const kit = () => new Editor({ extensions: [CarveKit], content: '' })
for (const [html, saved] of [
    ['<ol type="a"><li>Tür</li><li>Fenster</li></ol>', 'a. Tür\nb. Fenster\n'],
    ['<ol type="A"><li>Tür</li><li>Fenster</li></ol>', 'A.  Tür\nB.  Fenster\n'],
    ['<ol type="i"><li>Tür</li><li>Fenster</li></ol>', 'i. Tür\nii. Fenster\n'],
    ['<ol type="I"><li>Tür</li><li>Fenster</li></ol>', 'I.  Tür\nII.  Fenster\n'],
    ['<ol type="1"><li>Tür</li><li>Fenster</li></ol>', '. Tür\n. Fenster\n'],
    ['<ol type="a" start="3"><li>Tür</li><li>Fenster</li></ol>', 'c. Tür\nd. Fenster\n'],
    ['<ol type="i"><li>Tür</li></ol>', 'i. Tür\n'],
    // A first `i.` is roman and a first `v.` a letter (C2-B-042), so the number stands in `start` (C2-W-045).
    ['<ol type="a" start="9"><li>Tür</li></ol>', '{start=9}\na. Tür\n'],
    ['<ol type="i" start="5"><li>Tür</li></ol>', '{start=5}\ni. Tür\n'],
    ['<ol type="a" start="0"><li>Tür</li></ol>', 'a. Tür\n'],
    ['<ol start="-2"><li>Tür</li></ol>', '. Tür\n'],
    ['<ol><li><p>Haus</p><ol type="a"><li>Tür</li><li>Fenster</li></ol></li></ol>', '. Haus\n  a. Tür\n  b. Fenster\n'],
]) {
    const editor = kit()
    assert.ok(editor.view.pasteHTML(html))
    const json = editor.getJSON()
    assert.equal(serializeToCarve(json, { engine }), saved, html)
    const style = / type="(\w)"/.exec(html)?.[1]
    const reopened = new Editor({ extensions: [CarveKit], content: carveToProseMirror(saved, { engine }) })
    if (style !== undefined && style !== '1') assert.match(reopened.getHTML(), new RegExp(`<ol[^>]* type="${style}"`), html)
    assert.equal(serializeToCarve(reopened.getJSON(), { engine }), saved)
    editor.destroy()
    reopened.destroy()
}
// A list with a Carve marker keeps it, and the report names the type that was not written.
for (const source of ['c) Tür\nd) Fenster\n', '1. Tür\n2. Fenster\n']) {
    const json = carveToProseMirror(source, { engine })
    assert.equal(serializeToCarve(json, { engine, source }), source)
    assert.deepEqual(proseMirrorToTreeWithOrigins(json).ignored, [])
    json.content[0].attrs.type = 'I'
    assert.equal(serializeToCarve(json, { engine, source }), source)
    assert.deepEqual(proseMirrorToTreeWithOrigins(json).ignored.map(({ attribute, value }) => [attribute, value]), [['type', 'I']])
}

console.log('tiptap-numbered-list: ok')
