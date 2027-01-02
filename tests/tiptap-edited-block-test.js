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


// An edited paragraph with an abbreviation is written apart from the unchanged definition block.
const source = 'Eine Abkürzung HTML.\n\nAnderer Absatz.\n\n*[HTML]: Hypertext Markup Language\n'
const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
editor.chain().setTextSelection(1).insertContent('Neu: ').run()
assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), 'Neu: Eine Abkürzung HTML.\n\nAnderer Absatz.\n\n*[HTML]: Hypertext Markup Language\n')

// Definition first, two abbreviations in the edited run.
const first = '*[API]: Programmierschnittstelle\n\nDie API und die API.\n'
const second = new Editor({ extensions: [CarveKit], content: carveToProseMirror(first, { engine }) })
second.chain().setTextSelection(second.state.doc.content.size - 1).insertContent(' Ende').run()
assert.equal(serializeToCarve(second.getJSON(), { engine, source: first }), '*[API]: Programmierschnittstelle\n\nDie API und die API. Ende\n')

// An edited paragraph with a full or collapsed reference link is written apart from its definition block.
for (const [linked, edited] of [
    ['Ein [Text][ref] hier.\n\n[ref]: https://example.com\n', 'Neu: Ein [Text][ref] hier.\n\n[ref]: https://example.com\n'],
    ['Ein [Text][] hier.\n\n[Text]: https://example.com\n', 'Neu: Ein [Text][] hier.\n\n[Text]: https://example.com\n'],
]) {
    const referenced = new Editor({ extensions: [CarveKit], content: carveToProseMirror(linked, { engine }) })
    referenced.chain().setTextSelection(1).insertContent('Neu: ').run()
    assert.equal(serializeToCarve(referenced.getJSON(), { engine, source: linked }), edited)
    referenced.destroy()
}

// An edited `#` heading keeps its marker; an `=` heading keeps its own.
for (const [heading, edited] of [['# Titel\n\nText.\n', '# Titel!\n\nText.\n'], ['=== Titel\n\nText.\n', '=== Titel!\n\nText.\n'], ['## Titel\n## Zwei\n', '## Titel!\n## Zwei\n']]) {
    const titled = new Editor({ extensions: [CarveKit], content: carveToProseMirror(heading, { engine }) })
    titled.chain().setTextSelection(titled.state.doc.firstChild.nodeSize - 1).insertContent('!').run()
    assert.equal(serializeToCarve(titled.getJSON(), { engine, source: heading }), edited)
    titled.destroy()
}

// A heading turned into a paragraph is set off by a blank line, so the untouched heading after it stays `#`.
{
    const pair = '# Eins\n# Zwei\n'
    const turned = new Editor({ extensions: [CarveKit], content: carveToProseMirror(pair, { engine }) })
    turned.chain().setTextSelection(2).setParagraph().run()
    assert.equal(serializeToCarve(turned.getJSON(), { engine, source: pair }), 'Eins\n\n# Zwei\n')
    turned.destroy()
}

editor.destroy()
second.destroy()
// A block turned into another type leaves the fields of its old type behind.
for (const [src, command, saved] of [
    ['# Eins\n', (chain) => chain.setParagraph(), 'Eins\n'],
    ['![a](b.png)\n', (chain) => chain.setHeading({ level: 2 }), '== ![a](b.png)\n'],
    ['# Eins\n', (chain) => chain.setCodeBlock(), '```\nEins\n```\n'],
]) {
    const changed = new Editor({ extensions: [CarveKit], content: carveToProseMirror(src, { engine }) })
    command(changed.chain().setTextSelection(2)).run()
    assert.equal(serializeToCarve(changed.getJSON(), { engine, source: src }), saved)
    changed.destroy()
}

// The blocks around an edit keep their source whatever the host's parse options say.
for (const parse of [{ positions: false }, {}]) {
    const source = 'Draft\n\n## Report\n\n- [X]   done\n\n`````\ncode\n`````\n'
    const edited = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine, parse }) })
    edited.commands.insertContentAt(6, '!')
    assert.equal(serializeToCarve(edited.getJSON(), { engine, source, parse }), source.replace('Draft', 'Draft!'))
    edited.destroy()
}

console.log('tiptap-edited-block: ok')
