// A pasted line break stays one in a table cell where the writer has room for its continuation row (C2-L-035). Where it
// has none, the break becomes a space, so that every edit leaves a document that can be saved.
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'

const window = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'ClipboardEvent', 'DataTransfer', 'KeyboardEvent']) {
    if (globalThis[name] === undefined) Object.defineProperty(globalThis, name, { value: window[name], configurable: true })
}
const { Editor } = await import('@tiptap/core')
const { CellSelection } = await import('@tiptap/pm/tables')
const engine = await import('@markup-carve/carve')
const { CarveKit, carveToProseMirror, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')

const only = process.env.CARVE_CASE
const failed = []
function check(name, source, edit) {
    if (only && !name.includes(only)) return
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    const send = (type, html) => {
        const clipboardData = new DataTransfer()
        if (html) clipboardData.setData('text/html', html)
        editor.view.dom.dispatchEvent(new ClipboardEvent(type, { clipboardData, bubbles: true, cancelable: true }))
        return clipboardData.getData('text/html')
    }
    const cells = () => {
        const found = []
        editor.state.doc.descendants((node, pos) => { if (['tableCell', 'tableHeader'].includes(node.type.name)) found.push([node, pos]) })
        return found
    }
    const tools = {
        editor,
        paste: (html) => send('paste', html),
        copy: () => send('copy'),
        /** Selects the text of a cell from `from` to `to`, counted from its end when negative. */
        at(cell, from, to = from) {
            const [node, pos] = cells()[cell]
            const place = (offset) => pos + 2 + (offset < 0 ? node.firstChild.content.size + 1 + offset : offset)
            editor.commands.setTextSelection({ from: place(from), to: place(to) })
        },
        select(anchor, head) {
            editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells()[anchor][1], cells()[head][1])))
        },
        key: (key, shiftKey = false) => editor.view.someProp('handleKeyDown', (handler) => handler(editor.view, new KeyboardEvent('keydown', { key, shiftKey }))),
        /** The text of each cell, with `\n` for a break. */
        lines: () => cells().map(([node]) => node.textBetween(0, node.content.size, ' ', (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : ''))),
        count: (cell) => tools.lines()[cell].split('\n').length - 1,
        save() {
            const saved = serializeToCarve(editor.getJSON(), { engine, source })
            assert.equal(serializeToCarve(carveToProseMirror(saved, { engine }), { engine, source: saved }), saved)
            serializeToCarve(editor.getJSON(), { engine })
            return saved
        },
    }
    try {
        edit(tools)
    } catch (error) {
        failed.push(name)
        console.error(`✗ ${name}: ${error.message.slice(0, 300)}`)
    } finally {
        editor.destroy()
    }
}
const html = (breaks, word = 'p') => `${word}${`<br>${word}`.repeat(breaks)}`
const table = (width, first) => `<table><tr><td>${first}</td>${'<td>x</td>'.repeat(width - 1)}</tr></table>`
/** A table whose first cell has `breaks` line breaks. */
const source = (width, breaks = 0) => `| a${breaks ? '\\' : ''} |${' d |'.repeat(width - 1)}\n${Array.from({ length: breaks }, (_, at) => `+ a${at + 1 < breaks ? '\\' : ''} |${' |'.repeat(width - 1)}\n`).join('')}`

