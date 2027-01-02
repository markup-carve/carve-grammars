import assert from 'node:assert'
import fs from 'node:fs'
import { Window } from 'happy-dom'
import * as carve from '@markup-carve/carve'
import { Node as PMNode } from '@tiptap/pm/model'
import { clauseCases } from './lib/clause-cases.js'

const window = new Window()
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'ClipboardEvent']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
    }
}
const { Editor, getSchema } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, proseMirrorToTree, proseMirrorToTreeWithOrigins, serializeToCarve, treeToProseMirror } = await import('@markup-carve/carve-grammars/tiptap')

const engine = carve
const schema = getSchema([CarveKit])
const editor = new Editor({ extensions: [CarveKit] })
// These depth-cap cases need parser positions and authored layout to spell collapsed reference keys.
const layoutCases = new Set(['CC-2323', 'CC-2324', 'CC-2426', 'CC-2427', 'CC-2428', 'CC-2429', 'CC-2430', 'CC-2431', 'CC-2432'])
// carve-js 0.2.5 reports a loss for the parsed tree of these: a comment above a caption or behind a cell, and a
// reference that runs over a list item in a quote.
const refusedCases = new Set(['CC-8557', 'CC-8703', 'CC-8774', 'CC-8850', 'CC-8851', 'CC-8852', 'CC-8913', 'CC-8914', 'CC-9016', 'CC-9049', 'CC-9074', 'CC-9587', 'CC-9589'])

/** The tree of `source` after parse -> ProseMirror -> schema check -> editor -> tree. */
function throughEditor(source) {
    const tree = carve.parse(source)
    const json = treeToProseMirror(tree)
    PMNode.fromJSON(schema, json).check()
    editor.commands.setCarveContent(json, { emitUpdate: false })
    return { tree, json: editor.getJSON() }
}

function assertRoundTrip(source, label = JSON.stringify(source)) {
    const { tree, json } = throughEditor(source)
    const back = proseMirrorToTree(json)
    assert.ok(carve.treesEqual(back, tree), `${label}: tree after the editor\n${JSON.stringify(carve.diffTree(tree, back)).slice(0, 600)}`)
    let written
    try {
        written = carve.write(back)
    } catch (error) {
        assert.ok(error instanceof carve.CarveWriteError)
        const collapsedKey = layoutCases.has(label) && error.diagnostics.length > 0
            && error.diagnostics.every((entry) => entry.code === 'field-unspellable' && entry.path.endsWith('/key'))
        const layoutBreak = error.diagnostics.length > 0
            && error.diagnostics.every((entry) => entry.code === 'structure-unspellable' && entry.message.includes('hard_break'))
        const refused = () => {
            // `back` is the parsed tree, so the refusal is the engine's: the kit surfaces it and keeps the loaded source.
            assert.throws(() => carve.write(tree), carve.CarveWriteError, `${label}: the engine refuses the parsed tree too`)
            assert.throws(() => serializeToCarve(json, { engine }), carve.CarveWriteError, `${label}: the kit reports the loss`)
            assert.strictEqual(serializeToCarve(json, { engine, source }), source, `${label}: unedited source is kept byte for byte`)
            return json
        }
        const unspellable = error.diagnostics.length > 0 && error.diagnostics.every((entry) => entry.code.endsWith('-unspellable'))
        // A lone CR that ends the input is content with no canonical spelling (C2-W-016).
        if (source.endsWith('\r') && unspellable) {
            refused()
            const edited = structuredClone(json)
            edited.content.unshift({ type: 'paragraph', content: [{ type: 'text', text: 'Added.' }] })
            assert.strictEqual(serializeToCarve(edited, { engine, source }), `Added.\n\n${source}`, `${label}: an edit above keeps the final CR`)
            return json
        }
        if (!collapsedKey && !layoutBreak) {
            if (unspellable && refusedCases.has(label)) return refused()
            throw error
        }
        const { tree: layoutTree, layout } = carve.parseWithLayout(source)
        written = carve.write(collapsedKey ? layoutTree : back, { layout })
    }
    assert.ok(carve.treesEqual(carve.parse(written), tree), `${label}: written source reads back`)
    assert.strictEqual(serializeToCarve(json, { engine, source }), source, `${label}: unedited source is kept byte for byte`)
    return json
}

function types(json, out = new Set()) {
    if (Array.isArray(json)) json.forEach((item) => types(item, out))
    else if (json !== null && typeof json === 'object') {
        if (typeof json.type === 'string') out.add(json.type)
        for (const value of Object.values(json)) if (typeof value === 'object') types(value, out)
    }
    return out
}

