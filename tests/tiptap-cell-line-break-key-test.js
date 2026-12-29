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
const { CarveKit, carveToProseMirror, proseMirrorPointer, proseMirrorToTree, proseMirrorToTreeWithOrigins, serializeToCarve, treeToProseMirror } = await import('@markup-carve/carve-grammars/tiptap')
const { Step } = await import('@tiptap/pm/transform')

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
for (const [source, before, saved] of [
    ['| say "hi"\\ |\n+ there |\n', 'hi', '| say "hi\\ |\n+ "\\ |\n+ there |\n'],
    ["| it's 5\\ |\n+ there |\n", 'it', "| it\\ |\n+ 's 5\\ |\n+ there |\n"],
    ['| the "big" one\\ |\n+ there |\n', 'big', '| the "big\\ |\n+ " one\\ |\n+ there |\n'],
]) check(`beside a quote in a loaded cell with a break: ${source}`, source, ({ at, lineBreak }) => { at(before); lineBreak() }, saved)
check('in a table with a caption', '| ab |\n^ Cap\n', ({ at, lineBreak }) => { at('ab', 1); lineBreak() }, '| a\\ |\n+ b |\n^ Cap\n')
check('in a quote in a list', '- > | ab |\n', ({ at, lineBreak }) => { at('ab', 1); lineBreak() }, '- > | a\\ |\n  > + b |\n')
check('in a cell of two columns', '|= A |= B |\n| ab | < |\n', ({ at, lineBreak }) => { at('ab', 1); lineBreak() }, '|= A |= B |\n| a\\ | < |\n+ b | |\n')
check('in a CSV table, which becomes a pipe table', '{table}\n```csv\nab,c\n```\n', ({ at, lineBreak }) => { at('ab', 1); lineBreak() }, '|= a\\ |= c |\n+ b | |\n')

