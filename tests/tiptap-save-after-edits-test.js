import assert from 'node:assert'
import { Window } from 'happy-dom'

const window = new Window()
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'KeyboardEvent', 'requestAnimationFrame']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}

const { Editor, Extension, Node: TiptapNode } = await import('@tiptap/core')
const { NodeSelection, TextSelection } = await import('@tiptap/pm/state')
const { closeHistory } = await import('@tiptap/pm/history')
const engine = await import('@markup-carve/carve')
const { CarveKit, carveToProseMirror, proseMirrorPointer, proseMirrorToTree, proseMirrorToTreeWithOrigins, serializeToCarve, treeToProseMirror } = await import('../tiptap/index.js')

function open(source, options = {}) {
    const element = document.createElement('div')
    document.body.append(element)
    return new Editor({ element, extensions: [CarveKit.configure(options)], content: carveToProseMirror(source, { engine }) })
}

/** The caret after `text`, `offset` characters on. */
function after(editor, text, offset = 0) {
    let at
    editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text.includes(text)) at ??= pos + node.text.indexOf(text) + text.length + offset
    })
    assert.ok(at !== undefined, `no text ${text}`)
    editor.commands.setTextSelection(at)
}

/** The text of the first comment, raw block or frontmatter, written as its field writes it. */
function write(editor, value) {
    const field = editor.view.dom.querySelector('textarea.carve-source')
    field.value = value
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
}

const type = (editor, text) => editor.view.dispatch(editor.state.tr.insertText(text))
const all = (command, ...args) => (editor) => {
    editor.commands.selectAll()
    editor.commands[command](...args)
}

// A key pressed right after a click in the text acts there, not on the block whose field had the focus.
{
    const editor = open('%% one\n\nText\n')
    editor.view.dom.querySelector('textarea.carve-source').focus()
    await null
    editor.view.dom.focus()
    const text = [...editor.view.dom.querySelectorAll('p')].at(-1).firstChild
    document.getSelection().setBaseAndExtent(text, 4, text, 4)
    editor.view.dom.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'F5', bubbles: true }))
    assert.ok(editor.state.selection.empty && editor.state.selection.$from.parentOffset === 4, String(editor.state.selection.from))
    editor.destroy()
}

// A carriage return that is text stays when the field changes something else. A text field shows none.
{
    const editor = open('```=html\na\r\r\nb\r\r\nb\n```\n')
    const stored = () => editor.getJSON().content[0].attrs.value
    const [before, field] = [stored(), editor.view.dom.querySelector('textarea.carve-source')]
    assert.ok(before.includes('a\r\nb\r\nb') && !field.value.includes('\r'))
    write(editor, field.value.replace('b', 'xy'))
    assert.strictEqual(stored(), before.replace('b', 'xy'))
    editor.destroy()
    // A new line behind a carriage return is not taken for a part of it.
    const other = open('%% x\n\nText\n')
    other.view.dispatch(other.state.tr.setNodeMarkup(0, undefined, { ...other.state.doc.firstChild.attrs, value: 'a\rb' }))
    write(other, 'a\n\nb')
    assert.strictEqual(other.view.dom.querySelector('textarea.carve-source').value, 'a\n\nb')
    // Before a CRLF it is a line of its own in the field.
    other.view.dispatch(other.state.tr.setNodeMarkup(0, undefined, { ...other.state.doc.firstChild.attrs, value: 'a\r\r\nb' }))
    write(other, 'a\n\nbc')
    assert.strictEqual(other.state.doc.firstChild.attrs.value, 'a\r\r\nbc')
    // HTML can have its lines apart by a tag.
    other.commands.setContent('<pre data-carve-type="comment"><code>a<br>b</code></pre>')
    assert.strictEqual(other.state.doc.firstChild.attrs.value, 'a\nb')
    other.destroy()
}

// A loaded figure with a comment in braces keeps its caption when something else changes.
{
    const tree = engine.parse('![a](a.png)\n%% x\n^ Cap\n\nText\n')
    tree.children[0].children[2].form = 'braced'
    const editor = new Editor({ element: document.createElement('div'), extensions: [CarveKit], content: treeToProseMirror(tree) })
    after(editor, 'Text')
    type(editor, 'x')
    assert.strictEqual(editor.state.doc.firstChild.type.name, 'carveCaptioned')
    assert.ok(editor.state.doc.textContent.includes('Cap'))
    editor.destroy()
    // A new one in braces has no spelling there.
    const other = open('![a](a.png)\n%% x\n^ Cap\n')
    let at
    other.state.doc.descendants((node, pos) => { if (node.type.name === 'carveInline') at = pos })
    other.commands.setNodeSelection(at)
    const comment = other.state.doc.nodeAt(at).toJSON()
    other.commands.insertContent({ ...comment, attrs: { ...comment.attrs, carve: { ...comment.attrs.carve, form: 'braced' } } })
    assert.match(serializeToCarve(other.getJSON(), { engine }), /\^ Cap/)
    other.destroy()
}

// The editor's blur command also takes the focus from a field.
{
    const editor = open('%% one\n\nText\n')
    const field = editor.view.dom.querySelector('textarea.carve-source')
    field.focus()
    await null
    editor.commands.blur()
    await new Promise((done) => { requestAnimationFrame(() => setTimeout(done)) })
    assert.notStrictEqual(document.activeElement, field)
    assert.strictEqual(editor.isFocused, false)
    editor.destroy()
}

// A command right after typing in a field is an undo step of its own, while the field still has the focus.
{
    const editor = open('%% one\n\nText\n')
    editor.view.dom.querySelector('textarea.carve-source').focus()
    await null
    write(editor, 'onex')
    write(editor, 'onexy')
    editor.chain().insertContentAt(editor.state.doc.content.size, '<p>Hello</p>').run()
    editor.commands.undo()
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine }), '%% onexy\n\nText\n')
    editor.commands.undo()
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine }), '%% one\n\nText\n')
    editor.destroy()
}

// An input method gets a paragraph before it starts, which goes again when nothing is written.
for (const [source, type] of [['![a](a.png)\n^ Cap\n\nText\n', 'image'], [':: term\n\n%% note\n: desc\n', 'carveComment']]) {
    const editor = open(source)
    let at
    editor.state.doc.descendants((node, pos) => { if (node.type.name === type) at = pos })
    editor.commands.insertContentAt(editor.state.doc.content.size, '<p>Hello</p>')
    editor.commands.undo()
    editor.commands.setNodeSelection(at)
    const before = editor.getJSON()
    const key = (name) => editor.view.dom.dispatchEvent(new window.KeyboardEvent(name, { key: 'Process', keyCode: 229, bubbles: true }))
    key('keydown')
    assert.ok(editor.state.selection.empty && editor.state.selection.$from.parent.type.name === 'paragraph')
    key('keyup')
    await new Promise((done) => { setTimeout(done, 100) })
    assert.deepStrictEqual(editor.getJSON(), before)
    assert.strictEqual(editor.state.selection.from, at)
    assert.ok(!editor.can().undo())
    // What is written goes with its paragraph in one step, also when it comes late.
    const { history$: steps } = editor.state
    key('keydown')
    const late = editor.state.tr.insertText('西').setMeta('composition', editor.view.input.compositionID)
    editor.view.dispatch(late.setTime(Date.now() + 2000))
    await new Promise((done) => { setTimeout(done, 100) })
    editor.commands.undo()
    assert.deepStrictEqual(editor.getJSON(), before)
    // The key can write without an input method. One that starts later elsewhere is a step of its own.
    key('keydown')
    editor.view.dispatch(editor.state.tr.insertText('n'))
    key('keyup')
    await new Promise((done) => { setTimeout(done, 100) })
    const written = editor.getJSON()
    editor.view.dispatch(editor.state.tr.insertText('西', editor.state.doc.content.size - 1).setMeta('composition', editor.view.input.compositionID))
    editor.commands.undo()
    assert.deepStrictEqual(editor.getJSON(), written)
    editor.commands.undo()
    assert.deepStrictEqual(editor.getJSON(), before)
    editor.view.dispatch(editor.state.tr.setMeta('history$', { historyState: steps }))
    assert.ok(editor.commands.redo())
    assert.match(serializeToCarve(editor.getJSON(), { engine }), /Hello/)
    editor.destroy()
}

// An attribute that a host adds to a comment shows after a change.
{
    const Lang = Extension.create({ name: 'lang', addGlobalAttributes: () => [{ types: ['carveComment'], attributes: { lang: { default: 'en' } } }] })
    const editor = new Editor({ element: document.createElement('div'), extensions: [CarveKit, Lang], content: carveToProseMirror('%% one\n\nText\n', { engine }) })
    editor.commands.setNodeSelection(0)
    editor.commands.updateAttributes('carveComment', { lang: 'de' })
    assert.strictEqual(editor.view.dom.querySelector('textarea.carve-source').closest('[lang]').lang, 'de')
    editor.destroy()
}

// The steps of one composition in a field are one undo step.
{
    const editor = open('%% one\n\nText\n')
    const field = editor.view.dom.querySelector('textarea.carve-source')
    field.focus()
    await null
    const { now } = Date
    field.dispatchEvent(new window.Event('compositionstart'))
    for (const [at, value] of ['onen', 'oneni', 'one你'].entries()) {
        Date.now = () => now() + 5000 * (at + 1)
        write(editor, value)
    }
    Date.now = now
    field.dispatchEvent(new window.Event('compositionend'))
    editor.commands.undo()
    assert.strictEqual(field.value, 'one')
    editor.destroy()
}

// A host on Windows can write the text of a block with its own line ends.
for (const source of ['%%%\na\n\nb\n%%%\n', '```=html\na\nb\n```\n', '---\na: 1\nb: 2\n---\n\nx\n']) {
    const json = carveToProseMirror(source, { engine })
    json.content[0].attrs.value = json.content[0].attrs.value.replace(/\n/g, '\r\n')
    assert.strictEqual(serializeToCarve(json, { engine }), source)
    // A carriage return of the text itself stays.
    const literal = source.replace('\nb', '\r\r\nb').replace('\n\r', '\r')
    const kept = carveToProseMirror(literal, { engine })
    assert.ok(kept.content[0].attrs.value.includes('\r\n'), JSON.stringify(literal))
    assert.deepStrictEqual(proseMirrorToTree(kept).children[0].value, engine.parse(literal).children[0].value)
}

// Tiptap 2 does not check stored attributes.
for (const value of [null, 5]) {
    const json = { type: 'doc', content: [{ type: 'carveFrontmatter', attrs: { carve: { format: 'toml' }, value } }, { type: 'paragraph' }] }
    const editor = new Editor({ element: document.createElement('div'), extensions: [CarveKit.configure({ carveFrontmatter: { fields: [{ key: 'title' }] } })], content: json })
    editor.destroy()
}

// The field of a block takes the selection and the host's focus events along, and an undo its caret.
for (const editingRules of [true, false]) {
    const editor = open('%% one\n\n%% two\n\nText\n', { editingRules })
    const log = []
    editor.on('focus', () => log.push('focus'))
    editor.on('blur', () => log.push(`blur ${editor.state.doc.child(1).attrs.value}`))
    editor.commands.selectAll()
    const field = editor.view.dom.querySelectorAll('textarea.carve-source')[1]
    field.focus()
    await null
    assert.ok(editor.state.selection instanceof NodeSelection && editor.state.selection.from === 1)
    const write = (value) => { field.value = value; field.dispatchEvent(new window.Event('input', { bubbles: true })) }
    write('xtwo')
    editor.commands.undo()
    assert.deepStrictEqual([field.value, field.selectionStart], ['two', 0])
    editor.commands.redo()
    assert.deepStrictEqual([field.value, field.selectionStart], ['xtwo', 1])
    field.blur()
    await null
    assert.deepStrictEqual(log, ['focus', 'blur xtwo'])
    assert.strictEqual(editor.isFocused, false)
    // A move between the text and a field is neither for the host.
    log.length = 0
    const { dom } = editor.view
    const move = (from, to) => {
        from.dispatchEvent(new window.FocusEvent('blur', { relatedTarget: to }))
        to?.dispatchEvent(new window.FocusEvent('focus', { relatedTarget: from }))
    }
    dom.dispatchEvent(new window.FocusEvent('focus'))
    move(dom, field)
    assert.strictEqual(editor.isFocused, true)
    move(field, dom)
    assert.deepStrictEqual(log, ['focus'])
    move(dom, null)
    assert.deepStrictEqual(log, ['focus', 'blur xtwo'])
    // In a run of one letter the caret still goes where the text changed.
    field.focus()
    await null
    for (const value of ['aaa', 'aaaa']) {
        editor.view.dispatch(closeHistory(editor.state.tr))
        write(value)
    }
    field.setSelectionRange(4, 4)
    editor.commands.undo()
    assert.deepStrictEqual([field.value, field.selectionStart], ['aaa', 3])
    editor.destroy()
}

// An alt text over two lines, as from a host's dialog, has no spelling above a caption or in a cell.
for (const [source, saved] of [
    ['![a](a.png)\n', '![one\ntwo](a.png)\n'],
    ['- ![a](a.png)\n', '- ![one\n  two](a.png)\n'],
    ['![a](a.png)\n^ Cap\n', '![one two](a.png)\n^ Cap\n'],
    ['| ![a](a.png) | b |\n', '| ![one two](a.png) | b |\n'],
    ['x ![a](a.png) y\n', 'x ![one\ntwo](a.png) y\n'],
]) {
    const editor = open(source)
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') editor.commands.setNodeSelection(pos) })
    editor.commands.updateAttributes('image', { alt: 'one\ntwo' })
    for (const options of [{ engine }, { engine, source }]) assert.strictEqual(serializeToCarve(editor.getJSON(), options), saved)
    editor.destroy()
}

// carve-js 0.2.3 refuses an alt text line that starts with a pipe where the text behind the image ends in one.
// Later versions write it, so the line feed stays.
const writesPipeLines = (() => {
    const tree = engine.parse('x ![a](a.png) |\n')
    tree.children[0].children.find(({ type }) => type === 'image').alt = 'a\n| b'
    try {
        return engine.treesEqual(engine.parse(engine.write(tree)), tree)
    } catch {
        return false
    }
})()
const pipeLine = (refused, written) => writesPipeLines ? written : refused

