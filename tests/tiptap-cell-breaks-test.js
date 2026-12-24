// A line break in a table cell stands on a continuation row and survives an edit (carve-grammars#1197).
import assert from 'node:assert/strict'
import * as engine from '@markup-carve/carve'
import { carveToProseMirror, serializeToCarve } from '@markup-carve/carve-grammars/tiptap'

/** The save of `source` after the text `from` became `to` in the editor document, with and without the loaded source. */
function edited(source, from, to) {
    const json = JSON.stringify(carveToProseMirror(source, { engine }))
    assert.ok(json.includes(from), `no ${from} in the document`)
    const doc = JSON.parse(json.replace(from, () => to))
    return [serializeToCarve(doc, { engine, source }), serializeToCarve(doc, { engine })]
}

const TABLES = {
    'one column': '|= A |\n| a \\ |\n+ bee |\n',
    'two columns': '|= A |= B |\n| a \\ | x |\n+ bee | |\n',
    'break in both columns, two rows down': '|= A |= B |\n| a\\ | x\\ |\n+ bee\\ | y |\n+ c | |\n',
    'last column': '|= A |= B |\n| x | a\\ |\n+ | bee |\n',
    'marks on both sides': '|= A |\n| *a* \\ |\n+ *bee* |\n',
    'header cell': '|= A\\ |= B |\n+ bee | |\n| 1 | 2 |\n',
    'several rows': '|= A |\n| a\\ |\n+ bee |\n| c |\n| d\\ |\n+ e |\n',
    'column span': '|= A |= B |\n| a\\ | < |\n+ bee | |\n',
    'row span': '|= A |= B |\n| a\\ | x |\n+ bee | |\n| ^ | y |\n',
    'in a list item': '- one\n\n  |= A |\n  | a\\ |\n  + bee |\n',
    'in a quote': '> |= A |\n> | a\\ |\n> + bee |\n',
    'beside a numbered list': '1. one\n\n   |= A |\n   | a\\ |\n   + bee |\n2. two\n',
}
for (const [name, source] of Object.entries(TABLES)) {
    const expected = source.replace('bee', 'bee!')
    const [kept, plain] = edited(source, 'bee', 'bee!')
    assert.equal(kept, expected, name)
    assert.ok(engine.treesEqual(engine.parse(plain), engine.parse(expected)), `${name}, saved without the source: ${plain}`)
}

// Other cells and other blocks change without touching the break.
assert.equal(edited(TABLES['two columns'], '"x"', '"x!"')[0], '|= A |= B |\n| a \\ | x! |\n+ bee | |\n')
assert.equal(edited(`${TABLES['one column']}\nEnd\n`, 'End', 'End!')[0], `${TABLES['one column']}\nEnd!\n`)

// A break at the end of a cell needs no second row.
assert.equal(edited('|= A |\n| bee\\ |\n', 'bee', 'bee!')[0], '|= A |\n| bee!\\  |\n')

console.log('✓ Line breaks in table cells survive an edit')