// One case per node type the editor shows, with the ProseMirror type it must load as.
const CASES = [
    ['::: note "Read this"\nBody *text*.\n:::\n', ['carveAdmonition', 'carveTitle', 'bold']],
    ['{.box #main}\n:::\nInside a div.\n:::\n', ['carveDiv']],
    ['::: "A titled div"\nx\n:::\n', ['carveDiv', 'carveTitle']],
    [':::: tabs\n::: tab "One"\nFirst.\n:::\n::: tab "Two"\nSecond.\n:::\n::::\n', ['carveDiv', 'carveTitle']],
    ['![A cat](cat.png)\n^ The cat.\n', ['carveCaptioned', 'carveCaption', 'image']],
    [':: Term\n: Definition text.\n', ['carveDefinitionList', 'carveDefinitionTerm', 'carveDefinitionDescription']],
    ['::: |\nline one\n  line two\n:::\n', ['carveLineBlock', 'carveLine']],
    ['Inline $`x^2`$ and display $$`\\sum x`$$.\n', ['carveMath']],
    ['Text[^n].\n\n[^n]: The note.\n', ['carveFootnoteRef', 'carveFootnote']],
    ['%% a line comment\n\nText.\n', ['carveComment']],
    ['%%%\nblock comment\n%%%\n', ['carveComment']],
    ['{#intro .lead}\nA paragraph with attributes.\n', ['paragraph']],
    ['- [x] done\n- [ ] open\n- [?] unsure\n', ['taskList', 'taskItem']],
    ['```js title="a.js"\nconst a = 1;\n```\n', ['codeBlock']],
    ['{.diff}\n```\n- a\n+ b\n```\n', ['codeBlock']],
    ['|= a |= b |\n| 1 | 2 |\n', ['table', 'tableRow', 'tableHeader', 'tableCell']],
    ['1. one\n2. two\n', ['orderedList', 'listItem']],
    ['> quoted\n', ['blockquote']],
    ['# Heading\n\nPara with /em/, {_under_}, {~strike~}, {=mark=}, {^sup^}, {,sub,}, {+ins+} and {-del-}.\n', ['heading', 'italic', 'underline', 'strike', 'highlight', 'superscript', 'subscript', 'carveInsert', 'carveDelete']],
    ['A [link](https://example.com) and `code`.\n', ['link', 'code']],
    ['---\ntitle: x\n---\n\nBody.\n', ['carveFrontmatter']],
    ['Line one\\\nline two\n', ['hardBreak']],
]
for (const [source, expected] of CASES) {
    const json = assertRoundTrip(source)
    const seen = types(json)
    for (const type of expected) assert.ok(seen.has(type), `${JSON.stringify(source)} loads a ${type} (saw ${[...seen].join(', ')})`)
}

// Every conformance example and clause case of the 0.2 corpus.
const dir = new URL('../spec/spec/0.2/conformance/', import.meta.url)
const examples = JSON.parse(fs.readFileSync(new URL('examples.json', dir), 'utf8')).examples
const expectsWriterLoss = (entry) => entry.expected?.diagnostics?.some((diagnostic) =>
    diagnostic.code?.endsWith('-unspellable'))
const corpus = [
    ...examples.filter((example) => typeof example.input === 'string').map((example) => [example.id, example.input]),
    ...clauseCases.filter((entry) => typeof entry.input === 'string' && !expectsWriterLoss(entry))
        .map((entry) => [entry.id, entry.input]),
]
// Editing a marked row must not convert an untouched imported row into authored marks.
{
    const entry = clauseCases.find((item) => item.id === 'CC-3291')
    assert.ok(entry, 'CC-3291 supplied tree exists')
    for (const columnIndex of [0, 1]) {
        const json = treeToProseMirror(entry.tree)
        json.content[0].content[1].content[columnIndex].attrs.colspan = 2
        const rows = proseMirrorToTree(json).children[0].children[0].children
        assert.deepStrictEqual(rows[0].children, entry.tree.children[0].children[0].children[0].children,
            'untouched imported row keeps its count-only span')
    }
    const marked = treeToProseMirror(carve.parse('| a | b |\n| ^ | c |\n'))
    marked.content[0].content[0].content[0].attrs.rowspan = 1
    const following = proseMirrorToTree(marked).children[0].children[0].children[1]
    assert.ok(following.children.every((cell) => cell.span !== 'rowspan'),
        'a preceding geometry edit removes its now stale mark in the following row')
}
for (const [id, source] of corpus) assertRoundTrip(source, id)