// Only the image changes, also when the writer refuses the whole document for it.
for (const [source, alt, saved] of [
    ['{table}\n```csv\nA,B\n1,"b\nc"\n```\n\n![a](a.png)\n', 'one\n\ntwo', '{table}\n```csv\nA,B\n1,"b\nc"\n```\n\n![one\ntwo](a.png)\n'],
    ['![a](a.png)\n', 'a\n| q |\nb', '![a\n\\| q |\nb](a.png)\n'],
    ['::: note "![a](a.png)"\nBody.\n:::\n', 'a\nb', '::: note "![a b](a.png)"\nBody.\n:::\n'],
    ['::: |\nx ![a](a.png) y\n:::\n', 'a\nb', '::: |\nx ![a b](a.png) y\n:::\n'],
    ['| b |\n^ ![a](a.png)\n', 'a\n| q |\nb', '| b |\n^ ![a\n  \\| q |\n  b](a.png)\n'],
    ['x ![a](a.png) y\n', 'one\n  two\n\nthree', 'x ![one\ntwo\nthree](a.png) y\n'],
    // A line that would start a table, also only with the text behind the image.
    ['x ![a](a.png) |\n\n{table}\n```csv\nA,B\n1,"b\nc"\n```\n', 'a\n| b', pipeLine('x ![a | b](a.png) |\n\n{table}\n```csv\nA,B\n1,"b\nc"\n```\n', 'x ![a\n| b](a.png) \\|\n\n{table}\n```csv\nA,B\n1,"b\nc"\n```\n')],
    ['x ![a](a.png) y\n\n{table}\n```csv\nA,B\n1,"b\nc"\n```\n', 'a\n| q |\nb', 'x ![a\n\\| q |\nb](a.png) y\n\n{table}\n```csv\nA,B\n1,"b\nc"\n```\n'],
]) {
    const editor = open(source)
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') editor.commands.setNodeSelection(pos) })
    editor.commands.updateAttributes('image', { alt })
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine }), saved)
    editor.destroy()
}

// Several images at once, which the writer names together.
for (const [alt, saved] of [['a\n\nb', 'a\nb'], ['a\n| q |\nb', 'a\n\\| q |\nb']]) {
    const json = carveToProseMirror('x ![a](a.png) y\n![b](b.png)\n', { engine })
    for (const node of json.content[0].content) if (node.type === 'image') node.attrs.alt = alt
    assert.strictEqual(serializeToCarve(json, { engine }), `x ![${saved}](a.png) y\n![${saved}](b.png)\n`)
}

// One that is only named beside another image, or while a third one is repaired, stays as it is.
for (const [source, edit, saved] of [
    ['x ![a](a.png) y ![c\nd](b.png) z\n', ([first]) => { first.attrs.alt = 'a\n| q |\nb' }, 'x ![a\n\\| q |\nb](a.png) y ![c\nd](b.png) z\n'],
    ['x ![a](a.png) |\n![c\nd](b.png) y\n', ([first]) => { first.attrs.alt = 'a\n| b' }, pipeLine('x ![a | b](a.png) |\n![c\nd](b.png) y\n', 'x ![a\n| b](a.png) \\|\n![c\nd](b.png) y\n')],
    ['`a` x\n\nx ![e](c) |\n\n{table}\n```csv\nA,B\n1,"b\nc"\n```\n', ([first], code) => { first.attrs.alt = 'e\n| f'; code.text = 'a\n\nb' }, pipeLine('`a\nb` x\n\nx ![e | f](c) |\n\n{table}\n```csv\nA,B\n1,"b\nc"\n```\n', '`a\nb` x\n\nx ![e\n| f](c) \\|\n\n{table}\n```csv\nA,B\n1,"b\nc"\n```\n')],
    ['x ![e](c) |\n![a\n| b](a) ![c\nd](b) |\n', ([first]) => { first.attrs.alt = 'e\n| f' }, pipeLine('x ![e | f](c) |\n![a\n| b](a) ![c\nd](b) |\n', 'x ![e\n| f](c) \\|\n![a\n| b](a) ![c\nd](b) \\|\n')],
    ['![a](x)\n\nx ![a](x) |\n', ([first, second]) => { first.attrs.alt = 'a\n| q |\nb'; second.attrs.alt = 'a\n| b' }, pipeLine('![a\n\\| q |\nb](x)\n\nx ![a | b](x) |\n', '![a\n\\| q |\nb](x)\n\nx ![a\n| b](x) \\|\n')],
    ['[a][] ![a](x) |\n\n[a]: https://x\n', ([first]) => { first.attrs.alt = 'a\n| b' }, pipeLine('[a][] ![a | b](x) |\n\n[a]: https://x\n', '[a][] ![a\n| b](x) \\|\n\n[a]: https://x\n')],
    ['![c\n| d](x) `x\ny` |\n\n| ![a](b) |\n', ([, second]) => { second.attrs.alt = 'a\nb' }, '![c\n| d](x) `x\ny` |\n\n| ![a b](b) |\n'],
    ['[![a](x)][] ![f](y)\n', ([, second]) => { second.attrs.alt = 'a\n\nb' }, '[![a](x)][] ![a\nb](y)\n'],
    ['![d](x) [x [a]][] |\n', ([first]) => { first.attrs.alt = 'a\n| d' }, pipeLine('![a | d](x) [x [a]][] |\n', '![a\n| d](x) [x [a]][] \\|\n')],
    ['![a](x) `q |\nb`\n', ([first]) => { first.attrs.alt = 'a\n| b' }, '![a | b](x) `q |\nb`\n'],
    ['![a](x) $`q |\nb`\n', ([first]) => { first.attrs.alt = 'a\n| b' }, '![a | b](x) $`q |\nb`\n'],
    ['![a](x) ![c\n| d](b) `a\nb` | x\n', ([first]) => { first.attrs.alt = 'a\n\nb' }, '![a\nb](x) ![c\n| d](b) `a\nb` | x\n'],
    ['`a` ![c\nd](a.png) x\n\n![b](b.png)\n', ([, second], code) => { second.attrs.alt = 'a\nb'; code.text = 'a\n\nb' }, '`a\nb` ![c\nd](a.png) x\n\n![a\nb](b.png)\n'],
]) {
    const json = carveToProseMirror(source, { engine })
    const leaves = (node) => (node.content ? node.content.flatMap(leaves) : [node])
    const nodes = leaves(json)
    edit(nodes.filter(({ type }) => type === 'image'), nodes[0])
    for (const options of [{ engine }, { engine, source }]) assert.strictEqual(serializeToCarve(json, options), saved)
}

// An alt text that the writer can spell stays when the code beside it needs a repair.
{
    const json = carveToProseMirror('`a` ![one\ntwo](a.png) x\n', { engine })
    json.content[0].content[0].text = 'a\n\nb'
    assert.match(serializeToCarve(json, { engine }), /!\[one\ntwo\]/)
}

// A paragraph that only the loaded source can spell stays when another one is edited.
{
    const source = '![a\n\\| b](x) $`q |\nb`\n\nOther\n'
    const json = carveToProseMirror(source, { engine })
    json.content[1].content[0].text = 'Edited'
    assert.strictEqual(serializeToCarve(json, { engine, source }), source.replace('Other', 'Edited'))
    // Also beside a link that loses its heading.
    const linked = source.replace('Other', '= Head\n\nx [Head][] y')
    const renamed = carveToProseMirror(linked, { engine })
    renamed.content[1].content[0].text = 'New'
    assert.strictEqual(serializeToCarve(renamed, { engine, source: linked }), source.replace('Other', '= New\n\nx [Head](#Head) y'))
}

