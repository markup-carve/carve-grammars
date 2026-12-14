import assert from 'node:assert/strict'
import * as carve from '@markup-carve/carve'
import { carveToProseMirror, serializeToCarve } from '../tiptap/source.js'

const mapping = { marks: { textStyle: { as: 'span', class: 'text-style', attributes: ['color'], ignoredAttributes: ['displayColor'] } } }
const options = { engine: carve, mapping }
const load = (source, map = mapping) => carveToProseMirror(source, { engine: carve, mapping: map })
const save = (doc, map = mapping) => serializeToCarve(doc, { engine: carve, mapping: map })
function split(source, first, second, map = mapping) {
    const doc = load(source, map)
    const text = doc.content[0].content[0]
    assert.equal(text.text, 'ab')
    doc.content[0].content = [
        { ...text, text: 'a', marks: [{ ...text.marks[0], attrs: { ...text.marks[0].attrs, ...first } }] },
        { ...text, text: 'b', marks: [{ ...text.marks[0], attrs: { ...text.marks[0].attrs, ...second } }] },
    ]
    return save(doc, map)
}

for (const name of ['carve']) {
    const map = { marks: { host: { as: 'span', class: 'host', attributes: [name] } } }
    for (const call of [() => load('[x]{.host carve=foo}\n', map), () => save({ type: 'doc', content: [] }, map)]) {
        assert.throws(call, { name: 'TypeError', message: 'mapping: the mark "host" cannot keep the attribute "carve": it is reserved for source metadata' })
    }
}

for (const scalar of ['foo', 1, null]) {
    const map = { marks: { host: {
        fromTree: () => ({ type: 'host', attrs: { carve: scalar } }),
        toTree: () => ({ type: 'span', attrs: { classes: ['host'] } }),
    } } }
    assert.throws(() => load('[x]{.host}\n', map), /the mark "host" cannot use a scalar "carve" attribute: it is reserved for source metadata/)
}

assert.equal(split('[ab]{.text-style color=red}\n', {}, { displayColor: 'navy' }), '[ab]{.text-style color=red}\n')
assert.equal(split('[ab]{.text-style}\n', {}, { color: null }), '[ab]{.text-style}\n')
assert.equal(split('[ab]{.text-style color=1}\n', { color: '1' }, { color: 1 }), '[ab]{.text-style color=1}\n')
assert.equal(split('[ab](https://a.example)\n', {}, { target: '_blank', rel: 'noopener noreferrer nofollow' }, {}), '[ab](https://a.example)\n')

const callback = { marks: { host: {
    fromTree: (node) => node.type === 'span' && node.attrs?.classes?.[0] === 'host'
        ? { type: 'host', attrs: { carve: { shade: node.attrs.keyValues?.[0]?.[1] } } } : null,
    toTree: (mark) => ({ type: 'span', attrs: { classes: ['host'], keyValues: [['shade', mark.attrs.carve.shade]] } }),
} } }
assert.equal(split('[ab]{.host shade=red}\n', {}, { carve: { shade: 'blue', $id: 1, $depth: 0 } }, callback), '[a]{.host shade=red}[b]{.host shade=blue}\n')
console.log('tiptap host mark save keys: reserved, ignored, normalized, callback and stock attributes')
