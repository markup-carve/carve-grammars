import assert from 'node:assert/strict'
import * as carve from '@markup-carve/carve'
import { carveToProseMirror, proseMirrorToTree, treeToProseMirror } from '@markup-carve/carve-grammars/tiptap'

// Port of carve-php 0.1.18 AnApplicationNodeRendersAsItselfTest::testAnAtomInsideAMarkReceivesNoMarksUnlessItAsks.
const source = '{*[]{.placeholder-token label=Projektname key=project.name}*}\n'
const atom = { type: 'placeholderToken', attrs: { label: 'Projektname', key: 'project.name' } }
const mapping = { nodes: { placeholderToken: { as: 'span', class: 'placeholder-token', attributes: ['label', 'key'] } } }
assert.deepEqual(carveToProseMirror(source, { engine: carve, mapping }).content[0].content, [atom])

const doc = { type: 'doc', content: [{ type: 'paragraph', content: [atom] }] }
assert.deepEqual(treeToProseMirror(proseMirrorToTree(doc, { mapping }), { mapping }).content[0].content, [atom])

const withMarks = { nodes: { placeholderToken: { ...mapping.nodes.placeholderToken, marks: true } } }
assert.equal(carveToProseMirror(source, { engine: carve, mapping: withMarks }).content[0].content[0].marks[0].type, 'bold')

const contentMapping = { nodes: { wrap: { as: 'span', class: 'wrap', content: true } } }
const loadedContent = carveToProseMirror('{*[]{.wrap}*}\n', { engine: carve, mapping: contentMapping })
assert.equal(loadedContent.content[0].content[0].marks[0].type, 'bold')
assert.deepEqual(treeToProseMirror(proseMirrorToTree(loadedContent, { mapping: contentMapping }), { mapping: contentMapping }).content[0].content,
    loadedContent.content[0].content)

const callbacks = { nodes: { placeholderToken: {
    fromTree: (node) => node.attrs?.classes?.[0] === 'placeholder-token'
        ? { ...atom, marks: [{ type: 'italic' }] } : null,
} } }
assert.deepEqual(carveToProseMirror(source, { engine: carve, mapping: callbacks }).content[0].content[0].marks, [{ type: 'italic' }])

assert.throws(() => treeToProseMirror(carve.parse(source), { mapping: { nodes: { placeholderToken: { ...mapping.nodes.placeholderToken, marks: 'yes' } } } }), /"marks".*boolean/)