// An image whose alt text is the name of its reference keeps the reference when the text changes.
for (const [source, saved] of [
    ['![r][]\n\n[r]: /u\n', '![new][r]\n\n[r]: /u\n'],
    ['![r]\n\n[r]: /u\n', '![new][r]\n\n[r]: /u\n'],
    ['x ![a\\*b][] y\n\n[a\\*b]: /u\n', 'x ![new][a\\*b] y\n\n[a\\*b]: /u\n'],
]) {
    const editor = open(source)
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine }), source)
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') editor.commands.setNodeSelection(pos) })
    editor.commands.updateAttributes('image', { alt: 'new' })
    for (const options of [{ engine }, { engine, source }]) assert.strictEqual(serializeToCarve(editor.getJSON(), options), saved)
    editor.destroy()
}
// The same for a link with another text, typed in the editor.
for (const [source, saved] of [
    ['x [rt][] y\n\n[rt]: /u\n', 'x [rst][rt] y\n\n[rt]: /u\n'],
    ['x [rt] y\n\n[rt]: /u\n', 'x [rst][rt] y\n\n[rt]: /u\n'],
    ['x [*rt*][] y\n\n[*rt*]: /u\n', 'x [*rst*][*rt*] y\n\n[*rt*]: /u\n'],
    ['= rt\n\nx [rt][] y\n', '= rt\n\nx [rst][rt] y\n'],
    ['x [rt][] y\n', 'x [rst][rt] y\n'],
    // A name with brackets fits only where it is the text.
    ['= rt [b]\n\nx [rt [b]][] y\n', '= rt [b]\n\nx [rst [b]](#rt-b) y\n'],
]) {
    const editor = open(source)
    let start = 0
    editor.state.doc.descendants((node, pos) => { if (node.marks.some(({ type }) => type.name === 'link')) start = pos })
    editor.view.dispatch(editor.state.tr.insertText('s', start + 1))
    for (const options of [{ engine }, { engine, source }]) assert.strictEqual(serializeToCarve(editor.getJSON(), options), saved)
    editor.destroy()
}
// Also where the writer names the text beside the link.
{
    const json = carveToProseMirror('x [rt] y\n\n[rt]: /u\n', { engine })
    json.content[0].content[1].text = 'r[t'
    assert.strictEqual(serializeToCarve(json, { engine }), 'x [r\\[t][rt] y\n\n[rt]: /u\n')
}
// A name with brackets that only the code in it lost stays a name.
{
    const json = carveToProseMirror('x [`a [b]`][] y\n', { engine })
    json.content[0].content[1].text = 'a \n [b]'
    assert.strictEqual(serializeToCarve(json, { engine }), 'x [`a\n[b]`][] y\n')
}
// A text that has to be escaped is not the name, though it looks like it.
{
    const json = carveToProseMirror('= *rt*\n\nx [*rt*][] y\n', { engine })
    json.content[1].content[1].text = '*rt*'
    json.content[1].content[1].marks = json.content[1].content[1].marks.filter(({ type }) => type === 'link')
    assert.strictEqual(serializeToCarve(json, { engine }), '= *rt*\n\nx [\\*rt*][*rt*] y\n')
}
// Also where another block has the id that the heading would get.
for (const taken of ['{#rt-b}\nOther', 'An [other]{#rt-b} one']) {
    const source = `= rt [b]\n\nx [rt [b]][] y\n\n${taken}\n`
    const json = carveToProseMirror(source, { engine })
    json.content[1].content[1].text = 'rst [b]'
    for (const options of [{ engine }, { engine, source }]) assert.match(serializeToCarve(json, options), /\(#rt-b-2\)/)
}
// The id of an include is not taken, and one in an unused footnote is.
for (const [source, address] of [
    ['= rt [b]\n\nx [rt [b]][] y\n\n{#rt-b}\n{{ inc.crv }}\n', 'rt-b'],
    ['= rt [b]\n\nx [rt [b]][] y\n\n[^n]: {#rt-b}\n  # Hello\n', 'rt-b-2'],
]) {
    const json = carveToProseMirror(source, { engine })
    json.content[1].content[1].text = 'rst [b]'
    for (const options of [{ engine }, { engine, source }]) assert.ok(serializeToCarve(json, options).includes(`](#${address})`), source)
}
// An abbreviation does not stand in the way of a link that lost its heading.
{
    const source = '= Head\n\nSee [Head][]\n\n{#zz}\nOther\n\n*[x]: abbr\n'
    const json = carveToProseMirror(source, { engine })
    json.content[0].content[0].text = 'New'
    for (const options of [{ engine }, { engine, source }]) assert.ok(serializeToCarve(json, options).includes('[Head](#Head)'))
}
{
    const json = carveToProseMirror('= `c [d]`\n\n*[x]: one\n*[y]: two\n\nx [`c [d]`][] y\n', { engine })
    const link = json.content.at(-1).content.find(({ marks }) => marks?.some(({ type }) => type === 'link'))
    link.text = 'new'
    link.marks = link.marks.filter(({ type }) => type === 'link')
    assert.ok(serializeToCarve(json, { engine }).endsWith('x [new](#c-d) y\n'))
}
// Refuses math, so a block with math is one that only the loaded source can spell, whatever the engine learns to write.
const withoutMath = { ...engine, write: (tree, settings) => {
    const loss = tree.children.flatMap((block, at) => (JSON.stringify(block).includes('"type":"math"') ? [{ code: 'structure-unspellable', path: `/children/${at}` }] : []))
    try {
        const saved = engine.write(tree, settings)
        if (loss.length === 0) return saved
    } catch (error) {
        loss.unshift(...error.diagnostics)
    }
    throw Object.assign(Error('loss'), { diagnostics: loss })
} }
// A link that becomes inline goes where its heading is now, also beside a block that only the loaded source can spell.
for (const other of ['', '\n$`q`\n']) {
    const source = `= rt [b]\n\nx [rt [b]][] y\n${other}`
    const json = carveToProseMirror(source, { engine })
    json.content[1].content[1].text = 'rst [b]'
    json.content.unshift({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'rt b' }] })
    for (const options of other ? [{ engine: withoutMath, source }] : [{ engine }, { engine, source }]) {
        const saved = serializeToCarve(json, options)
        assert.match(saved, /\[rst \[b\\?\]\]\(#rt-b-2\)/, saved)
        // A parser that refuses the question does not stop the save.
        const parse = (text, ...rest) => {
            if (text.endsWith('][]\n')) throw Error('too long')
            return engine.parse(text, ...rest)
        }
        assert.match(serializeToCarve(json, { ...options, engine: { ...options.engine, parse } }), /\(#rt-b\)/)
    }
}
// A heading in a footnote that nothing refers to any more is no target, also with the note in an unused snippet.
for (const snippet of ['', '\n{$s}: [^n]\n']) {
    const source = `{#original}\n= rt\n\nx [rt [^n]][] y\n\n[^n]: {#other}\n  # rt\n${snippet}`
    const json = carveToProseMirror(source, { engine })
    const at = json.content.findIndex(({ type }) => type === 'paragraph')
    const link = json.content[at].content.find(({ marks }) => marks?.some(({ type }) => type === 'link'))
    if (link?.marks.find(({ type }) => type === 'link').attrs.href === '#original') {
        json.content[at].content = json.content[at].content.filter((node) => node === link || !node.marks?.some(({ type }) => type === 'link'))
        link.text = 'edited'
        json.content.splice(json.content.findIndex(({ type }) => type === 'heading'), 1)
        assert.ok(!serializeToCarve(json, { engine }).includes('(#other)'))
    } else assert.fail('the name does not refer to the heading')
}
// One that the text still refers to changes nothing, however it is written.
for (const name of ['[^n]', '[^ n ]', '\\[^x [^n]']) {
    const source = `{#a}\n= rt${name.startsWith('\\') ? ' \\[^x' : ''}\n\nx [rt ${name}][] y\n\n[^n]: Hey\n`
    const json = JSON.parse(JSON.stringify(carveToProseMirror(source, { engine })).replace(/"text":"rt (\[\^x )?"/, '"text":"edited"').replace('"id":"a"', '"id":"b"'))
    for (const options of [{ engine }, { engine, source }]) assert.ok(serializeToCarve(json, options).includes('[edited[^n]](#b)'), serializeToCarve(json, options))
}
// A heading in an included file is a target too, at the address it has after the edit.
{
    const parse = { includes: () => ({ id: 'inc.crv', text: '= rt\n' }) }
    const json = carveToProseMirror('x [rt [^n]][] y\n\n[^n]: Hey\n\n{{ inc.crv }}\n', { engine, parse })
    json.content[0].content.find(({ text }) => text === 'rt ').text = 'edited'
    json.content.splice(1, 0, { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'rt!' }] })
    assert.ok(serializeToCarve(json, { engine, parse }).includes('[edited[^n]](#rt-2)'), serializeToCarve(json, { engine, parse }))
}
// The link keeps its heading when the notes are read in another order, which changes the addresses.
for (const [name, address] of [['`rt`', 'rt-2'], ['rt %%hello', 'rt-2'], ['rt![!](x)', 'rt']]) {
    const source = `x [rt [^n]][] y [^m]\n\n[^m]: see [^v]\n\n[^v]: [^n]\n\n  # rt\n\n[^n]: {#a}\n  # ${name}\n`
    const json = JSON.parse(JSON.stringify(carveToProseMirror(source, { engine })).replace('"text":"rt "', '"text":"edited"').replace(/,?"attrs":\{"id":"a"\}/, ''))
    json.content[0].content = json.content[0].content.filter(({ type, marks }) => type !== 'carveFootnoteRef' || !marks?.length)
    for (const options of [{ engine }, { engine, source }]) assert.ok(serializeToCarve(json, options).includes(`[edited](#${address})`), serializeToCarve(json, options))
}
// Two notes of one key in an included file, and a key that reads like a path, keep their headings apart.
for (const [included, note, address] of [['x [^m]\n\n[^m]: # rt\n\n[^m]: # Foo\n', 'Hey', 'rt'], ['', '> # rt\n\ny [^n/children/0]\n\n[^n/children/0]: # Other', 'rt']]) {
    const parse = { includes: () => ({ id: 'inc.crv', text: included || 'z\n' }) }
    const source = `x [rt [^n]][] y\n\n[^n]: ${note}\n\n{{ inc.crv }}\n`
    const json = carveToProseMirror(source, { engine, parse })
    json.content[0].content.find(({ text }) => text === 'rt ').text = 'edited'
    const saved = serializeToCarve(json, { engine, parse })
    assert.ok(saved.includes(`(#${address})`) && !saved.includes('#undefined'), saved)
}
// A reference to nothing whose name holds a note keeps showing as text: its edited text becomes its name.
for (const [source, text, line] of [
    ['x [foo [^n]][] y\n\n[^n]: Hey\n', 'edited', 'x [edited[^n]][] y'],
    ['x [foo [^n]][] y\n\n[^n]: Hey\n', ' edited', 'x [ edited[^n]][] y'],
    ['x [foo [^n]][] y\n\n[^n]: see [a][]\n\n[a]: /url\n', 'edited', 'x [edited[^n]][] y'],
    // A name that would find the heading is written as text.
    ['= edited\n\nx [foo [^n]][] y\n\n[^n]: Hey\n', 'edited', 'x \\[edited[^n]]\\[] y'],
]) {
    const json = JSON.parse(JSON.stringify(carveToProseMirror(source, { engine })).replace('"text":"foo "', `"text":${JSON.stringify(text)}`))
    for (const options of [{ engine }, { engine, source }]) {
        const saved = serializeToCarve(json, options)
        const paragraph = engine.parse(saved).children.find((block) => JSON.stringify(block).includes('"x '))
        assert.ok(saved.split('\n').includes(line), saved)
        assert.ok(!JSON.stringify(paragraph).includes('"href"'), saved)
    }
}
// More references to nothing: brackets without a note, two in one line, the parse settings of the host, and attributes.
for (const [source, edits, parse, line] of [
    ['x [foo [b]][] y\n', [['foo [b]', 'bar [b]']], {}, 'x [bar [b]][] y'],
    ['x [foo [^n]][] and [foo [^n]][] y\n\n[^n]: Hey\n', [['foo ', 'one'], ['foo ', 'two']], {}, 'x [one[^n]][] and [two[^n]][] y'],
    ['= edited\n\nx [foo [^n]][] y\n\n[^n]: Hey\n', [['foo ', 'edited']], { headingIds: 'off' }, 'x [edited[^n]][] y'],
    ['x [foo [^n]][] y\n\n[^n]: Hey\n\n{{ inc.crv }}\n', [['foo ', 'edited']], { includes: () => ({ id: 'inc.crv', text: '= edited\n' }) }, 'x \\[edited[^n]]\\[] y'],
    ['= edited\n\nx [foo [^n]][]{#hello .hi} y\n\n[^n]: Hey\n', [['foo ', 'edited']], {}, 'x \\[edited[^n]]\\[]{#hello .hi} y'],
    ['= edited\n\nx [foo [^n]][]{:en} y\n\n[^n]: Hey\n', [['foo ', 'edited']], {}, 'x \\[edited[^n]]\\[]{:en} y'],
    ['= edited\n\nx [foo [^n]][]{:} y\n\n[^n]: Hey\n', [['foo ', 'edited']], {}, 'x \\[edited[^n]]\\[]{:} y'],
    ['= edited\n\nx [foo [^n]][]{: .hi} y\n\n[^n]: Hey\n', [['foo ', 'edited']], {}, 'x \\[edited[^n]]\\[]{.hi :} y'],
    ['= edited\n\nx [foo [^n]][]{:en .hi} y\n\n[^n]: Hey\n', [['foo ', 'edited']], {}, 'x \\[edited[^n]]\\[]{.hi :en} y'],
]) {
    let json = JSON.stringify(carveToProseMirror(source, { engine, parse }))
    for (const [from, to] of edits) json = json.replace(`"text":${JSON.stringify(from)}`, `"text":${JSON.stringify(to)}`)
    for (const options of [{ engine, parse }, { engine, parse, source }]) {
        const saved = serializeToCarve(JSON.parse(json), options)
        const paragraph = engine.parse(saved, parse).children.find((block) => JSON.stringify(block).includes('"x '))
        assert.ok(saved.split('\n').includes(line), saved)
        assert.ok(!JSON.stringify(paragraph).includes('"href"'), saved)
    }
}
// A heading in an unused note finds nothing, and an included file is read as it is when saving.
{
    const source = 'x [foo [^n]][] y\n\n[^n]: Hey\n\n[^m]: # edited\n'
    const json = JSON.parse(JSON.stringify(carveToProseMirror(source, { engine })).replace('"text":"foo "', '"text":"edited"'))
    assert.ok(serializeToCarve(json, { engine }).startsWith('x [edited[^n]][] y\n'))
}
{
    let text = '= none\n'
    const parse = { includes: () => ({ id: 'i', text }) }
    const json = JSON.parse(JSON.stringify(carveToProseMirror('x [foo [b]][] y\n\n{{ i }}\n', { engine, parse })).replace('"text":"foo [b]"', '"text":"bar [b]"'))
    text = '= bar [b]\n'
    const saved = serializeToCarve(json, { engine, parse })
    assert.ok(!JSON.stringify(engine.parse(saved, parse).children[0]).includes('"href"'), saved)
}
// The whole saved document decides: a note that an included file refers to, a caption still to repair, a heading
// that a flattened name changes, and an unused note that cannot be written.
for (const [source, files, edits, expected, kept] of [
    ['x [foo [b]][] y\n\n{{ i }}\n\n[^m]: # bar [b]\n', 'Hi [^m]\n', [['foo [b]', 'bar [b]']], 'x \\[bar \\[b]]\\[] y', null],
    ['x [foo [b]][] y\n\n{{ c.js @code:js }}\n^ cap [baz [b]][] z\n', 'let a\n', [['foo [b]', 'bar [b]'], ['baz [b]', 'qux [b]']], 'x [bar [b]][] y', '^ cap [qux [b]][] z'],
    ['# Up [foo [b]][]\n\n# bar [b]\n\nx [baz [b]][] y\n', '', [['foo [b]', 'bar [b]'], ['baz [b]', 'Up [bar [b]][]']], null, null],
    ['x [foo [b]][] y\n\n# Head\n\n[^m]: [Head][]\n', '', [['foo [b]', 'bar [b]'], ['Head', 'Other']], null, null],
    ['x [foo [b]][] y\n\n{{ i }}\n\n[^m]: # bar [b]\n\n# Head\n\n[Head][]\n', 'Hi [^m]\n', [['foo [b]', 'bar [b]'], ['Head', 'Other']], null, null],
    ['# Up [foo [b]][]\n\n# bar [b]\n\nx [baz [b]][] y\n\n# Head\n\n[Head][]\n', '', [['foo [b]', 'bar [b]'], ['baz [b]', 'Up bar [b]'], ['Head', 'Other']], 'x [Up bar [b]][] y', null],
]) {
    const parse = { includes: (target) => ({ id: target.path ?? String(target), text: files }) }
    let json = JSON.stringify(carveToProseMirror(source, { engine, parse }))
    for (const [from, to] of edits) json = json.replace(`"text":${JSON.stringify(from)}`, `"text":${JSON.stringify(to)}`)
    const saved = serializeToCarve(JSON.parse(json), { engine, parse })
    const paragraph = engine.parse(saved, parse).children.find((block) => block.type === 'paragraph' && JSON.stringify(block).includes('"x '))
    assert.ok(!JSON.stringify(paragraph).includes('"href"'), saved)
    if (expected !== null) assert.ok(saved.split('\n').includes(expected), saved)
    if (kept !== null) assert.ok(saved.split('\n').includes(kept), saved)
}
// A no-break space is no space to a name.
{
    const json = carveToProseMirror('x ![a b][] y\n\n[a b]: /u\n', { engine })
    json.content[0].content.find(({ type }) => type === 'image').attrs.alt = 'a\u00a0b'
    assert.strictEqual(serializeToCarve(json, { engine }), 'x ![a\u00a0b][a b] y\n\n[a b]: /u\n')
}

// A reference that names a heading. With `source`, a save writes the edited paragraph without the heading.
{
    const heading = (change) => (editor) => {
        const { doc, tr } = editor.state
        doc.forEach((node, pos, index) => { if (index === 0) editor.view.dispatch(change(tr, pos, node)) })
    }
    const remove = heading((tr, pos, node) => tr.delete(pos, pos + node.nodeSize))
    const rename = heading((tr, pos, node) => tr.insertText('New', pos + 1, pos + node.nodeSize - 1))
    const newId = heading((tr, pos, node) => tr.setNodeAttribute(pos, 'carve', { ...node.attrs.carve, attrs: { id: 'b' } }))
    const typed = (editor) => { after(editor, 'end'); type(editor, 'Z') }
    for (const [source, edit, expected] of [
        ['# Head\n\nx [Head][] end\n', typed, '# Head\n\nx [Head][] endZ\n'],
        ['# Head\n\nx [t][Head] [t][r] end\n\n[r]: /u\n', typed, '# Head\n\nx [t][Head] [t][r] endZ\n\n[r]: /u\n'],
        ['# Head\n\n- [Head][]{.k} end\n', typed, '# Head\n\n- [Head][]{.k} endZ\n'],
        ['# Head\n\nx [Head][] end\n', remove, 'x [Head](#Head) end\n'],
        ['# Head\n\nx [*b* t][Head] end\n', remove, 'x [*b* t](#Head) end\n'],
        ['{id="my id"}\n# Head\n\nx [t][Head] end\n', remove, 'x [t](#my%20id) end\n'],
        ['# Head\n\nx [Head][] end\n', rename, '# New\n\nx [Head](#Head) end\n'],
        ['# Head\n\n# Head\n\nx [Head][] end\n', remove, '# Head\n\nx [Head][] end\n'],
        ['{#a}\n# Head\n\nx [t][Head] end\n', newId, '{#b}\n# Head\n\nx [t][Head] end\n'],
    ]) {
        for (const options of [{ engine }, { engine, source }]) {
            const editor = open(source)
            edit(editor)
            assert.strictEqual(serializeToCarve(editor.getJSON(), options).replace(/^=/gm, '#'), expected, `${source} ${options.source ? 'with' : 'without'} source`)
            editor.destroy()
        }
    }
    const saves = (source, edit, expected, settings = {}) => {
        for (const options of [{ engine, ...settings }, { engine, source, ...settings }]) {
            const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine, ...settings }) })
            edit(editor)
            assert.strictEqual(serializeToCarve(editor.getJSON(), options).replace(/^=/gm, '#'), expected)
            editor.destroy()
        }
    }
    // An address a host sets wins over the reference.
    const address = (editor) => {
        after(editor, 'Head', -1)
        editor.chain().extendMarkRange('link').updateAttributes('link', { href: 'https://new.example' }).run()
    }
    saves('x [Head][] y\n\n[Head]: /original\n', address, 'x [Head](https://new.example) y\n\n[Head]: /original\n')
    saves('Top\n\nx [Head][] y\n\n# Head\n', address, 'Top\n\nx [Head](https://new.example) y\n\n# Head\n')
    // A definition in an included file is not one of the document.
    saves('# Head\n\nx [Head][] y\n\n{{ inc.crv }}\n', remove, 'x [Head](#Head) y\n\n{{ inc.crv }}\n',
        { parse: { includes: () => ({ id: 'inc.crv', text: '[Head]: /other\n\nin [Head][] z\n' }) } })
    // Tiptap empties an address it does not allow, here on the way through its HTML. The reference stays.
    const throughHtml = (editor) => { editor.commands.setContent(editor.getHTML()) }
    saves('[T][k]\n\n[k]: doi:10.1000/foo\n', throughHtml, '[T][k]\n\n[k]: doi:10.1000/foo\n')
    // JSON from a kit that did not note the address: the source tells that it was not changed.
    {
        const source = '{#a}\n# Head\n\nx [t][Head] end\n'
        const editor = open(source)
        newId(editor)
        const old = JSON.parse(JSON.stringify(editor.getJSON(), (name, value) => (name === '$address' ? undefined : value)))
        assert.strictEqual(serializeToCarve(old, { engine, source }), '{#b}\n= Head\n\nx [t][Head] end\n')
        structuredClone(proseMirrorToTreeWithOrigins(editor.getJSON()))
        editor.destroy()
    }
    // The address in a link from a host's own mark can be its edit.
    {
        const mapping = { marks: { ref: {
            fromTree: (node) => (node.type === 'link' ? { type: 'ref', attrs: { link: { ...node, children: null } } } : null),
            toTree: (mark) => ({ ...mark.attrs.link }),
        } } }
        const source = '# Head\n\nx [t][Head] end\n'
        const json = JSON.parse(JSON.stringify(carveToProseMirror(source, { engine, mapping })).replace('"href":"#Head"', '"href":"/new"'))
        for (const options of [{ engine, mapping }, { engine, mapping, source }]) {
            assert.strictEqual(serializeToCarve(json, options).replace(/^=/gm, '#'), '# Head\n\nx [t](/new) end\n')
        }
    }
    // A host's mark can leave out the address of a reference, which follows from its key.
    {
        const mapping = { marks: { ref: {
            fromTree: (node) => (node.type === 'link' ? { type: 'ref', attrs: { key: node.key } } : null),
            toTree: (mark) => ({ type: 'link', key: mark.attrs.key, namespace: 'link', refForm: 'full' }),
        } } }
        const source = '\n\n# Head\n\nx [t][Head] end\n\n\n'
        assert.strictEqual(serializeToCarve(carveToProseMirror(source, { engine, mapping }), { engine, mapping, source }), source)
    }
    // An empty one is none either.
    {
        const mapping = { marks: { ref: {
            fromTree: (node) => (node.type === 'link' ? { type: 'ref', attrs: { link: { ...node, children: null } } } : null),
            toTree: (mark) => ({ ...mark.attrs.link, href: '' }),
        } } }
        const source = 'x [t][Head]\n\n[Head]: /path\n'
        for (const options of [{ engine, mapping }, { engine, mapping, source }]) assert.strictEqual(serializeToCarve(carveToProseMirror(source, { engine, mapping }), options), source)
    }
    // The host's parse options name a heading other than the writer does.
    {
        const parse = { headingIds: 'lower' }
        const json = JSON.parse(JSON.stringify(carveToProseMirror('{#old}\n# Head\n\nx [Head][]\n', { engine, parse })).replace('"attrs":{"id":"old"},', ''))
        assert.strictEqual(serializeToCarve(json, { engine, parse }), '= Head\n\nx [Head][]\n')
    }
    // An emptied address is none, for a reference without a definition too.
    {
        const json = JSON.parse(JSON.stringify(carveToProseMirror('x [k][]\n', { engine })).replace('"href":null', '"href":""'))
        assert.ok(JSON.stringify(json).includes('"href":""'))
        assert.strictEqual(serializeToCarve(json, { engine }), 'x [k][]\n')
    }
    // The caption of an include is the document's own.
    {
        const source = '# Head\n\n{{ a.js @code:js }}\n^ cap [Head][] end\n'
        const json = JSON.parse(JSON.stringify(carveToProseMirror(source, { engine })).replace('cap ', 'new '))
        assert.strictEqual(serializeToCarve(json, { engine, source }), source.replace('cap', 'new'))
        json.content.shift()
        assert.strictEqual(serializeToCarve(json, { engine, source }), '{{ a.js @code:js }}\n^ new [Head](#Head) end\n')
    }
    // The heading of a footnote counts while something refers to the note.
    for (const [source, saved] of [
        ['# Head\n\nx [Head][]\n\n[^n]: # Head\n', 'x [Head](#Head)\n\n[^n]: # Head\n'],
        ['{#a}\n# Head\n\nx [Head][] y[^n]\n\n[^n]: # Head\n', 'x [Head][] y[^n]\n\n[^n]: # Head\n'],
        ['{#a}\n# Head\n\nx [Head][] y[^n]\n\n[^n]: # Head\n\n[^n]: plain\n', 'x [Head][] y[^n]\n\n[^n]: # Head\n\n[^n]: plain\n'],
    ]) {
        const json = carveToProseMirror(source, { engine })
        json.content.shift()
        assert.strictEqual(serializeToCarve(json, { engine, source }), saved)
    }
    // A link with an id of the host, in a heading that stays.
    {
        const tree = engine.parse('# Head\n\n# See [Head][]\n')
        tree.children[1].children[1].id = 'mine'
        const json = treeToProseMirror(tree)
        json.content.shift()
        assert.strictEqual(serializeToCarve(json, { engine }), '= See [Head](#Head)\n')
    }
    // A name with brackets has no full reference.
    {
        const source = '# Array[0]\n\nx [Array[0]][]\n'
        const json = carveToProseMirror(source, { engine })
        json.content.shift()
        for (const options of [{ engine }, { engine, source }]) assert.strictEqual(serializeToCarve(json, options), 'x [Array[0]](#Array-0)\n')
    }
    // An abbreviation of the document does not get in the way.
    {
        const source = '# Head\n\nSee [Head][]\n\n*[x]: abbr\n'
        const json = carveToProseMirror(source, { engine })
        json.content.shift()
        for (const options of [{ engine }, { engine, source }]) assert.strictEqual(serializeToCarve(json, options), 'See [Head](#Head)\n\n*[x]: abbr\n')
    }
    // JSON of an older kit, in which Tiptap emptied an address it does not allow.
    {
        const source = '[T][k]\n\n[k]: doi:10.1000/foo\n'
        const json = JSON.parse(JSON.stringify(carveToProseMirror(source, { engine })).replace(/,"\$address":"[^"]*"/, '').replace(/"href":"doi:[^"]*"/, '"href":""'))
        assert.ok(!JSON.stringify(json.content[0]).includes('doi:'))
        for (const options of [{ engine }, { engine, source }]) assert.strictEqual(serializeToCarve(json, options), source)
    }
    // Another block that only the loaded source can spell does not keep the address from being saved.
    {
        const kept = '$`q`\n'
        const source = `# Head\n\nx [Head][]\n\n${kept}`
        const json = carveToProseMirror(source, { engine })
        json.content.shift()
        json.content[0].content[0].text = 'y '
        assert.strictEqual(serializeToCarve(json, { engine: withoutMath, source }), `y [Head](#Head)\n\n${kept}`)
        // A paragraph with a definition elsewhere still tells what its headings are.
        const defined = `{#a}\n# Head\n\nx [t][Head] [r][]\n\n[r]: /u\n\n${kept}`
        const other = JSON.parse(JSON.stringify(carveToProseMirror(defined, { engine })).replace('"id":"a"', '"id":"b"'))
        assert.strictEqual(serializeToCarve(other, { engine: withoutMath, source: defined }).replace('= Head', '# Head'), defined.replace('#a', '#b'))
        // A reference in the block without a spelling follows its heading too.
        const inside = `{#a}\n# Head\n\n[Head][] ${kept}`
        const moved = JSON.parse(JSON.stringify(carveToProseMirror(inside, { engine })).replace('"id":"a"', '"id":"b"'))
        assert.strictEqual(serializeToCarve(moved, { engine: withoutMath, source: inside }).replace('= Head', '# Head'), inside.replace('#a', '#b'))
        // Without its heading it stays as written there, and is inlined elsewhere.
        const both = `${inside}\nx [Head][]\n`
        const gone = carveToProseMirror(both, { engine })
        gone.content.shift()
        assert.strictEqual(serializeToCarve(gone, { engine: withoutMath, source: both }), both.replace('{#a}\n# Head\n\n', '').replace('x [Head][]', 'x [Head](#a)'))
        // A table with a line break in a cell has a spelling, so its reference is inlined too.
        const table = '{#a}\n# Head\n\n| [Head][] | b |\n+ | c\\ |\n+ | d |\n\nx [Head][]\n'
        const broken = carveToProseMirror(table, { engine })
        broken.content.shift()
        assert.strictEqual(serializeToCarve(broken, { engine, source: table }), '| [Head](#a) | b c\\ |\n+ | d |\n\nx [Head](#a)\n')
        // A reference whose other heading stands in a block without a spelling stays too.
        const two = `{#a}\n# Head\n\nx [Head][]\n\n> {#b}\n> # Head\n>\n${kept.trimEnd().replace(/^/gm, '> ')}\n`
        const rest = carveToProseMirror(two, { engine })
        rest.content.shift()
        assert.strictEqual(serializeToCarve(rest, { engine: withoutMath, source: two }), two.replace('{#a}\n# Head\n\n', ''))
        // A reference without an address gets one when a heading takes its name.
        const open = `# Old\n\nx [Head][]\n\n${kept}`
        const named = JSON.parse(JSON.stringify(carveToProseMirror(open, { engine })).replace('"text":"Old"', '"text":"Head"'))
        assert.strictEqual(serializeToCarve(named, { engine: withoutMath, source: open }).replace('= Head', '# Head'), open.replace('Old', 'Head'))
    }
    // Without a parser nothing tells whether the heading is still there.
    const editor = open('{#a}\n# Head\n\nx [t][Head] end\n')
    newId(editor)
    assert.throws(() => serializeToCarve(editor.getJSON(), { engine: { write: engine.write } }), /loss/)
    editor.destroy()
}

