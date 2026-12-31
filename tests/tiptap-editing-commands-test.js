import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as carve from '@markup-carve/carve'

const window = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'ClipboardEvent', 'DataTransfer', 'KeyboardEvent']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}
const { Editor, getSchema } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')

const engine = carve
const marksOf = (editor) => {
    const runs = []
    editor.state.doc.descendants((node) => {
        if (node.isText) runs.push([node.text, node.marks.map((mark) => mark.type.name).join('+')])
    })
    return runs
}
const type = (editor, text) => {
    for (const ch of text) {
        const { from } = editor.state.selection
        if (!editor.view.someProp('handleTextInput', (f) => f(editor.view, from, from, ch))) editor.view.dispatch(editor.view.state.tr.insertText(ch, from))
    }
}

// Port of carve-grammars v0.1.24 tests/mounted-roundtrip-test.js "Typed and pasted mark spellings are Carve's,
// not Markdown's", with the 0.2 spellings (C2-I-043, C2-I-046): bare `*` and `/`, every other mark braced.
for (const [typed, expected, saved] of [
    ['*x*', [['x', 'bold']], '*x*\n'],
    ['/x/', [['x', 'italic']], '/x/\n'],
    ['{_x_}', [['x', 'underline']], '{_x_}\n'],
    ['{~x~}', [['x', 'strike']], null],
    ['{=x=}', [['x', 'highlight']], null],
    ['{^x^}', [['x', 'superscript']], null],
    ['{,x,}', [['x', 'subscript']], null],
    ['{+x+}', [['x', 'carveInsert']], null],
    ['{-x-}', [['x', 'carveDelete']], null],
    ['{*x*}', [['x', 'bold']], null],
    ['a (/x y/', [['a (', ''], ['x y', 'italic']], null],
    ['**x**', [['**x**', '']], null],
    ['_x_', [['_x_', '']], null],
    ['~x~', [['~x~', '']], null],
    ['==x==', [['==x==', '']], null],
    ['a/b/c', [['a/b/c', '']], null],
    ['a*b*', [['a*b*', '']], null],
    ['https://a.com/b/', [['https://a.com/b/', '']], null],
    ['a * x*', [['a * x*', '']], null],
    ['*x *', [['*x *', '']], null],
    ['\\*x*', [['\\*x*', '']], null],
    ['*x\\*', [['*x\\*', '']], null],
    ['{^^x^}', [['^x', 'superscript']], null],
    ['{,x y,}', [['x y', 'subscript']], null],
]) {
    const editor = new Editor({ extensions: [CarveKit] })
    type(editor, typed)
    assert.deepEqual(marksOf(editor), expected, `typing ${typed}`)
    if (saved !== null) assert.equal(serializeToCarve(editor.getJSON(), { engine }), saved, `typing ${typed} saves`)
    editor.destroy()
}

for (const [pasted, expected] of [
    ['a *b* /c/ d', [['a ', ''], ['b', 'bold'], [' ', ''], ['c', 'italic'], [' d', '']]],
    ['/usr/local/ x', [['/usr/local/ x', '']]],
    ['see /etc/hosts and a/b/c', [['see /etc/hosts and a/b/c', '']]],
    ['**a** __b__ ~~c~~ ==d==', [['**a** __b__ ~~c~~ ==d==', '']]],
    ['H{,2,}O', [['H', ''], ['2', 'subscript'], ['O', '']]],
    ['`*x*` *y*', [['*x*', 'code'], [' ', ''], ['y', 'bold']]],
    ['*a /b/ c*', [['a ', 'bold'], ['b', 'bold+italic'], [' c', 'bold']]],
    ['{//}/a/', [['{//}', ''], ['a', 'italic']]],
]) {
    const editor = new Editor({ extensions: [CarveKit] })
    editor.view.pasteText(pasted)
    assert.deepEqual(marksOf(editor), expected, `pasting ${pasted}`)
    editor.destroy()
}
const pasted = new Editor({ extensions: [CarveKit] })
pasted.view.pasteText('a *b* /c/ d')
assert.equal(serializeToCarve(pasted.getJSON(), { engine }), 'a *b* /c/ d\n')
pasted.destroy()

