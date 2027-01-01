// C2-W-145 in the kit: no `colspan` sets the number of cells or columns that a save or a load builds (carve-php#7987).
import assert from 'node:assert/strict'
import * as engine from '@markup-carve/carve'
import { carveToProseMirror, proseMirrorToTree, serializeToCarve, treeToProseMirror } from '../tiptap/index.js'

const HUGE = 100_000_000
const COUNT = '/children/0/children/0/children/0/children/0/colspan'
const wide = `| a |${' < |'.repeat(999)} b |\n`

const cell = (text, colspan = 1, rowspan = 1) => ({
    type: 'tableCell', attrs: { colspan, rowspan }, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
})
const row = (...content) => ({ type: 'tableRow', content })
const doc = (rows, carve = {}) => ({ type: 'doc', content: [{ type: 'table', attrs: { carve }, content: rows }] })
const columns = (length) => Array.from({ length }, () => ({ type: 'table_column' }))

// The engine writes and reports the limit since carve-js#7022, which is not in 0.2.3: it needs the memory for each count.
const engineLimits = engine.writeWithDiagnostics(proseMirrorToTree(doc([row(cell('a', 1001), cell('b'))]))).source === wide

/** Saves `pm` as `source` and expects the report of the engine's writer at `losses`. */
function saves(pm, source, losses, message) {
    if (losses.length > 0 && !engineLimits) return
    const written = engine.writeWithDiagnostics(proseMirrorToTree(pm))
    assert.equal(written.source, source, message)
    assert.deepEqual(written.diagnostics.map(({ code, path }) => [code, path]), losses.map((path) => ['field-unspellable', path]), message)
    if (losses.length === 0) assert.equal(serializeToCarve(pm, { engine }), source, message)
    else assert.throws(() => serializeToCarve(pm, { engine }), (error) => Array.isArray(error.diagnostics), message)
}

saves(doc([row(cell('a', 1000), cell('b'))]), wide, [], 'at the limit')
saves(doc([row(cell('a', 1001), cell('b'))]), wide, [COUNT], 'above it')
saves(doc([row(cell('a', HUGE), cell('b'))]), wide, [COUNT], 'a count no memory holds')
saves(doc([row(cell('a', HUGE), cell('b'))], { $bareSpans: true }), wide, [COUNT], 'an imported table')
saves(doc([row(cell('a', HUGE), cell('b'))], { columns: columns(1500) }), wide, ['/children/0/columns', COUNT], 'more listed columns')
// A deleted column leaves its entry behind, which is no loss below the limit.
saves(doc([row(cell('a'), cell('b'))], { columns: columns(3) }), '| a | b |\n', [], 'more listed columns below the limit')
saves(doc([row(cell('a', HUGE, 2), cell('b')), row(cell('c'))]), `${wide}|${' |'.repeat(1000)} c |\n`, [COUNT], 'with a cut row span')
saves(doc([row(cell('x', 3), cell('a', HUGE), cell('b')), row(cell('c', 1003), cell('d'))]),
    `| x | < | < ${wide}| c |${' < |'.repeat(999)} d |\n`,
    ['/children/0/children/0/children/0/children/1/colspan', '/children/0/children/0/children/1/children/0/colspan'], 'beside other spans')

// The `^` cells of one column stand at one index of a valid tree, which a row without `<` cells would shift.
const beside = doc([row(cell('a', 1001), cell('b', 1, 3)), row(cell('c', 1001)), row(cell('d', 1000), cell('e'))])
engine.validateTree(proseMirrorToTree(beside))
saves(beside, `| a |${' < |'.repeat(999)} b |\n| c |${' < |'.repeat(999)} ^ |\n| d |${' < |'.repeat(999)} ^ | e |\n`,
    [COUNT, '/children/0/children/0/children/1/children/0/colspan'], 'beside a row span')

// The tree keeps a count above the limit without marks.
const saved = (pm) => {
    const [{ columns, children: [{ children: [{ children: cells }] }] }] = proseMirrorToTree(pm).children
    return [columns.length, cells.length, cells[0].colspan]
}
for (const carve of [{}, { $bareSpans: true }]) {
    assert.deepEqual(saved(doc([row(cell('a', HUGE), cell('b'))], carve)), [1001, 2, HUGE])
    assert.deepEqual(saved(doc([row(cell('a', 1001), cell('b'))], carve)), [1001, 2, 1001])
    assert.deepEqual(saved(doc([row(cell('a', HUGE), cell('b'))], { ...carve, columns: columns(1500) })), [1500, 2, HUGE])
}
assert.deepEqual(saved(doc([row(cell('a', 1000), cell('b'))])), [1001, 1001, 1000])