// prosemirror-tables makes the table as wide as the column of the cursor and the pasted table need.
check('a wide table in the second column', source(2), ({ at, paste, save, lines }) => {
    at(1, -1)
    paste(table(101, html(100)))
    save()
    assert.equal(lines()[1], Array(101).fill('p').join(' '))
})
check('a wide table in the second column, with room', source(2), ({ at, paste, save, count }) => {
    at(1, -1)
    paste(table(100, html(100)))
    save()
    assert.equal(count(1), 100)
})
check('a wide table in the first column', source(101), ({ at, paste, save, count }) => {
    at(0, 0)
    paste(table(101, html(100)))
    save()
    assert.equal(count(0), 100)
})
check('a pasted table that widens a row with breaks', source(60, 100), ({ at, paste, save, lines }) => {
    at(59, -1)
    paste(table(60, 'x'))
    save()
    assert.equal(lines()[0], Array(101).fill('a').join(' '))
})
// A row span counts in each row, a cell of two columns twice.
for (const [width, kept] of [[99, 100], [100, 0]]) check(`a table with a cell over two rows and two columns, ${width} wide`, 'End\n', ({ editor, paste, save, lines }) => {
    editor.commands.setTextSelection(4)
    paste(`<table><tr><td rowspan="2" colspan="2">s</td>${'<td>x</td>'.repeat(width)}</tr><tr><td>${html(100)}</td>${'<td>x</td>'.repeat(width - 1)}</tr></table>`)
    save()
    assert.equal(lines()[width + 1].split('\n').length - 1, kept)
})

// Text out of a cell comes with the table around it, and still joins the cell at the cursor.
check('cell text at the end of the same cell', source(101, 51), ({ at, copy, paste, save, count, lines }) => {
    at(0, 0, -1)
    const copied = copy()
    at(0, -1)
    paste(copied)
    save()
    assert.equal(count(0), 51)
    assert.equal(lines()[0].match(/a/g).length, 104)
})
check('cell text at the end of the same cell, with room', source(101, 50), ({ at, copy, paste, save, count }) => {
    at(0, 0, -1)
    const copied = copy()
    at(0, -1)
    paste(copied)
    save()
    assert.equal(count(0), 100)
})
check('cell text that ends with a break', '| a\\ | c |\n+ b | |\n', ({ at, copy, paste, save }) => {
    at(0, 0, 2)
    const copied = copy()
    at(1, 0)
    paste(copied)
    assert.equal(save(), '| a\\ | a\\ |\n+ b | c |\n')
})
check('cell text that starts with a break', '| a\\ | c |\n+ b | |\n', ({ at, copy, paste, save }) => {
    at(0, 1, 3)
    const copied = copy()
    at(1, 0, -1)
    paste(copied)
    assert.equal(save(), '| a\\ | \\ |\n+ b | b |\n')
})

// A break before the first word is a blank line at the start of the cell.
for (const [name, place] of [['over the text of a cell', ({ at }) => at(0, 0, -1)], ['into a selected cell', ({ select }) => select(0, 0)]]) {
    check(`a leading break ${name}`, '| a | b |\n', (tools) => {
        place(tools)
        tools.paste('<p><br>Hello</p>')
        assert.equal(tools.save(), '| \\ | b |\n+ Hello | |\n')
    })
    check(`breaks without content ${name}`, '| a | b |\n', (tools) => {
        place(tools)
        tools.paste('<p><br>Hello<br><br><br></p>')
        assert.equal(tools.save(), '| \\ | b |\n+ Hello | |\n')
    })
}

// The paste replaces the selected breaks.
check('100 breaks over 100 breaks', source(101, 100), ({ at, paste, save, count, lines }) => {
    at(0, 0, -1)
    paste(`<p>${html(100)}</p>`)
    save()
    assert.equal(count(0), 100)
    assert.ok(!lines()[0].includes('a'))
})
check('50 breaks over 30 of 80', source(101, 80), ({ at, paste, save, count }) => {
    at(0, 0, 60)
    paste(`<p>${html(50)}</p>`)
    save()
    assert.equal(count(0), 100)
})