// An edit above a block that ends the source in a lone CR keeps that block's source and its CR.
for (const source of ['a\r', '> q\r', 'Intro.\n\na\r', '- ![]()![]()\r']) {
    assertRoundTrip(source)
    const json = carveToProseMirror(source, { engine })
    json.content.splice(0, json.content.length - 1, { type: 'paragraph', content: [{ type: 'text', text: 'Changed.' }] })
    const out = serializeToCarve(json, { engine, source })
    assert.ok(out.endsWith('\r') && carve.treesEqual(carve.parse(out), proseMirrorToTree(json)), JSON.stringify(source))
}
// A renamed reference still finds its heading's new address when the kept source ends in a lone CR.
for (const last of ['- a\r', ':::\r', '```\r', '> a\r']) {
    const source = `{#a}\n= rt [b]\n\nx [rt [b]][] y\n\n${last}`
    const json = carveToProseMirror(source, { engine })
    json.content[0].attrs.carve.attrs.id = 'b'
    json.content[1].content[1].text = 'edited'
    assert.strictEqual(serializeToCarve(json, { engine, source }), `{#b}\n= rt [b]\n\nx [edited](#b) y\n\n${last}`, JSON.stringify(last))
}
// Like any block only its source can spell, a final-CR block keeps a reference as written when its heading is renamed.
{
    const source = '{#a}\n= Head\n\nSee [Head][]\r'
    const json = carveToProseMirror(source, { engine })
    json.content[0].content[0].text = 'New'
    assert.strictEqual(serializeToCarve(json, { engine, source }), '{#a}\n= New\n\nSee [Head][]\r')
}
// An unclosed block at the end would take the probes in, so the writer's refusal stands rather than a stale address.
for (const last of ['::: note\nx\r', '%%%\r']) {
    const source = `{#a}\n= rt [b]\n\nx [rt [b]][] y\n\n${last}`
    const json = carveToProseMirror(source, { engine })
    json.content[0].attrs.carve.attrs.id = 'b'
    json.content[1].content[1].text = 'edited'
    assert.throws(() => serializeToCarve(json, { engine, source }), carve.CarveWriteError, JSON.stringify(last))
}
console.log(`tiptap kit: ${corpus.length} corpus inputs round-trip through the editor`)

// Unchanged depth-cap paragraphs survive an edit elsewhere in the document.
for (const id of layoutCases) {
    const source = clauseCases.find((entry) => entry.id === id).input
    const json = carveToProseMirror(source, { engine })
    json.content.push({ type: 'paragraph', content: [{ type: 'text', text: 'Added.' }] })
    const out = serializeToCarve(json, { engine, source })
    assert.ok(carve.treesEqual(carve.parse(out), proseMirrorToTree(json)), id)
    assert.ok(out.startsWith(source.replace(/\r?\n$/, '')), id)
}

{
    const source = 'First.\n\nSecond.\n\nThird.\n'
    const json = carveToProseMirror(source, { engine })
    json.content[2].content[0].text = 'a\u0000b'
    let directError
    try { carve.write(proseMirrorToTree(json)) } catch (error) { directError = error }
    assert.ok(directError instanceof carve.CarveWriteError)
    assert.throws(() => serializeToCarve(json, { engine, source }), (error) => {
        assert.deepStrictEqual(error.diagnostics, directError.diagnostics)
        return true
    })
}

// Clause cases that hand a tree instead of source: every tree the engine accepts round-trips too.
let treeCases = 0
for (const entry of clauseCases) {
    if (entry.tree?.type !== 'document') continue
    if (expectsWriterLoss(entry)) continue
    // Renderer cases with a table no editor holds: a cell of 10,000,000 columns, and a row span under a column span.
    if (entry.id === 'CC-9507' || entry.id === 'CC-9508') continue
    try {
        carve.validateTree(entry.tree)
    } catch {
        continue
    }
    const json = treeToProseMirror(entry.tree)
    PMNode.fromJSON(schema, json).check()
    editor.commands.setCarveContent(json, { emitUpdate: false })
    const back = proseMirrorToTree(editor.getJSON())
    const expectedTree = { ...entry.tree, astVersion: '3.0' }
    assert.ok(carve.treesEqual(back, expectedTree), `${entry.id}: supplied tree after the editor`)
    treeCases++
}
console.log(`tiptap kit: ${treeCases} supplied trees round-trip through the editor`)

