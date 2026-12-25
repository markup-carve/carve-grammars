import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as carve from '@markup-carve/carve'

const window = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'ClipboardEvent', 'DataTransfer', 'KeyboardEvent']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}
const { Editor } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, proseMirrorToTreeWithOrigins, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')
const { setFrontmatterField, frontmatterField } = await import('../tiptap/frontmatter-view.js')

const open = (source) => new Editor({ element: document.body.appendChild(document.createElement('div')), extensions: [CarveKit], content: carveToProseMirror(source, { engine: carve }) })
const save = (editor) => serializeToCarve(editor.getJSON(), { engine: carve })
/** The position of `text`, or behind it. */
const at = (editor, text, behind = false) => {
    let found = -1
    editor.state.doc.descendants((node, pos) => {
        if (found < 0 && node.isText && node.text.includes(text)) found = pos + node.text.indexOf(text) + (behind ? text.length : 0)
    })
    assert.ok(found >= 0, `no "${text}"`)
    return found
}
const caret = (editor, text, behind = false) => editor.commands.setTextSelection(at(editor, text, behind))
const select = (editor, from, to = from) => editor.commands.setTextSelection({ from: at(editor, from), to: at(editor, to, true) })
const key = (editor, name) => {
    const event = new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
    return Boolean(editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event)))
}
const copied = (editor) => {
    const { dom, text } = editor.view.serializeForClipboard(editor.state.selection.content())
    return { 'text/html': dom.innerHTML, 'text/plain': text }
}
const paste = (editor, data) => {
    const clipboardData = new window.DataTransfer()
    for (const [type, value] of Object.entries(data)) clipboardData.setData(type, value)
    const event = new window.ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
    editor.view.dom.dispatchEvent(event)
}
const type = (editor, text) => {
    for (const ch of text) {
        const { from } = editor.state.selection
        if (!editor.view.someProp('handleTextInput', (f) => f(editor.view, from, from, ch))) editor.view.dispatch(editor.view.state.tr.insertText(ch, from))
    }
}
const between = (source, from, to, target, place) => {
    const one = open(source)
    if (from === null) one.commands.selectAll()
    else select(one, from, to)
    const data = copied(one)
    const two = open(target)
    place(two)
    paste(two, data)
    return save(two)
}

// Attributes of the stock Tiptap extensions.
const text = (value, attrs) => ({ type: 'text', text: value, marks: [{ type: 'link', attrs }] })
const saved = (...content) => serializeToCarve({ type: 'doc', content: [{ type: 'paragraph', content }] }, { engine: carve })
assert.equal(saved(text('m', { href: 'u', title: 'a "b"' }), text('n', { href: 'u' })), '[m](u "a \\"b\\"")[n](u)\n')
assert.equal(saved({ type: 'text', text: 'x ' }, { type: 'image', attrs: { src: 'd', width: 20, height: '50%', carve: { attrs: { keyValues: [['width', '3'], ['x', 'y']] } } } }), 'x ![](d){x=y width=20 height=50%}\n')

assert.equal(saved(text('m', { href: 'u', title: 'a\n b' }), { type: 'image', attrs: { src: 'd', title: 'c\r\nd' } }), '[m](u "a b")![](d "c d")\n')
{
    const doc = carveToProseMirror('[a][site]\n\n[site]: u "old"\n', { engine: carve })
    assert.deepEqual(proseMirrorToTreeWithOrigins(doc).ignored, [])
    doc.content[0].content[0].marks[0].attrs.title = 'new'
    assert.deepEqual(proseMirrorToTreeWithOrigins(doc).ignored.map(({ attribute, value }) => [attribute, value]), [['title', 'new']])
}