// Port of carve-grammars v0.1.24 tests/mounted-roundtrip-test.js "A selection mixing a list with other blocks".
// The heading lines keep their source through `source`; the writer spells a new heading `=`.
const blockShape = (node) => (node.type === 'text' || (node.type === 'paragraph' && !node.content) ? null
    : [node.type, ...(node.content ?? []).map(blockShape).filter(Boolean)])
const mount = (source) => new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
const saveReparsed = (editor, source, message) => {
    const written = serializeToCarve(editor.getJSON(), { engine, source })
    const reparsed = mount(written)
    assert.deepEqual(blockShape(reparsed.getJSON()), blockShape(editor.getJSON()), `${message} reparses: ${written}`)
    reparsed.destroy()
    return written
}
const mixed = '# Title\n\nIntro\n\n. one\n  - deep\n    - deeper\n. two\n\n## Next\n\nOutro\n'
for (const [toggle, on] of [
    ['toggleBulletList', '# Title\n\n- Intro\n- one\n  - deep\n    - deeper\n- two\n\n## Next\n\n- Outro\n'],
    ['toggleOrderedList', '# Title\n\n. Intro\n. one\n  - deep\n    - deeper\n. two\n\n## Next\n\n. Outro\n'],
    ['toggleTaskList', '# Title\n\n- [ ] Intro\n- [ ] one\n  - deep\n    - deeper\n- [ ] two\n\n## Next\n\n- [ ] Outro\n'],
]) {
    const editor = mount(mixed)
    editor.commands.selectAll()
    editor.commands[toggle]()
    assert.equal(saveReparsed(editor, mixed, toggle), on, `${toggle} over a mixed selection`)
    editor.commands.selectAll()
    editor.commands[toggle]()
    assert.equal(saveReparsed(editor, mixed, `${toggle} off`), '# Title\n\nIntro\n\none\n\n- deep\n  - deeper\n\ntwo\n\n## Next\n\nOutro\n', `${toggle} toggled off`)
    editor.destroy()
}

const code = '```\ncode\n```'
for (const [source, toggle, select, expected] of [
    [`a\n\n${code}\n\nb\n\n> quote\n\nc\n\n- d\n`, 'toggleBulletList', 'all', `- a\n\n${code}\n\n- b\n\n> quote\n\n- c\n- d\n`],
    [`- a\n\n${code}\n\n> quote\n\n- b\n`, 'toggleBulletList', 'all', `a\n\n${code}\n\n> quote\n\nb\n`],
    ['- a\n  - deep\n\n## After\n\nb\n', 'toggleOrderedList', (pos) => ({ from: pos[0] + 1, to: pos[3] }), '. a\n  - deep\n\n## After\n\n. b\n'],
    ['> - q\n>   - deep\n\npara\n', 'toggleOrderedList', 'all', '> - q\n>   - deep\n\n. para\n'],
    ['> - q\n>   - deep\n\npara\n', 'toggleOrderedList', (pos) => ({ from: pos[0], to: pos[1] + 2 }), '> . q\n>   - deep\n\npara\n'],
    ['# H\n\n> - q\n', 'toggleOrderedList', 'all', '# H\n\n> - q\n'],
    ['- a\n\n## H\n\n- b\n', 'toggleBulletList', 'all', 'a\n\n## H\n\nb\n'],
    ['1. a\n   - deep\n\na) b\n', 'toggleOrderedList', 'all', 'a\n\n- deep\n\nb\n'],
    ['- one\n- two\n', 'toggleBulletList', 'all', 'one\n\ntwo\n'],
    ['- [x] one\n- [ ] two\n', 'toggleTaskList', 'all', 'one\n\ntwo\n'],
    ['- [x] one\n- [ ] two\n', 'toggleOrderedList', 'all', '. one\n. two\n'],
]) {
    const editor = mount(source)
    if (select === 'all') {
        editor.commands.selectAll()
    } else {
        const pos = []
        editor.state.doc.descendants((node, at) => { if (node.isText) pos.push(at) })
        editor.commands.setTextSelection(select(pos))
    }
    editor.commands[toggle]()
    assert.equal(saveReparsed(editor, source, `${toggle} on ${source}`), expected, `${toggle} on ${JSON.stringify(source)}`)
    editor.destroy()
}