// A span removed in the editor must also remove its stored mark, including a mark in a later row.
for (const [source, attribute] of [
    ['| a | < |\n| b | c |\n', 'colspan'],
    ['| a | b |\n| ^ | c |\n', 'rowspan'],
]) {
    const json = treeToProseMirror(carve.parse(source))
    json.content[0].content[0].content[0].attrs[attribute] = 1
    const rows = proseMirrorToTree(json).children[0].children[0].children
    assert.ok(rows.every((row) => row.children.every((cell) => cell.span !== attribute)), `${attribute} mark removed with its count`)
}
{
    const json = treeToProseMirror(carve.parse('| a | b |\n| ^ | c |\n'))
    json.content[0].content.shift()
    const rows = proseMirrorToTree(json).children[0].children[0].children
    assert.ok(rows.every((row) => row.children.every((cell) => cell.span !== 'rowspan')), 'row deletion removes orphaned mark')
}
{
    const json = treeToProseMirror(carve.parse('| a | b |\n| ^ | c |\n| ^ | d |\n'))
    json.content[0].content.splice(1, 1)
    const tree = proseMirrorToTree(json)
    assert.ok(carve.treesEqual(carve.parse(carve.write(tree)), tree), 'middle-row deletion keeps the surviving span mark')
}
{
    const json = treeToProseMirror(carve.parse('| a | b |\n| ^ | c |\n'))
    json.content[0].content[0].content[0].type = 'tableHeader'
    json.content[0].content[0].content[1].type = 'tableHeader'
    const rows = proseMirrorToTree(json).children[0].children.flatMap((section) => section.children ?? [])
    assert.ok(rows.every((row) => row.children.every((cell) => cell.span !== 'rowspan')), 'head conversion removes cross-section mark')
}
{
    const entry = clauseCases.find((item) => item.id === 'CC-3292')
    const json = treeToProseMirror(entry.tree)
    json.content[0].content[1].content[0].attrs.colspan = 2
    const rows = proseMirrorToTree(json).children[0].children[0].children
    assert.ok(rows.every((row) => row.children.every((cell) => cell.span !== 'rowspan')), 'middle-row span edit removes stale mark')
}
{
    const json = treeToProseMirror(carve.parse('| a | < |\n| b | c |\n'))
    const row = json.content[0].content[1]
    row.content[0].attrs.colspan = 2
    row.content.pop()
    const tree = proseMirrorToTree(json)
    assert.ok(carve.treesEqual(carve.parse(carve.write(tree)), tree), 'new span in an unmarked row reads back')
}
{
    const json = treeToProseMirror(carve.parse('| a | b | < |\n| c | d | e |\n'))
    json.content[0].content[0].content[0].attrs.rowspan = 2
    const tree = proseMirrorToTree(json)
    assert.ok(carve.treesEqual(carve.parse(carve.write(tree)), tree), 'new rowspan marks the unchanged row below')
}
{
    const json = treeToProseMirror(carve.parse('| a | b |\n| ^ | c |\n| d | e |\n'))
    const row = json.content[0].content[2]
    row.content[0].attrs.colspan = 2
    row.content.pop()
    const tree = proseMirrorToTree(json)
    assert.ok(carve.treesEqual(carve.parse(carve.write(tree)), tree), 'later edit keeps earlier rowspan mark')
}

// An engine without treesEqual still gets the source kept.
{
    const { treesEqual: _unused, ...older } = carve
    for (const [, source] of corpus.slice(0, 200)) {
        assert.strictEqual(serializeToCarve(carveToProseMirror(source, { engine }), { engine: older, source }), source)
    }
}

// Task states: an unchanged state keeps its mark, a toggled one writes the checked state.
{
    const source = '- [?] maybe\n- [ ] open\n'
    const json = carveToProseMirror(source, { engine })
    json.content[0].content[1].attrs.checked = true
    const out = serializeToCarve(json, { engine, source })
    const items = carve.parse(out).children[0].children
    assert.deepStrictEqual(items.map((item) => item.task.mark), ['?', 'x'])
}

// An edit keeps the untouched blocks as written, including spellings the writer would change.
{
    const source = '{.box}\n:::\nKept   as   is.\n:::\n\nEdit me.\n\n* other\n* bullets\n'
    editor.commands.setCarveContent(carveToProseMirror(source, { engine }), { emitUpdate: false })
    const json = editor.getJSON()
    json.content[1].content[0].text = 'Edited.'
    const out = serializeToCarve(json, { engine, source })
    assert.ok(out.startsWith('{.box}\n:::\nKept   as   is.\n:::\n'), out)
    assert.ok(out.includes('* other\n* bullets'), out)
    assert.ok(out.includes('Edited.'), out)
}

// A div title and kind edited in the editor reach the tree.
{
    const json = carveToProseMirror('::: note "Old"\nx\n:::\n', { engine })
    json.content[0].attrs.kind = 'warning'
    json.content[0].content[0].content[0].text = 'New'
    const node = proseMirrorToTree(json).children[0]
    assert.strictEqual(node.kind, 'warning')
    assert.deepStrictEqual(node.title, [{ type: 'text', value: 'New' }])
}

// Marks: nesting order and adjacent siblings survive; an edit that overlaps marks still gives a valid tree.
{
    for (const source of ['*a /b/ c*\n', '/*a*/\n', '*/a/*\n', '[a]{.x}[b]{.x}\n', '*a*/b/\n']) assertRoundTrip(source)
    const json = carveToProseMirror('*bold* plain\n', { engine })
    json.content[0].content[1].marks = [{ type: 'italic' }]
    const out = serializeToCarve(json, { engine })
    assert.ok(carve.treesEqual(carve.parse(out), proseMirrorToTree(json)), out)
}

// Table edits: a column added to a ragged table stays in every row, and new empty cells are valid.
{
    const source = '|= a |= b |\n| short |\n'
    editor.commands.setCarveContent(carveToProseMirror(source, { engine }), { emitUpdate: false })
    editor.commands.setTextSelection(4)
    assert.ok(editor.commands.addColumnAfter())
    const tree = proseMirrorToTree(editor.getJSON())
    carve.validateTree(tree)
    const rows = tree.children[0].children.flatMap((section) => section.children)
    assert.deepStrictEqual(rows.map((row) => row.children.length), [3, 2])
    const out = serializeToCarve(editor.getJSON(), { engine, source })
    assert.ok(carve.treesEqual(carve.parse(out), carve.parse(carve.write(tree))), out)
    // A column added in front keeps the short row's text in its column.
    editor.commands.setCarveContent(carveToProseMirror(source, { engine }), { emitUpdate: false })
    editor.commands.setTextSelection(4)
    assert.ok(editor.commands.addColumnBefore())
    const before = proseMirrorToTree(editor.getJSON()).children[0].children.flatMap((section) => section.children)
    assert.deepStrictEqual(before[1].children.map((cell) => cell.children[0].children.map((inline) => inline.value).join('')), ['', 'short'])
}