const CSV = '{table}\n```csv\nname,address\nann,"12 High St\nLondon"\n```\n'
check('in a CSV table with a line feed in another cell', CSV, ({ at, lineBreak }) => { at('ann', 2); lineBreak() }, '|= name |= address |\n| an\\ | 12 High St\\ |\n+ n | London |\n')
check('in a CSV cell with a line feed', CSV, ({ at, lineBreak }) => { at('12', 2); lineBreak() }, '|= name |= address |\n| ann | 12\\ |\n+ | High St\\ |\n+ | London |\n')
for (const [command, open, close] of [['toggleBold', '*', '*'], ['toggleItalic', '/', '/'], ['toggleCode', '`', '`']]) check(`with ${command} over a line feed in a CSV cell`, CSV, ({ editor, at, lineBreak }) => {
    at('12', 0, 17)
    editor.commands[command]()
    at('ann', 1)
    lineBreak()
}, `|= name |= address |\n| a\\ | ${open}12 High St${close}\\ |\n+ nn | ${open}London${close} |\n`)
for (const [value, saved] of [['a\n\nb', '| zz | *a*\\ |\n+ | \\ |\n+ | *b* |'], ['\ny', '| zz | *y* |']]) {
    check(`with bold over ${JSON.stringify(value)} in a CSV cell`, `{table}\n\`\`\`csv\nh,k\nzz,"${value}"\n\`\`\`\n`, ({ editor, at }) => {
        at(value, 0, value.length)
        editor.commands.toggleBold()
    }, `|= h |= k |\n${saved}\n`)
}
// Line feeds in every cell of a row leave no fragment empty.
{
    const [cells, feeds] = [110, 100]
    const source = `{table}\n\`\`\`csv\n${Array(cells).fill('h').join()}\n${Array(cells).fill(`"${'a\n'.repeat(feeds)}b"`).join()}\n\`\`\`\n`
    const doc = carveToProseMirror(source, { engine })
    doc.content[0].content[0].content[0].content[0].content[0].marks = [{ type: 'bold' }]
    assert.equal(serializeToCarve(doc, { engine, source }).split('\n').length, feeds + 3)
}
// Each part of a split cell points at its text in the editor.
{
    const doc = carveToProseMirror('{table}\n```csv\nh,k\nzz,"a\nb"\n```\n', { engine })
    doc.content[0].content[1].content[1].content[0].content[0].marks = [{ type: 'bold' }]
    const { pointers } = proseMirrorToTreeWithOrigins(doc)
    const [line, text] = ['/children/0/children/1/children/0/children/1/children/0/children', '/content/0/content/1/content/1/content/0/content/0']
    for (const at of [0, 2]) assert.equal(proseMirrorPointer(pointers, `${line}/${at}/children/0`), text)
    assert.equal(proseMirrorPointer(pointers, `${line}/1`), text)
    assert.equal(proseMirrorPointer(pointers, `${line}/2`), `${text}/marks/0`)
}
// A row with too many empty fragments for the writer keeps its text on one line.
for (const [feeds, broken] of [[490, true], [510, false]]) {
    const cells = Array.from({ length: 20 }, (_, at) => `c${at}`)
    const source = `{table}\n\`\`\`csv\n${cells.join()},z\n${cells.join()},"${'a\n'.repeat(feeds)}b"\n\`\`\`\n`
    const doc = carveToProseMirror(source, { engine })
    doc.content[0].content[1].content[0].content[0].content[0].marks = [{ type: 'bold' }]
    const saved = serializeToCarve(doc, { engine, source })
    assert.equal(saved.split('\n').length, broken ? feeds + 3 : 3)
    assert.equal(saved.match(/\ba\b/g).length, feeds)
}
{
    const bold = { marks: [{ type: 'bold' }] }
    const text = (json, cell) => json.content[0].content[1].content[cell].content[0].content
    const wide = (first, last) => `{table}\n\`\`\`csv\n${Array(21).fill('h').join()}\n"${first}",${'c,'.repeat(19)}"${last}"\n\`\`\`\n`
    // A mark on only the line feed at the end of a cell goes, and the table stays as it is.
    for (const first of ['y\n', '\n\n']) {
        const source = wide(first, `${'a\n'.repeat(600)}b`)
        const doc = carveToProseMirror(source, { engine })
        text(doc, 0).splice(0, 1, { type: 'text', text: first.slice(0, 1) }, { type: 'text', text: '\n', ...bold })
        const saved = serializeToCarve(doc, { engine, source })
        assert.equal(saved.split('\n').length, source.split('\n').length - 1)
        assert.ok(saved.startsWith('{table}\n```csv\n'))
    }
    // Line feeds that give no row do not count as rows of their cell.
    const source = `{table}\n\`\`\`csv\nx${',c'.repeat(101)}\n${'"c\n",'.repeat(101)}"${'a\n'.repeat(100)}b"\n\`\`\`\n`
    const doc = carveToProseMirror(source, { engine })
    doc.content[0].content[0].content[0].content[0].content[0].marks = bold.marks
    assert.equal(serializeToCarve(doc, { engine, source }).split('\n').length, 3)
}
for (const [mark, attrs, saved] of [['code', {}, '`a b`{#q}'], ['link', { href: 'u' }, '[a b](u){#q}']]) {
    check(`with an id on ${mark} over a line feed in a CSV cell`, '{table}\n```csv\nh,k\nzz,"a\nb"\n```\n', ({ editor, at }) => {
        at('a\nb', 0, 3)
        editor.commands.setMark(mark, { ...attrs, carve: { attrs: { id: 'q' } } })
    }, `|= h |= k |\n| zz | ${saved} |\n`)
}
check('beside a line feed in a CSV cell', CSV, ({ at, lineBreak }) => { at('High St'); lineBreak() }, '|= name |= address |\n| ann | 12 High St\\ |\n+ | \\ |\n+ | London |\n')
check('beside an image that gets an alt text with a line feed', '| zz ![i](u) |\n', ({ editor, at, lineBreak }) => {
    at('zz', 1)
    lineBreak()
    editor.commands.setNodeSelection(8)
    editor.commands.updateAttributes('image', { alt: 'a\nb' })
}, '| z\\ |\n+ z ![a b](u) |\n')
for (const [name, source, saved] of [
    ['another cell', '| zz | ![i](u) |\n', '| z\\ | ![a b](u) |\n+ z | |\n'],
    ['a paragraph', '| zz |\n\n![i](u) x\n', '| z\\ |\n+ z |\n\n![a\nb](u) x\n'],
    ['a paragraph with a table pipe', '| zz |\n\nx ![i](u) |\n', '| z\\ |\n+ z |\n\nx ![a\nb](u) |\n'],
]) check(`with an alt text with a line feed in ${name}`, source, ({ editor, at, lineBreak }) => {
    at('zz', 1)
    lineBreak()
    let image
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') image = pos })
    editor.commands.setNodeSelection(image)
    editor.commands.updateAttributes('image', { alt: 'a\nb' })
}, saved)
// Another value that needs its line feed is refused, as in a table without a break: a LaTeX comment ends there.
{
    const source = '| zz\\ | $`m` |\n+ y | |\n'
    const json = JSON.stringify(carveToProseMirror(source, { engine })).replace('"value":"m"', '"value":"a % c\\nb"')
    assert.ok(json.includes('% c'))
    assert.throws(() => serializeToCarve(JSON.parse(json), { engine, source }), engine.CarveWriteError)
}
// Text typed behind a break at the end of a note is not part of it.
for (const [source, saved] of [['x^[ab]', 'x^[ab]\\'], ['[ab]{#i}', '[ab]{#i}\\'], [':kbd[ab]', ':kbd[ab]\\']]) {
    check(`at the end of ${source}`, `| ${source} |\n`, ({ at, lineBreak, type }) => { at('ab'); lineBreak(); type('c'); type('d') }, `| ${saved} |\n+ cd |\n`)
}

