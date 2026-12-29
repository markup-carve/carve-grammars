// Shift+Enter in a table cell adds a line break, which a save writes as a continuation row (markup-carve/carve#8724).
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'

const window = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'KeyboardEvent']) {
    if (globalThis[name] === undefined) Object.defineProperty(globalThis, name, { value: window[name], configurable: true })
}
const { Editor } = await import('@tiptap/core')
const { CellSelection } = await import('@tiptap/pm/tables')
const engine = await import('@markup-carve/carve')
const { CarveKit, carveToProseMirror, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')

/** Runs `edit` in an editor with `source`, and checks what is saved with and without the source. */
function check(name, source, edit, expected = source) {
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    const { view } = editor
    const key = (name, shiftKey = false, ctrlKey = false) => view.someProp('handleKeyDown', (handler) => handler(view, new KeyboardEvent('keydown', { key: name, shiftKey, ctrlKey })))
    const tools = {
        editor,
        key,
        lineBreak: () => key('Enter', true),
        type: (text) => view.dispatch(view.state.tr.insertText(text)),
        // The cursor `offset` characters into the first text that holds `text`, or the selection of `size` characters there.
        at(text, offset = text.length, size = 0) {
            let from = null
            editor.state.doc.descendants((node, pos) => { if (from === null && node.isText && node.text.includes(text)) from = pos + node.text.indexOf(text) + offset })
            assert.notEqual(from, null, `${name}: no text ${text}`)
            editor.commands.setTextSelection({ from, to: from + size })
        },
        cells() {
            const found = []
            editor.state.doc.descendants((node, pos) => { if (['tableCell', 'tableHeader'].includes(node.type.name)) found.push(pos) })
            return found
        },
    }
    try {
        edit(tools)
        editor.state.doc.check()
        const json = editor.getJSON()
        const saved = serializeToCarve(json, { engine, source })
        assert.equal(saved, expected, name)
        assert.ok(engine.treesEqual(engine.parse(serializeToCarve(json, { engine })), engine.parse(expected)), `${name}, saved without the source`)
        // The saved source is stable: loaded, edited beside the table and saved again it has the same rows.
        const again = carveToProseMirror(saved, { engine })
        assert.equal(serializeToCarve(again, { engine, source: saved }), saved, `${name}, loaded again`)
        assert.ok(engine.treesEqual(engine.parse(serializeToCarve(again, { engine })), engine.parse(saved)), `${name}, loaded again and saved without the source`)
    } finally {
        editor.destroy()
    }
}

const TABLE = '|= A |= B |\n| one | x |\n'
check('in the middle of a word', TABLE, ({ at, lineBreak }) => { at('one', 1); lineBreak() }, '|= A |= B |\n| o\\ | x |\n+ ne | |\n')
check('at the end, then text', TABLE, ({ at, lineBreak, type }) => { at('one'); lineBreak(); type('two') }, '|= A |= B |\n| one\\ | x |\n+ two | |\n')
check('at the end, without text', TABLE, ({ at, lineBreak }) => { at('one'); lineBreak() }, '|= A |= B |\n| one\\  | x |\n')
check('at the end, then a space', TABLE, ({ at, lineBreak, type }) => { at('one'); lineBreak(); type(' ') }, '|= A |= B |\n| one\\  | x |\n')
check('at the start', TABLE, ({ at, lineBreak }) => { at('one', 0); lineBreak() }, '|= A |= B |\n| \\ | x |\n+ one | |\n')
check('twice', TABLE, ({ at, lineBreak }) => { at('one', 1); lineBreak(); lineBreak() }, '|= A |= B |\n| o\\ | x |\n+ \\ | |\n+ ne | |\n')
check('in two cells of a row', TABLE, ({ at, lineBreak, type }) => {
    at('one'); lineBreak(); type('two'); lineBreak(); type('three')
    at('x'); lineBreak(); type('y')
}, '|= A |= B |\n| one\\ | x\\ |\n+ two\\ | y |\n+ three | |\n')
check('in a header cell', TABLE, ({ at, lineBreak, type }) => { at('A'); lineBreak(); type('a') }, '|= A\\ |= B |\n+ a | |\n| one | x |\n')
check('over selected text', TABLE, ({ at, lineBreak }) => { at('one', 1, 1); lineBreak() }, '|= A |= B |\n| o\\ | x |\n+ e | |\n')
check('before a space', '| a b |\n', ({ at, lineBreak }) => { at('a b', 1); lineBreak() }, '| a\\ |\n+ b |\n')
check('in a cell that has a break', '| a\\ |\n+ bcd |\n', ({ at, lineBreak }) => { at('bcd', 1); lineBreak() }, '| a\\ |\n+ b\\ |\n+ cd |\n')
check('beside spaces at the edges of a loaded cell', '| a\\ |\n+ bcd |\n', ({ at, type }) => {
    at('a', 0); type(' ')
    at('bcd'); type(' ')
    at('bcd', 0); type(' ')
    at('bcd', 1); type('x')
}, '| a\\ |\n+ bxcd |\n')
check('in a table with a caption', '| ab |\n^ Cap\n', ({ at, lineBreak }) => { at('ab', 1); lineBreak() }, '| a\\ |\n+ b |\n^ Cap\n')
check('in a quote in a list', '- > | ab |\n', ({ at, lineBreak }) => { at('ab', 1); lineBreak() }, '- > | a\\ |\n  > + b |\n')
check('in a cell of two columns', '|= A |= B |\n| ab | < |\n', ({ at, lineBreak }) => { at('ab', 1); lineBreak() }, '|= A |= B |\n| a\\ | < |\n+ b | |\n')
check('in a CSV table, which becomes a pipe table', '{table}\n```csv\nab,c\n```\n', ({ at, lineBreak }) => { at('ab', 1); lineBreak() }, '|= a\\ |= c |\n+ b | |\n')

// A mark closes before the break and opens again behind it.
check('in bold text', '| *ab* |\n', ({ at, lineBreak, type }) => { at('ab', 1); lineBreak(); type('x') }, '| *a*\\ |\n+ *xb* |\n')
check('in a link', '| [ab](u) |\n', ({ at, lineBreak }) => { at('ab', 1); lineBreak() }, '| [a](u)\\ |\n+ [b](u) |\n')
check('and then bold over it', '| ab |\n', ({ editor, at, lineBreak }) => {
    at('ab', 1)
    lineBreak()
    const cell = editor.state.doc.firstChild.firstChild.firstChild
    editor.commands.setTextSelection({ from: 4, to: 4 + cell.firstChild.content.size })
    editor.commands.toggleBold()
    assert.ok(editor.isActive('bold'), 'the button shows the bold text')
}, '| *a*\\ |\n+ *b* |\n')
// Two halves of a note would be two notes, and of a span with an id two of that id.
for (const source of ['| x^[ab] |\n', '| [ab]{#i} |\n']) check('in a note or a span with an id', source, ({ at, lineBreak }) => { at('ab', 1); lineBreak() })

check('undone', TABLE, ({ editor, at, lineBreak }) => { at('one', 1); lineBreak(); editor.commands.undo() })
check('removed with Backspace', TABLE, ({ editor, at, lineBreak }) => { at('one', 1); lineBreak(); editor.commands.deleteRange({ from: editor.state.selection.from - 1, to: editor.state.selection.from }) })

// What stays as it was: Enter goes to the cell below, or into a new row, and adds no break.
check('Enter', '| a | b |\n| c | d |\n', ({ at, key, type }) => { at('a'); key('Enter'); type('X') }, '| a | b |\n| Xc | d |\n')
check('Enter in the last row', '| a | b |\n', ({ at, key, type }) => { at('b'); key('Enter'); type('X') }, '| a | b |\n| | X |\n')
check('Enter over a selection', '| ab | c |\n', ({ at, key }) => { at('ab', 0, 2); assert.equal(key('Enter'), true) })
check('Enter behind a break', '| ab |\n| c |\n', ({ at, key, lineBreak, type }) => { at('ab', 1); lineBreak(); key('Enter'); type('X') }, '| a\\ |\n+ b |\n| Xc |\n')
check('Mod+Enter', TABLE, ({ at, key }) => { at('one', 1); assert.equal(key('Enter', false, true), true) })
check('Shift+Enter over selected cells', TABLE, ({ editor, cells, lineBreak }) => {
    const [first, second] = cells()
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, first, second)))
    assert.equal(lineBreak(), true)
})
for (const source of [':: AB\n: Body\n', '::: note "AB"\nBody\n:::\n', '![a](a.png)\n^ AB\n']) {
    check('Shift+Enter in a term, title or caption', source, ({ at, lineBreak }) => { at('AB', 1); assert.equal(lineBreak(), true) })
}

console.log('✓ Shift+Enter adds a line break in a table cell')