// Formatted content is not read as source, plain text is.
for (const source of ['\\*a* \\/b/\n', 'a `` `x` `` b\n', '\\{~x~}\n']) {
    const editor = open(source)
    editor.commands.selectAll()
    const data = copied(editor)
    const other = open('')
    paste(other, data)
    assert.equal(save(other), save(open(source)), `copy of ${source}`)
}
{
    const editor = open('')
    paste(editor, { 'text/html': '<p>a <code>`x`</code> *b* /c/</p>', 'text/plain': 'a `x` *b* /c/' })
    assert.equal(save(editor), 'a `` `x` `` \\*b* \\/c/\n')
}
{
    const editor = open('')
    paste(editor, { 'text/html': '<pre>*x*</pre><p>*y*</p>', 'text/plain': '*y*', 'vscode-editor-data': '{}' })
    assert.match(save(editor), /^\*y\*$/m)
}

// The form that was pasted counts, not the ones the clipboard holds.
{
    const editor = open('')
    editor.view.pasteText('*b*', new window.ClipboardEvent('paste', { clipboardData: (() => { const data = new window.DataTransfer(); data.setData('text/html', '<p>*b*</p>'); data.setData('text/plain', '*b*'); return data })() }))
    assert.equal(save(editor), '*b*\n')
    const other = open('')
    paste(other, { 'text/html': '<p><i>*b*</i></p>' })
    assert.equal(save(other), '/\\*b*/\n')
    other.commands.insertContent(' *c*', { applyPasteRules: true })
    assert.match(save(other), /[^\\]\*c\*/, 'an insertion right behind the paste is none')
}

// A drop focuses the editor before its content is in.
{
    const editor = open('')
    editor.setOptions({ editorProps: { handlePaste: (view) => { view.dispatch(view.state.tr.setMeta('focus', true)); return false } } })
    paste(editor, { 'text/html': '<p><i>*b*</i></p>' })
    assert.equal(save(editor), '/\\*b*/\n')
}

// A term or caption over several lines.
for (const [source, expected] of [
    [':: t\n  more\n: d\n', ':: t more\n: d\n'],
    ['![a](a.png)\n^ cap one\n  two\n', '![a](a.png)\n^ cap one two\n'],
    ['| a |\n^ cap\n  more\n', '| a |\n^ cap more\n'],
]) assert.equal(between(source, null, null, '', () => {}), expected)

// List toggles and starts.
for (const [source, ...toggles] of [['5. A\n6. B\n', 'toggleBulletList', 'toggleOrderedList'], ['5) [x] A\n6) [ ] B\n', 'toggleOrderedList']]) {
    const editor = open(source)
    caret(editor, 'A')
    for (const toggle of toggles) editor.commands[toggle]()
    assert.match(save(editor), /^1[.)] A\n2[.)] B\n$|^\. A\n\. B\n$/)
}

// References and notes from another document.
const definition = (address) => `Here\n\n[site]: ${address}\n`
const start = (editor) => caret(editor, 'Here')
assert.equal(between('Read [Alpha][site].\n\n[site]: https://first.example\n', 'Read ', '.', definition('https://other.example'), start), 'Read [Alpha](https://first.example).Here\n\n[site]: https://other.example\n')
assert.equal(between('Read [Alpha][site].\n\n[site]: https://first.example\n', 'Read ', '.', definition('https://first.example'), start), 'Read [Alpha][site].Here\n\n[site]: https://first.example\n')
assert.match(between('See ![Alpha][site].\n\n[site]: first.png\n', 'See ', '.', definition('other.png'), start), /^See !\[Alpha\]\(first\.png\)\.Here/)
assert.equal(between(':cite[Alpha].\n', 'Alpha', 'Alpha', ':cite[Beta].\n', (editor) => caret(editor, 'Beta', true)), ':cite[Beta]:cite[Alpha].\n')
assert.equal(between('Text^[Alpha].\n', 'Alpha', 'Alpha', 'Text^[Beta].\n', (editor) => caret(editor, 'Beta', true)), 'Text^[Beta]^[Alpha].\n')
{
    const editor = open('Text^[Alpha].\n')
    select(editor, 'pha')
    const data = copied(editor)
    editor.view.dispatch(editor.state.tr.deleteSelection().setMeta('uiEvent', 'cut'))
    paste(editor, data)
    assert.equal(save(editor), 'Text^[Alpha].\n', 'cut and paste inside a note')
}
assert.equal(between('[https://shown.example](https://actual.example)\n', 'https://shown.example', 'https://shown.example', 'Old word text\n', (editor) => select(editor, 'word')), 'Old [https://shown.example](https://actual.example) text\n')