// An ordered list with a start of its own is not joined into the list before it.
const numbered = mount('1. a\n\npara\n\n5. b\n')
numbered.commands.selectAll()
numbered.commands.toggleOrderedList()
assert.deepEqual(carve.parse(serializeToCarve(numbered.getJSON(), { engine })).children.map((list) => [list.children.length, list.marker.start ?? 1]), [[2, 1], [1, 5]])
numbered.destroy()

// Port of the same file: switching the type of a nested list converts it instead of nesting a new one.
const switched = mount('- one\n  - deep\n- two\n')
const selectItemText = () => {
    let from = 0
    let to = 0
    switched.state.doc.descendants((node, pos) => {
        if (node.isText && node.text !== 'deep') {
            from ||= pos
            to = pos + node.nodeSize
        }
    })
    switched.commands.setTextSelection({ from, to })
}
for (const [toggle, expected] of [
    ['toggleTaskList', '- [ ] one\n  - deep\n- [ ] two\n'],
    ['toggleOrderedList', '. one\n  - deep\n. two\n'],
    ['toggleBulletList', '- one\n  - deep\n- two\n'],
]) {
    selectItemText()
    switched.commands[toggle]()
    assert.equal(serializeToCarve(switched.getJSON(), { engine }), expected, toggle)
}
switched.destroy()

// carve-grammars#1036 (auto-ruled): `starterKit: { code: false }` leaves the code mark out, as in the 0.1 kit
// (v0.1.24 tests/attribute-slot-reservation-test.js); an object configures it.
assert.equal('code' in getSchema([CarveKit.configure({ starterKit: { code: false } })]).marks, false)
assert.equal('code' in getSchema([CarveKit]).marks, true)
const configured = new Editor({ extensions: [CarveKit.configure({ starterKit: { code: { HTMLAttributes: { class: 'c' } } } })], content: carveToProseMirror('`x`\n', { engine }) })
assert.match(configured.getHTML(), /<code[^>]* class="c"/)
configured.destroy()

// A selection that ends right before a figure's image leaves the figure whole, whatever replaces the text.
const figure = '![b](b.png)\n^ Second\n'
const placeBeforeFigure = (editor, text) => {
    let from
    let to
    editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text === text) from = pos + 2
        if (node.type.name === 'image') to = pos
    })
    editor.commands.setTextSelection({ from, to })
}
const press = (key) => (editor) => editor.commands.keyboardShortcut(key)
for (const [first, kept] of [
    ['First\n\n', 'Fi'],
    ['- First\n\n', '- Fi'],
    ['![a](a.png)\n^ First\n\n', '![a](a.png)\n^ Fi'],
    ['![a](a.png)\n^ First\n\nbetween\n\n***\n\n', '![a](a.png)\n^ Fi'],
]) {
    for (const [name, edit, added] of [
        ['Enter', press('Enter'), ''],
        ['Backspace', press('Backspace'), ''],
        ['Delete', press('Delete'), ''],
        ['typing', (editor) => {
            const { from, to } = editor.state.selection
            assert.ok(editor.view.someProp('handleTextInput', (f) => f(editor.view, from, to, 'X')))
        }, 'X'],
        ['one pasted line', (editor) => editor.view.pasteText('one'), 'one'],
        ['two pasted lines', (editor) => editor.view.pasteText('one\n\ntwo'), kept.includes('^') ? 'one two' : kept.startsWith('-') ? 'one\n\n  two' : 'one\n\ntwo'],
    ]) {
        const editor = mount(first + figure)
        placeBeforeFigure(editor, 'First')
        edit(editor)
        assert.equal(serializeToCarve(editor.getJSON(), { engine }), `${kept}${added}\n\n${figure}`, `${name} after ${JSON.stringify(first)}`)
        editor.commands.undo()
        assert.equal(serializeToCarve(editor.getJSON(), { engine }), first + figure, `${name} is one undo step`)
        editor.destroy()
    }
}
const cut = mount('First\n\n***\n\n' + figure)
placeBeforeFigure(cut, 'First')
const clipboardData = new window.DataTransfer()
cut.view.dom.dispatchEvent(new window.ClipboardEvent('cut', { clipboardData, bubbles: true, cancelable: true }))
assert.match(clipboardData.getData('text/html'), /rst.*<hr/)
assert.match(clipboardData.getData('text/plain'), /^rst/)
assert.equal(serializeToCarve(cut.getJSON(), { engine }), `Fi\n\n${figure}`)
cut.destroy()