// A body row added under the head row goes to the body and writes.
{
    for (const source of ['|= a |= b |\n| 1 | 2 |\n', '|= a |= b |\n']) {
        editor.commands.setCarveContent(carveToProseMirror(source, { engine }), { emitUpdate: false })
        editor.commands.setTextSelection(4)
        assert.ok(editor.commands.addRowAfter())
        const sections = proseMirrorToTree(editor.getJSON()).children[0].children
        assert.deepStrictEqual(sections.map((section) => section.type), ['table_head', 'table_body'], source)
        assert.strictEqual(typeof serializeToCarve(editor.getJSON(), { engine, source }), 'string')
    }
}

// Deleting the first of two blocks with the same tree keeps the survivor's own spelling.
{
    const source = '```\nx\n```\n\n````\nx\n````\n'
    const json = carveToProseMirror(source, { engine })
    json.content.shift()
    assert.strictEqual(serializeToCarve(json, { engine, source }), '````\nx\n````\n')
}

// A loaded empty paragraph is content, not a placeholder.
{
    const tree = { type: 'document', astVersion: '3.0', children: [{ type: 'paragraph', children: [] }, { type: 'paragraph', children: [{ type: 'text', value: 'x' }] }] }
    assert.ok(carve.treesEqual(proseMirrorToTree(treeToProseMirror(tree)), tree))
}

// Toolbar list commands convert in place.
{
    editor.commands.setCarveContent(carveToProseMirror('- alpha\n- beta\n', { engine }), { emitUpdate: false })
    editor.commands.selectAll()
    assert.ok(editor.commands.toggleTaskList())
    assert.strictEqual(serializeToCarve(editor.getJSON(), { engine }), '- [ ] alpha\n- [ ] beta\n')
    editor.commands.setCarveContent(carveToProseMirror('alpha\n\nbeta\n', { engine }), { emitUpdate: false })
    editor.commands.selectAll()
    assert.ok(editor.commands.toggleOrderedList())
    assert.ok(carve.parse(serializeToCarve(editor.getJSON(), { engine })).children[0].marker.kind === 'ordered')
}

// Content typed into a fresh editor writes as Carve.
{
    editor.commands.setContent('<h2>Title</h2><p>Some <strong>bold</strong> text.</p><ul><li><p>item</p></li></ul>')
    const out = serializeToCarve(editor.getJSON(), { engine })
    const tree = carve.parse(out)
    assert.deepStrictEqual(tree.children.map((node) => node.type), ['heading', 'paragraph', 'list'])
}

// Property: generated documents round-trip.
{
    let seed = 0x2f6e2b1
    const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
    const pick = (list) => list[Math.floor(random() * list.length)]
    const inline = () => pick(['plain', '*bold*', '/em/', '_u_', '`code`', '[link](u)', '[span]{.c}', '$`m`$', 'x[^f]', '{+ins+}', '{-del-}', '*a /b/ c*', ':smile:'])
    const words = (n) => Array.from({ length: n }, inline).join(' ')
    const block = (depth) => {
        const leaves = [() => words(3), () => `# ${words(2)}`, () => '```py\nprint(1)\n```', () => '%% note', () => `| ${words(1)} | b |`, () => `- [${pick(['x', ' ', '?', '-'])}] ${words(2)}`, () => `:: ${words(1)}\n: ${words(2)}`, () => `{.k}\n${words(2)}`]
        if (depth > 2 || random() < 0.5) return pick(leaves)()
        const inner = Array.from({ length: 1 + Math.floor(random() * 2) }, () => block(depth + 1)).join('\n\n')
        const fence = ':'.repeat(3 + 3 - depth)
        return pick([
            () => `${fence} ${pick(['note', 'tip', 'warning'])} "${words(1)}"\n${inner}\n${fence}`,
            () => `{.c${depth}}\n${fence}\n${inner}\n${fence}`,
            () => inner.split('\n').map((line) => (line === '' ? '>' : `> ${line}`)).join('\n'),
            () => `- ${inner.split('\n').join('\n  ')}`,
        ])()
    }
    let count = 0
    let edits = 0
    let refused = 0
    for (let index = 0; index < 300; index++) {
        const source = `${Array.from({ length: 1 + Math.floor(random() * 4) }, () => block(0)).join('\n\n')}\n[^f]: foot\n`
        const json = assertRoundTrip(source, `generated ${index}`)
        count++
        // Edit one text node; the kept-source result must read back as the writer's own output of the edit.
        const texts = []
        const collect = (node) => {
            if (node.type === 'text') texts.push(node)
            for (const child of node.content ?? []) collect(child)
        }
        collect(json)
        if (texts.length === 0) continue
        pick(texts).text = pick(['edited', 'two words', 'x'])
        let written
        try {
            written = carve.write(proseMirrorToTree(json))
        } catch (error) {
            // The edit made a tree the writer cannot spell (text glued to a symbol); the kit reports the same refusal.
            assert.ok(error instanceof carve.CarveWriteError)
            assert.throws(() => serializeToCarve(json, { engine, source }), carve.CarveWriteError)
            refused++
            continue
        }
        const out = serializeToCarve(json, { engine, source })
        assert.ok(carve.treesEqual(carve.parse(out), carve.parse(written)), `generated ${index}: edited source\n${source}\n---\n${out}`)
        edits++
    }
    console.log(`tiptap kit: ${count} generated documents round-trip, ${edits} edited ones write back, ${refused} edits the writer refuses`)
}