// A break without room is a space, also beside the text around it.
check('a leading break without room', source(101, 100), ({ at, paste, save, count, lines }) => {
    at(0, -1)
    paste('<p><br>hello</p>')
    save()
    assert.equal(count(0), 100)
    assert.ok(lines()[0].endsWith('\na hello'), JSON.stringify(lines()[0].slice(-12)))
})
check('breaks around a word without room', source(101, 100), ({ at, paste, save, lines }) => {
    at(0, 1)
    paste('<p><br>hello<br><br></p>')
    save()
    assert.ok(lines()[0].startsWith('a hello\na'), JSON.stringify(lines()[0].slice(0, 12)))
})
check('a leading break in a caption', '![a](a.png)\n^ One\n', ({ editor, paste, save }) => {
    editor.state.doc.descendants((node, pos) => { if (node.text === 'One') editor.commands.setTextSelection(pos + 3) })
    paste('<p><br>two</p>')
    assert.equal(save(), '![a](a.png)\n^ One two\n')
})

// Each pasted table has its own width.
check('a narrow table behind a wide one', 'End\n', ({ editor, paste, save, lines }) => {
    editor.commands.setTextSelection(4)
    paste(`${table(101, 'w')}<table><tr><td>${html(101)}</td></tr></table>`)
    save()
    assert.equal(lines().at(-1).split('\n').length - 1, 101)
})

