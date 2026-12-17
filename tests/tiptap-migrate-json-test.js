// Editor JSON of 0.2.7 and earlier loads, converts and saves without losing anything.
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'

const window = new Window()
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'KeyboardEvent']) {
    Object.defineProperty(globalThis, name, { value: window[name] ?? window, configurable: true })
}
const { Editor } = await import('@tiptap/core')
const engine = await import('@markup-carve/carve')
const { CarveKit, carveToProseMirror, migrateProseMirrorJson, serializeToCarve } = await import('../tiptap/index.js')

/** The JSON 0.2.7 made: the text as content, the media line a paragraph. */
function old(json) {
    const { attrs: { value, ...attrs } = {}, ...node } = json
    if (['carveComment', 'carveRawBlock', 'carveFrontmatter'].includes(json.type)) {
        return { ...node, attrs, ...(value ? { content: [{ type: 'text', text: value }] } : {}) }
    }
    return {
        ...json,
        ...(json.type === 'carveMedia' ? { type: 'paragraph' } : {}),
        ...(json.content ? { content: json.content.map(old) } : {}),
    }
}

const sources = [
    '%% note\n\nText\n', '%%%\na\nb\n%%%\n', '%%\n\nText\n', '```=html\n<b>x</b>\n```\n', '```=html\n```\n\nText\n', '---\ntitle: T\n---\n\nText\n',
    '- a\n\n  %% in a list\n\n  b\n', '![a](a.png)\n^ Caption\n', '{#x .y}\n![a](a.png)\n%% one\n%% two\n^ Caption\n', '$$`x`\n^ Formula\n',
    '> ![a](a.png)\n> ^ Inner\n^ Outer\n', '::: figure\n![a](a.png)\n^ A\n\n![b](b.png)\n^ B\n:::\n^ Both\n', '> Quote\n^ Who\n', '![a](a.png)\n',
]
for (const source of sources) {
    const current = carveToProseMirror(source, { engine })
    const stored = old(current)
    const before = JSON.stringify(stored)
    assert.notStrictEqual(before === JSON.stringify(current), /%%|=html|---|\^/.test(source) && !source.startsWith('> Quote'), source)
    assert.deepStrictEqual(migrateProseMirrorJson(stored), current, source)
    assert.strictEqual(JSON.stringify(stored), before, 'the argument changed')
    assert.deepStrictEqual(migrateProseMirrorJson(current), current, source)
    assert.strictEqual(serializeToCarve(stored, { engine }), source)
    // The kit converts what an editor is given.
    const editor = new Editor({ extensions: [CarveKit], content: stored })
    assert.deepStrictEqual(editor.getJSON(), editor.schema.nodeFromJSON(current).toJSON(), source)
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine }), source)
    editor.commands.setContent('<p>x</p>')
    editor.commands.setContent(stored)
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine }), source)
    editor.commands.setCarveContent(stored)
    editor.state.doc.check()
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine }), source)
    // A ProseMirror fragment is taken as it is.
    editor.commands.setContent(editor.state.doc.content)
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine }), source)
    // The HTML 0.2.7 wrote has no media line of its own either.
    const html = editor.getHTML()
    const legacy = html.replaceAll(' data-carve-type="media"', '')
    assert.strictEqual(legacy !== html, JSON.stringify(current).includes('carveMedia'), source)
    editor.commands.setContent(legacy)
    assert.strictEqual(editor.getHTML(), html, source)
    editor.destroy()
}

for (const value of [null, undefined, '<p>x</p>', 3, [], {}]) assert.deepStrictEqual(migrateProseMirrorJson(value), value)
const note = { type: 'carveComment', attrs: { value: 'note' }, content: [] }
assert.deepStrictEqual(migrateProseMirrorJson(note), note)
{
    const editor = new Editor({ extensions: [CarveKit], content: '<p>x</p>' })
    editor.commands.insertContent({ type: 'carveComment', content: [{ type: 'text', text: 'note' }] })
    editor.state.doc.check()
    assert.match(serializeToCarve(editor.getJSON(), { engine }), /^%% note$/m)
    editor.destroy()
}
// A paragraph that is no media line stays one.
const other = { type: 'carveCaptioned', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }, { type: 'carveCaption' }] }
assert.deepStrictEqual(migrateProseMirrorJson(other), other)
// Blank text beside a figure's image, which 0.2.7 accepted.
{
    const image = { type: 'image', attrs: { src: 'a.png', alt: 'a' } }
    const caption = { type: 'carveCaption', content: [{ type: 'text', text: 'C' }] }
    const figure = (type, ...content) => ({ type: 'carveCaptioned', content: [{ type, content }, caption] })
    for (const content of [[image, { type: 'text', text: ' ' }], [{ type: 'text', text: ' ' }, image]]) {
        assert.deepStrictEqual(migrateProseMirrorJson(figure('paragraph', ...content)), figure('carveMedia', image))
    }
}
// Content such a block never held is still invalid, and its text is kept where that is not checked.
{
    const broken = { type: 'carveComment', content: [{ type: 'text', text: 'note' }, { type: 'image', attrs: { src: 'a.png' } }] }
    assert.deepStrictEqual(migrateProseMirrorJson(migrateProseMirrorJson(broken)), migrateProseMirrorJson(broken))
    const editor = new Editor({ extensions: [CarveKit], content: '<p>x</p>' })
    const before = JSON.stringify(editor.getJSON())
    let refused = false
    try {
        refused = !editor.commands.insertContent(broken, { errorOnInvalidContent: true })
    } catch {
        refused = true
    }
    assert.ok(refused)
    assert.strictEqual(JSON.stringify(editor.getJSON()), before)
    editor.commands.setContent({ type: 'doc', content: [broken, { type: 'paragraph' }] })
    assert.match(serializeToCarve(editor.getJSON(), { engine }), /^%% note$/m)
    editor.destroy()
}

// Malformed content stays, for Tiptap to report.
for (const content of [[{ type: 'text' }], [null], 'x']) {
    const broken = { type: 'carveComment', content }
    assert.deepStrictEqual(migrateProseMirrorJson(broken).content, content)
}
for (const child of [null, { type: 'text' }, {}]) {
    const line = { type: 'paragraph', content: [{ type: 'image', attrs: { src: 'a.png' } }, child] }
    assert.deepStrictEqual(migrateProseMirrorJson({ type: 'carveCaptioned', content: [line, { type: 'carveCaption' }] }).content[0], line)
}
// Plain spaces beside the image go, others are content.
for (const [space, kept] of [[{ text: ' ' }, false], [{ text: '\u00a0' }, true], [{ text: ' ', marks: [{ type: 'carveTextData', attrs: { id: 's' } }] }, true]]) {
    const line = { type: 'paragraph', content: [{ type: 'image', attrs: { src: 'a.png' } }, { type: 'text', ...space }] }
    const [moved] = migrateProseMirrorJson({ type: 'carveCaptioned', content: [line, { type: 'carveCaption' }] }).content
    if (kept) assert.deepStrictEqual(moved, line)
    else assert.strictEqual(moved.content.length, 1)
}
// A value of another type never gets into an open editor as something its field cannot show.
for (const value of [null, 5, { a: 1 }]) {
    const editor = new Editor({ extensions: [CarveKit], content: '<p>x</p>', element: document.createElement('div') })
    const { warn } = console
    console.warn = () => {}
    try {
        editor.commands.insertContent({ type: 'carveComment', attrs: { value } })
    } finally {
        console.warn = warn
    }
    assert.match(serializeToCarve(editor.getJSON(), { engine }), /^x$/m)
    editor.destroy()
}
console.log('old editor JSON loads')