// A destination the URL policy denies is null in the editor attribute and kept in `carve` (carve-grammars#918).
{
    const leaves = (source, options) => treeToProseMirror(carve.parse(source, { positions: false }), options).content[0].content
    const [image, , link] = leaves('![a](data:text/html,x) [x](javascript:alert(1))\n')
    assert.deepStrictEqual(image, { type: 'image', attrs: { src: null, alt: 'a', title: null, carve: { src: 'data:text/html,x' } } })
    assert.deepStrictEqual(link.marks, [{ type: 'link', attrs: { carve: { $id: 1, $depth: 0, href: 'javascript:alert(1)' }, href: null } }])
    for (const source of [
        '![a](data:text/html,x) [x](javascript:alert(1))\n',
        '# [h](VBScript:x) ![i](file:///etc/passwd "t")\n\n|= [c](jar:x) |\n| ![d](ms-word:x) |\n',
        '*[a /[b](data:x)/ c](javascript:y)*\n',
        '![a](data:x)\n^ Caption with [l](javascript:y).\n',
    ]) {
        const json = assertRoundTrip(source)
        const sinks = []
        const walk = (node) => {
            if (node.type === 'image') sinks.push(node.attrs.src)
            for (const mark of node.marks ?? []) if (mark.type === 'link') sinks.push(mark.attrs.href)
            for (const child of node.content ?? []) walk(child)
        }
        walk(json)
        assert.ok(sinks.length > 0 && sinks.every((value) => value === null), `${JSON.stringify(source)}: denied sinks are null (${JSON.stringify(sinks)})`)
    }
    // An allowed destination stays live; a policy narrows or widens what counts as denied.
    assert.strictEqual(leaves('![a](https://e.com/a.png)\n')[0].attrs.src, 'https://e.com/a.png')
    assert.strictEqual(leaves('![a](data:x)\n', { urlPolicy: { deny: [] } })[0].attrs.src, 'data:x')
    assert.strictEqual(leaves('![a](http://e.com)\n', { urlPolicy: { allow: ['https'] } })[0].attrs.src, null)
    assert.strictEqual(carveToProseMirror('![a](data:x)\n', { engine, urlPolicy: { deny: [] } }).content[0].content[0].attrs.src, 'data:x')
}

// The kit's URL test matches the engine's.
{
    const { DEFAULT_DENIED_SCHEMES, isUrlAllowed } = await import('../tiptap/url-policy.js')
    assert.deepStrictEqual([...DEFAULT_DENIED_SCHEMES], [...carve.DEFAULT_DENIED_SCHEMES])
    const urls = ['', 'x', ':x', 'a:b', 'JavaScript:x', ' javascript:x', 'java\tscript:x', 'java script:x', 'java script:x',
        'java﻿script:x', 'java\u0000script:x', 'data:x', 'DATA:x', '1data:x', 'da-ta:x', 'ms-cxh-full:x', 'https://e.com/a:b',
        '/path:x', '#a:b', '?q=javascript:x', 'javáscript:x', 'vscode-insiders:x', 'search-ms:x', 'shell:x', 'mailto:a@b']
    for (const url of urls) {
        for (const policy of [undefined, { deny: ['https'] }, { allow: ['https', 'MAILTO'] }, { deny: [] }]) {
            assert.strictEqual(isUrlAllowed(url, policy), carve.isUrlAllowed(url, policy), `${JSON.stringify(url)} under ${JSON.stringify(policy)}`)
        }
    }
}

// A footnote reference shows its label as a superscript, as the HTML target does, and keeps the source spelling for text.
{
    const source = 'A note[^n] here.\n\n[^n]: The note.\n'
    editor.commands.setCarveContent(carveToProseMirror(source, { engine }), { emitUpdate: false })
    const html = editor.getHTML()
    assert.match(html, /<sup[^>]*class="carve-footnote-ref"[^>]*>n<\/sup>/, html)
    assert.match(html, /<aside[^>]*data-key="n"[^>]*class="carve-footnote"/, html)
    assert.ok(editor.getText().includes('A note[^n] here.'), editor.getText())
    const back = new Editor({ extensions: [CarveKit], content: html })
    assert.deepStrictEqual(proseMirrorToTree(back.getJSON()).children[0].children[1], { type: 'footnote_ref', number: 1, key: 'n', namespace: 'footnote' })
    back.destroy()
}