for (const [source, expected] of [['Text^[Alpha].\n', 'Text^[AlNew].\n'], [':cite[Alpha].\n', ':cite[AlNew].\n']]) {
    const editor = open(source)
    select(editor, 'pha')
    paste(editor, { 'text/plain': 'New' })
    assert.equal(save(editor), expected)
}
assert.match(between('See ![Alpha][site].\n\n[site]: data:foo\n', 'See ', '.', definition('other.png'), start), /!\[Alpha\]\(data:foo\)/)
// Without an address there is none to keep.
assert.match(between('Read [Alpha][site] on.\n', null, null, definition('https://other.example'), start), /Alpha/)

{
    const editor = open('[Hello world](https://old.example)\n')
    select(editor, 'world')
    paste(editor, { 'text/plain': 'https://new.example' })
    assert.equal(save(editor), '[Hello ](https://old.example)[world](https://new.example)\n')
}
for (const [source, address, expected] of [
    ['[Hello world](https://old.example){#test}\n', 'https://new.example', '[Hello ](https://old.example){#test}[world](https://new.example)\n'],
    ['[world more](https://old.example){#test}\n', 'https://new.example', '[world](https://new.example)[ more](https://old.example){#test}\n'],
    ['[Hello world more](https://old.example){#test .x}\n', 'https://new.example', '[Hello ](https://old.example){#test .x}[world](https://new.example){.x}[ more](https://old.example){.x}\n'],
    ['[Hello *world* /more/ now](https://old.example){#test}\n', 'https://new.example', '[Hello ](https://old.example){#test}[*world*](https://new.example)[ /more/ now](https://old.example)\n'],
    ['[Hello world](https://old.example){#test}\n', 'https://old.example', '[Hello world](https://old.example){#test}\n'],
]) {
    const editor = open(source)
    select(editor, 'world')
    paste(editor, { 'text/plain': address })
    assert.equal(save(editor), expected)
}
{
    const editor = open('[Hello world](https://a.example){#one} and [other stuff](https://b.example){#two}\n')
    editor.commands.setTextSelection({ from: 7, to: 22 })
    paste(editor, { 'text/plain': 'https://new.example' })
    assert.equal(save(editor), '[Hello ](https://a.example){#one}[world](https://new.example)[ and ](https://new.example)[other](https://new.example)[ stuff](https://b.example){#two}\n')
}
{
    const editor = open('[Hello world](https://old.example){#test}\n')
    select(editor, 'world')
    paste(editor, { 'text/plain': 'https://old.example/' })
    assert.equal(save(editor), '[Hello world](https://old.example){#test}\n')
}
{
    const whole = open('[world](https://old.example){#test}\n')
    select(whole, 'world')
    paste(whole, { 'text/plain': 'https://new.example' })
    assert.equal(save(whole), '[world](https://new.example){#test}\n')
}
for (const [source, form] of [['Hello world\n', 'text/plain'], ['[Hello world](https://old.example)\n', 'text/plain'], ['Hello world\n', 'text/html']]) {
    const editor = new Editor({
        extensions: [CarveKit.configure({ link: { isAllowedUri: (url) => url.startsWith('https://old.example') } })],
        content: carveToProseMirror(source, { engine: carve }),
    })
    select(editor, 'world')
    paste(editor, { [form]: 'https://new.example' })
    assert.doesNotMatch(save(editor), /\(https:\/\/new/, `a denied address over ${source}`)
}
{
    const editor = new Editor({
        extensions: [CarveKit.configure({ link: { defaultProtocol: 'gopher', isAllowedUri: (url, { defaultValidate }) => defaultValidate(url) } })],
        content: carveToProseMirror('Hello world\n', { engine: carve }),
    })
    select(editor, 'world')
    paste(editor, { 'text/plain': 'example.com' })
    assert.equal(save(editor), 'Hello example.com\n')
}

// Bold over a part of a note or citation.
for (const [source, expected] of [
    ['Text^[Alpha].\n', '*Text*^[{*Al*}pha].\n'],
    ['See :cite[Alpha].\n', '{*See *}:cite[{*Al*}pha].\n'],
    ['Text [Alpha]{#tag}.\n', '{*Text *}[{*Al*}pha]{#tag}.\n'],
]) {
    const editor = open(source)
    editor.commands.setTextSelection({ from: 1, to: at(editor, 'Al', true) })
    editor.commands.toggleBold()
    const out = save(editor)
    assert.equal(out, expected)
}

// Deleting at the edge of a panel or a note.
const TABS = ':::: tabs\n::: tab "One"\nFirst.\n:::\n\n::: tab "Two"\nSecond.\n:::\n::::\n'
const NOTES = 'See[^a] and [^b].\n\n[^a]: First.\n\n[^b]: Second.\n'
const imageEnd = (editor) => {
    let end = 0
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') end = pos + node.nodeSize })
    return end
}
for (const [source, word, behind, name] of [[TABS, 'First.', true, 'Delete'], [NOTES, 'First.', true, 'Delete'], [NOTES.replace('First.', '![A](a.png)'), null, true, 'Delete'], [NOTES, 'Second.', false, 'Backspace']]) {
    const editor = open(source)
    const before = save(editor)
    if (word) caret(editor, word, behind)
    else editor.commands.setTextSelection(imageEnd(editor))
    key(editor, name)
    assert.equal(save(editor), before, `${name} at ${word}`)
}

// Three hyphens in a title or term.
for (const [source, word] of [['::: note "Alpha"\nBody\n:::\n', 'Alpha'], [':: Alpha\n: d\n', 'Alpha']]) {
    const editor = open(source)
    caret(editor, word)
    type(editor, '---')
    assert.doesNotMatch(save(editor), /\*\*\*/)
    assert.match(editor.state.doc.textContent, /---Alpha/)
}

// Metadata fields change their own value only.
const set = setFrontmatterField
assert.equal(set('{"title":"Old","id":9007199254740993}', 'title', 'New', 'json'), '{"title":"New","id":9007199254740993}')
assert.equal(set('{\n  "id": 1.0,\n  "title": "x"\n}', 'title', '', 'json'), '{\n  "id": 1.0\n}')
assert.equal(set('{"title": "x", "a": {"title": [1, "}"]}}', 'title', '', 'json'), '{"a": {"title": [1, "}"]}}')
assert.equal(set('{\n  "a": {"title": 1}\n}', 'title', 'T', 'json'), '{\n  "a": {"title": 1},\n  "title": "T"\n}')
assert.deepEqual(JSON.parse(set('{}', 'title', 'T', 'json')), { title: 'T' })
assert.equal(set('{"title":"x"}', 'title', '', 'json'), '{}')
const toml = 'description = """\ntitle = old\n"""\ntitle = "Real"\n'
assert.equal(frontmatterField(toml, 'title', 'toml'), 'Real')
assert.equal(set(toml, 'title', 'New', 'toml'), 'description = """\ntitle = old\n"""\ntitle = "New"\n')
const escaped = 'description = """a \\""" b\n"""\ntitle = "Real"\n'
assert.equal(frontmatterField(escaped, 'title', 'toml'), 'Real')
assert.equal(set('author = [\n  "a",\n  "b",\n]\nx = 1\n', 'author', 'c', 'toml'), 'author = "c"\nx = 1\n')
assert.equal(set('a = [\n  [1],\n]\n[t]\ntitle = "in"\n', 'title', 'New', 'toml'), 'a = [\n  [1],\n]\ntitle = "New"\n[t]\ntitle = "in"\n')
assert.equal(set('"title": Original\n', 'title', 'New', 'yaml'), '"title": New\n')

console.log('✓ Pastes, deletions, toggles and metadata fields keep the content around them')
process.exit(0)
