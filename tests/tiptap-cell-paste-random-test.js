// Random pastes and edits over line breaks in table cells. Every result has to save and load again as the same table,
// with every word that the edit did not replace. CARVE_PASTE_SEEDS=first,count picks the cases.
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'

const window = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'ClipboardEvent', 'DataTransfer', 'KeyboardEvent']) {
    if (globalThis[name] === undefined) Object.defineProperty(globalThis, name, { value: window[name], configurable: true })
}
const { Editor } = await import('@tiptap/core')
const { CellSelection, TableMap } = await import('@tiptap/pm/tables')
const engine = await import('@markup-carve/carve')
const { CarveKit, carveToProseMirror, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')

let seed
function random(size) {
    seed = (seed + 0x6D2B79F5) | 0
    let v = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    v ^= v + Math.imul(v ^ (v >>> 7), 61 | v)
    return ((v ^ (v >>> 14)) >>> 0) % size
}
const pick = (list) => list[random(list.length)]
const chance = (percent) => random(100) < percent
/** Mostly around the limit of a row, and often small. */
const breakCount = () => (chance(40) ? random(4) : chance(50) ? 90 + random(31) : random(121))
const columns = () => (chance(35) ? 1 + random(5) : chance(60) ? 85 + random(26) : 1 + random(110))

let words
const word = (kind) => `${kind}${words++}`
const MARKS = [['', ''], ['', ''], ['<b>', '</b>'], ['<i>', '</i>'], ['<a href="https://example.com/">', '</a>'], ['<code>', '</code>']]

/** The HTML of one cell or paragraph: words with `<br>` between them, some marks around several lines. */
function lineHtml(count, kind = 'p') {
    let html = chance(25) ? '<br>' : ''
    for (let left = count; ;) {
        const [open, close] = pick(MARKS)
        const size = Math.min(left, random(1 + Math.min(left, 30)))
        html += open + word(kind)
        for (let at = 0; at < size; at++) html += `${pick(['<br>', '<br>', '<br> ', '<br><br>'])}${word(kind)}`
        html += close
        left -= size
        if (left <= 0) break
        html += '<br>'
        left--
    }
    return html + (chance(25) ? '<br>' : '')
}

function tableHtml(width, height = 1 + random(3)) {
    let html = '<table>'
    for (let row = 0; row < height; row++) {
        html += '<tr>'
        for (let column = 0; column < width; column++) {
            const span = height === 1 && width - column > 2 && chance(3) ? 2 : 1
            html += `<td${span > 1 ? ' colspan="2"' : ''}>${chance(column === 0 ? 70 : 2) ? lineHtml(breakCount()) : word('p')}</td>`
            column += span - 1
        }
        html += '</tr>'
    }
    return `${html}</table>`
}

/** Carve source of a table whose rows the writer can hold. */
function tableSource(width) {
    const rows = []
    const height = 1 + random(3)
    const room = Math.floor(10_000 / Math.max(1, width - 1))
    let spanned = null
    for (let row = 0; row < height; row++) {
        const cells = Array.from({ length: width }, () => [word('d')])
        for (const at of new Set([0, random(width), width - 1])) if (chance(50)) cells[at] = Array.from({ length: 1 + Math.min(room, breakCount()) }, () => word('d'))
        // A span mark takes the place of a cell. One cell can span columns and rows at once.
        if (spanned !== null) for (let at = spanned.from; at < spanned.to; at++) cells[at] = ['^']
        const from = spanned
        spanned = null
        if (!from && width > 2 && chance(25)) {
            const at = random(width - 1)
            if (chance(60)) cells[at + 1] = ['<']
            if (row + 1 < height && chance(60)) spanned = { from: at, to: at + (cells[at + 1][0] === '<' ? 2 : 1) }
        }
        const lines = Math.max(...cells.map(({ length }) => length))
        const head = row === 0 && chance(30)
        for (let line = 0; line < lines; line++) {
            rows.push((line ? '+' : '|') + cells.map((cell) => `${line === 0 && head && !['<', '^'].includes(cell[0]) ? '=' : ''} ${cell[line] ?? ''}${line + 1 < cell.length ? '\\' : ''} |`).join(''))
        }
    }
    return `${rows.join('\n')}\n`
}

const isCell = (node) => ['tableCell', 'tableHeader'].includes(node.type.name)
/** The text of a node, with a space for each break and block. */
function textOf(node) {
    let text = ''
    node.descendants((child) => {
        if (child.isText) text += child.text
        else if (!child.isInline || child.isLeaf) text += ' '
        return true
    })
    return text
}
const wordsOf = (text) => text.split(/\s+/).filter(Boolean)
/** The text of pasted HTML. Only a break separates it from the text beside it, and HTML shows none for the last `<br>` of a block. */
const htmlText = (html) => html.replace(/<br> ?(?=<\/(?:p|td)>)/g, '').replace(/<\/?(?:b|i|a|code)\b[^>]*>/g, '').replace(/<br>/g, '\n').replace(/<[^>]*>/g, ' ').replace(/^ +| +$/g, '')

/** The cells of each table, as lines. Breaks that no content follows show nothing, and spaces at the edges of a line neither. */
function tablesOf(doc) {
    const tables = []
    doc.descendants((node) => {
        if (node.type.name !== 'table') return true
        tables.push(node.content.content.map((row) => row.content.content.map((cell) => {
            let text = ''
            cell.descendants((child) => { text += child.isText ? child.text : child.type.name === 'hardBreak' ? '\n' : '' })
            return [cell.attrs.colspan, cell.attrs.rowspan, text.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/^[ \t]+|[ \t\n]+$/g, '')]
        })))
        return false
    })
    return tables
}