for (const [name, source, edit, expected] of [
    // Tiptap copies the attributes of what the selection stands in: the document, a list, a code block.
    ['heading over everything', 'Hello *b*.\n\nTwo\n', all('toggleHeading', { level: 1 }), '= Hello *b*.\n\n= Two\n'],
    ['paragraph over everything', '= One\n\nTwo\n', all('setParagraph'), 'One\n\nTwo\n'],
    ['code block over everything', 'One\n\nTwo\n', all('toggleCodeBlock'), '```\nOne\n```\n\n```\nTwo\n```\n'],
    ['a tab of a code group turned into text', '::: code-group\n```js [A]\na\n```\n:::\n', (editor) => {
        after(editor, 'a')
        editor.commands.toggleCodeBlock()
    }, '::: code-group\na\n:::\n'],
    ['a raw block turned into a heading', '```=html\nx\n```\n', (editor) => {
        editor.commands.setNodeSelection(0)
        assert.strictEqual(editor.commands.setHeading({ level: 2 }), false)
    }, '```=html\nx\n```\n'],
    ['a heading over a selected list item', '{#l}\n- One\n- Two\n', (editor) => {
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 1)))
        editor.commands.setHeading({ level: 2 })
    }, null],

    // A command over several blocks leaves metadata, hidden comments and raw source alone.
    ['a heading over frontmatter', '---\ntitle: T\n---\n\nBody\n', all('toggleHeading', { level: 2 }), '---\ntitle: T\n---\n\n== Body\n'],
    ['a list over frontmatter', '---\ntitle: T\n---\n\nBody\n', all('toggleBulletList'), '---\ntitle: T\n---\n\n- Body\n'],
    ['a list over a footnote', '[^1]: foo\n\nA[^1]\n', all('toggleOrderedList'), '[^1]: foo\n\n. A[^1]\n'],
    ['a paragraph over a comment', '%% hidden\n\n= Body\n', all('setParagraph'), '%% hidden\n\nBody\n'],
    ['a list over a comment', '%% hidden\n\nBody\n', all('toggleTaskList'), '%% hidden\n\n- [ ] Body\n'],
    ['a heading over raw source', 'A\n\n```=html\n<b>\n```\n', all('setHeading', { level: 1 }), '= A\n\n```=html\n<b>\n```\n'],

    ['a heading over frontmatter and a comment alone', '---\ntitle: T\n---\n\n%% hidden\n\nBody\n', (editor) => {
        const end = editor.state.doc.child(0).nodeSize + editor.state.doc.child(1).nodeSize - 1
        editor.commands.setTextSelection({ from: 1, to: end })
        editor.commands.setHeading({ level: 2 })
        editor.commands.toggleBulletList()
    }, '---\ntitle: T\n---\n\n%% hidden\n\nBody\n'],

    ['a code block over text before a comment', 'Hello\n\n%% hidden\n', all('toggleCodeBlock'), '```\nHello\n```\n\n%% hidden\n'],
    ['a heading toggled twice around a comment', 'One\n\n%% hidden\n\nTwo\n', (editor) => {
        for (let i = 0; i < 2; i++) editor.chain().selectAll().toggleHeading({ level: 2 }).run()
    }, 'One\n\n%% hidden\n\nTwo\n'],
    ['a code block toggled twice around a comment', 'One\n\n%% hidden\n\nTwo\n', (editor) => {
        for (let i = 0; i < 2; i++) editor.chain().selectAll().toggleCodeBlock().run()
    }, 'One\n\n%% hidden\n\nTwo\n'],
    ['a heading over blocks with ids', '{#a .p}\nOne\n\n{#b}\nTwo\n', all('toggleHeading', { level: 2 }), '{#a .p}\n== One\n\n{#b}\n== Two\n'],
    ['a paragraph over blocks with ids', '---\ntitle: T\n---\n\n{#a .p}\nOne\n\n{#b}\n= Two\n', all('setParagraph'), '---\ntitle: T\n---\n\n{#a .p}\nOne\n\n{#b}\nTwo\n'],
    ['a heading toggled twice beside a list', '%% hidden\n\nBody\n\n- Item\n', (editor) => {
        for (let i = 0; i < 2; i++) editor.chain().selectAll().toggleHeading({ level: 2 }).run()
    }, '%% hidden\n\nBody\n\n- Item\n'],
    ['a heading over a comment and a rule', '%% hidden\n\n***\n', all('setHeading', { level: 1 }), '%% hidden\n\n***\n'],
    ['a list over frontmatter and a link definition', '---\ntitle: T\n---\n\n[r]: https://x\n', all('toggleBulletList'), '---\ntitle: T\n---\n\n[r]: https://x\n'],

    // Frontmatter and definitions stand only in the document.
    ['a captioned quote left with only a definition', '[r]: https://x\n\n> Text\n^ Caption\n\n[a][r]\n', (editor) => {
        const definition = editor.state.doc.child(0)
        let at = 0
        editor.state.doc.descendants((node, pos) => { if (node.textContent === 'Text' && node.type.name === 'paragraph') at = pos })
        editor.view.dispatch(editor.state.tr.replaceWith(at, at + 6, definition).delete(0, definition.nodeSize))
    }, '>\n^ Caption\n\n[r]: https://x\n\n[a][r]\n'],
    ['a quote around frontmatter alone', '---\ntitle: T\n---\n\nBody\n', (editor) => {
        editor.commands.setNodeSelection(0)
        editor.commands.toggleBlockquote()
    }, '---\ntitle: T\n---\n\nBody\n'],
    ['a quote around spelled-out frontmatter', '---yaml\ntitle: T\n---\n\nBody\n', all('toggleBlockquote'), '---yaml\ntitle: T\n---\n\n> Body\n'],
    ['a quote around frontmatter', '---\ntitle: T\n---\n\nBody\n', all('toggleBlockquote'), '---\ntitle: T\n---\n\n> Body\n'],
    ['a quote around a later metadata block', 'Body\n\n---yaml\na: b\n---\n', (editor) => {
        editor.commands.setNodeSelection(editor.state.doc.firstChild.nodeSize)
        editor.commands.wrapIn('blockquote')
    }, 'Body\n\n---yaml\na: b\n---\n'],
    ['a quote around a footnote', 'Note[^1].\n\n[^1]: Foot.\n', all('toggleBlockquote'), '> Note[^1].\n\n[^1]: Foot.\n'],
    ['a list over a link definition', 'See [a][r].\n\n[r]: https://r.x\n', all('toggleBulletList'), '- See [a][r].\n\n[r]: https://r.x\n'],

    ['a quote around the first of two definitions with one label', '[r]: https://first\n\n[r]: https://second\n\n[Hi][r]\n', (editor) => {
        editor.commands.setNodeSelection(0)
        editor.commands.wrapIn('blockquote')
    }, '[r]: https://first\n\n[r]: https://second\n\n[Hi][r]\n'],

    ['an emptied list item between two definitions', 'Para\n\n[r]: https://first\n\nMid\n\n[r]: https://second\n\n[Hi][r]\n', (editor) => {
        editor.chain().selectAll().toggleBulletList().run()
        after(editor, 'Mid')
        const { $from } = editor.state.selection
        editor.commands.deleteRange({ from: $from.start(), to: $from.end() })
    }, '- Para\n- [Hi][r]\n\n[r]: https://first\n\n[r]: https://second\n'],

    // Blocks an edit leaves without content are not written.
    ['an empty heading', 'One\n', (editor) => {
        after(editor, 'One')
        editor.commands.splitBlock()
        editor.commands.toggleHeading({ level: 2 })
    }, 'One\n'],
    ['a paragraph with only a space', 'One\n', (editor) => {
        after(editor, 'One')
        editor.commands.splitBlock()
        type(editor, ' ')
    }, 'One\n'],
    ['an emptied footnote', 'Note[^1].\n\n[^1]: Foot.\n', (editor) => {
        after(editor, 'Foot.')
        const { $from } = editor.state.selection
        editor.commands.deleteRange({ from: $from.start(), to: $from.end() })
    }, 'Note[^1].\n'],
    ['a definition without its term', 'A\n\n:: Term\n: One\n\n:: Other\n: Two\n', (editor) => {
        editor.commands.setTextSelection({ from: 2, to: 9 })
        editor.commands.deleteSelection()
    }, null],

    ['a term emptied before a comment', ':: A\n\n%% between\n\n:: B\n: shared\n', (editor) => {
        after(editor, 'A')
        const { $from } = editor.state.selection
        editor.commands.deleteRange({ from: $from.start(), to: $from.end() })
    }, '%% between\n\n:: B\n: shared\n'],
    ['a term emptied before its commented description', ':: A\n: One\n\n:: B\n\n%% note\n: Two\n', (editor) => {
        after(editor, 'B')
        const { $from } = editor.state.selection
        editor.commands.deleteRange({ from: $from.start(), to: $from.end() })
    }, ':: A\n: One\n\n%%%\nnote\n%%%\n\nTwo\n'],
    ['another block edited beside a list that ends in a comment', ':: A\n\n%% tail\n\n= End\n', (editor) => {
        after(editor, 'End')
        type(editor, '!')
    }, ':: A\n\n%% tail\n\n= End!\n'],
    ['a footnote whose only term was deleted', 'A[^n]\n\n[^n]: :: term\n', (editor) => {
        after(editor, 'term')
        const { $from } = editor.state.selection
        editor.commands.deleteRange({ from: $from.start(), to: $from.end() })
    }, 'A[^n]\n'],
    ['a term emptied behind a comment', ':: A\n\n%% note\n\n:: B\n: shared\n', (editor) => {
        after(editor, 'B')
        const { $from } = editor.state.selection
        editor.commands.deleteRange({ from: $from.start(), to: $from.end() })
    }, ':: A\n\n%% note\n: shared\n'],
    ['a description emptied between two terms', ':: A\n: foo\n\n:: B\n: bar\n', (editor) => {
        after(editor, 'foo')
        const { $from } = editor.state.selection
        editor.commands.deleteRange({ from: $from.start(), to: $from.end() })
    }, ':: A\n\n\n\n:: B\n: bar\n'],
    ['a term emptied in the middle of a definition list', ':: A\n: One\n\n:: B\n: Two\n\n:: C\n: Three\n', (editor) => {
        after(editor, 'B')
        const { $from } = editor.state.selection
        editor.commands.deleteRange({ from: $from.start(), to: $from.end() })
    }, ':: A\n: One\n\nTwo\n\n:: C\n: Three\n'],

    // Spaces where Carve has none.
    ['a space typed at the start of a paragraph', 'One\n', (editor) => {
        editor.commands.setTextSelection(1)
        type(editor, ' ')
    }, 'One\n'],
    ['a space typed at the start of a new table cell', '|= A |\n| a |\n', (editor) => {
        after(editor, 'a')
        editor.commands.addRowAfter()
        editor.commands.goToNextCell()
        type(editor, ' text')
    }, '|= A |\n| a |\n| text |\n'],
    ['a space typed at the end of a title', '::: note "News"\nx\n:::\n', (editor) => {
        after(editor, 'News')
        type(editor, ' ')
    }, '::: note "News"\nx\n:::\n'],
    ['a space typed at the end of a table cell', '|= A |= B |\n| a | b |\n', (editor) => {
        after(editor, 'a')
        type(editor, ' ')
    }, '|= A |= B |\n| a | b |\n'],
    ['a space in front of bold text in an aligned table', '|= A |={>} B |\n| *a* | b |\n', (editor) => {
        after(editor, 'A')
        editor.commands.goToNextCell()
        editor.commands.goToNextCell()
        editor.view.dispatch(editor.state.tr.insert(editor.state.selection.from, editor.schema.text(' ')))
    }, '|= A |={>} B |\n| *a* | b |\n'],
    ['a data table cell that was loaded with a space', '{table}\n```csv\nA,B\na ,b\n```\n', (editor) => {
        after(editor, 'b')
        type(editor, 'x')
    }, '{table}\n```csv\nA,B\na ,bx\n```\n'],
    ['a space behind a hard break inside a mark', '{+a\\\nb+}\n', (editor) => {
        editor.view.dispatch(editor.state.tr.insertText(' ', 3))
    }, '{+a\\\nb+}\n'],
    ['a space typed at the end of a comment', '%% note\n', (editor) => {
        write(editor, 'note ')
    }, '%% note\n'],

    // A line comment must not swallow what an edit puts behind it.
    ['a mark around a line comment', 'Text %% tail\n', all('toggleHighlight'), '{=Text{% tail %}=}\n'],
    ['a mark around a line comment that holds a closing brace', 'Text %% tail %} x\n', all('toggleHighlight'), '{=Text{% tail % } x %}=}\n'],
    ['text joined behind a line comment', 'Text %% tail\n\nMore\n', (editor) => {
        editor.commands.setTextSelection(editor.state.doc.firstChild.nodeSize + 1)
        editor.commands.joinBackward()
    }, 'Text{% tail %}More\n'],
    ['the text before a line comment deleted', 'Text %% tail\n', (editor) => {
        editor.commands.deleteRange({ from: 1, to: 5 })
    }, '{% tail %}\n'],
    ['a list made of the paragraph before a comment', 'One\n\n%% note\n\nTwo\n', (editor) => {
        after(editor, 'One')
        editor.commands.toggleBulletList()
    }, '- One\n\n%%%\nnote\n%%%\n\nTwo\n'],
    ['a second line typed into a comment', '%% note\n', (editor) => {
        write(editor, 'note\nmore')
    }, '%%%\nnote\nmore\n%%%\n'],

    // A reference outlives its definition.
    ['a link whose definition was deleted', 'See [a][r].\n\n[r]: https://r.x\n\nEnd\n', (editor) => {
        const at = editor.state.doc.firstChild.nodeSize
        editor.commands.deleteRange({ from: at, to: at + editor.state.doc.child(1).nodeSize })
    }, 'See [a](https://r.x).\n\nEnd\n'],
    ['a fragment link whose definition was deleted', '[r]: #target\n\nSee [a][r] and [r].\n', (editor) => {
        editor.commands.deleteRange({ from: 0, to: editor.state.doc.firstChild.nodeSize })
    }, 'See [a](#target) and [r](#target).\n'],
    ['a heading label whose definition was deleted', '[Head]: #other\n\n= Head\n\n[Head]\n', (editor) => {
        editor.commands.deleteRange({ from: 0, to: editor.state.doc.firstChild.nodeSize })
    }, '= Head\n\n[Head](#other)\n'],
    ['a reference to a heading with a footnote', '= Hello[^1]\n\n[Hello][]\n\n[^1]: Note.\n\nEnd\n', (editor) => {
        after(editor, 'End')
        type(editor, '!')
    }, '= Hello[^1]\n\n[Hello][]\n\n[^1]: Note.\n\nEnd!\n'],
    ['a heading reference beside another edit', '= My *Head*\n\nSee [My Head].\n', (editor) => {
        after(editor, 'See')
        type(editor, ' also')
    }, '= My *Head*\n\nSee also [My Head].\n'],
    ['a space in place of the text before a comment', 'Text %% tail\n', (editor) => {
        editor.view.dispatch(editor.state.tr.insertText(' ', 1, 5))
    }, '{% tail %}\n'],
    ['text typed behind the comment of a caption', '> Q\n^ %% tail\n', (editor) => {
        editor.commands.setTextSelection(editor.state.doc.content.size - 3)
        type(editor, 'more')
    }, '> Q\n^ {% tail %}more\n'],
    ['a space in place of the first line', 'One\nTwo\n', (editor) => {
        editor.view.dispatch(editor.state.tr.insertText(' ', 1, 4))
    }, 'Two\n'],
    ['a space in place of the last line', 'One\nTwo\n', (editor) => {
        const { size } = editor.state.doc.firstChild.content
        editor.view.dispatch(editor.state.tr.insertText(' ', size - 2, size + 1))
    }, 'One\n'],
    ['a space in place of a line between two', 'One\nTwo\nThree\n', (editor) => {
        after(editor, 'Two')
        const { from } = editor.state.selection
        editor.view.dispatch(editor.state.tr.insertText(' ', from - 3, from))
    }, 'One\nThree\n'],
    ['an image in a caption whose definition was deleted', '> q\n^ ![img][r]\n\n[r]: /url\n', (editor) => {
        const at = editor.state.doc.child(0).nodeSize
        editor.commands.deleteRange({ from: at, to: at + editor.state.doc.child(1).nodeSize })
    }, '> q\n^ ![img](/url)\n'],
    ['an image whose definition was deleted', '![a][two\nwords]\n\n[two words]: /url\n\nEnd\n', (editor) => {
        const at = editor.state.doc.firstChild.nodeSize
        editor.commands.deleteRange({ from: at, to: at + editor.state.doc.child(1).nodeSize })
    }, '![a](/url)\n\nEnd\n'],
    ['a caption whose text before a comment was deleted', '> Q\n^ X %% tail %} x\n', (editor) => {
        after(editor, 'X')
        const at = editor.state.selection.from
        editor.commands.deleteRange({ from: at - 1, to: at })
    }, '> Q\n^ %% tail %} x\n'],
    ['an abbreviation whose definition was deleted', 'HTML it is.\n\n*[HTML]: Hyper\n\nEnd\n', (editor) => {
        const at = editor.state.doc.firstChild.nodeSize
        editor.commands.deleteRange({ from: at, to: at + editor.state.doc.child(1).nodeSize })
    }, 'HTML it is.\n\nEnd\n'],

    ['a definition used inside a block kept whole', '*[HTML]: Hyper\n\n::box[HTML]\n\nEnd\n', (editor) => {
        editor.commands.deleteRange({ from: 0, to: editor.state.doc.firstChild.nodeSize })
    }, '::box[HTML]\n\nEnd\n'],
    // Code over mixed content.
    ['code over text beside code', '`x` b `y`{.c}\n', all('toggleCode'), '`x b y`{.c}\n'],
    ['code over quotes and a dash', 'a "b" -- c\n', all('toggleCode'), '`a "b" -- c`\n'],
    ['code over bold text with code', 'a *b `x` c* d\n', all('toggleCode'), '`a `*`b x c`*` d`\n'],
    ['code over a formula between words', 'a $`x^2` c\n', all('toggleCode'), '`a `$`x^2` `c`\n'],
    ['code over a formula and the text right behind it', '$`x`b\n', all('toggleCode'), '$`x`{%%}`b`\n'],
    ['code over a formula, literal text and raw text', '$`x`b!`y`c`z`{=html}\n', all('toggleCode'), '$`x`{%%}`b`!`y`{%%}`c`{%%}`z`{=html}\n'],
    ['code over an admonition title', '::: note "a `b` c"\nBody\n:::\n', all('toggleCode'), '::: note "`a b c`"\n`Body`\n:::\n'],

    ['text typed behind a line comment in a title', '::: note "Title %% hi"\nB\n:::\n', (editor) => {
        editor.view.dispatch(editor.state.tr.insert(editor.state.doc.firstChild.firstChild.nodeSize, editor.schema.text('new')))
    }, '::: note "Title{% hi %}new"\nB\n:::\n'],
    ['a space typed behind a line comment in a title', '::: note "Title %% foo %} bar"\nB\n:::\n', (editor) => {
        editor.view.dispatch(editor.state.tr.insert(editor.state.doc.firstChild.firstChild.nodeSize, editor.schema.text(' ')))
    }, '::: note "Title %% foo %} bar"\nB\n:::\n'],
    ['a space typed behind a line comment in a paragraph', 'One %% foo %} bar\n', (editor) => {
        editor.view.dispatch(editor.state.tr.insert(editor.state.doc.firstChild.nodeSize - 1, editor.schema.text(' ')))
    }, 'One %% foo %} bar\n'],
    ['spaces typed in a CSV cell', '{table}\n```csv\nA,B\na,b\n```\n', (editor) => {
        after(editor, 'a')
        type(editor, ' ')
        after(editor, 'A')
        type(editor, ' ')
    }, '{table}\n```csv\nA ,B\na ,b\n```\n'],
    ['a CSV table that bold text turns into a pipe table', '{table}\n```csv\nA,B\na,b\n```\n', (editor) => {
        after(editor, 'a')
        type(editor, ' ')
        let at
        editor.state.doc.descendants((node, pos) => { if (node.text === 'B') at = pos })
        editor.chain().setTextSelection({ from: at, to: at + 1 }).toggleBold().run()
    }, '|= A |= *B* |\n| a | b |\n'],
    ['a space typed in a captioned CSV table', '{table}\n```csv\nA,B\na,b\n```\n^ Prices\n', (editor) => {
        after(editor, 'a')
        type(editor, ' ')
    }, '{table}\n```csv\nA,B\na ,b\n```\n^ Prices\n'],
    ['bold text in a CSV table that was saved with a space', '{table}\n```csv\nA,B\n a,b\n```\n', (editor) => {
        let at
        editor.state.doc.descendants((node, pos) => { if (node.text === 'B') at = pos })
        editor.chain().setTextSelection({ from: at, to: at + 1 }).toggleBold().run()
    }, '|= A |= *B* |\n| a | b |\n'],
    ['a space typed in a CSV table with a spare count key', '{table body-header-rows=1}\n```csv\nA,B\na,b\n```\n', (editor) => {
        after(editor, 'a')
        type(editor, ' ')
    }, '{table body-header-rows=1}\n```csv\nA,B\na ,b\n```\n'],
    ['a pipe table whose title names a CSV fence', '{title="Use ```csv here"}\n|= A |\n| a |\n', (editor) => {
        after(editor, 'a')
        type(editor, ' ')
    }, '{title="Use ```csv here"}\n|= A |\n| a |\n'],
    ['a space typed in front of a line comment in a title', '::: note "Title %% hi"\nB\n:::\n', (editor) => {
        after(editor, 'Title')
        type(editor, ' ')
    }, '::: note "Title %% hi"\nB\n:::\n'],
    ['a space typed between bold text and a line comment', 'One *two* %% hi\n', (editor) => {
        const at = editor.state.doc.firstChild.nodeSize - 2
        editor.view.dispatch(editor.state.tr.insert(at, editor.schema.text(' ')))
    }, 'One *two* %% hi\n'],
    ['a second line in a comment behind a list', '- a\n\n\n{.c}\n%% x\n- b\n', (editor) => {
        write(editor, 'x\ny')
    }, '- a\n\n%%%\nx\ny\n%%%\n\n\n\n{.c}\n- b\n'],

    // A tag or mention ends where a word goes on.
    ['a letter typed behind a tag', 'a #tag b\n', (editor) => {
        editor.view.dispatch(editor.state.tr.insertText('s', 4))
    }, 'a #tag{%%}s b\n'],
    ['a letter typed behind a mention', '@me\n', (editor) => {
        editor.view.dispatch(editor.state.tr.insertText('s', 2))
    }, '@me{%%}s\n'],
    ['the space deleted between words, a tag, a mention and a symbol', 'a #tag @me :smile: b\n', (editor) => {
        for (const at of [6, 4, 2]) editor.view.dispatch(editor.state.tr.delete(at, at + 1))
    }, 'a#tag@me:smile: b\n'],
    ['a space typed before code at the start of a wrapped line', 'a\n`b`\n', (editor) => {
        editor.view.dispatch(editor.state.tr.insertText(' ', 3))
    }, 'a\n`b`\n'],

    ['code over a tag with a dash behind it', 'a #tag-- b\n', all('toggleCode'), '`a `#tag`-- b`\n'],
    ['the space deleted between a tag and a dash', '#tag --b\n', (editor) => {
        editor.view.dispatch(editor.state.tr.delete(2, 3))
    }, '#tag{%%}--b\n'],
    ['the space deleted between a tag and a dash before a dot', '#tag --.com\n', (editor) => {
        editor.view.dispatch(editor.state.tr.delete(2, 3))
    }, '#tag{%%}--.com\n'],
    ['a letter behind a tag, after a tag with a dash and two dots', '#tag--..com #other foo\n', (editor) => {
        editor.state.doc.descendants((node, pos) => {
            if (node.text === ' foo') editor.view.dispatch(editor.state.tr.delete(pos, pos + 1))
        })
    }, '#tag--..com #other{%%}foo\n'],
    ['the space deleted between a tag and four hyphens', '#tag ----com\n', (editor) => {
        editor.view.dispatch(editor.state.tr.delete(2, 3))
    }, '#tag{%%}----com\n'],
    ['the space deleted between a tag and a dash before an accented letter', '#tag --..é\n', (editor) => {
        editor.view.dispatch(editor.state.tr.delete(2, 3))
    }, '#tag{%%}--..é\n'],
    ['a letter behind a tag, after a quote behind a no-break space', 'a\\ "b" #tag foo\n', (editor) => {
        editor.state.doc.descendants((node, pos) => {
            if (node.text === ' foo') editor.view.dispatch(editor.state.tr.delete(pos, pos + 1))
        })
    }, 'a\\ "b" #tag{%%}foo\n'],
    // carve-js escapes one hyphen or both, depending on its version.
    ['a letter behind a tag, after an underline that ends in an escaped hyphen', '{_a #tag-\\-_} #other foo\n', (editor) => {
        editor.state.doc.descendants((node, pos) => {
            if (node.text === ' foo') editor.view.dispatch(editor.state.tr.delete(pos, pos + 1))
        })
    }, (out) => assert.ok(engine.treesEqual(engine.parse(out), engine.parse('{_a #tag-\\-_} #other{%%}foo\n')), out)],
    ['underline over text that ends in a tag', 'a #tag\n', all('toggleUnderline'), '{_a #tag{%%}_}\n'],
    ['code behind a formula with attributes', 'a $`x`{.c}  b\n', all('toggleCode'), '`a `$`x`{.c}`  b`\n'],

    // A quote turns with the text beside it.
    ['the space deleted before a quoted word', 'say "hi" now\n', (editor) => {
        editor.view.dispatch(editor.state.tr.delete(4, 5))
    }, 'say"hi" now\n'],
    ['a letter typed before a single quote', "it's 'so' ok\n", (editor) => {
        editor.view.dispatch(editor.state.tr.insertText('x', 6))
    }, "it's x'so' ok\n"],
    ['a quoted word deleted', 'say "hi" now\n', (editor) => {
        editor.view.dispatch(editor.state.tr.delete(6, 8))
    }, 'say "" now\n'],
    ['a space typed inside a contraction', "it's\n", (editor) => {
        editor.view.dispatch(editor.state.tr.insertText(' ', 3))
    }, "it 's\n"],

    // An abbreviation is a whole word.
    ['a letter typed behind an abbreviation', 'HTML it\n\n*[HTML]: Hyper\n', (editor) => {
        editor.view.dispatch(editor.state.tr.insertText('x', 2))
    }, 'HTMLx it\n\n*[HTML]: Hyper\n'],
    ['a letter typed behind a linked abbreviation', '- [HTML](u) it\n\n*[HTML]: Hyper\n', (editor) => {
        let at = 0
        editor.state.doc.descendants((node, pos) => { if (node.type.name === 'carveInline') at = pos + 1 })
        editor.view.dispatch(editor.state.tr.insert(at, editor.schema.text('x')))
    }, '- [HTML](u)x it\n\n*[HTML]: Hyper\n'],
    ['a dash typed behind an abbreviation', 'HTML it\n\n*[HTML]: Hyper\n', (editor) => {
        editor.view.dispatch(editor.state.tr.insertText('-', 2))
    }, 'HTML- it\n\n*[HTML]: Hyper\n'],
    ['a hard break inside a line of verse', '::: |\nline one\nline two\n:::\n', (editor) => {
        after(editor, 'line')
        editor.commands.setHardBreak()
    }, '::: |\nline\n one\nline two\n:::\n'],
    ['an image in place of a caption', '> Quote\n^ Cap\n', (editor) => {
        after(editor, 'Cap')
        const { $from } = editor.state.selection
        editor.chain().setTextSelection({ from: $from.start(), to: $from.end() }).setImage({ src: 'p.png', alt: 'p' }).run()
    }, '> Quote\n^ ![p](p.png)\n'],
    ['a hard break behind spaces in a line of verse', '::: |\nline   one\n:::\n', (editor) => {
        after(editor, 'line   ')
        editor.commands.setHardBreak()
    }, '::: |\nline   \\\none\n:::\n'],
    ['a rule in place of a captioned image', '![a](a.png)\n^ The cap\n', (editor) => {
        editor.commands.setTextSelection(2)
        editor.commands.setHorizontalRule()
    }, null],
]) {
    const editor = open(source)
    edit(editor)
    const tree = proseMirrorToTree(editor.getJSON())
    engine.validateTree(tree)
    const out = serializeToCarve(editor.getJSON(), { engine, source })
    if (typeof expected === 'function') expected(out)
    else if (expected !== null) assert.strictEqual(out, expected, name)
    editor.destroy()
}