check('in a cell whose paragraph is then moved out', '| a\\ |\n+ b |\n\nEnd\n', ({ editor }) => {
    const paragraph = editor.state.doc.nodeAt(3)
    editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.firstChild.nodeSize, paragraph))
}, 'a\\\nb\n\nEnd\n')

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
// Many breaks lose the mark in one step, which moves nothing. Here every row has one.
{
    const source = `{#t}\n${'| a\\ |\n+ b |\n'.repeat(300)}`
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    editor.commands.selectAll()
    const { from, to } = editor.state.selection
    const { transactions } = editor.state.applyTransaction(editor.state.tr.addMark(from, to, editor.schema.marks.bold.create()))
    const repairs = transactions.slice(1).flatMap(({ steps, docs }) => steps.map((step, at) => [step, docs[at]]))
    editor.commands.toggleBold()
    assert.equal(repairs.length, 1, 'one step for all breaks')
    const [[step, before]] = repairs
    assert.equal(step.getMap().ranges.length, 0)
    const sent = Step.fromJSON(editor.schema, JSON.parse(JSON.stringify(step)))
    assert.ok(sent.apply(before).doc.eq(editor.state.doc))
    assert.ok(sent.invert(before).apply(editor.state.doc).doc.eq(before))
    const { doc, selection } = editor.state
    assert.deepEqual([selection.from, selection.to], [from, to])
    let bold = 0
    doc.descendants((node) => {
        if (node.type.name === 'hardBreak') assert.equal(node.marks.length, 0)
        if (node.isText && node.marks.length === 1) bold++
    })
    assert.equal(bold, 600)
    assert.equal(doc.firstChild.attrs.carve.attrs.id, 't')
    const saved = serializeToCarve(editor.getJSON(), { engine, source })
    assert.equal(engine.parse(saved).children[0].children[0].children.length, 300)
    editor.commands.undo()
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), source)
    editor.commands.redo()
    assert.ok(editor.state.doc.eq(doc))
    editor.destroy()
}
// The history still finds what an earlier edit inserted.
for (const rows of [100, 101]) {
    const source = '| a\\ |\n+ b |\n'.repeat(rows)
    check(`undone after bold over ${rows} breaks`, source, ({ editor, at, type }) => {
        at('a')
        type('ZZ')
        editor.chain().selectAll().command(({ tr }) => Boolean(tr.setMeta('addToHistory', false))).toggleBold().run()
        editor.commands.undo()
        editor.chain().selectAll().toggleBold().run()
    })
}
// A lone carriage return is content (C2-B-010).
for (const source of ['| a\\ |\n+ \rb |\n', '| a\\ |\n+ b\r |\n', '| \ra\\ |\n+ b |\n', '| a\\ |\n+ \r |\n']) {
    check(`beside a carriage return: ${JSON.stringify(source)}`, source, () => {})
    check(`above ${JSON.stringify(source)}`, `| x |\n${source}`, ({ at, type }) => { at('x'); type('y') }, `| xy |\n${source}`)
}
// A host's own fields on that space stay.
{
    const tree = engine.parse('| a\\ |\n+ *b* |\n')
    const space = tree.children[0].children[0].children[0].children[0].children[0].children[2]
    if (space.type === 'text') {
        for (const fields of [{ lang: 'fr' }, { dir: 'rtl' }, { id: 's' }, {}]) {
            const host = structuredClone(tree)
            Object.assign(host.children[0].children[0].children[0].children[0].children[0].children[2], fields)
            const back = proseMirrorToTree(treeToProseMirror(host)).children[0].children[0].children[0].children[0].children[0].children[2]
            assert.deepEqual(back, { type: 'text', value: ' ', ...fields })
        }
    }
}
// The space that the engine 0.2.3 reads behind a break is not part of a mark set over it.
for (const [command, open, close] of [['toggleBold', '*', '*'], ['toggleItalic', '/', '/'], ['toggleCode', '`', '`']]) {
    check(`with ${command} over a loaded cell`, '| a\\ |\n+ b |\n', ({ editor }) => {
        editor.commands.setTextSelection({ from: 4, to: 7 })
        editor.commands[command]()
    }, `| ${open}a${close}\\ |\n+ ${open}b${close} |\n`)
}
check('before code that starts with a space', '| a\\ |\n+ b` c` |\n', ({ at, lineBreak }) => { at('b'); lineBreak() }, '| a\\ |\n+ b\\ |\n+ ` c` |\n')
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