// Stock Tiptap shapes a 0.1 host saves: cell spans, a typed header row, a block image, attributes the kit does not read
// (carve-grammars#922 to #925).
{
    const cell = (type, text, attrs = {}) => ({ type, attrs, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
    const saved = (doc) => {
        editor.commands.setCarveContent(doc, { emitUpdate: false })
        return proseMirrorToTree(editor.getJSON())
    }
    const agrees = (tree, label) => {
        const written = carve.write(tree)
        assert.ok(carve.treesEqual(carve.parse(written), tree), `${label}: the tree is the parse of its source\n${written}`)
        return written
    }
    const merged = { type: 'doc', content: [{ type: 'table', content: [
        { type: 'tableRow', content: [cell('tableHeader', 'a'), cell('tableHeader', 'b')] },
        { type: 'tableRow', content: [cell('tableCell', 'merged', { colspan: 2, rowspan: 1 })] },
    ] }] }
    const tree = saved(merged)
    assert.deepStrictEqual(tree.children[0].children.map((group) => group.type), ['table_head', 'table_body'])
    assert.strictEqual(agrees(tree, 'merged'), '|= a |= b |\n| merged | < |\n')
    assert.match(carve.render(carve.write(tree)), /<td colspan="2">merged<\/td>/)

    // Load: the counts are the editor's attributes, and a mark cell has no ProseMirror cell.
    const rows = treeToProseMirror(carve.parse('| a | < |\n| b | c |\n| ^ | d |\n')).content[0].content
    assert.deepStrictEqual(rows.map((row) => row.content.map((c) => [c.attrs.colspan ?? 1, c.attrs.rowspan ?? 1])), [[[2, 1]], [[1, 2], [1, 1]], [[1, 1]]])

    // Every span grid of up to three rows and three columns the editor can make saves as the source that parses to it.
    let grids = 0
    for (let seed = 0; seed < 400; seed++) {
        let state = seed * 2654435761 % 4294967296
        const next = (n) => {
            state = (state * 1103515245 + 12345) % 2147483648
            return state % n
        }
        const height = 1 + next(3)
        const width = 1 + next(3)
        const taken = Array.from({ length: height }, () => Array(width).fill(false))
        const content = []
        for (let r = 0; r < height; r++) {
            const cells = []
            for (let c = 0; c < width; c++) {
                if (taken[r][c]) continue
                let colspan = 1
                while (c + colspan < width && !taken[r][c + colspan] && next(3) === 0) colspan++
                const rowspan = 1 + (next(3) === 0 ? next(height - r) : 0)
                for (let y = r; y < r + rowspan; y++) for (let x = c; x < c + colspan; x++) taken[y][x] = true
                cells.push(cell(r === 0 && seed % 2 === 0 ? 'tableHeader' : 'tableCell', `c${r}${c}`, { colspan, rowspan }))
            }
            content.push({ type: 'tableRow', content: cells })
        }
        if (content.some((row) => row.content.length === 0)) continue
        agrees(saved({ type: 'doc', content: [{ type: 'table', content }] }), `grid ${seed}`)
        grids++
    }
    assert.ok(grids > 300, `${grids} span grids`)
    console.log(`tiptap kit: ${grids} editor span grids save as the source that parses to them`)

    // A block image, Tiptap's default (the kit's own image is inline), is an image paragraph.
    const image = proseMirrorToTree({ type: 'doc', content: [{ type: 'image', attrs: { src: 'a.png', alt: 'A' } }] })
    assert.ok(carve.treesEqual(image, carve.parse('![A](a.png)\n')))
    assert.strictEqual(carve.write(proseMirrorToTree({ type: 'doc', content: [{ type: 'blockquote', content: [{ type: 'image', attrs: { src: 'a.png', alt: 'A' } }] }] })), '> ![A](a.png)\n')

    // Attributes the save does not read are reported, not dropped in silence.
    const foreign = { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [
        { type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'https://a', target: '_self', rel: 'noopener noreferrer nofollow', class: null } }] },
    ] }] }
    const { tree: plain, ignored } = proseMirrorToTreeWithOrigins(foreign)
    assert.strictEqual(carve.write(plain), '[x](https://a)\n')
    assert.deepStrictEqual(ignored, [
        { path: '/content/0', type: 'paragraph', attribute: 'textAlign', value: 'center' },
        { path: '/content/0/content/0/marks/0', type: 'link', attribute: 'target', value: '_self' },
    ])
    assert.deepStrictEqual(proseMirrorToTreeWithOrigins(editor.getJSON()).ignored, [])
    editor.commands.setCarveContent(carveToProseMirror('|= a | b |\n| [x](https://a) | ![i](i.png) |\n', { engine }), { emitUpdate: false })
    assert.deepStrictEqual(proseMirrorToTreeWithOrigins(editor.getJSON()).ignored, [], 'a loaded document reports nothing')
    // The doc node's own attributes are checked too; its pointer is the empty string.
    assert.deepStrictEqual(proseMirrorToTreeWithOrigins({ type: 'doc', attrs: { lang: 'de' }, content: [] }).ignored, [{ path: '', type: 'doc', attribute: 'lang', value: 'de' }])
    // A resized column has a width Carve does not keep.
    const resized = { type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell('tableCell', 'a', { colwidth: [120] })] }] }] }
    assert.deepStrictEqual(proseMirrorToTreeWithOrigins(resized).ignored, [{ path: '/content/0/content/0/content/0', type: 'tableCell', attribute: 'colwidth', value: [120] }])
}