// Other edits that leave a row without room.
check('a new column', source(101, 100), ({ editor, at, save, lines }) => {
    at(0, 1)
    editor.commands.addColumnAfter()
    save()
    assert.equal(lines()[0], Array(101).fill('a').join(' '))
    // The cursor stays behind its word, and one undo brings the breaks back.
    assert.equal(editor.state.selection.$from.parentOffset, 1)
    editor.commands.undo()
    assert.equal(save(), source(101, 100))
})
check('Shift+Enter without room', source(101, 100), ({ at, key, save }) => {
    at(0, -1)
    assert.equal(key('Enter', true), true)
    assert.equal(save(), source(101, 100))
})
check('text in a loaded row above the limit', source(101, 101), ({ editor, at, save, lines }) => {
    at(1, -1)
    editor.commands.insertContent('!')
    save()
    assert.equal(lines()[1], 'd!')
    assert.equal(lines()[0].match(/a/g).length, 102)
})
check('text beside a loaded table above the limit', `${source(101, 101)}\nEnd\n`, ({ editor, count }) => {
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, '!')
    assert.ok(serializeToCarve(editor.getJSON(), { engine, source: `${source(101, 101)}\nEnd\n` }).endsWith('End!\n'))
    assert.equal(count(0), 101)
})
check('one edit before and behind a loaded table above the limit', `One\n\n${source(101, 101)}\nEnd\n`, ({ editor, count }) => {
    editor.view.dispatch(editor.state.tr.insertText('!', editor.state.doc.content.size - 1).insertText('!', 1))
    assert.equal(count(0), 101)
})
check('Shift+Enter in front of breaks, with an open break in the next cell', source(74, 136), ({ at, key, save, count }) => {
    at(1, -1)
    assert.equal(key('Enter', true), true)
    at(0, 0)
    assert.equal(key('Enter', true), true)
    assert.equal(count(0), 136)
    save()
})
check('a new column with the cursor behind a break', source(101, 100), ({ editor, at }) => {
    at(0, 2)
    editor.commands.addColumnAfter()
    assert.equal(editor.state.selection.$from.parentOffset, 2)
})
check('a break in front of marked space', '| a | b |\n', ({ at, paste, save }) => {
    at(0, -1)
    paste('<p>p<br><code> </code>x</p>')
    assert.match(save(), /^\+ .*` +`.*x/m)
})
check('a loaded table above the limit moved behind a paragraph', `${source(101, 101)}\nEnd\n`, ({ editor, save, lines }) => {
    const table = editor.state.doc.firstChild
    editor.commands.cut({ from: 0, to: table.nodeSize }, editor.state.doc.content.size)
    assert.match(save(), /^End\n/)
    assert.equal(lines()[0].match(/a/g).length, 102)
})
check('a loaded table above the limit that stands twice', source(101, 101), ({ editor, count }) => {
    editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, editor.state.doc.firstChild))
    assert.ok(serializeToCarve(editor.getJSON(), { engine, source: source(101, 101) }).startsWith(source(101, 101)))
    assert.equal(count(0), 101)
})
check('a loaded table above the limit moved behind an edited paragraph', `${source(101, 101)}\nEnd\n`, ({ editor, count }) => {
    const size = editor.state.doc.firstChild.nodeSize
    editor.view.dispatch(editor.state.tr.insertText('!', editor.state.doc.content.size - 1))
    editor.commands.cut({ from: 0, to: size }, editor.state.doc.content.size)
    assert.equal(count(0), 101)
    assert.ok(serializeToCarve(editor.getJSON(), { engine, source: `${source(101, 101)}\nEnd\n` }).startsWith('End!\n'))
})
check('an edited copy in front of a loaded table above the limit', `${source(101, 101)}\nEnd\n`, ({ editor, count }) => {
    const copy = editor.state.doc.firstChild
    editor.view.dispatch(editor.state.tr.insert(0, copy).insertText('!', 4))
    editor.view.dispatch(editor.state.tr.insertText('!', editor.state.doc.content.size - 1))
    assert.equal(count(0), 0)
    assert.equal(count(101), 101)
    const saved = serializeToCarve(editor.getJSON(), { engine, source: `${source(101, 101)}\nEnd\n` })
    assert.ok(saved.endsWith(`${source(101, 101)}\nEnd!\n`))
})
check('two breaks in one edit, of which the last one makes the first fit', source(74, 136), ({ editor, at, save, count }) => {
    at(1, -1)
    const second = editor.state.selection.from
    at(0, 0)
    const first = editor.state.selection.from
    const { hardBreak } = editor.schema.nodes
    editor.view.dispatch(editor.state.tr.insert(second, hardBreak.create()).insert(first, hardBreak.create()))
    assert.equal(count(0), 136)
    save()
})
check('a loaded table above the limit moved behind a paragraph with a space a save drops', `${source(101, 101)}\nEnd\n`, ({ editor }) => {
    const size = editor.state.doc.firstChild.nodeSize
    editor.view.dispatch(editor.state.tr.insertText(' ', size + 1))
    editor.commands.cut({ from: 0, to: size }, editor.state.doc.content.size)
    assert.match(serializeToCarve(editor.getJSON(), { engine, source: `${source(101, 101)}\nEnd\n` }), /^End\n/)
})
check('a loaded table above the limit and its copy, loaded again', `${source(101, 101)}\nEnd\n`, ({ editor, count }) => {
    const table = editor.state.doc.firstChild
    editor.view.dispatch(editor.state.tr.insert(table.nodeSize, table))
    editor.commands.setCarveContent(editor.getJSON())
    editor.view.dispatch(editor.state.tr.insertText('!', editor.state.doc.content.size - 1))
    assert.equal(count(0), 101)
})
check('an edit that changes nothing in a loaded row above the limit', source(101, 101), ({ editor, at, count }) => {
    at(1, 0, 1)
    editor.view.dispatch(editor.state.tr.insertText('d'))
    assert.equal(count(0), 101)
})
check('two breaks in one edit without room for the second', source(101, 100), ({ editor, at, save, count }) => {
    at(1, -1)
    const second = editor.state.selection.from
    at(0, -1)
    const first = editor.state.selection.from
    const { hardBreak } = editor.schema.nodes
    editor.view.dispatch(editor.state.tr.insert(second, hardBreak.create()).insert(first, hardBreak.create()))
    assert.equal(count(0), 100)
    assert.equal(save(), source(101, 100))
})
// The row gets shorter text and more breaks, which is no lone line break.
check('a table over longer text', `| ${'long '.repeat(200)}|${' d |'.repeat(100)}\n`, ({ at, paste, save, lines }) => {
    at(0, 0)
    paste(table(101, html(101)))
    save()
    assert.equal(lines()[0], Array(102).fill('p').join(' '))
})
if (failed.length) throw new Error(`${failed.length} cases failed`)
console.log('✓ pasted line breaks in table cells stay within what the writer writes')
