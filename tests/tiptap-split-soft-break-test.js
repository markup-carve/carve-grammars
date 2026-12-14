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

// Enter at a line boundary of a two-line paragraph leaves a soft break at the edge of a block.
const source = 'Zeile eins.\nZeile zwei.\n'
const split = (at, run) => {
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    run(editor.chain().setTextSelection(1 + at)).run()
    const carve = serializeToCarve(editor.getJSON(), { engine, source })
    editor.destroy()
    return carve
}

assert.equal(split('Zeile eins.'.length, (chain) => chain.splitBlock()), 'Zeile eins.\n\nZeile zwei.\n')
assert.equal(split('Zeile eins.'.length + 1, (chain) => chain.splitBlock()), 'Zeile eins.\n\nZeile zwei.\n')

// A block inserted at the line boundary splits the paragraph the same way.
const image = carveToProseMirror('![A](x.png)\n', { engine }).content
assert.equal(split('Zeile eins.'.length, (chain) => chain.insertContent(image)), 'Zeile eins.\n\n![A](x.png)\n\nZeile zwei.\n')

// A soft break inside a block still writes its line feed.
const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
assert.equal(serializeToCarve(editor.getJSON(), { engine }), source)
editor.destroy()

// Inside a mark the stranded break is removed by the editor, not written as a spelled edge break.
const bold = '*Zeile eins.\nZeile zwei.*\n'
for (const at of [1 + 'Zeile eins.'.length, 2 + 'Zeile eins.'.length]) {
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(bold, { engine }) })
    editor.chain().setTextSelection(at).splitBlock().run()
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source: bold }), '*Zeile eins.*\n\n*Zeile zwei.*\n')
    editor.destroy()
}

// An edit in the same paragraph leaves its spelled edge break alone.
{
    const linked = '[\nxyz](u) tail\n'
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(linked, { engine }) })
    editor.chain().setTextSelection(editor.state.doc.firstChild.nodeSize - 1).insertContent('!').run()
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source: linked }), '[\nxyz](u) tail!\n')
    editor.destroy()
}

// Deleting the text before a link's break leaves it at the edge, spelled; so does loading new content.
{
    const ab = '[a\nb](u)\n'
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror('Alt.\n', { engine }) })
    editor.commands.setContent(carveToProseMirror('[\nx](u)\n', { engine }))
    assert.equal(serializeToCarve(editor.getJSON(), { engine }), '[\nx](u)\n')
    editor.commands.setContent(carveToProseMirror(ab, { engine }))
    editor.chain().setTextSelection(1).deleteRange({ from: 1, to: 2 }).run()
    assert.equal(serializeToCarve(editor.getJSON(), { engine }), '[\nb](u)\n')
    editor.destroy()
}

// An edit elsewhere leaves an untouched block's spelled edge break alone.
{
    const two = 'Erster.\n\n[\nx](u)\n'
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(two, { engine }) })
    editor.chain().setTextSelection(2).insertContent('N').run()
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source: two }), 'ENrster.\n\n[\nx](u)\n')
    editor.destroy()
}

// A break a container spells stays, at the edge of the block too.
for (const kept of ['[\nx](u)\n', '[x\n](u)\n', 'a {*\nb*}\n']) {
    const loaded = new Editor({ extensions: [CarveKit], content: carveToProseMirror(kept, { engine }) })
    assert.equal(serializeToCarve(loaded.getJSON(), { engine, source: kept }), kept)
    assert.equal(serializeToCarve(loaded.getJSON(), { engine }), kept)
    loaded.destroy()
}

console.log('tiptap-split-soft-break: ok')
