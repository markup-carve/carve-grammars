import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as carve from '@markup-carve/carve'

const window = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}
const { Editor } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')

const engine = carve

/** Saved straight from the loaded document, and saved after the editor's own `setContent(getHTML())`. */
function saves(source) {
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    const direct = serializeToCarve(editor.getJSON(), { engine })
    editor.commands.setContent(editor.getHTML())
    const cycled = serializeToCarve(editor.getJSON(), { engine })
    editor.destroy()
    return { direct, cycled }
}

// The three inputs of #1039, and a code span holding a line end (syntax-inline-9).
for (const source of ['a ` x ` b\n', '::: |\nRoses are red\n  Violets are blue\n:::\n', '[Click  here](/u)\n', 'a `b\nc` d\n']) {
    assert.equal(saves(source).cycled, source, `${JSON.stringify(source)} through getHTML and setContent`)
}

// Generated documents: code spans with runs of spaces, line block lines with leading spaces, text with double spaces.
let seed = 1039
function random(n) {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed % n
}
const pick = (items) => items[random(items.length)]
const WORDS = ['alpha', 'beta', 'gamma', 'delta', 'x', 'y']
const gap = () => ' '.repeat(1 + random(3))
const words = () => Array.from({ length: 2 + random(3) }, () => pick(WORDS)).reduce((text, word) => `${text}${gap()}${word}`)
const piece = () => pick([
    () => words(),
    () => `\`${pick(['', ' '])}${words()}${pick(['', ' ', '  '])}\``,
    () => `[${words()}](/u)`,
    () => `*${words()}*`,
])()
const inline = () => Array.from({ length: 1 + random(3) }, piece).reduce((text, next) => `${text}${gap()}${next}`)
const lines = () => Array.from({ length: 2 + random(3) }, () => `${' '.repeat(random(4))}${inline()}`).join('\n')
const generated = () => pick([
    () => `${inline()}\n`,
    () => `= ${inline()}\n`,
    () => `- ${inline()}\n`,
    () => `1. ${inline()}\n`,
    () => `- [ ] ${inline()}\n`,
    () => `> ${inline()}\n`,
    () => `| ${inline()} |\n`,
    () => `::: note\n${inline()}\n:::\n`,
    () => `::: |\n${lines()}\n:::\n`,
    () => `${inline()}\n\n::: |\n${lines()}\n:::\n`,
])()

let kept = 0
for (let i = 0; i < 300; i++) {
    const source = generated()
    const { direct, cycled } = saves(source)
    assert.equal(cycled, direct, `${JSON.stringify(source)} through getHTML and setContent`)
    if (direct === source) kept++
}
assert.ok(kept >= 270, `only ${kept} of 300 generated documents save byte for byte`)

// HTML from elsewhere still collapses its source indentation.
const editor = new Editor({ extensions: [CarveKit] })
editor.commands.setContent('<p>\n    Hello\n    world,  <code>a  b</code>\n</p><h2>  Title  </h2>')
assert.deepEqual(editor.getJSON().content.slice(0, 2).map((node) => node.content.map((text) => text.text).join('')), ['Hello world, a b', 'Title'])
editor.destroy()

console.log(`✓ The kit HTML cycle keeps whitespace (${kept} of 300 generated documents byte for byte)`)
