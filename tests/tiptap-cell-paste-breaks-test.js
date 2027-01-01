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

if (failed.length) throw new Error(`${failed.length} cases failed`)
console.log('✓ pasted line breaks in table cells stay within what the writer writes')