function open(source) {
    return new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
}

/** The source of the document, which has to load as the same tables and save as the same source. */
function saved(editor, source) {
    editor.state.doc.check()
    const out = serializeToCarve(editor.getJSON(), { engine, source })
    assert.ok(engine.treesEqual(engine.parse(serializeToCarve(editor.getJSON(), { engine })), engine.parse(out)), 'the same without the source')
    const again = carveToProseMirror(out, { engine })
    const loaded = editor.schema.nodeFromJSON(again)
    assert.deepEqual(tablesOf(loaded), tablesOf(editor.state.doc), 'the same table')
    assert.equal(serializeToCarve(again, { engine, source: out }), out, 'the same source')
    assert.deepEqual(wordsOf(textOf(loaded)), wordsOf(textOf(editor.state.doc)), 'the same words')
    return out
}

function clipboard(editor, type, data) {
    const clipboardData = new DataTransfer()
    for (const [format, value] of Object.entries(data)) clipboardData.setData(format, value)
    editor.view.dom.dispatchEvent(new ClipboardEvent(type, { clipboardData, bubbles: true, cancelable: true }))
    return clipboardData.getData('text/html')
}

function cellsOf(doc) {
    const cells = []
    doc.descendants((node, pos) => {
        if (isCell(node)) cells.push({ node, pos })
        return !node.isTextblock
    })
    return cells
}

/** The HTML that a copy out of a cell puts on the clipboard, and its text. */
function copiedText() {
    const editor = open(tableSource(1 + random(5)))
    const { node, pos } = pick(cellsOf(editor.state.doc))
    const size = node.firstChild.content.size
    const from = chance(50) ? 0 : random(size)
    const to = chance(50) ? size : from + 1 + random(size - from)
    editor.commands.setTextSelection({ from: pos + 2 + from, to: pos + 2 + to })
    const html = clipboard(editor, 'copy', {})
    const text = textOf(node.firstChild.cut(from, to))
    editor.destroy()
    return { kind: 'cell text', html, text }
}

