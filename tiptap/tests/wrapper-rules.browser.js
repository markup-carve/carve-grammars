import { Editor } from '@tiptap/core'
import * as engine from '@markup-carve/carve'
import { CarveKit, carveToProseMirror, serializeToCarve } from '../index.js'

function equal(actual, expected, source = '') {
    if (actual !== expected) throw new Error(`${source} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
}

function caret(editor, text, offset = 0) {
    let at
    editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text === text) at = pos + offset
    })
    if (!at) throw new Error(`Missing text ${text}`)
    editor.commands.setTextSelection(at)
}

function key(editor, name) {
    const event = new window.KeyboardEvent('keydown', { key: name, keyCode: name === 'Enter' ? 13 : 8 })
    if (!editor.view.someProp('handleKeyDown', handle => handle(editor.view, event))) throw new Error(`Unhandled ${name}`)
}

function edit(source, action, expected, editingRules = true) {
    const extensions = [editingRules ? CarveKit : CarveKit.configure({ editingRules })]
    const editor = new Editor({ extensions, content: carveToProseMirror(source, { engine }) })
    document.body.append(editor.view.dom)
    try {
        action(editor)
        const saved = serializeToCarve(editor.getJSON(), { engine, source })
        equal(saved, expected, source)
        equal(serializeToCarve(carveToProseMirror(saved, { engine }), { engine }), expected)
    } finally {
        editor.destroy()
    }
}

// Removing quotes and clearing a heading must leave distinct attribute slots.
for (const [source, command, expected] of [
    ['{#q}\n> {#h}\n> == Hello\n', 'toggleBulletList', '{#q}\n- {#h}\n  Hello\n'],
    ['{#q}\n> {#p}\n> Hello\n', 'toggleBulletList', '{#q}\n> - {#p}\n>   Hello\n'],
    ['{#q}\n> {#h .red k=v}\n> == Hello\n', 'toggleOrderedList', '{#q}\n. {#h .red k=v}\n  Hello\n'],
    ['{#q}\n> {.red k=v}\n> == Hello\n', 'toggleTaskList', '{#q}\n- [ ] {.red k=v}\n  Hello\n'],
    ['{#q}\n> {#r}\n> > {#h}\n> > == Hello\n', 'toggleBulletList', '{#q}\n-{#r} {#h}\n  Hello\n'],
    ['{#q}\n> {#r}\n> > {#s}\n> > > {#h}\n> > > == Hello\n', 'toggleBulletList'],
]) {
    edit(source, editor => {
        caret(editor, 'Hello')
        editor.commands[command]()
    }, expected ?? source)
}

edit('{#q lang=en}\n> == Hello\n\n{#l lang=de}\n-{#n} Next\n', editor => {
    caret(editor, 'Hello')
    editor.commands.toggleBulletList()
}, '{#l lang=de}\n- {#q lang=en}\n  Hello\n-{#n} Next\n')

edit('- First\n\n  {#q}\n  > Hello\n- Next\n', editor => {
    caret(editor, 'Hello')
    editor.commands.toggleBlockquote()
}, '- First\n\n  {#q}\n  Hello\n- Next\n')

edit('{.red k=v}\n== Hello\n', editor => {
    caret(editor, 'Hello')
    editor.chain().resetAttributes('heading', 'carve').toggleBulletList().run()
}, '- Hello\n')

// Wrapper conversions, partial lifts, joins and refusal when both slots are taken.
for (const [source, text, command, expected] of [
    ['{#z .test}\n> Zitat\n', 'Zitat', 'toggleBlockquote', '{#z .test}\nZitat\n'],
    ['{#q}\n> Erster\n>\n> Zweiter\n', 'Erster', 'toggleBlockquote', 'Erster\n\n{#q}\n> Zweiter\n'],
    ['{#q .k}\n> Eins\n>\n> Zwei\n>\n> Drei\n', 'Zwei', 'toggleBlockquote', '{#q .k}\n> Eins\n\nZwei\n\n{.k}\n> Drei\n'],
    ['{#Plan}\n- Punkt\n\n= Plan\n', 'Punkt', 'toggleBulletList', '{#Plan}\nPunkt\n\n= Plan\n'],
    ['-{#one .flag} First\n', 'First', 'toggleBulletList', '{#one .flag}\nFirst\n'],
    ['- First\n\n{#two}\n1. Second\n\nAfter\n', 'Second', 'toggleBulletList', '{#two}\n- First\n- Second\n\nAfter\n'],
    ['Erstens\n\n{#todo .hot}\n- Zweitens\n', 'Erstens', 'toggleBulletList', '{#todo .hot}\n- Erstens\n- Zweitens\n'],
    ['{.first}\n- Eins\n\nMitte\n\n{#todo .hot}\n- Drei\n', 'Mitte', 'toggleBulletList', '{#todo .first .hot}\n- Eins\n- Mitte\n- Drei\n'],
    ['{#a}\n- Alpha\n\nMitte\n\n{#b}\n- Beta\n', 'Mitte', 'toggleBulletList', '{#a}\n- Alpha\n- Mitte\n-{#b} Beta\n'],
    ['{#first}\n- One\n\nMitte\n\n{#second}\n-{#item} Two\n', 'Mitte', 'toggleBulletList'],
    ['{#all}\n-{#first} One\n', 'One', 'toggleBulletList'],
    ['- [x] Eins\n- Zwei\n', 'Zwei', 'toggleTaskList', '- [x] Eins\n- [ ] Zwei\n'],
]) {
    edit(source, editor => {
        caret(editor, text)
        editor.commands[command]()
    }, expected ?? source)
}

for (const [source, text, offset, expected] of [
    ['Eins zwei.\n', 'Eins zwei.', 4, 'Eins\n\nzwei.\n'],
    ['{#ziel}\n== Drei vier\n', 'Drei vier', 5, '{#ziel}\n== Drei\n\n== vier\n'],
    ['{#ziel}\nAbsatz.\n', 'Absatz.', 0, 'Null\n\n{#ziel}\nAbsatz.\n'],
    ['- {#li}\n  Hallo Welt\n', 'Hallo Welt', 5, '- {#li}\n  Hallo\n- Welt\n'],
    ['- {#li}\n  One Two\n', 'One Two', 0, '- Null\n- {#li}\n  One Two\n'],
    ['-{#one} FirstSecond\n', 'FirstSecond', 5, '-{#one} First\n- Second\n'],
]) {
    edit(source, editor => {
        caret(editor, text, offset)
        key(editor, 'Enter')
        if (!offset) editor.chain().setTextSelection(text === 'Absatz.' ? 1 : 3).insertContent('Null').run()
    }, expected)
}

for (const [source, text, expected] of [
    ['-{#one .flag} Punkt\n', 'Punkt', '{#one .flag}\nPunkt\n'],
    ['{#q}\n> Quoted\n', 'Quoted', '{#q}\nQuoted\n'],
]) {
    edit(source, editor => {
        caret(editor, text)
        key(editor, 'Backspace')
    }, expected)
}

edit('Text\n\n- [x] Fertig\n- Offen\n', editor => editor.chain().selectAll().toggleTaskList().run(),
    '- [ ] Text\n- [x] Fertig\n- [ ] Offen\n')
edit('- [x] Fertig\n\nAbsatz\n', editor => {
    caret(editor, 'Fertig')
    editor.commands.updateAttributes('taskItem', { checked: false })
    editor.chain().selectAll().toggleTaskList().run()
}, '- [ ] Fertig\n- [ ] Absatz\n')
edit('{#q}\n> Quoted\n', editor => editor.commands.toggleBlockquote(), 'Quoted\n', false)

edit('{#q .wide lang=en}\n> {.lead lang=de}\n> Quoted\n\n![Logo](logo.png)\n^ Caption\n', editor => {
    caret(editor, 'Quoted')
    editor.commands.toggleBlockquote()
}, '{#q .lead .wide lang=de}\nQuoted\n\n![Logo](logo.png)\n^ Caption\n')

edit('{#a}\n- Alpha\n\nMitte\n\n{#b}\n- Beta\n', editor => {
    caret(editor, 'Mitte')
    editor.commands.toggleBulletList()
    editor.commands.undo()
    editor.commands.redo()
}, '{#a}\n- Alpha\n- Mitte\n-{#b} Beta\n')

// A host editing the attributes themselves is not lifting or joining the wrapper.
edit('{#old}\n> Quoted\n', editor => {
    editor.commands.updateAttributes('blockquote', { carve: { attrs: { id: 'new' } } })
}, '{#new}\n> Quoted\n')
edit('{#old}\n> Quoted\n', editor => editor.commands.resetAttributes('blockquote', 'carve'), '> Quoted\n')
edit('== Alpha beta\n', editor => {
    caret(editor, 'Alpha beta', 5)
    key(editor, 'Enter')
    equal(editor.state.doc.child(1).attrs.carve?.generatedId, undefined)
}, '== Alpha\n\n== beta\n')

edit('{#q}\n> Alpha\n', editor => editor.chain().toggleBlockquote().toggleHeading({ level: 2 }).run(),
    '{#q}\n== Alpha\n')
edit('- [x] Foo\n- Bar\n', editor => {
    editor.chain().toggleTaskList().updateAttributes('taskItem', { checked: false }).run()
}, '- [ ] Foo\n- [ ] Bar\n')
edit('{#old}\n> Alpha\n', editor => {
    editor.chain().resetAttributes('blockquote', 'carve').toggleBulletList().run()
}, '> - Alpha\n')

edit('-{#target} [x] Foo\n', editor => {
    editor.chain().updateAttributes('taskItem', { checked: false }).toggleTaskList().run()
}, '{#target}\nFoo\n')
edit('{#old}\n> Alpha\n', editor => {
    editor.chain().updateAttributes('blockquote', { carve: { attrs: { id: 'new' } } }).toggleBlockquote().run()
}, '{#new}\nAlpha\n')
edit('{#q}\n> ![img](u)\n> ^ caption\n', editor => {
    editor.chain().setNodeSelection(1).toggleBlockquote().run()
}, '{#q}\n![img](u)\n^ caption\n')
edit('{#x}\nOriginal\n', editor => {
    editor.commands.insertContentAt(0, editor.getJSON().content[0])
}, 'Original\n\n{#x}\nOriginal\n')
edit('Try `alpha  beta` today\n', editor => {
    caret(editor, 'alpha  beta', 5)
    key(editor, 'Enter')
    equal(editor.state.doc.child(1).textContent, '  beta today')
}, 'Try `alpha`\n\n`  beta` today\n')