// A block a host maps itself keeps its caption when an edit happens elsewhere.
{
    const panel = TiptapNode.create({ name: 'panel', group: 'block', atom: true, addAttributes: () => ({ value: { default: '' } }), renderHTML: () => ['div'] })
    const mapping = { nodes: { panel: {
        fromTree: (node) => node.type === 'code_block' ? { type: 'panel', attrs: { value: node.value } } : null,
        toTree: (node) => ({ type: 'code_block', value: node.attrs.value }),
    } } }
    const source = '```\nx\n```\n^ Cap\n\nAfter\n'
    const editor = new Editor({ element: document.createElement('div'), extensions: [CarveKit, panel], content: carveToProseMirror(source, { engine, mapping }) })
    after(editor, 'After')
    type(editor, '!')
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine, mapping, source }), '```\nx\n```\n^ Cap\n\nAfter!\n')
    editor.destroy()
}

// A host may hand over frozen nodes and reactive trees.
{
    const fixed = Object.freeze({ type: 'paragraph', children: Object.freeze([{ type: 'text', value: 'x' }]) })
    const mapping = { nodes: { fixed: { toTree: () => fixed } } }
    assert.strictEqual(proseMirrorToTree({ type: 'doc', content: [{ type: 'fixed' }] }, { mapping }).children[0].children[0].value, 'x')
    const inline = { nodes: { fixed: { toTree: () => Object.freeze({ type: 'text', value: ' x' }) } } }
    assert.strictEqual(proseMirrorToTree({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'fixed' }] }] }, { mapping: inline }).children[0].children[0].value, 'x')
    const frozen = { nodes: { fixed: { toTree: () => Object.freeze({ type: 'text', value: 'Title ' }) }, note: { toTree: () => Object.freeze({ type: 'comment', form: 'line', value: 'c' }) } } }
    const list = treeToProseMirror(engine.parse('- a\n')).content[0]
    const held = proseMirrorToTree({ type: 'doc', content: [
        { type: 'carveAdmonition', attrs: { kind: 'note' }, content: [{ type: 'carveTitle', content: [{ type: 'fixed' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] },
        list, { type: 'note' },
    ] }, { mapping: frozen }).children
    assert.strictEqual(held[0].title[0].value, 'Title')
    assert.strictEqual(held[2].form, 'block')
    const reactive = (value) => value !== null && typeof value === 'object' ? new Proxy(value, { get: (target, key) => reactive(target[key]) }) : value
    const tree = engine.parse('Text *x* here %% c\n')
    assert.ok(engine.treesEqual(proseMirrorToTree(treeToProseMirror(reactive(tree))), tree))
}

// Saving never writes to what a host mapping returns, and a nested frozen node can still be normalized.
{
    const value = { type: 'text', value: ' x' }
    const bold = Object.freeze({ type: 'strong', children: Object.freeze([Object.freeze({ type: 'comment', form: 'line', value: 'c' })]) })
    const mapping = { nodes: { held: { toTree: (pm) => pm.attrs.node, ignoredAttributes: ['node'] } } }
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'held', attrs: { node: value } }, { type: 'held', attrs: { node: bold } }] }] }
    const [text, strong] = proseMirrorToTree(doc, { mapping }).children[0].children
    assert.deepStrictEqual([text.value, strong.children[0].form], ['x', 'braced'])
    assert.strictEqual(value.value, ' x')
}

