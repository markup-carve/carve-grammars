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
const { TableMap } = await import('@tiptap/pm/tables')
const { CarveKit, carveToProseMirror, proseMirrorToTree, serializeToCarve } = await import('../tiptap/index.js')

const load = (source) => {
    const element = document.createElement('div')
    document.body.append(element)
    return new Editor({ element, extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
}
const save = (editor, source) => serializeToCarve(editor.getJSON(), source === undefined ? { engine } : { engine, source })
/** The caret behind `text`. */
const after = (editor, text) => {
    let at
    editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text.includes(text)) at ??= pos + node.text.indexOf(text) + text.length
    })
    editor.commands.setTextSelection(at)
}
const addRow = (text) => (editor) => {
    after(editor, text)
    editor.commands.addRowAfter()
}
const type = (text, more) => (editor) => {
    after(editor, text)
    editor.commands.insertContent(more)
}

/** Loads a rectangular table, saves it as it was, then edits it. */
function check(source, edit, expected) {
    const editor = load(source)
    editor.state.doc.check()
    const table = editor.state.doc.firstChild
    assert.equal(table.type.name, 'table', source)
    assert.equal(TableMap.get(table).problems, null, source)
    assert.equal(save(editor), source)
    assert.equal(save(editor, source), source)
    edit(editor)
    assert.equal(save(editor), expected, source)
    assert.equal(save(editor, source), expected, source)
    editor.destroy()
}

// A row span that ended above does not count for the width of a short row.
const ended = '| A | B |\n| X | ^ |\n| D |\n'
check(ended, type('D', 'x'), '| A | B |\n| X | ^ |\n| Dx |\n')
check(ended, addRow('D'), '| A | B |\n| X | ^ |\n| D |\n| | |\n')
check('| A | B | C |\n| X | ^ | ^ |\n| D | E |\n| F |\n', type('F', 'x'), '| A | B | C |\n| X | ^ | ^ |\n| D | E |\n| Fx |\n')

// A row that row spans cover completely has no cells of its own.
check('| A | B |\n| ^ | ^ |\n', type('A', 'x'), '| Ax | B |\n| ^ | ^ |\n')
check('| A |\n| ^ |\n| ^ |\n| B |\n', type('B', 'x'), '| A |\n| ^ |\n| ^ |\n| Bx |\n')
check('|= H |= I |\n| A | B |\n| ^ | ^ |\n| C | D |\n', type('D', 'x'), '|= H |= I |\n| A | B |\n| ^ | ^ |\n| C | Dx |\n')
check('| A | B |\n| ^ | ^ |\n', addRow('A'), '| A | B |\n| ^ | ^ |\n| | |\n')
check('| A | B |\n| ^ | ^ |\n', (editor) => { after(editor, 'A'); editor.commands.deleteColumn() }, '| B |\n| ^ |\n')
// With a column left open, the table stays a fixed block.
{
    const editor = load('| A | B |\n| ^ |\n')
    assert.equal(editor.state.doc.firstChild.type.name, 'carveBlock')
    assert.equal(save(editor), '| A | B |\n| ^ |\n')
    editor.destroy()
}

// The rows of one section are walked once.
{
    const doc = carveToProseMirror('| x |\n'.repeat(2000), { engine })
    const { slice } = Array.prototype
    let copied = 0
    Array.prototype.slice = function (...args) {
        const out = slice.apply(this, args)
        copied += out.length
        return out
    }
    try {
        proseMirrorToTree(doc)
    } finally {
        Array.prototype.slice = slice
    }
    assert.ok(copied < 20000, `${copied} copied`)
}

console.log('tiptap table spans: ok')
