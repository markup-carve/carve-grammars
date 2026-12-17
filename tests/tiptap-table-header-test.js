import assert from 'node:assert/strict'
import * as engine from '@markup-carve/carve'
import { carveToProseMirror, serializeToCarve } from '@markup-carve/carve-grammars/tiptap'

const load = source => carveToProseMirror(source, { engine })
const save = (doc, source) => serializeToCarve(doc, { engine, source })

const source = '{header-rows=0}\n|= K | v |\n|= L | w |\n'
const doc = load(source)
assert.equal(save(doc), source)
assert.equal(save(doc, source), source)
doc.content[0].content[0].content[0].attrs.carve = { align: 'right' }
assert.equal(save(doc, source), '{header-rows=0}\n|={>} K | v |\n|= L | w |\n')

for (const count of [0, 1, 2]) {
    const input = `{header-rows=${count}}\n|= A | x |\n|= B | y |\n`
    const edited = load(input)
    assert.equal(save(edited), input)
    edited.content[0].content.push(load('| C | z |\n').content[0].content[0])
    delete edited.content[0].content.at(-1).attrs
    assert.equal(save(edited, input), input + '| C | z |\n')
}

const moved = load('{header-rows=2}\n| A |\n| B |\n| C |\n')
const rows = moved.content[0].content
rows.push(...rows.splice(1, 1))
assert.equal(save(moved), '{header-rows=1}\n| A |\n| C |\n| B |\n')

for (const input of [
    '|= A | x |\n',
    '> {header-rows=0}\n> |= A | x |\n',
    '- {header-rows=0}\n  |= A | x |\n',
    '{header-rows=1}\n|= A |= B |\n',
    'first\rsecond\n\n{header-rows=0}\n| a |\n',
    '| A |\n\nText\n\n{header-rows=0}\n| B |\n',
]) assert.equal(save(load(input)), input)

assert.equal(save(load("{title='ignore header-rows=2'}\n| a |\n")), '{title="ignore header-rows=2"}\n| a |\n')
assert.equal(save(load('{header-rows=0 body-rows=0,1}\n| a |\n')), '{header-rows=0 body-rows=0,1}\n| a |\n')
assert.equal(save(load('{header-rows=0}\n| a |\n| ^ |\n')), '{header-rows=0}\n| a |\n| ^ |\n')

const delimited = load('{header-rows=2}\n|= a |\n|= b |\n')
delimited.content[0].content[0].content[0].content[0].content[0].text = ' a '
assert.equal(save(delimited).match(/header-rows=2/g)?.length, 1)

const partitioned = load('{header-rows=2 body-rows=1,1}\n| A |\n| B |\n| C |\n| D |\n')
const grouped = partitioned.content[0].content
grouped.push(...grouped.splice(1, 1))
assert.equal(save(partitioned), '{header-rows=1 body-rows=1,2}\n| A |\n| C |\n| D |\n| B |\n')

for (const key of ['a>b', '😀']) {
    const input = `[^${key}]: {header-rows=0}\n  | A |\n  | B |\n`
    const edited = load(input)
    edited.content[0].content.at(-1).content[0].content[0].attrs.carve = { align: 'right' }
    const output = save(edited, input)
    assert.equal(output, input.replace('| A |', '|{>} A |'))
    assert.ok(engine.treesEqual(engine.parse(output), engine.parse(input.replace('| A |', '|{>} A |'))))
}
const multi = 'Hello\n\n{header-rows=0}\n|= A | x |\n'
assert.equal(serializeToCarve(load(multi), { engine: { write: engine.write } }), multi)
assert.equal(save(load('{table}\n{header-rows=0}\n```csv\na\n```\n')), '{table header-rows=0}\n```csv\na\n```\n')
assert.ok(engine.treesEqual(engine.parse('{table header-rows=0}\n```csv\na\n```\n'), engine.parse('{table}\n{header-rows=0}\n```csv\na\n```\n')))

const sibling = 'Other\n\n{header-rows=0}\n|   a    |\n'
const changed = load(sibling)
changed.content[0].content[0].text = 'carve-kit-head=2'
assert.equal(save(changed, sibling), sibling.replace('Other', 'carve-kit-head=2'))

// Text typed behind the end of a short row stays in its column.
for (const [input, row, cell, output] of [
    ['|= A |= B |= C |\n| X |\n', 1, 1, '|= A |= B |= C |\n| X | Z |\n'],
    ['|= A |= B |= C |\n| X |\n', 1, 2, '|= A |= B |= C |\n| X | | Z |\n'],
    ['|= A |= B |= C |= D |\n| X | Y |\n| ^ | b |\n', 2, 2, '|= A |= B |= C |= D |\n| X | Y |\n| ^ | b | | Z |\n'],
    ['|= A |\n| 1 | 2 | 3 |\n', 0, 2, '{header-rows=1}\n|= A | | Z |\n| 1 | 2 | 3 |\n'],
]) {
    const short = load(input)
    assert.equal(save(short, input), input)
    short.content[0].content[row].content[cell].content = [{ type: 'paragraph', content: [{ type: 'text', text: 'Z' }] }]
    assert.equal(save(short, input), output)
    assert.equal(save(load(output)), output)
}