// The image of a figure the selection starts behind stays, with the caret after it.
const behind = mount('Start\n\n![a](a.png)\n^ First\n\n' + figure)
const images = []
behind.state.doc.descendants((node, pos) => { if (node.type.name === 'image') images.push(pos) })
behind.commands.setTextSelection({ from: images[0] + 1, to: images[1] })
assert.ok(behind.view.someProp('handleTextInput', (f) => f(behind.view, images[0] + 1, images[1], 'X')))
assert.equal(serializeToCarve(behind.getJSON(), { engine }), `Start\n\n![a](a.png)X\n\n${figure}`)
behind.destroy()

// Tiptap's own paste handlers come first: a link goes on the text, code keeps its language.
const linked = mount('First\n\n' + figure)
placeBeforeFigure(linked, 'First')
linked.view.pasteText('https://example.com')
assert.equal(serializeToCarve(linked.getJSON(), { engine }), 'Fi[rst](https://example.com)\n\n' + figure)
linked.destroy()

// A command that presses a key leaves the caret, not a selection up to the figure.
for (const key of ['Enter', 'Backspace', 'Delete']) {
    const editor = mount('First\n\n' + figure)
    placeBeforeFigure(editor, 'First')
    press(key)(editor)
    assert.ok(editor.state.selection.empty, key)
    editor.commands.insertContent('X')
    assert.equal(serializeToCarve(editor.getJSON(), { engine }), 'FiX\n\n' + figure, key)
    editor.destroy()
}