const ofHtml = (kind, html) => ({ kind, html, text: htmlText(html) })
const copies = [
    () => ofHtml('text', `<p>${lineHtml(breakCount())}</p>`),
    () => ofHtml('paragraphs', `<p>${lineHtml(random(5))}</p><p>${lineHtml(breakCount())}</p>`),
    () => { const plain = Array.from({ length: 1 + random(4) }, () => word('p')).join('\n'); return { kind: 'plain text', plain, text: plain } },
    copiedText,
    () => ofHtml('table', tableHtml(columns())),
    () => ofHtml('tables', Array.from({ length: 2 + random(2) }, () => tableHtml(columns(), 1)).join(chance(50) ? '<p>between</p>' : '')),
]

function paste(editor, source) {
    const { doc } = editor.state
    const copy = pick(copies)()
    const data = copy.plain ? { 'text/plain': copy.plain } : { 'text/html': copy.html, 'text/plain': '' }
    const cells = cellsOf(doc)
    const { node, pos } = chance(40) ? cells[0] : pick(cells)
    const size = node.firstChild.content.size
    const where = pick(['start', 'middle', 'end', 'over', 'over all', 'cells', 'outside'])
    let expected = null
    let gone = []
    if (where === 'outside') {
        editor.commands.setTextSelection(doc.content.size - 1)
        gone = null
    } else if (where === 'cells') {
        const other = pick(cells)
        editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(doc, pos, other.pos)))
        gone = []
        editor.state.selection.forEachCell((cell) => gone.push(...wordsOf(textOf(cell))))
    } else {
        // Between words or beside a break, so that only the paste itself can join two words.
        const edges = [0, size]
        node.firstChild.forEach((child, offset) => { if (!child.isText) edges.push(offset, offset + 1) })
        let [from, to] = { start: [0, 0], end: [size, size], 'over all': [0, size] }[where] ?? [pick(edges), pick(edges)]
        if (from > to) [from, to] = [to, from]
        if (where === 'middle') to = from
        editor.commands.setTextSelection({ from: pos + 2 + from, to: pos + 2 + to })
        if (copy.kind !== 'table') expected = wordsOf(textOf(node.firstChild.cut(0, from)) + copy.text + textOf(node.firstChild.cut(to)))
        gone = wordsOf(textOf(node.firstChild.cut(from, to)))
    }
    const steps = `${copy.kind} ${where} ${(copy.html ?? copy.plain).slice(0, 300)}`
    const table = doc.firstChild
    const map = TableMap.get(table)
    clipboard(editor, 'paste', data)
    const out = saved(editor, source)
    // Without a break at its edge, pasted text goes on with the last word of the document.
    const now = wordsOf(textOf(editor.state.doc)).flatMap((text) => (text.startsWith('End') ? ['End', text.slice(3)] : [text]))
    if (expected !== null) {
        const after = cellsOf(editor.state.doc)[cells.findIndex((cell) => cell.pos === pos)]
        assert.deepEqual(wordsOf(textOf(after.node)), expected, `${steps}: the words of the cell`)
    } else if (!(where === 'cells' && copy.kind === 'table')) {
        // A selection of cells repeats or cuts the pasted ones to its size.
        const pasted = wordsOf(copy.text)
        const found = new Set(now)
        assert.deepEqual(pasted.filter((text) => !found.has(text)), [], `${steps}: pasted words`)
    }
    const found = new Set(now)
    const lost = wordsOf(textOf(doc)).filter((text) => !found.has(text) && !gone?.includes(text))
    if (lost.length && expected === null && copy.kind === 'table' && where !== 'outside') {
        // The pasted cells replace those to the right and below.
        const { left, top } = map.findCell(pos - 1)
        const replaced = new Set()
        for (const [at, cell] of map.map.entries()) if (at % map.width >= left && Math.floor(at / map.width) >= top) wordsOf(textOf(table.nodeAt(cell))).forEach((text) => replaced.add(text))
        assert.deepEqual(lost.filter((text) => where !== 'cells' && !replaced.has(text)), [], `${steps}: words outside the pasted cells`)
    } else if (expected === null) assert.deepEqual(lost, [], `${steps}: words of the document`)
    return [steps, out]
}