// Both halves of a split definition list point at the list in the editor.
{
    const doc = treeToProseMirror(engine.parse(':: A\n: foo\n\n:: B\n: bar\n'))
    doc.content[0].content[1].content[0].content = []
    const { tree, pointers } = proseMirrorToTreeWithOrigins(doc)
    assert.strictEqual(tree.children.length, 2)
    assert.deepStrictEqual([0, 1].map((at) => pointers[`/children/${at}`]), ['/content/0', '/content/0'])
}

// A definition in an included file does not stand in for one the document lost; the document's serves the file (C2-N-054).
{
    const file = engine.parse('[a][r]\n\n[r]: https://in\n').children
    const outer = engine.parse('[r]: https://out\n\n[b][r]\n').children
    const held = { nodes: { file: { toTree: (pm, { blocks }) => ({ type: 'include', target: 'x.crv', attrs: undefined, children: blocks(pm.content) }) } } }
    const load = (children) => treeToProseMirror({ type: 'document', astVersion: '3.0', children }).content
    const links = (definitions) => {
        const [definition, paragraph] = load(outer)
        const content = [...(definitions ? [definition] : []), paragraph, { type: 'file', content: load(file) }]
        const { children } = proseMirrorToTree({ type: 'doc', content }, { mapping: held })
        return [children.at(-2).children[0].refForm !== undefined, children.at(-1).children[0].children[0].refForm !== undefined]
    }
    assert.deepStrictEqual([links(true), links(false)], [[true, true], [false, true]])
}

