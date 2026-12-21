// An edit keeps an ordered marker behind another marker (carve-wysiwyg#117), and typing at the edge of an
// inline extension never changes its content (carve-wysiwyg#118). Each case runs over generated variants.
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as engine from '@markup-carve/carve'

const window = new Window()
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'ClipboardEvent']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}
const { Editor } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')

const editor = new Editor({ extensions: [CarveKit] })

/** The saved source after `text` is typed at the position `pick` returns from the document's text nodes. */
function typed(source, pick, text) {
    editor.commands.setContent(carveToProseMirror(source, { engine }))
    const texts = []
    editor.state.doc.descendants((node, pos) => {
        if (node.isText) texts.push({ node, pos })
    })
    editor.commands.setTextSelection(pick(texts))
    // As a key press inserts it: with the marks of the cursor, through the kit's transaction filters.
    editor.view.dispatch(editor.state.tr.insertText(text))
    return serializeToCarve(editor.getJSON(), { engine, source })
}

const atEnd = ({ node, pos }) => pos + node.nodeSize

// The reproductions.
assert.equal(typed('- 1. Body\n', (texts) => atEnd(texts[0]), '!'), '- 1. Body!\n')
assert.equal(typed(':cite[a]\n', (texts) => texts[0].pos, 'x'), ':cite[a]\n')

// Ordered markers behind other markers, at three edit points: the source with the typed character, nothing else changed.
{
    const OPENERS = ['- ', '* ', '> ', '1. ', 'a) ']
    const MARKERS = ['1.', '2.', '1)', '3)', '01.', '9.', '10.', 'a.', 'B)', 'ii.', '.']
    const following = (marker) => marker === '.' ? '.' : marker.replace(/\d+|[a-zA-Z]+/, (value) => {
        if (/\d/.test(value)) return String(Number(value) + 1).padStart(value.length, '0')
        return value === 'ii' ? 'iii' : String.fromCharCode(value.charCodeAt(0) + 1)
    })
    const sources = []
    for (const marker of MARKERS) {
        for (const outer of ['', ...OPENERS]) {
            for (const inner of outer === '' ? [''] : ['', ...OPENERS]) {
                const prefix = outer + inner
                const lead = [...prefix].map((char) => (char === '>' ? '>' : ' ')).join('')
                sources.push(`${prefix}${marker} Body\n`, `${prefix}${marker} Body\n${lead}${following(marker)} Two\n`)
                sources.push(`:: term\n: ${prefix}${marker} Body\n`)
            }
        }
    }
    let cases = 0
    const failures = []
    for (const source of sources) {
        const texts = []
        const walk = (node) => {
            if (node.type === 'text') texts.push(node)
            for (const child of node.children ?? []) walk(child)
        }
        walk(engine.parse(source))
        for (const [pick, offset] of [
            [(nodes) => atEnd(nodes[0]), texts[0].pos.endOffset],
            [(nodes) => nodes[0].pos, texts[0].pos.startOffset],
            [(nodes) => atEnd(nodes.at(-1)), texts.at(-1).pos.endOffset],
        ]) {
            cases++
            const expected = `${source.slice(0, offset)}!${source.slice(offset)}`
            const saved = typed(source, pick, '!')
            if (saved !== expected) failures.push({ source, expected, saved })
        }
    }
    assert.deepEqual(failures, [])
    assert.ok(cases >= 1000, `${cases} marker cases`)
}

// Typing at the edges of a bracket construct, in several containers and after several neighbors. An inline extension
// keeps its content: a word character glued before it is refused, since no source spells it (C2-I-090); anything
// else goes outside the brackets. Inside the brackets the text is the extension's own.
{
    const CONSTRUCTS = [':cite[a]', ':cite[key]', ':kbd[Ctrl]', ':abbr[HTML]{title="x"}', ':x[a *b*]', ':cite[a]:cite[b]']
    const CONTAINERS = [['', ''], ['- ', ''], ['1. ', ''], ['> ', ''], ['# ', ''], ['| ', ' | c |'], [':: term\n: ', '']]
    const BEFORE = ['', 'y ', '(', '*y* ']
    const TYPED = ['x', '1', ' ', '-', 'é']
    let cases = 0
    const failures = []
    for (const construct of CONSTRUCTS) {
        for (const [open, close] of CONTAINERS) {
            for (const before of BEFORE) {
                const source = `${open}${before}${construct} z${close}\n`
                const contents = (tree) => {
                    const found = []
                    const walk = (node) => {
                        if (node.type === 'inline_extension') found.push(JSON.stringify(node.children))
                        for (const child of node.children ?? []) walk(child)
                    }
                    walk(tree)
                    return found
                }
                const strip = (node) => JSON.parse(JSON.stringify(node, (key, value) => (key === 'pos' ? undefined : value)))
                const loaded = contents(strip(engine.parse(source)))
                for (const text of TYPED) {
                    for (const edge of ['start', 'end']) {
                        cases++
                        const pick = (nodes) => {
                            const inside = nodes.filter(({ node }) => node.marks.some((mark) => mark.type.name === 'carveInlineExtension'))
                            return edge === 'start' ? inside[0].pos : atEnd(inside.at(-1))
                        }
                        let saved
                        try {
                            saved = typed(source, pick, text)
                        } catch (error) {
                            failures.push({ source, text, edge, error: error.message })
                            continue
                        }
                        const after = contents(strip(engine.parse(saved)))
                        if (JSON.stringify(after) !== JSON.stringify(loaded)) failures.push({ source, text, edge, saved })
                    }
                }
            }
        }
    }
    assert.deepEqual(failures, [])
    assert.ok(cases >= 1000, `${cases} edge cases`)
}

editor.destroy()
console.log('tiptap-edit-edges: ok')