const key = (name, shiftKey = false) => (editor) => editor.view.someProp('handleKeyDown', (handler) => handler(editor.view, new KeyboardEvent('keydown', { key: name, shiftKey })))
const edits = {
    'Shift+Enter': key('Enter', true),
    ...Object.fromEntries(['addColumnAfter', 'addColumnBefore', 'addRowAfter', 'addRowBefore', 'toggleHeaderRow', 'toggleHeaderCell', 'toggleBold', 'mergeCells', 'splitCell', 'undo', 'redo'].map((name) => [name, (editor) => editor.commands[name]()])),
    // These take words away.
    ...Object.fromEntries(['deleteColumn', 'deleteRow', 'deleteSelection'].map((name) => [name, (editor) => editor.commands[name]()])),
    type: (editor) => editor.commands.insertContent(' typed '),
    insert: (editor) => editor.commands.insertContent(lineHtml(breakCount())),
}
const taking = new Set(['deleteColumn', 'deleteRow', 'deleteSelection', 'undo', 'redo', 'type', 'insert'])

function edit(editor, source) {
    const name = pick(Object.keys(edits))
    // A header row ends the row spans that start in it, also without line breaks.
    if (name.startsWith('toggleHeader') && cellsOf(editor.state.doc).some(({ node }) => node.attrs.rowspan > 1)) return ''
    const cells = cellsOf(editor.state.doc)
    if (!cells.length) return ''
    const { node, pos } = pick(cells)
    if (chance(30)) editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, pos, (cells[cells.findIndex((cell) => cell.pos === pos) + 1] ?? { pos }).pos)))
    else if (!['undo', 'redo'].includes(name)) editor.commands.setTextSelection(pos + 2 + random(node.firstChild.content.size + 1))
    const before = textOf(editor.state.doc).replace(/\s/g, '')
    try {
        edits[name](editor)
    } catch (error) {
        // Two ranges of a table that overlap a span have no selection, with or without line breaks.
        if (!(error instanceof RangeError && /No cell with offset|Index \d+ out of range/.test(error.message))) throw error
        return name
    }
    try {
        saved(editor, source)
    } catch (error) {
        throw new Error(`${name}: ${error.message}`, { cause: error })
    }
    if (!taking.has(name)) assert.equal(textOf(editor.state.doc).replace(/\s/g, '').length, before.length, `${name}: letters`)
    return name
}

const [first, count] = (process.env.CARVE_PASTE_SEEDS ?? '1,60').split(',').map(Number)
const faults = new Map()
for (let number = first; number < first + count; number++) {
    seed = Math.imul(number, 7919)
    words = 1
    const source = `${tableSource(columns())}\nEnd\n`
    const editor = open(source)
    const steps = []
    try {
        steps.push(paste(editor, source)[0])
        for (let left = random(3); left > 0; left--) steps.push(edit(editor, source))
    } catch (error) {
        const group = `${error.message.slice(0, 400)}`.replace(/[a-z]\d+/g, 'w')
        faults.set(group, { times: (faults.get(group)?.times ?? 0) + 1, number: faults.get(group)?.number ?? number, steps, error })
    } finally {
        editor.destroy()
    }
    // The timers of an editor keep it in memory until they have run.
    await new Promise((resolve) => { setTimeout(resolve) })
}
for (const [group, { times, number, steps }] of faults) console.error(`${times}x, case ${number}, after ${JSON.stringify(steps).slice(0, 300)}\n${group}\n`)
if (faults.size) throw new Error(`${faults.size} kinds of fault`)
console.log(`✓ ${count} random pastes into tables save and load again`)