// A host's own textblock may have no attributes, and its tree may hold two soft breaks in a row.
{
    const Plain = TiptapNode.create({ name: 'plain', group: 'block', content: 'inline*', parseHTML: () => [], renderHTML: () => ['p', 0] })
    const editor = new Editor({ extensions: [CarveKit, Plain], content: carveToProseMirror('One\n\nTwo\n', { engine }) })
    editor.chain().selectAll().setNode('plain').run()
    assert.deepStrictEqual([0, 1].map((at) => editor.state.doc.child(at).type.name), ['plain', 'plain'])
    editor.destroy()
    const tree = { type: 'document', astVersion: '3.0', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'a' }, { type: 'soft_break' }, { type: 'soft_break', id: 's' }, { type: 'text', value: 'b' }] }] }
    assert.ok(engine.treesEqual(proseMirrorToTree(treeToProseMirror(tree)), tree))
}

// A supplied tree Carve cannot spell stays as it is until it is edited.
for (const children of [
    [{ type: 'code', value: 'a' }, { type: 'code', value: 'b' }],
    [{ type: 'math', display: false, value: 'x' }, { type: 'code', value: 'b' }],
    [{ type: 'abbreviation', key: 'HTML', namespace: 'abbr', expansion: 'H' }, { type: 'text', value: 'x' }],
    [{ type: 'text', value: 'x' }, { type: 'smart_punctuation', kind: 'left_double_quote', glyph: '“', source: '"' }],
]) {
    const paragraph = { type: 'paragraph', children }
    const note = { type: 'admonition', kind: 'note', title: children, children: [paragraph] }
    const tree = { type: 'document', astVersion: '3.0', children: [paragraph, note] }
    assert.deepStrictEqual(proseMirrorToTree(treeToProseMirror(tree)).children, tree.children)
}

// Code spans join and keep the host's id; two with ids stay apart.
for (const [ids, expected] of [[['one'], '`x--b`\n'], [['one', undefined, 'two'], '`x--`{%%}`b`\n']]) {
    const code = [{ type: 'text', text: 'x' }, { type: 'carveInline', attrs: { carve: { type: 'smart_punctuation', kind: 'en_dash', glyph: '–', source: '--' } } }, { type: 'text', text: 'b' }]
        .map((node, at) => ({ ...node, marks: [{ type: 'code', attrs: { carve: ids[at] === undefined ? null : { id: ids[at] } } }] }))
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: code }] }
    assert.strictEqual(serializeToCarve(doc, { engine }), expected)
    assert.deepStrictEqual(proseMirrorToTree(doc).children[0].children.filter((node) => node.type === 'code').map((node) => node.id), ids.filter(Boolean))
}

{
    const editor = open('a -- b\n')
    editor.chain().selectAll().toggleCode().run()
    const { tree, pointers } = proseMirrorToTreeWithOrigins(editor.getJSON())
    assert.strictEqual(tree.children[0].children.length, 1)
    assert.strictEqual(proseMirrorPointer(pointers, '/children/0/children/0'), '/content/0/content/0')
    editor.destroy()
}

// A cut row span leaves empty cells, so the cells beside it keep their columns.
{
    const cell = (value, attrs = {}, type = 'tableCell') => ({ type, attrs, content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }] })
    const save = (...rows) => serializeToCarve({ type: 'doc', content: [{ type: 'table', content: rows.map((content) => ({ type: 'tableRow', content })) }] }, { engine })
    assert.strictEqual(save([cell('A', { rowspan: 2 }, 'tableHeader'), cell('B', {}, 'tableHeader')], [cell('c')]), '|= A |= B |\n| | c |\n')
    assert.strictEqual(save([cell('a', { colspan: 2, rowspan: 2 }), cell('b')], [cell('c')]), '| a | < | b |\n| | | c |\n')
    assert.strictEqual(save([cell('a', { colspan: 2, rowspan: 2 })], []), '| a | < |\n| | |\n')
}

// Only the one line of a cell drops its spaces; block paragraphs in a cell keep theirs.
{
    const tree = structuredClone(engine.parse('| a | b |\n'))
    const text = (value) => ({ type: 'paragraph', children: [{ type: 'text', value }] })
    tree.children[0].children[0].children[0].children[0].children = [text('a '), { type: 'block_quote', children: [text('b ')] }]
    assert.ok(engine.treesEqual(proseMirrorToTree(treeToProseMirror(tree)), tree))

    const line = { type: 'paragraph', content: [{ type: 'text', text: 'a ' }] }
    const doc = { type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [line] }] }] }, line] }
    assert.strictEqual(proseMirrorToTree(doc).children[1].children[0].value, 'a ')
}

// A space behind a line comment stays when it carries the host's id.
{
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'One' },
        { type: 'carveInline', attrs: { carve: { type: 'comment', form: 'line', value: 'c' } } },
        { type: 'text', text: ' ', marks: [{ type: 'carveTextData', attrs: { carve: { id: 't1' } } }] },
    ] }] }
    assert.strictEqual(proseMirrorToTree(doc).children[0].children[2].id, 't1')

    // In front of the comment too, where only a braced one leaves the space a place.
    const [text, comment, space] = doc.content[0].content
    const bold = { ...text, marks: [{ type: 'bold' }] }
    const front = { type: 'doc', content: [{ type: 'paragraph', content: [bold, space, comment] }] }
    assert.strictEqual(proseMirrorToTree(front).children[0].children[1].id, 't1')
    assert.strictEqual(serializeToCarve(front, { engine }), '*One* {% c %}\n')

    // At the start of a line it goes, and the comment stays as it is.
    const wrapped = { type: 'doc', content: [{ type: 'paragraph', content: [text, { type: 'carveSoftBreak' }, space, { ...comment, attrs: { carve: { ...comment.attrs.carve, value: 'a %} b' } } }] }] }
    assert.strictEqual(serializeToCarve(wrapped, { engine }), 'One\n%% a %} b\n')

    // A loaded title keeps an empty last line.
    const broken = [{ type: 'text', value: 'One' }, { type: 'soft_break', id: 's' }]
    const loaded = { type: 'document', astVersion: '3.0', children: [{ type: 'admonition', kind: 'note', title: broken, children: [] }] }
    assert.deepStrictEqual(proseMirrorToTree(treeToProseMirror(loaded)).children[0].title, broken)

    const cell = (content) => ({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content }] }] }] }] })
    assert.strictEqual(serializeToCarve(cell([{ type: 'text', text: 'a ' }, { type: 'carveSoftBreak' }, { type: 'text', text: ' ' }]), { engine }), '| a |\n')

    // A table that came without its source is a data table when a cell holds such a space.
    const data = treeToProseMirror(engine.parse('{table}\n```csv\nA,B\n a,b\n```\n'))
    data.content[0].content[1].content[1].content[0].content[0].text = 'b '
    assert.strictEqual(serializeToCarve(data, { engine }), '{table}\n```csv\nA,B\n a,b \n```\n')

    const lines = treeToProseMirror(engine.parse('{table}\n```csv\nA,B\n"x\ny",b\n```\n'))
    lines.content[0].content[1].content[1].content[0].content[0].text = 'b '
    assert.strictEqual(serializeToCarve(lines, { engine }), '{table}\n```csv\nA,B\n"x\ny",b \n```\n')

    // A title and a cell cannot keep it, so the comment stays as it is.
    const line = doc.content[0].content
    const note = { type: 'carveAdmonition', attrs: { kind: 'note' }, content: [{ type: 'carveTitle', content: line }, { type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] }
    const table = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: line }] }] }] }
    const [{ title }, saved] = proseMirrorToTree({ type: 'doc', content: [note, table] }).children
    for (const nodes of [title, saved.children[0].children[0].children[0].children[0].children]) {
        assert.deepStrictEqual(nodes.map((node) => node.form ?? node.value), ['One', 'line'])
    }
}

// The format reaches the writer on every path: with a definition outside the quote, without positions, without source.
{
    const quoted = '> {table}\n> ```tsv\n> A\tB\n> a\tb\n> ```\n>\n> [x][key]\n\n[key]: /url\n'
    const plain = '{table}\n```tsv\nA\tB\na\tb\n```\n'
    for (const [source, options] of [
        [quoted, { source: quoted }],
        [plain, { source: plain, parse: { positions: false } }],
        [plain, {}],
    ]) {
        const editor = open(source)
        after(editor, 'a')
        type(editor, 'x')
        assert.strictEqual(serializeToCarve(editor.getJSON(), { engine, ...options }), source.replace('a\tb', 'ax\tb'))
        editor.destroy()
    }
}

// An edited block keeps the fence of its source, however the document was loaded.
for (const source of [
    '````\nx\n````\n',
    '{.a}\n````js\nx\n````\n',
    '````\nx\n````\n^ Cap\n',
    ':::: note\nx\n::::\n',
]) {
    for (const doc of [carveToProseMirror(source, { engine }), treeToProseMirror(engine.parse(source))]) {
        const edited = JSON.parse(JSON.stringify(doc).replace('"text":"x"', '"text":"xy"'))
        assert.notDeepStrictEqual(edited, JSON.parse(JSON.stringify(doc)))
        assert.strictEqual(serializeToCarve(edited, { engine, source }), source.replace('x', 'xy'))
    }
}

// Several edited blocks keep their own fences, also behind a CRLF attribute line.
for (const [source, from, to] of [
    ['````\nx\n````\n\nText\n', ['x', 'Text'], '````\nx!\n````\n\nText!\n'],
    ['{.a}\r\n````\r\nx\r\n````\r\n', ['x'], '{.a}\n````\nx!\n````\n'],
]) {
    const doc = carveToProseMirror(source, { engine })
    const edited = from.reduce((json, text) => json.replace(`"text":"${text}`, `"text":"${text}!`), JSON.stringify(doc))
    assert.strictEqual(serializeToCarve(JSON.parse(edited), { engine, source }).replaceAll('\r', ''), to)
}

// The fence goes with a block that moves, and a new code block next to it gets a short one.
{
    const source = '````\nx\n````\n\nText\n'
    const moved = carveToProseMirror(source, { engine })
    moved.content[0].content[0].text = 'y'
    moved.content.reverse()
    assert.strictEqual(serializeToCarve(moved, { engine, source }), 'Text\n\n````\ny\n````\n')
    const added = carveToProseMirror(source, { engine })
    added.content[0].content[0].text = 'y'
    added.content.splice(1, 0, { type: 'codeBlock', content: [{ type: 'text', text: 'z' }] })
    assert.strictEqual(serializeToCarve(added, { engine, source }), '````\ny\n````\n\n```\nz\n```\n\nText\n')
}