// A soft break is a `carveSoftBreak` leaf the cursor passes as one space; edits around it keep it (carve#6268).
{
    const source = 'one\ntwo\n'
    const load = () => editor.commands.setCarveContent(carveToProseMirror(source, { engine }), { emitUpdate: false })
    load()
    assert.deepStrictEqual(JSON.parse(JSON.stringify(editor.getJSON().content[0].content)), [
        { type: 'text', text: 'one' }, { type: 'carveSoftBreak', attrs: { carve: null } }, { type: 'text', text: 'two' },
    ])
    assert.match(editor.getHTML(), />one<span data-carve-soft-break=""> <\/span>two<\/p>/, editor.getHTML())
    assert.strictEqual(editor.getText(), 'one two')
    assert.strictEqual(editor.state.doc.textContent, 'one two', 'leafText')
    const save = () => serializeToCarve(editor.getJSON(), { engine })
    // Positions: 1-4 "one", 4-5 the break, 5-8 "two".
    editor.chain().setTextSelection(4).insertContent('X').run()
    editor.chain().setTextSelection(6).insertContent('Y').run()
    assert.strictEqual(save(), 'oneX\nYtwo\n', 'typed before and after')
    load()
    editor.chain().setTextSelection({ from: 3, to: 6 }).deleteSelection().run()
    assert.strictEqual(save(), 'onwo\n', 'deleted across')
    load()
    editor.chain().setTextSelection(5).run()
    assert.ok(editor.commands.deleteRange({ from: 4, to: 5 }))
    assert.strictEqual(save(), 'onetwo\n', 'the break alone deletes as one position')
    load()
    editor.commands.setContent(editor.getJSON())
    assert.strictEqual(save(), source, 'getJSON then setContent')
    editor.commands.setContent(editor.getHTML())
    assert.strictEqual(save(), source, 'getHTML then setContent')
    // Copy and paste inside the editor goes through the kit's HTML.
    load()
    const { view } = editor
    const { dom, text } = view.serializeForClipboard(editor.state.doc.slice(1, 8))
    assert.strictEqual(text, 'one two')
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    assert.ok(view.pasteHTML(dom.innerHTML))
    assert.strictEqual(save(), 'one\ntwoone\ntwo\n', 'pasted HTML keeps the break')
    // Plain text from outside has no break to keep: the space is a space.
    load()
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    assert.ok(view.pasteText(' one two'))
    assert.strictEqual(save(), 'one\ntwo one two\n')
    // Under marks, in headings and table cells the break loads and saves the same way.
    let breaks = 0
    for (const wrapped of ['*a\nb*\n', '[a\nb](u)\n', '- a\n  b\n', '> a\n> b\n', ':: a\n  b\n: c\n  d\n', '::: note\na\nb\n:::\n']) {
        const json = assertRoundTrip(wrapped)
        assert.strictEqual(types(json).has('carveSoftBreak'), JSON.stringify(carve.parse(wrapped)).includes('"soft_break"'), wrapped)
        if (types(json).has('carveSoftBreak')) breaks++
    }
    assert.ok(breaks >= 4, `${breaks} wrapped shapes hold a break`)
}

// Plain text with code spans pastes as Carve reads it (C2-I-014 to C2-I-016), and an address in one is code.
for (const [text, saved] of [
    ['Call `https://example.com` here', null],
    ['https://a.example `https://b.example` https://c.example', '[https://a.example](https://a.example) `https://b.example` [https://c.example](https://c.example)'],
    ['Run ``echo `date` `` now', null],
    ['`` ` `` and ` x `', null],
    ['`` `x` ``', null],
    ['\\`a` b`', '\\\\\\`a` b`'],
    ['``a` b', '\\`\\`a\\` b'],
    ['a`b`c `d`', null],
]) {
    editor.commands.setContent('')
    assert.ok(editor.view.pasteText(text))
    const written = serializeToCarve(editor.getJSON(), { engine: carve })
    const spans = (source) => carve.parse(source).children[0].children.map(({ type, value, children }) => [type, value, children?.[0].value])
    assert.deepStrictEqual(spans(written), spans(saved ?? text), `${text} -> ${written}`)
}

editor.destroy()
console.log('tiptap kit: ok')
