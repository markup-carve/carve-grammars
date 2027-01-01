// A live editor builds an entry per column, so JSON gives it at most 1,000 for a `colspan`, or the loaded marks if there
// are more. A save writes the loaded count while the span is not edited, and the engine's writer reports it.
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as engine from '@markup-carve/carve'

const window = new Window()
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}
const { Editor } = await import('@tiptap/core')
const { TableMap } = await import('@tiptap/pm/tables')
const { CarveKit, carveToProseMirror, migrateProseMirrorJson, proseMirrorToTree, proseMirrorToTreeWithOrigins, serializeToCarve, treeToProseMirror } = await import('@markup-carve/carve-grammars/tiptap')

const HUGE = 100_000_000
const cell = (text, colspan = 1, rowspan = 1, type = 'tableCell') => ({
    type, attrs: { colspan, rowspan }, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
})
const row = (...content) => ({ type: 'tableRow', content })
const doc = (...rows) => ({ type: 'doc', content: [{ type: 'table', content: rows }] })
const open = (content, options = {}) => new Editor({ extensions: [CarveKit.configure(options)], content })

const tableOf = (json) => json.content.find(({ type }) => type === 'table')
const shown = (json) => tableOf(json).content.map(({ content = [] }) => content.filter(({ attrs }) => !attrs.carve?.$pad).map(({ attrs }) => attrs.colspan))
const saved = (json) => proseMirrorToTree(json).children.find(({ type }) => type === 'table')
const counts = (json) => saved(json).children.flatMap(({ children }) => children)
    .map(({ children }) => children.filter(({ span }) => span === undefined).map(({ colspan }) => colspan ?? 1))

/** The table is rectangular, so the editor adds and cuts nothing. */
function fits(editor) {
    editor.state.doc.check()
    editor.state.doc.descendants((node) => {
        if (node.type.name === 'table') assert.equal(TableMap.get(node).problems, null)
    })
}

/** Sets the cursor into the cell with `text`. */
function select(editor, text) {
    let at
    editor.state.doc.descendants((node, pos) => { if (node.isText && node.text === text) at = pos })
    editor.commands.setTextSelection(at)
}

// Every command and option that takes JSON.
const stored = doc(row(cell('a', HUGE), cell('b')))
const before = JSON.stringify(stored)
const entries = {
    'the initial content': (options) => open(stored, options),
    setContent: (options) => { const editor = open('', options); editor.commands.setContent(stored); return editor },
    setCarveContent: (options) => { const editor = open('', options); editor.commands.setCarveContent(stored); return editor },
    insertContent: (options) => { const editor = open('', options); editor.commands.insertContent(stored.content); return editor },
    insertContentAt: (options) => { const editor = open('<p>x</p>', options); editor.commands.insertContentAt(0, stored.content[0]); return editor },
    // What a host does for a collaborative document.
    'the converted JSON': (options) => { const editor = open('', options); editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, editor.schema.nodeFromJSON(migrateProseMirrorJson(stored)).content)); return editor },
}
for (const options of [{}, { editingRules: false }]) {
    for (const [name, load] of Object.entries(entries)) {
        const editor = load(options)
        assert.deepEqual(shown(editor.getJSON()), [[1000, 1]], name)
        assert.deepEqual(counts(editor.getJSON()), [[HUGE, 1]], name)
        fits(editor)
        editor.destroy()
    }
}
assert.equal(JSON.stringify(stored), before, 'the argument changed')
assert.deepEqual(migrateProseMirrorJson(row(cell('a', HUGE))).content[0].attrs.colspan, 1000)
assert.deepEqual(migrateProseMirrorJson([cell('a', HUGE, 1, 'tableHeader')])[0].attrs.colspan, 1000)
// Values that JSON can hold and the editor would count to.
for (const colspan of ['400000', 1e999, 400_000.5]) assert.equal(migrateProseMirrorJson(cell('a', colspan)).attrs.colspan, 1000)

// A count up to the limit stays as it is.
for (const colspan of [1, 3, 1000]) {
    const json = doc(row(cell('a', colspan), cell('b')))
    assert.deepEqual(migrateProseMirrorJson(json), json)
}