// Blocks that move or get a new neighbor inside a quote take their format along.
{
    const tsv = '> {table}\n> ```tsv\n> A\tB\n> a\tb\n> ```\n'
    const pipe = '> |= C |\n> | c |\n'
    const source = `${tsv}>\n${pipe}`
    const swapped = carveToProseMirror(source, { engine })
    for (const table of swapped.content[0].content) table.content[1].content[0].content[0].content[0].text += '2'
    swapped.content[0].content.reverse()
    assert.strictEqual(serializeToCarve(swapped, { engine, source }), `${pipe.replace('| c |', '| c2 |')}>\n${tsv.replace('a\tb', 'a2\tb')}`)
    const named = '> {#one}\n> ::: >\n> x\n> :::\n>\n> {#two}\n> > y\n'
    const turned = carveToProseMirror(named, { engine })
    for (const quote of turned.content[0].content) quote.content[0].content[0].text += '2'
    turned.content[0].content.reverse()
    assert.strictEqual(serializeToCarve(turned, { engine, source: named }), '> {#two}\n> > y2\n>\n> {#one}\n> ::: >\n> x2\n> :::\n')
    const twins = '> ::: >\n> x\n> :::\n>\n> > x\n'
    const first = carveToProseMirror(twins, { engine })
    first.content[0].content[0].content[0].content[0].text = 'xy'
    assert.strictEqual(serializeToCarve(first, { engine, source: twins }), twins.replace('x', 'xy'))
    const pushed = carveToProseMirror(twins, { engine })
    pushed.content[0].content.unshift({ type: 'paragraph', content: [{ type: 'text', text: 'New' }] })
    assert.strictEqual(serializeToCarve(pushed, { engine, source: twins }), `> New\n>\n${twins}`)
    const fenced = '> ::: >\n> x\n> :::\n'
    for (const source of [fenced, '::: >\nx\n\ny\n:::\n^ Cap\n', '> {#q}\n> ::: >\n> > x\n> :::\n']) {
        for (const options of [{ source }, {}]) {
            const doc = JSON.parse(JSON.stringify(carveToProseMirror(source, { engine })).replace('"text":"x"', '"text":"xy"'))
            assert.strictEqual(serializeToCarve(doc, { engine, ...options }), source.replace('x', 'xy'))
        }
    }
    {
        const grown = carveToProseMirror(fenced, { engine })
        grown.content[0].content.push({ type: 'paragraph', content: [{ type: 'text', text: 'New' }] })
        assert.strictEqual(serializeToCarve(grown, { engine, source: fenced }), `${fenced}>\n> New\n`)
    }
}

// A comment between rows makes one table a pipe table and leaves the other in its format.
{
    const tsv = '{table}\n```tsv\nA\tB\na\tb\n```\n\n'
    const doc = carveToProseMirror(`${tsv}{table}\n\`\`\`csv\nC,D\nc,d\ne,f\n\`\`\`\n`, { engine })
    doc.content[1].content[2].attrs.carve.$before = [{ type: 'comment', form: 'line', value: 'note' }]
    assert.strictEqual(serializeToCarve(doc, { engine }), `${tsv}|= C |= D |\n| c | d |\n%% note\n| e | f |\n`)
}

// An empty TSV table keeps its format when the text next to it changes.
for (const table of ['{table}', '{table header-rows=0}']) {
    const source = `> Text\n>\n> ${table}\n> \`\`\`tsv\n> \`\`\`\n`
    const editor = open(source)
    after(editor, 'Text')
    type(editor, '!')
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine, source }), source.replace('Text', 'Text!'))
    editor.destroy()
}

// An engine can be a class instance.
{
    class Engine {
        #calls = 0
        parse(...args) { this.#calls++; return engine.parse(...args) }
        parseWithLayout(...args) { this.#calls++; return engine.parseWithLayout(...args) }
        write(...args) { this.#calls++; return engine.write(...args) }
    }
    const source = '{table}\n```tsv\nA\tB\na\tb\n```\n\nText\n'
    const doc = carveToProseMirror(source, { engine: new Engine() })
    assert.strictEqual(serializeToCarve(doc, { engine: new Engine(), source }), source)
    doc.content[0].content[1].content[0].content[0].content[0].text = 'a x'
    assert.strictEqual(serializeToCarve(doc, { engine: new Engine(), source }), source.replace('a\tb', 'a x\tb'))
}

// The format stays with its table when an edit deletes the one before it.
{
    const source = '> {table}\n> ```tsv\n> A\tB\n> a\tb\n> ```\n>\n> |= C |\n> | c |\n'
    const editor = open(source)
    editor.view.dispatch(editor.state.tr.delete(1, 1 + editor.state.doc.firstChild.firstChild.nodeSize))
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine, source }), '> |= C |\n> | c |\n')
    editor.destroy()
}

// An edited data table keeps its delimiter.
for (const [source, saved] of [
    ['{table}\n```tsv\nA\tB\na\tb\n```\n', '{table}\n```tsv\nA\tB\na \tb\n```\n'],
    ['Top\n\n{table}\n```csv\nA,B\na,b\n```\n', 'Top\n\n{table}\n```csv\nA,B\na ,b\n```\n'],
]) {
    const editor = open(source)
    after(editor, 'a')
    type(editor, ' ')
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine, source }), saved)
    editor.destroy()
}

// A cleared table cell keeps the id of its paragraph.
{
    const table = engine.parse('| a |\n')
    table.children[0].children[0].children[0].children[0].children[0].id = 'p1'
    const doc = treeToProseMirror(table)
    doc.content[0].content[0].content[0].content[0].content = []
    assert.strictEqual(proseMirrorToTree(doc).children[0].children[0].children[0].children[0].children[0].id, 'p1')
}

// A definition list in a table cell keeps its terms.
{
    const [list] = engine.parse(':: A\n: One\n').children
    const table = engine.parse('| a |\n')
    table.children[0].children[0].children[0].children[0].children = [list]
    assert.ok(engine.treesEqual(proseMirrorToTree(treeToProseMirror(table)), table))
}

// An expanded include a host maps holds the definitions of its file (C2-A-052).
{
    const mapping = { nodes: { part: {
        fromTree: (node, { blocks }) => node.type === 'include' ? { type: 'part', attrs: { node: { ...node, children: null } }, content: blocks(node.children) } : null,
        toTree: (node, { blocks }) => ({ ...node.attrs.node, children: blocks(node.content) }),
    } } }
    const tree = { type: 'document', astVersion: '3.0', children: [{ type: 'include', target: 'a.crv', children: [
        { type: 'link_reference_definition', key: 'r', namespace: 'link', href: '/a' },
        { type: 'paragraph', children: [{ type: 'text', value: 'x' }] },
    ] }] }
    assert.deepStrictEqual(proseMirrorToTree(treeToProseMirror(tree, { mapping }), { mapping }), tree)
}

// What the kit keeps for a save does not grow with the document (a block command copies the attributes of the document).
{
    const editor = open(Array.from({ length: 50 }, (_, at) => `Text [a][r${at}]\n\n[r${at}]: /u${at}\n`).join('\n'))
    editor.chain().selectAll().setHeading({ level: 1 }).run()
    assert.ok(JSON.stringify(editor.getJSON().content[0]).length < 600)
    editor.destroy()
}

// A supplied tree comes back as it was, also where no source spells it or a definition is missing.
for (const children of [
    [{ type: 'raw_block', format: 'html', value: 'x' }],
    [{ type: 'paragraph', children: [{ type: 'text', value: '  indented' }] }],
    [{ type: 'paragraph', children: [{ type: 'text', value: '\t', id: 'n1' }] }],
    [{ type: 'paragraph', children: [{ type: 'text', value: '', id: 'n1' }, { type: 'text', value: 'x' }] }],
    [{ type: 'paragraph', children: [{ type: 'abbreviation', key: 'HTML', namespace: 'abbr', expansion: 'Hyper' }] }],
    [{ type: 'div', title: [{ type: 'text', value: 'T ' }], children: [{ type: 'paragraph', children: [{ type: 'text', value: 'x' }] }] }],
    [{ type: 'definition_list', children: [{ type: 'definition_description', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'x' }] }] }] }],
    [{ type: 'comment', form: 'line', value: 'note ' }],
    [...engine.parse('- a\n').children, { type: 'comment', form: 'line', value: 'note' }],
    [{ type: 'line_block', children: [{ type: 'line', children: [{ type: 'text', value: 'a' }, { type: 'hard_break' }, { type: 'text', value: 'b' }] }] }],
    [{
        type: 'block_quote',
        children: [{ type: 'paragraph', children: [{ type: 'text', value: 'x' }] }],
        caption: { type: 'caption', children: [{ type: 'paragraph', role: 'image', children: [{ type: 'image', src: 'p.png', alt: 'p' }] }] },
    }],
    [{ type: 'definition_list', children: [
        { type: 'comment', form: 'line', value: 'c' },
        { type: 'definition_term', children: [{ type: 'text', value: 'T' }] },
        { type: 'definition_description', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'x' }] }] },
    ] }],
    engine.parse('> X\n^ %% note %} x\n').children,
]) {
    const tree = { type: 'document', astVersion: '3.0', children }
    engine.validateTree(tree)
    const editor = new Editor({ element: document.createElement('div'), extensions: [CarveKit], content: treeToProseMirror(tree) })
    assert.ok(engine.treesEqual(proseMirrorToTree(editor.getJSON()), tree), JSON.stringify(children))
    editor.destroy()
}

// Random command sequences: every tree an edit leaves is one the engine accepts (carve-grammars#1131).
const SOURCES = [
    '---\ntitle: T\n---\n\n= Head\n\nBody [a][r] and HTML.\n\n[r]: https://r.x\n\n*[HTML]: Hyper\n\nLast\n',
    '{#l}\n- One\n- Two\n  - Nested\n- Three\n\nMid\n\n1. A\n2. B\n\n- [x] done\n- [ ] open\n',
    '{#q .c}\n> Quoted text\n>\n> Second par\n^ Author\n\nAfter\n',
    '|= A |={>} B |\n| a | b |\n| d | < |\n^ Cap\n\nAfter table\n',
    '![alt](a.png)\n^ The *cap*\n\nText ![in](b.png) more\n',
    '::: note "News"\nBody text\n\n- li\n:::\n\nEnd\n',
    ':: Term\n: Def one\n\n:: Other\n: Def two\n\nTail\n',
    'Inline $`x^2` and note[^1].\n\n$$`a+b`\n\n[^1]: Foot text.\n',
    '%% note\n\nText %% tail\n\n```=html\n<b>x</b>\n```\n\n- a\n\n  > q\n- b\n',
    '::: code-group\n```js [A]\na\n```\n\n```php [B]\nb\n```\n:::\n\n::: |\nline one\nline two\n:::\n',
    '{#a}\n## Eins\n\n{#b .x}\nZwei ![i](i.png) Text\n\n{#c}\n> Quote $`y`\n\n```\ncode\n```\n\n{#d}\n## Vier\n',
]
const COMMANDS = [
    ['toggleBold'], ['toggleItalic'], ['toggleHighlight'], ['toggleHeading', { level: 2 }], ['setParagraph'], ['toggleCodeBlock'],
    ['toggleBulletList'], ['toggleOrderedList'], ['toggleTaskList'], ['toggleBlockquote'], ['setHorizontalRule'], ['setHardBreak'],
    ['setLink', { href: 'https://x.y' }], ['insertTable', { rows: 2, cols: 2, withHeaderRow: true }], ['addRowAfter'], ['deleteColumn'],
    ['deleteSelection'], ['joinBackward'], ['splitBlock'], ['undo'], ['keyboardShortcut', 'Enter'], ['keyboardShortcut', 'Backspace'],
    ['insertContent', ' '], ['insertContent', 'a'], ['insertContent', '<p>one</p><p>two</p>'],
]
let seed = 1131
function random(limit) {
    seed = (seed + 0x6D2B79F5) | 0
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
    return ((value ^ (value >>> 14)) >>> 0) % limit
}
function select(editor) {
    const { doc, tr } = editor.state
    const pick = random(6)
    if (pick === 0) return editor.commands.selectAll()
    const nodes = []
    const places = []
    doc.descendants((node, pos) => {
        if (!node.isText && NodeSelection.isSelectable(node)) nodes.push(pos)
        if (node.isTextblock) places.push(pos + 1, pos + 1 + node.content.size)
    })
    if (pick === 1 && nodes.length > 0) return editor.view.dispatch(tr.setSelection(NodeSelection.create(doc, nodes[random(nodes.length)])))
    if (places.length === 0) return undefined
    const from = places[random(places.length)]
    const to = pick === 2 ? places[random(places.length)] : from
    return editor.view.dispatch(tr.setSelection(TextSelection.between(doc.resolve(from), doc.resolve(to))))
}
// What an edit may lose: an explicit id only with all of its block's text
// selected, an image or formula only when selected (carve-grammars#1131).
function authoredBlocks(doc) {
    const found = new Map()
    doc.descendants((node, pos) => {
        const id = node.attrs?.carve?.attrs?.id
        if (id && node.isTextblock) found.set(id, { from: pos + 1, to: pos + node.nodeSize - 1, empty: node.content.size === 0 })
    })
    return found
}
const breaks = new Set(['hardBreak', 'carveSoftBreak'])
function atomsOutside(doc, from, to) {
    let count = 0
    doc.descendants((node, pos) => {
        if (node.isInline && !node.isText && !breaks.has(node.type.name) && node.attrs.carve?.type !== 'caption_number'
            && !(pos >= from && pos + node.nodeSize <= to)) count++
    })
    return count
}
const atomCount = (doc) => atomsOutside(doc, -1, -1)
let edits = 0
for (let round = 0; round < 60; round++) {
    for (const source of SOURCES) {
        const editor = open(source)
        const log = []
        for (let step = 0; step < 4; step++) {
            select(editor)
            const [command, ...args] = COMMANDS[random(COMMANDS.length)]
            const { from, to } = editor.state.selection
            log.push(`${from}-${to} ${command}(${args.map((arg) => JSON.stringify(arg)).join()})`)
            const before = editor.state.doc
            editor.commands[command](...args)
            if (editor.state.doc.eq(before)) continue
            edits++
            if (command !== 'undo') {
                const now = new Set()
                editor.state.doc.descendants((node) => { if (node.attrs?.carve?.attrs?.id) now.add(node.attrs.carve.attrs.id) })
                for (const [id, block] of authoredBlocks(before)) {
                    if (now.has(id) || block.empty || (from <= block.from && block.to <= to)) continue
                    assert.fail(`id ${id} lost\n${JSON.stringify(source)}\n${log.join('\n')}`)
                }
                if (command !== 'deleteColumn' && atomCount(editor.state.doc) < atomsOutside(before, from, to)) {
                    assert.fail(`an unselected atom lost\n${JSON.stringify(source)}\n${log.join('\n')}`)
                }
            }
            const tree = proseMirrorToTree(editor.getJSON())
            try {
                engine.validateTree(tree)
            } catch (error) {
                assert.fail(`${error.message}\n${JSON.stringify(source)}\n${log.join('\n')}`)
            }
        }
        editor.destroy()
    }
}
assert.ok(edits > 1000, `${edits} edits`)
console.log(`✓ Tiptap edits leave trees the engine accepts (${edits} random edits)`)
