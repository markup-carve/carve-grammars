import assert from 'node:assert/strict'
import fs from 'node:fs'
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
    const direct = serializeToCarve(editor.getJSON(), { engine, source })
    editor.commands.setContent(editor.getHTML())
    const cycled = serializeToCarve(editor.getJSON(), { engine })
    editor.destroy()
    return { direct, cycled }
}

/** The source carve-js's importer gives for the HTML the renderer writes, when it reports no loss. */
function imported(source) {
    const result = carve.importDocument(carve.render(source, { roundtrip: true }), { from: 'html' })
    return result.diagnostics.some((entry) => entry.severity === 'warning') ? null : result.source
}

// The lone CR of CC-430 and CC-1294: the HTML input stream turns it into a line feed, which reads as a soft break (C2-H-195 row 1).
const cases = JSON.parse(fs.readFileSync(new URL('../spec/spec/0.2/conformance/clause-cases.json', import.meta.url), 'utf8')).cases
for (const id of ['CC-430', 'CC-1294']) {
    const source = cases.find((entry) => entry.id === id).input
    assert.equal(source, 'a\rb')
    assert.deepEqual(saves(source), { direct: source, cycled: 'a\nb\n' }, id)
}

// A cell's plain text keeps the line feed as a data table does; a span in a cell, a title and code
// the writer cannot spell over two lines read it as a space; a line block splits at any inline depth.
for (const [source, cycled] of [
    ['| a\rb |\n', '{table header-rows=0}\n```csv\n"a\nb"\n```\n'],
    ['| *a\rb* |\n', '| *a b* |\n'],
    ['| `a\rb` |\n', '| `a b` |\n'],
    ['`a \r\rb`\n', '`a\nb`\n'],
    ['x `a\r%% b` c\n', 'x `a %% b` c\n'],
    ['::: note "T\rx"\nbody\n:::\n', '::: note "T x"\nbody\n:::\n'],
    ['::: |\na\rb\n:::\n', '::: |\na\nb\n:::\n'],
    ['::: |\na *b\rc*\n:::\n', '::: |\na *b*\n*c*\n:::\n'],
    ['::: |\n[a\rb](/u)\n:::\n', '::: |\n[a](/u)\n[b](/u)\n:::\n'],
    ['::: |\n[a\rb]{#x}\n:::\n', '::: |\n[a]{#x}\n[b]{}\n:::\n'],
    ['::: |\n*a\r\rb*\n:::\n', '::: |\n*a*\n*b*\n:::\n'],
    ['a `x\ry` b\n', 'a `x\ny` b\n'],
    ['\ra \r\r b\r\n', 'a\nb\n'],
]) {
    assert.equal(saves(source).cycled, cycled, JSON.stringify(source))
}

// Generated documents with lone CRs and CRLFs in every textblock the kit edits.
let seed = 1041
function random(n) {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed % n
}
const pick = (items) => items[random(items.length)]
const WORDS = ['alpha', 'beta', 'x', 'y']
const gap = () => pick([' ', '\r', ' \r', '\r ', '\r\r', ' '])
const words = () => Array.from({ length: 2 + random(3) }, () => pick(WORDS)).reduce((text, word) => `${text}${gap()}${word}`)
const piece = () => pick([
    () => words(),
    () => `\`${words()}\``,
    () => `[${words()}](/u)`,
    () => `*${words()}*`,
    () => `/${words()}/`,
])()
const inline = () => Array.from({ length: 1 + random(3) }, piece).reduce((text, next) => `${text} ${next}`)
const end = () => pick(['\n', '\r\n'])
const generated = () => pick([
    () => `${inline()}${end()}`,
    () => `${inline()}${end()}${inline()}${end()}`,
    () => `= ${inline()}${end()}`,
    () => `- ${inline()}${end()}- ${inline()}${end()}`,
    () => `1. ${inline()}${end()}`,
    () => `- [ ] ${inline()}${end()}`,
    () => `> ${inline()}${end()}`,
    () => `| ${inline()} | ${inline()} |${end()}`,
    () => `|= ${words()} |${end()}| ${inline()} |${end()}`,
    () => `::: note "${words()}"${end()}${inline()}${end()}:::${end()}`,
    () => `::: |${end()}${inline()}${end()}${inline()}${end()}:::${end()}`,
    () => `:: ${inline()}${end()}: ${inline()}${end()}`,
    () => `![x](y.png)${end()}^ ${inline()}${end()}`,
])()

let crs = 0
let likeImport = 0
let compared = 0
for (let i = 0; i < 100; i++) {
    const source = generated()
    if (source.replace(/\r\n/g, '').includes('\r')) crs++
    const { direct, cycled } = saves(source)
    assert.equal(direct, source, `${JSON.stringify(source)} saved without the HTML cycle`)
    const expected = imported(source)
    // A table of plain cells keeps the line feed in a data table, where the importer reads a space.
    if (expected !== null && !cycled.startsWith('{table')) {
        compared++
        if (cycled === expected) likeImport++
    }
}
assert.ok(crs >= 90, `only ${crs} of 100 generated documents hold a lone CR`)
assert.equal(likeImport, compared, `${compared - likeImport} of ${compared} generated documents save unlike the HTML importer reads them`)

console.log(`✓ The kit HTML cycle reads a lone CR as a line feed (100 generated documents, ${compared} as the importer reads them)`)
