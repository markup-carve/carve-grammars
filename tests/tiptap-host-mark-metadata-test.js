import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as carve from '@markup-carve/carve'

const window = new Window()
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'ClipboardEvent', 'DragEvent', 'Event', 'KeyboardEvent']) {
    if (globalThis[name] === undefined) Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
}
const { Editor, Mark } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, proseMirrorToTree, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')

const TextStyle = Mark.create({
    name: 'textStyle',
    addAttributes: () => ({ color: { default: null } }),
    parseHTML: () => [{ tag: 'span[data-text-style]' }],
    renderHTML: ({ HTMLAttributes }) => ['span', { 'data-text-style': '', ...HTMLAttributes }, 0],
})
const Comment = Mark.create({
    name: 'comment',
    addAttributes: () => ({ thread: { default: null } }),
    parseHTML: () => [{ tag: 'span[data-comment]' }],
    renderHTML: ({ HTMLAttributes }) => ['span', { 'data-comment': '', ...HTMLAttributes }, 0],
})
const editor = new Editor({ extensions: [CarveKit, TextStyle, Comment] })
const mapping = { marks: {
    textStyle: { as: 'span', class: 'text-style', attributes: ['color'] },
    comment: { as: 'span', class: 'comment', attributes: ['thread'] },
} }
const options = { engine: carve, mapping }
const load = (source, map = mapping) => carveToProseMirror(source, { engine: carve, mapping: map })
const save = (json, map = mapping) => serializeToCarve(json, { engine: carve, mapping: map })
function throughEditor(json) {
    editor.commands.setCarveContent(json, { emitUpdate: false })
    return editor.getJSON()
}
function check(source) {
    const before = carve.parse(source)
    const once = save(throughEditor(load(source)))
    assert.ok(carve.treesEqual(carve.parse(once), before), `${JSON.stringify(source)} -> ${JSON.stringify(once)}`)
    const twice = save(throughEditor(load(once)))
    assert.equal(twice, once)
}
for (const type of ['textStyle', 'comment']) {
    assert.ok(editor.schema.marks[type].spec.attrs.carve, `${type} gains carve from CarveKit`)
}
for (const source of [
    'note [*marked*]{.text-style color=#c00} end\n',
    '[a]{.text-style color=red}[b]{.text-style color=red}\n',
    '[/x/]{.text-style color=red}[/y/]{.text-style color=red}\n',
    '[[x]{.text-style color=red}]{.comment thread=1}\n',
    '[[x]{.comment thread=1}]{.text-style color=red}\n',
    '[/x/]{.text-style color=#c00}\n',
    '*/[x]{.text-style color=#c00}/*\n',
]) check(source)

// A mark mapping's old opt-in flag is accepted but cannot change the metadata contract.
for (const flag of [false, true]) {
    const map = { marks: { textStyle: { ...mapping.marks.textStyle, carve: flag } } }
    assert.deepEqual(load('[x]{.text-style color=red}\n', map), load('[x]{.text-style color=red}\n'))
}
const hostMark = load('[[x]{.text-style color=red}]{.comment thread=1}\n').content[0].content[0].marks
for (const mark of hostMark) assert.deepEqual(Object.keys(mark.attrs.carve).sort(), ['$depth', '$id'])

const callbackMapping = { marks: { textStyle: {
    fromTree: (node) => node.type === 'span' && node.attrs?.classes?.[0] === 'text-style'
        ? { type: 'textStyle', attrs: { color: node.attrs.keyValues?.[0]?.[1] } } : null,
    toTree: (mark) => ({ type: 'span', attrs: { classes: ['text-style'], keyValues: [['color', mark.attrs.color]] } }),
} } }
const callbackSource = '[x]{.text-style color=red}\n'
const callbackLoaded = load(callbackSource, callbackMapping)
assert.deepEqual(Object.keys(callbackLoaded.content[0].content[0].marks[0].attrs.carve).sort(), ['$depth', '$id'])
assert.equal(save(throughEditor(callbackLoaded), callbackMapping), callbackSource)

// Metadata-free editor JSON receives the ruled lowest-free-depth order and is rewritten once.
const legacy = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [
    { type: 'textStyle', attrs: { color: 'red' } }, { type: 'bold', attrs: { carve: { $id: 1, $depth: 1 } } },
] }] }] }
assert.equal(save(legacy), '[*x*]{.text-style color=red}\n')
check(save(legacy))

function firstTextPosition(index) {
    let position
    editor.state.doc.descendants((node, at) => {
        if (position !== undefined) return false
        if (node.isTextblock) { position = at + 1 + index; return false }
        return true
    })
    return position
}
// Removing bold from history B keeps the host mark's recorded place inside italic.
throughEditor(load('*/[x]{.text-style color=#c00}/*\n'))
editor.chain().setTextSelection({ from: firstTextPosition(0), to: firstTextPosition(1) }).unsetMark('bold').run()
assert.equal(save(editor.getJSON()), '/[x]{.text-style color=#c00}/\n')

// setLink and a host recolor retain the loaded id on the edited part. Owned attributes split it.
for (const [source, command, expected] of [
    ['[ab](https://a.example)\n', () => editor.chain().setLink({ href: 'https://b.example' }).run(), '[a](https://a.example)[b](https://b.example)\n'],
    ['[ab]{.text-style color=red}\n', () => editor.chain().setMark('textStyle', { color: 'blue' }).run(), '[a]{.text-style color=red}[b]{.text-style color=blue}\n'],
]) {
    throughEditor(load(source))
    editor.commands.setTextSelection({ from: firstTextPosition(1), to: firstTextPosition(2) })
    command()
    assert.equal(save(editor.getJSON()), expected)
}

// Deterministic generated documents vary nesting, neighboring spans, marks and links.
let seed = 8186
function random(limit) {
    seed = (seed + 0x6D2B79F5) | 0
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return (((value ^ (value >>> 14)) >>> 0) % limit)
}
const wraps = [
    (text) => `[${text}]{.text-style color=red}`,
    (text) => `[${text}]{.text-style color=blue}`,
    (text) => `[${text}]{.comment thread=1}`,
    (text) => `[${text}]{.comment thread=2}`,
    (text) => `{*${text}*}`,
    (text) => `{/${text}/}`,
    (text) => `[${text}](https://e.example)`,
]
const words = ['a', 'b', 'cd', 'e f']
function generate(depth) {
    let source = ''
    for (let index = 0, count = 1 + random(3); index < count; index++) {
        let part = depth > 0 && random(3) > 0 ? generate(depth - 1) : words[random(words.length)]
        if (random(4) > 0) part = wraps[random(wraps.length)](part)
        source += part
    }
    return source
}
const seen = new Set()
for (let attempts = 0; seen.size < 1000 && attempts < 50000; attempts++) {
    const source = `${generate(2)}\n`
    if (seen.has(source)) continue
    seen.add(source)
    check(source)
}
assert.equal(seen.size, 1000)
console.log(`tiptap host marks: ${seen.size} generated documents and targeted editor histories preserve their trees`)