// The writer reports the count, since the save has it. An older engine has no limit.
const engineLimits = engine.writeWithDiagnostics(proseMirrorToTree(doc(row(cell('a', 1001))))).diagnostics.length > 0
{
    const editor = open(stored)
    select(editor, 'b')
    editor.commands.insertContent('c')
    if (engineLimits) {
        const { source, diagnostics } = engine.writeWithDiagnostics(proseMirrorToTree(editor.getJSON()))
        assert.equal(source, `| a |${' < |'.repeat(999)} cb |\n`)
        assert.deepEqual(diagnostics.map(({ code, path }) => [code, path]), [['field-unspellable', '/children/0/children/0/children/0/children/0/colspan']])
        assert.throws(() => serializeToCarve(editor.getJSON(), { engine }), (error) => error.diagnostics?.[0].code === 'field-unspellable')
    }
    // The count goes through the editor's own HTML and through stored JSON.
    for (const content of [editor.getHTML(), JSON.parse(JSON.stringify(editor.getJSON()))]) {
        const again = open(content)
        assert.deepEqual(shown(again.getJSON()), [[1000, 1]])
        assert.deepEqual(counts(again.getJSON()), [[HUGE, 1]])
        again.destroy()
    }
    editor.destroy()
}

// An edited span saves its new count.
{
    const editor = open(stored)
    select(editor, 'a')
    editor.commands.setCellAttribute('colspan', 7)
    assert.deepEqual(counts(editor.getJSON()), [[7, 1]])
    editor.commands.undo()
    assert.deepEqual(counts(editor.getJSON()), [[HUGE, 1]])
    editor.commands.splitCell()
    assert.equal(counts(editor.getJSON())[0].length, 1001)
    assert.ok(counts(editor.getJSON())[0].every((count) => count === 1))
    editor.commands.undo()
    editor.commands.deleteColumn()
    assert.deepEqual(counts(editor.getJSON()), [[1]])
    editor.destroy()
}
{
    const editor = open(doc(row(cell('a', HUGE)), row(...Array.from({ length: 1000 }, (_, at) => cell(`c${at}`)))))
    select(editor, 'c5')
    editor.commands.addColumnAfter()
    assert.deepEqual(counts(editor.getJSON())[0], [1001])
    // A second load limits the new count.
    const again = open(editor.getJSON())
    assert.equal(shown(again.getJSON())[0][0], 1000)
    assert.equal(counts(again.getJSON())[0][0], 1001)
    again.destroy()
    editor.destroy()
}

// An edit drops the loaded count, also when a later one comes back to the shown number. Undo restores it.
for (const options of [{}, { editingRules: false }]) {
    const editor = open(stored, options)
    select(editor, 'a')
    editor.commands.setCellAttribute('colspan', 999)
    editor.commands.setCellAttribute('colspan', 1000)
    assert.deepEqual(counts(editor.getJSON())[0][0], 1000)
    while (editor.can().undo()) editor.commands.undo()
    assert.deepEqual(shown(editor.getJSON()), [[1000, 1]])
    assert.deepEqual(counts(editor.getJSON()), [[HUGE, 1]])
    editor.commands.redo()
    editor.commands.setCellAttribute('colspan', 999)
    editor.commands.setCellAttribute('colspan', 1000)
    assert.deepEqual(counts(editor.getJSON())[0][0], 1000)
    editor.destroy()
}
// A step for one attribute, in a table behind other blocks. The other loaded counts and fields stay.
{
    const editor = open({ type: 'doc', content: [{ type: 'paragraph' }, ...doc(row({ ...cell('a', HUGE), attrs: { colspan: HUGE, rowspan: 1, carve: { align: 'right' } } }), row(cell('b', HUGE))).content] })
    const set = (colspan) => {
        let at
        editor.state.doc.descendants((node, pos) => { if (node.type.name === 'tableCell' && node.textContent === 'a') at = pos })
        editor.view.dispatch(editor.state.tr.setNodeAttribute(at, 'colspan', colspan))
    }
    set(999)
    set(1000)
    // The editor added a cell to each row for the two edits.
    assert.deepEqual(counts(editor.getJSON()), [[1, 1000], [HUGE, 1]])
    assert.deepEqual(tableOf(editor.getJSON()).content[0].content.at(-1).attrs.carve, { align: 'right' })
    editor.destroy()
}