// Selected blocks, wrappers and images between go with the selection, and one undo brings all back.
for (const [first, offset, saved] of [
    ['First\n\nbetween\n\n', 5, 'First\n\n'],
    ['> First\n\n', 0, ''],
    ['> First\n>\n> second\n\n', 0, ''],
    ['- zero\n- First\n\n', 0, '- zero\n\n'],
    ['```\nFirst\n```\n\n![m](m.png)\n^ mid\n\n', 2, '```\nFi\n```\n\n'],
    ['```\nFirst\n```\n^ with ![m](m.png)\n\n', 2, '```\nFi\n```\n\n'],
]) {
    for (const target of [figure, '> x\n>\n> ![b](b.png)\n> ^ Second\n']) {
        const editor = mount(first + target)
        placeBeforeFigure(editor, 'First')
        const { from, to } = editor.state.selection
        editor.commands.setTextSelection({ from: from - 2 + offset, to })
        press('Backspace')(editor)
        assert.equal(serializeToCarve(editor.getJSON(), { engine }), saved + target.replace('> x\n>\n', ''), `deleting from ${JSON.stringify(first)}`)
        editor.commands.undo()
        assert.equal(serializeToCarve(editor.getJSON(), { engine }), first + target)
        editor.destroy()
    }
}
// A paste that does not fit into a caption deletes nothing.
const refused = mount('![a](a.png)\n^ First\n\n' + figure)
placeBeforeFigure(refused, 'First')
refused.view.pasteHTML('<hr>')
refused.view.pasteHTML('<p></p>')
assert.equal(serializeToCarve(refused.getJSON(), { engine }), '![a](a.png)\n^ First\n\n' + figure)
refused.destroy()
const emptyPaste = mount('First\n\n' + figure)
placeBeforeFigure(emptyPaste, 'First')
emptyPaste.view.pasteHTML('<p></p>')
emptyPaste.setEditable(false)
emptyPaste.view.dom.dispatchEvent(new window.ClipboardEvent('cut', { clipboardData: new window.DataTransfer(), bubbles: true, cancelable: true }))
assert.equal(serializeToCarve(emptyPaste.getJSON(), { engine }), 'First\n\n' + figure)
emptyPaste.destroy()
// A table fills the cells only when it comes alone. With anything beside it, all of it is text for the cell.
const x = '<table><tr><td>x</td></tr></table>'
for (const [html, saved] of [
    [x, '| x | b |\n'],
    [x + '<p></p>', '| x | b |\n'],
    [x + '<p>y</p>', '| Firx yst | b |\n'],
    ['<p>y</p>' + x, '| Firy xst | b |\n'],
    [x + x, '| Firx xst | b |\n'],
    ['<table><tr><td>x</td><td>z</td></tr></table><ul><li>a' + x + '</li></ul>', '| Firx z a xst | b |\n'],
]) {
    const cell = mount('| First | b |\n')
    let at = 0
    cell.state.doc.descendants((node, pos) => { if (node.text === 'First') at = pos + 3 })
    cell.commands.setTextSelection(at)
    cell.view.pasteHTML(html)
    assert.equal(serializeToCarve(cell.getJSON(), { engine }), saved, html)
    cell.destroy()
}
const platform = Object.getOwnPropertyDescriptor(globalThis.navigator, 'platform')
Object.defineProperty(globalThis.navigator, 'platform', { value: 'MacIntel', configurable: true })
const mac = mount('First\n\n' + figure)
placeBeforeFigure(mac, 'First')
press('Alt-Backspace')(mac)
assert.equal(serializeToCarve(mac.getJSON(), { engine }), 'Fi\n\n' + figure)
mac.destroy()
if (platform) Object.defineProperty(globalThis.navigator, 'platform', platform)
else delete globalThis.navigator.platform

// Each step keeps a document of its own, so the number of steps must not grow with the selected blocks.
const long = mount('First\n\n' + 'p\n\n'.repeat(50) + 'Last\n')
let steps = 0
long.on('transaction', ({ transaction }) => { steps += transaction.steps.length })
long.commands.setTextSelection({ from: 3, to: long.state.doc.content.size - long.state.doc.lastChild.nodeSize + 1 })
long.commands.keyboardShortcut('Enter')
assert.equal(serializeToCarve(long.getJSON(), { engine }), 'Fi\n\nLast\n')
assert.ok(steps < 5, `${steps} steps`)
long.destroy()

// An empty block that was a loaded code block has no source, so the save leaves it out until it has text.
for (const [source, saved, typed] of [
    ['= N\n\n```js\n```\n\nEnd.\n', '= N\n\nEnd.\n', '= N\n\nx\n\nEnd.\n'],
    ['> a\n>\n> ```\n> ```\n>\n> b\n', '> a\n>\n> b\n', '> a\n>\n> x\n>\n> b\n'],
]) {
    for (const change of ['toggleCodeBlock', 'setParagraph', 'setHeading']) {
        const editor = mount(source)
        let at = -1
        editor.state.doc.descendants((node, pos) => { if (node.type.name === 'codeBlock') at = pos })
        editor.chain().setTextSelection(at + 1)[change](change === 'setHeading' ? { level: 1 } : undefined).run()
        assert.equal(serializeToCarve(editor.getJSON(), { engine }), saved, `${change} in ${JSON.stringify(source)}`)
        editor.commands.insertContent('x')
        assert.equal(serializeToCarve(editor.getJSON(), { engine }), change === 'setHeading' ? typed.replace('x', '= x') : typed)
        editor.destroy()
    }
}

console.log('✓ Tiptap typing, paste and list toggles follow Carve 0.2')
