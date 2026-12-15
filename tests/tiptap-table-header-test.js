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