// The other rows get no cells and lose no columns by the limit.
for (const rows of [
    [row(cell('a', HUGE)), row(cell('b', HUGE - 1), cell('c'))],
    [row(cell('a', HUGE, 2), cell('b')), row(cell('c')), row(cell('d', HUGE + 1))],
    [row(cell('a', 5000), cell('b', 1, 2)), row(cell('c', 500), cell('d', 900), cell('e', 3600))],
    [row(cell('a', 5000), cell('b', 1, 2)), row(cell('c', 1000), cell('d', 4000))],
    [row(cell('a', 5000), cell('b', 1, 3)), row(cell('c', 5000)), row(cell('d', 999), cell('e', 4001))],
    // The limit leaves columns free in front of a row span from above.
    [row(cell('a', 1000), cell('b'), cell('c', 1, 2)), row(cell('d', 1001))],
    [row(cell('a', 1000), cell('b', 2), cell('c', 1, 3), cell('d'), cell('e', 1, 2)), row(cell('f', 1002), cell('g')), row(cell('h', 1001), cell('i'), cell('j', 2))],
]) {
    const json = doc(...rows)
    const editor = open(json)
    fits(editor)
    assert.ok(shown(editor.getJSON()).flat().every((count) => count <= 1000))
    assert.deepEqual(proseMirrorToTree(editor.getJSON()), proseMirrorToTree(json))
    assert.deepEqual(proseMirrorToTreeWithOrigins(editor.getJSON()).ignored, proseMirrorToTreeWithOrigins(json).ignored)
    editor.destroy()
}

// A tree may leave the columns in front of a row span free without any limit.
{
    const tree = proseMirrorToTree(doc(row(cell('a'), cell('b'), cell('c', 1, 2)), row(cell('d'), cell('e'))))
    for (const node of tree.children[0].children) for (const { children } of node.children) children.splice(0, children.length, ...children.filter(({ span }) => span === undefined))
    tree.children[0].children[0].children[1].children.pop()
    const editor = open(treeToProseMirror(tree))
    fits(editor)
    assert.equal(tableOf(editor.getJSON()).content[1].content.length, 2)
    assert.deepEqual(shown(editor.getJSON()), [[1, 1, 1], [1]])
    editor.destroy()
}

// JSON of 0.2.11 and earlier has a padding cell with the rest of the columns.
{
    const pad = (carve = {}, colspan = 1) => ({ type: 'tableCell', attrs: { colspan, rowspan: 1, carve: { $pad: true, ...carve } }, content: [{ type: 'paragraph' }] })
    for (const [colspan, rest] of [[1500, 501], [HUGE, HUGE - 999]]) {
        const json = doc(row(cell('a', colspan), cell('b')), row(cell('c'), ...Array.from({ length: 999 }, () => pad()), pad({ $padColumns: rest }, rest)))
        const editor = open(json)
        fits(editor)
        assert.deepEqual(shown(editor.getJSON()), [[1000, 1], [1]])
        assert.equal(editor.state.doc.firstChild.child(1).childCount, 1001)
        assert.deepEqual(proseMirrorToTree(editor.getJSON()), proseMirrorToTree(json))
        editor.destroy()
    }
}

// Loaded marks have no limit. A tree may have more columns than marks.
{
    const source = `| a |${' < |'.repeat(1499)} b |\n| c |\n`
    const editor = open(carveToProseMirror(source, { engine }))
    assert.deepEqual(shown(editor.getJSON()), [[1500, 1], [1]])
    assert.equal(serializeToCarve(editor.getJSON(), { engine }), source)
    editor.destroy()
    const tree = proseMirrorToTree(carveToProseMirror(source, { engine }))
    tree.children[0].children[0].children[0].children[0].colspan = HUGE
    const more = open(treeToProseMirror(tree))
    assert.deepEqual(shown(more.getJSON()), [[1500, 1], [1]])
    assert.deepEqual(counts(more.getJSON()), [[HUGE, 1], [1]])
    more.destroy()
}

// A row span has no such cost: the editor reads it to the last row, and an edit cuts it there.
{
    const editor = open('')
    editor.commands.setContent(doc(row(cell('a', 1, HUGE), cell('b')), row(cell('c'))))
    assert.equal(tableOf(editor.getJSON()).content[0].content[0].attrs.rowspan, 2)
    fits(editor)
    editor.destroy()
}

console.log(`tiptap live colspan: ok${engineLimits ? '' : ' (no report, the engine has no limit yet)'}`)