// Loaded marks have no limit until an edit puts them out of date.
{
    const source = `| a |${' < |'.repeat(1499)} b |\n`
    const pm = carveToProseMirror(source, { engine })
    saves(pm, source, [], 'loaded')
    const edited = structuredClone(pm)
    edited.content[0].content[0].content[0].content[0].content[0].text = 'A'
    saves(edited, source.replace('a', 'A'), [], 'edited text')
    // A header toggle changes no span.
    const toggled = structuredClone(pm)
    toggled.content[0].content[0].content[1].type = 'tableHeader'
    saves(toggled, source.replace('| b', '|= b'), [], 'toggled header')
    pm.content[0].content.push(row(cell('c')))
    assert.deepEqual(saved(pm), [1501, 2, 1500])
    saves(pm, `${wide}| c |\n`, ['/children/0/columns', COUNT], 'added row')
}

// An edit of a later row puts them out of date too.
{
    const pm = carveToProseMirror(`| a |${' < |'.repeat(1000)}\n| b | < | c |\n`, { engine })
    pm.content[0].content[1].content[0].attrs.colspan = 1
    saves(pm, `| a |${' < |'.repeat(999)}\n| b | c |\n`, ['/children/0/columns', COUNT], 'edit below')
}

// The columns of cells and marks each have a padding cell; only those of a limited count share one.
{
    const first = `|${' x |'.repeat(3001)}\n`
    const pm = carveToProseMirror(`${first}| b |\n`, { engine })
    const cells = pm.content[0].content[1].content
    assert.equal(cells.length, 3001)
    cells[3000].content = cell('new').content
    saves(pm, `${first}| b |${' |'.repeat(2999)} new |\n`, [], 'text in the padding')

    const counted = treeToProseMirror(proseMirrorToTree(doc([row(cell('a', 1500), cell('b')), row(cell('c'))], { $bareSpans: true })))
    const last = counted.content[0].content[1].content.at(-1)
    assert.equal(last.attrs.colspan, undefined)
    // JSON of 0.2.11 and earlier has the other columns here.
    last.attrs = { carve: { $pad: true, $padColumns: 501 }, colspan: 501 }
    // A column command changes the count.
    last.attrs.colspan = 502
    last.content = cell('new').content
    const saved = proseMirrorToTree(counted).children[0].children[0].children[1].children
    assert.equal(saved.length, 1001)
    assert.equal(saved.at(-1).colspan, undefined)
    const csv = `{table}\n\`\`\`csv\n${Array.from({ length: 1002 }, () => 'x').join()}\nb\n\`\`\`\n`
    const data = carveToProseMirror(csv, { engine })
    data.content[0].content[1].content.at(-1).content = cell('new').content
    assert.match(serializeToCarve(data, { engine }), /^\{table[^}]*\}\n```csv\n[^]*\nb,+new\n```\n$/)
}

// A load gives the editor at most 1,000 columns and keeps the count beside them. A short row gets as many padding cells.
for (const colspan of [1000, 1001, HUGE]) {
    const tree = proseMirrorToTree(doc([row(cell('a', colspan, 2), cell('b')), row(cell('c')), row(cell('d'))], { $bareSpans: true }))
    const pm = treeToProseMirror(tree)
    const [first, covered, short] = pm.content[0].content.map(({ content }) => content)
    assert.deepEqual(first.map(({ attrs }) => attrs.colspan), [1000, undefined])
    assert.deepEqual(first[0].attrs.carve?.$colspan, colspan > 1000 ? { count: colspan, shown: 1000 } : undefined)
    // The row span of `a` holds the other columns of this row.
    assert.equal(covered.length, 1)
    assert.equal(short.length, 1001)
    assert.equal(short.at(-1).attrs.colspan, undefined)
    assert.equal(short.at(-1).attrs.carve.$pad, true)
    assert.deepEqual(proseMirrorToTree(pm), tree)
}

console.log(`tiptap colspan limit: ok${engineLimits ? '' : ' (tree only, the engine has no limit yet)'}`)
