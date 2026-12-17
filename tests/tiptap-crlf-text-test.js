import assert from 'node:assert'

const engine = await import('@markup-carve/carve')
const { carveToProseMirror, proseMirrorToTree, serializeToCarve } = await import('../tiptap/index.js')

const bold = [{ type: 'bold' }]
const text = (value, marks) => ({ type: 'text', text: value, ...(marks ? { marks } : {}) })
const doc = (...content) => ({ type: 'doc', content })
const paragraph = (...content) => doc({ type: 'paragraph', content })
const save = (json, options = {}) => serializeToCarve(json, { engine, ...options })

// Each text of a loaded document that holds `LF` gets a line ending there.
const withEnding = (json, ending) => JSON.parse(JSON.stringify(json).replaceAll('LF', JSON.stringify(ending).slice(1, -1)))

// A CRLF saves as a line feed does, wherever the kit holds text.
for (const source of [
    'aLFb',
    'aLFLFb',
    'a *bLFc* d',
    '[aLFb](/u)',
    '`aLFb`',
    '$`aLFb`',
    'x ![aLFb](/u) y',
    '= aLFb',
    '- aLFb',
    '> aLFb',
    '```\naLFb\n```',
    '```=html\n<p>LF</p>\n```',
    '%%%\naLFb\n%%%',
    '|= h |\n| aLFb |',
    '|= h |\n| *aLFb* |',
    '|= h |\n| `aLFb` |',
    '![x](/u)\n^ aLFb',
]) {
    const loaded = carveToProseMirror(`${source}\n`, { engine })
    const json = loaded.doc ?? loaded
    assert(JSON.stringify(json).includes('LF'), source)
    const saved = save(withEnding(json, '\n'))
    assert.strictEqual(save(withEnding(json, '\r\n')), saved, source)
    assert(!saved.includes('\r'), source)
}

// The two characters can stand in texts with different marks, and the CR in a text of its own.
assert.strictEqual(save(paragraph(text('a\r'), text('\nb', bold))), save(paragraph(text('a'), text('\nb', bold))))
assert.strictEqual(save(paragraph(text('a'), text('\r', bold), text('\nb'))), 'a\nb\n')

// A CR with no line feed behind it is text (C2-B-010).
assert.strictEqual(save(paragraph(text('a\rb'))), 'a\rb\n')
assert.strictEqual(save(paragraph(text('a\n\rb'))), 'a\n\rb\n')
assert.throws(() => save(paragraph(text('a\r'))), /loss report/)

// The given document stays as it is.
const given = paragraph(text('a\r\nb'))
save(given)
assert.deepStrictEqual(given, paragraph(text('a\r\nb')))

// The attributes of a host's own node belong to the host.
const seen = []
const mapping = { nodes: { note: { toTree: (node) => { seen.push(node.attrs.value); return { type: 'paragraph', children: [{ type: 'text', value: 'x' }] } } } } }
proseMirrorToTree(doc({ type: 'note', attrs: { value: 'a\r\nb' } }), { mapping })
assert.deepStrictEqual(seen, ['a\r\nb'])

console.log('tiptap CRLF text ok')
