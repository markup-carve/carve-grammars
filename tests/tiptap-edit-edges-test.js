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
const { Editor, Mark } = await import('@tiptap/core')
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
assert.equal(typed(':cite[a]\n', (texts) => texts[0].pos, '('), '(:cite[a]\n')

// A letter or a digit right before a symbol, a mention or a tag makes the form text (C2-I-090): refused. Other characters stay.
for (const form of [':smile:', '@mark', '#tag']) {
    const source = `see ${form} ok\n`
    const before = (texts) => atEnd(texts[0])
    for (const char of ['z', '7', 'é', '𐍈', '𠀀']) assert.equal(typed(source, before, char), source, `${char} before ${form}`)
    assert.equal(typed(source, before, '('), `see (${form} ok\n`)
    assert.equal(typed(source, before, 'z '), `see z ${form} ok\n`)
    assert.equal(typed(source, (texts) => texts[1].pos, '!'), `see ${form}! ok\n`)
}

// Once the space before such a form is deleted, the join does not block typing elsewhere in the paragraph, nor right before the form.
for (const [text, at] of [['!', 'end'], ['z', 'end'], ['z', 'join']]) {
    const source = 'see @mark ok\n'
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    editor.view.dispatch(editor.state.tr.delete(4, 5))
    const pos = at === 'end' ? editor.state.doc.content.size - 1 : 4
    editor.view.dispatch(editor.state.tr.insertText(text, pos))
    assert.equal(editor.state.doc.textBetween(0, editor.state.doc.content.size, '', '@'), at === 'end' ? `see@ ok${text}` : `see${text}@ ok`)
    editor.destroy()
}

// Several edits in one transaction: each join is looked up where it stood before all of them.
for (const [steps, expected, removed] of [
    [[[5, 'z'], ['end', '1234567890']], 'see @ ok'],
    [[[1, 'abc '], ['end', '!']], 'abc see @ ok!'],
    [[[1, 'abc '], ['end', '!']], 'abc see@ ok!', true],
    [[['end', '1234567890'], [1, 'x ']], 'x see@ ok1234567890', true],
    [[[1, 'abc '], [9, 'z'], ['end', '!']], 'see @ ok'],
]) {
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror('see @mark ok\n', { engine }) })
    if (removed) editor.view.dispatch(editor.state.tr.delete(4, 5))
    const tr = editor.state.tr
    for (const [at, text] of steps) tr.insertText(text, at === 'end' ? tr.doc.content.size - 1 : at)
    editor.view.dispatch(tr)
    assert.equal(editor.state.doc.textBetween(0, editor.state.doc.content.size, '', '@'), expected, JSON.stringify(steps))
    editor.destroy()
}

// An atom inserted where a join was is a new one.
{
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror('see @mark ok\n', { engine }) })
    editor.view.dispatch(editor.state.tr.delete(4, 5))
    const before = editor.getJSON()
    const { schema } = editor.state
    const other = schema.nodes.carveInline.create({ carve: { type: 'mention', target: 'other' } })
    editor.view.dispatch(editor.state.tr.insert(4, [other, schema.text(' ')]).insertText('z', 4))
    assert.deepEqual(editor.getJSON(), before)
    editor.destroy()
}

// A join whose letter is replaced stays an old one.
{
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror('see @mark ok\n', { engine }) })
    editor.view.dispatch(editor.state.tr.delete(4, 5))
    editor.view.dispatch(editor.state.tr.delete(3, 4).insertText('y', 3))
    assert.equal(editor.state.doc.textBetween(0, editor.state.doc.content.size, '', '@'), 'sey@ ok')
    editor.destroy()
}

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

// Typing at the edges of an inline extension, in several containers and after several neighbors. Text typed before it
// stays outside and its content is unchanged; a word character glued to the sigil is refused, since no source spells
// it (C2-I-090). Text typed at its end extends it, as at the end of any inline mark. Every save succeeds and keeps
// each extension one extension.
{
    const CONSTRUCTS = [':cite[a]', ':cite[key]', ':kbd[Ctrl]', ':abbr[HTML]{title="x"}', ':x[a *b*]', ':x[*a* b]', ':cite[a]:cite[b]', ':cite[a]{% c %}:cite[b]', ':cite[a]:cite[]']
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
                const names = (tree) => {
                    const found = []
                    const walk = (node) => {
                        if (node.type === 'inline_extension') found.push(node.name)
                        for (const child of node.children ?? []) walk(child)
                    }
                    walk(tree)
                    return found.join()
                }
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
                        const read = strip(engine.parse(saved))
                        const kept = edge === 'start' ? JSON.stringify(contents(read)) === JSON.stringify(loaded) : names(read) === names(strip(engine.parse(source)))
                        if (!kept) failures.push({ source, text, edge, saved })
                    }
                }
            }
        }
    }
    assert.deepEqual(failures, [])
    assert.ok(cases >= 1000, `${cases} edge cases`)
}

// A marker the writer spells wider or narrower than the source moves the item's later lines by the difference,
// at the item's column behind its quote marks; an added item counts on from the list's own first number.
assert.equal(typed('1. a\n. b\n  more\n', (texts) => atEnd(texts[0]), '!'), '1. a!\n. b\n  more\n')
// A nested list on the line of a new outer item counts from its own start.
for (const [open, second] of [['- ', '- '], ['> - ', '> - ']]) {
    const source = `${open}1. a\n`
    editor.commands.setContent(carveToProseMirror(source, { engine }))
    const json = editor.getJSON()
    const list = open === '- ' ? json.content[0] : json.content[0].content[0]
    list.content.push(JSON.parse(JSON.stringify(list.content[0]).replace('"text":"a"', '"text":"c"')))
    assert.equal(serializeToCarve(json, { engine, source }), `${source}${second}1. c\n`)
}

// A quote beside the item ends it, and one inside it moves with it.
for (const sibling of ['> tail', '> 1. x', '> > tail']) {
    for (const [open, inner] of [['- ', '  '], ['> - ', '>   ']]) {
        const source = `# Header\n\n${open}outer\n${inner}01. a\n${inner.trimEnd()}\n${inner}${sibling}\n`
        assert.equal(typed(source, (texts) => atEnd(texts.find(({ node }) => node.text === 'a')), '!'), source.replace('01. a', '01. a!'))
    }
}
assert.equal(typed('# Header\n\n- outer\n  01. a\n\n      > tail\n', (texts) => atEnd(texts.find(({ node }) => node.text === 'a')), '!'), '# Header\n\n- outer\n  01. a!\n\n      > tail\n')
assert.equal(typed('> 01. Body\n>     - a\n> 02. Body\n', (texts) => atEnd(texts[0]), '!'), '> 01. Body!\n>     - a\n> 02. Body\n')
for (const [source, saved] of [['3. a\n4. b\n', '3. a\n4. b\n5. c\n'], ['- 3. a\n  4. b\n', '- 3. a\n  4. b\n  5. c\n']]) {
    editor.commands.setContent(carveToProseMirror(source, { engine }))
    let at = null
    editor.state.doc.descendants((node, pos) => {
        if (node.isTextblock && node.content.size > 0) at = pos + 1 + node.content.size
    })
    editor.chain().setTextSelection(at).splitListItem('listItem').insertContent('c').run()
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), saved)
}
{
    editor.commands.setContent(carveToProseMirror('1. a\n', { engine }))
    const json = editor.getJSON()
    json.content[0].content[0].content.push({ type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }] })
    assert.equal(serializeToCarve(json, { engine, source: '1. a\n' }), '1. a\n\n   3. x\n')
}

// An extension that opens with an atom is guarded too; a mark opening outside the extension parts it from the word.
assert.equal(typed('w :cite[![img](test.png)]\n', () => 3, 'y'), 'w :cite[![img](test.png)]\n')
assert.equal(typed('x{*:cite[a]*}\n', (texts) => atEnd(texts[0]), 'y'), 'xy{*:cite[a]*}\n')
assert.equal(typed('x[:cite[a]](u)\n', (texts) => atEnd(texts[0]), 'y'), 'xy[:cite[a]](u)\n')

// A mention, a tag or a symbol before the sigil parts nothing (C2-I-090, C2-I-129), unless its source ends in another character.
for (const [before, joined] of [['@user', false], ['#tag', false], [':smile:', false], ['@user{% c %}', false], ['*x* @a.b', false], ['@user_', true], ['`c`', true], ['*@user*', true]]) {
    const source = `${before} :cite[x]\n`
    editor.commands.setContent(carveToProseMirror(source, { engine }))
    let space = null
    editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text.endsWith(' ')) space = pos + node.nodeSize - 1
    })
    editor.view.dispatch(editor.state.tr.delete(space, space + 1))
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), joined ? `${before}:cite[x]\n` : source)
}

// Text typed before the sigil stays outside when the same command changes the block's type, in either order.
for (const chain of [(edit) => edit.insertContent('(').setHeading({ level: 1 }), (edit) => edit.setHeading({ level: 1 }).insertContent('(')]) {
    editor.commands.setContent(carveToProseMirror(':cite[abc]\n', { engine }))
    chain(editor.chain().setTextSelection(1)).run()
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source: ':cite[abc]\n' }), '= (:cite[abc]\n')
}

// Each edited run is written with its own slice of the source, also behind a byte order mark.
for (const mark of ['', '\uFEFF']) {
    const source = `${mark}${Array.from({ length: 40 }, (_, at) => `- 1. item${at}\n\ntext\n`).join('\n')}`
    let longest = 0
    const watching = { ...engine, write: (tree, options) => {
        longest = Math.max(longest, options?.layout?.source.length ?? 0)
        return engine.write(tree, options)
    } }
    editor.commands.setContent(carveToProseMirror(source, { engine }))
    const ends = []
    editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text.startsWith('item')) ends.push(pos + node.nodeSize)
    })
    const tr = editor.state.tr
    for (const end of ends.reverse()) tr.insertText('!', end)
    editor.view.dispatch(tr)
    const saved = serializeToCarve(editor.getJSON(), { engine: watching, source })
    assert.equal(saved.replace('\uFEFF', ''), source.replace('\uFEFF', '').replace(/item\d+/g, '$&!'))
    assert.ok(longest > 0 && longest < 20, `a run was written with ${longest} characters of source`)
}

// Text that replaces a selection inside the content stays in it; formatting inside the extension does not leak to
// text typed before it; a word glued to the sigil through a braced comment, or to an empty extension, is refused.
{
    const replaced = (source, from, to, text) => {
        editor.commands.setContent(carveToProseMirror(source, { engine }))
        editor.commands.setTextSelection({ from, to })
        editor.view.dispatch(editor.state.tr.insertText(text))
        return serializeToCarve(editor.getJSON(), { engine, source })
    }
    assert.equal(replaced(':cite[abc]\n', 3, 4, 'x'), ':cite[abx]\n')
    assert.equal(replaced(':cite[abc]\n', 1, 4, 'x'), ':cite[x]\n')
    assert.equal(replaced(':x[*a* b]\n', 1, 1, '-'), '-:x[*a* b]\n')
    assert.equal(replaced('w {% c %}:cite[b]\n', 3, 3, 'y'), 'w {% c %}:cite[b]\n')
    assert.equal(replaced('w :cite[]\n', 3, 3, 'y'), 'w :cite[]\n')
    assert.equal(replaced(':x[a *b*]\n', 1, 4, 'x'), ':x[x]\n')
    assert.equal(replaced(':cite[a]:cite[b]\n', 1, 2, 'x'), ':cite[x]:cite[b]\n')
    assert.equal(replaced('*:x[abc]*\n', 3, 4, 'x'), '*:x[abx]*\n')
}

// Undo gives back the text a replacement by an extension took, without the extension's mark.
{
    const source = 'before old after\n'
    const history = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    history.commands.setTextSelection({ from: 8, to: 11 })
    history.commands.insertContent(carveToProseMirror(':cite[ABC]\n', { engine }).content[0].content)
    assert.equal(serializeToCarve(history.getJSON(), { engine, source }), 'before :cite[ABC] after\n')
    history.commands.undo()
    assert.equal(serializeToCarve(history.getJSON(), { engine, source }), source)
    history.destroy()
}

// The marker repair leaves numbered text that is no list item alone, also in a quoted code block.
assert.equal(typed('# Header\n\ntext\n1. more\n', (texts) => texts.find(({ node }) => node.text.startsWith('1. more')).pos, '2'), '# Header\n\ntext\n21. more\n')
assert.equal(typed('> ```\n> 1. code\n> ```\n>\n> - 01. x\n', (texts) => atEnd(texts.at(-1)), '!'), '> ```\n> 1. code\n> ```\n>\n> - 01. x!\n')
assert.equal(typed('1. a\n   > 3. more\n2. b\n', (texts) => texts.find(({ node }) => node.text.startsWith('> 3.')).pos + 2, '3'), '1. a\n   > 33. more\n2. b\n')
assert.equal(typed('1. a\n\n   ```\n   > ```\n   3. code\n   ```\n2. b\n', (texts) => atEnd(texts[0]), '!'), '1. a!\n\n   ```\n   > ```\n   3. code\n   ```\n2. b\n')

// The guard holds beside a host mark the kit reads only through the host's mapping; a `{start=N}` line in code is code.
{
    const TextStyle = Mark.create({
        name: 'textStyle',
        addAttributes: () => ({ color: { default: null } }),
        parseHTML: () => [{ tag: 'span[data-text-style]' }],
        renderHTML: ({ HTMLAttributes }) => ['span', { 'data-text-style': '', ...HTMLAttributes }, 0],
    })
    const mapping = { marks: { textStyle: { as: 'span', class: 'text-style', attributes: ['color'] } } }
    const hosted = new Editor({ extensions: [CarveKit, TextStyle] })
    const source = ':cite[a] [red]{.text-style color=red}\n'
    hosted.commands.setContent(carveToProseMirror(source, { engine, mapping }))
    hosted.commands.setTextSelection(1)
    hosted.view.dispatch(hosted.state.tr.insertText('x'))
    assert.equal(serializeToCarve(hosted.getJSON(), { engine, source, mapping }), source)
    for (const [mapped, at, text, saved] of [
        [':cite[@user] [red]{.text-style color=red}\n', 1, 'y', ':cite[@user] [red]{.text-style color=red}\n'],
        ['w {% c %}:cite[a] [red]{.text-style color=red}\n', 3, 'y', 'w {% c %}:cite[a] [red]{.text-style color=red}\n'],
        ['x[:cite[a]](u) [red]{.text-style color=red}\n', 2, 'y', 'xy[:cite[a]](u) [red]{.text-style color=red}\n'],
        [':cite[*a*] [red]{.text-style color=red}\n', 1, 'x', ':cite[*a*] [red]{.text-style color=red}\n'],
        [':cite[{% c %}] [red]{.text-style color=red}\n', 1, 'x', ':cite[{% c %}] [red]{.text-style color=red}\n'],
        [':cite[[:foo[b]](u)] [red]{.text-style color=red}\n', 1, 'x', ':cite[[:foo[b]](u)] [red]{.text-style color=red}\n'],
        ['x[:cite[]](u) [red]{.text-style color=red}\n', 2, 'y', 'xy[:cite[]](u) [red]{.text-style color=red}\n'],
        ['x[{% c %}](u):cite[a] [red]{.text-style color=red}\n', 2, 'y', 'xy[{% c %}](u):cite[a] [red]{.text-style color=red}\n'],
        ['w{% c %} :cite[a] [red]{.text-style color=red}\n', 1, 'y', 'yw{% c %} :cite[a] [red]{.text-style color=red}\n'],
        ['x[:cite[a]](u) [red]{.text-style color=red}\n', 'red', 'z', 'x[:cite[a]](u) [redz]{.text-style color=red}\n'],
    ]) {
        hosted.commands.setContent(carveToProseMirror(mapped, { engine, mapping }))
        let pos = at
        if (typeof at === 'string') {
            hosted.state.doc.descendants((node, place) => {
                if (node.isText && node.text === at) pos = place + at.length
            })
        }
        hosted.commands.setTextSelection(pos)
        hosted.view.dispatch(hosted.state.tr.insertText(text))
        assert.equal(serializeToCarve(hosted.getJSON(), { engine, source: mapped, mapping }), saved)
    }
    for (const atom of ['@user', ':smile:']) {
        const mapped = `${atom} :cite[a] [red]{.text-style color=red}\n`
        hosted.commands.setContent(carveToProseMirror(mapped, { engine, mapping }))
        hosted.view.dispatch(hosted.state.tr.delete(2, 3))
        assert.equal(serializeToCarve(hosted.getJSON(), { engine, source: mapped, mapping }), mapped)
    }
    {
        // Bold applied over the extension and the text after it stands around the extension.
        const mapped = 'x :cite[a] tail [red]{.text-style color=red}\n'
        hosted.commands.setContent(carveToProseMirror(mapped, { engine, mapping }))
        let tail = null
        hosted.state.doc.descendants((node, pos) => {
            if (node.isText && node.text.startsWith(' tail')) tail = pos + 5
        })
        hosted.chain().setTextSelection({ from: 3, to: tail }).setBold().run()
        hosted.view.dispatch(hosted.state.tr.delete(2, 3))
        assert.equal(serializeToCarve(hosted.getJSON(), { engine, source: mapped, mapping }), 'x{*:cite[a] tail*} [red]{.text-style color=red}\n')
    }
    hosted.destroy()


    // A paste with an extension of its own keeps it; text typed between two extensions in a span stays in the span.
    editor.commands.setContent(carveToProseMirror(':cite[a]\n', { engine }))
    editor.commands.setTextSelection({ from: 1, to: 2 })
    editor.commands.insertContent(carveToProseMirror(':kbd[b]\n', { engine }).content[0].content)
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source: ':cite[a]\n' }), ':kbd[b]\n')
    assert.equal(typed('[:cite[a]:cite[b]]{#id}\n', () => 2, '-'), '[:cite[a-]:cite[b]]{#id}\n')

    // An engine without layouts: a numbered line of fenced code is no item.
    const plainEngine = { parse: engine.parse, write: engine.write, treesEqual: engine.treesEqual, AST_VERSION: engine.AST_VERSION }
    const coded = '1. a\n\n   ```\n   1. code\n   ```\n2. b\n'
    editor.commands.setContent(carveToProseMirror(coded, { engine: plainEngine }))
    let code = null
    editor.state.doc.descendants((node, pos) => {
        if (code === null && node.isText && node.text.startsWith('1. code')) code = pos
    })
    editor.view.dispatch(editor.state.tr.insertText('2', code))
    assert.equal(serializeToCarve(editor.getJSON(), { engine: plainEngine, source: coded }), coded.replace('1. code', '21. code'))

    // A changed nested list of another kind leaves the outer list's spelling.
    {
        const source = '01. a\n    a) b\n02. c\n'
        editor.commands.setContent(carveToProseMirror(source, { engine }))
        let b = null
        editor.state.doc.descendants((node, pos) => {
            if (node.isText && node.text === 'b') b = pos + 1
        })
        editor.chain().setTextSelection(b).splitListItem('listItem').insertContent('d').run()
        assert.match(serializeToCarve(editor.getJSON(), { engine, source }), /^01\. a\n[\s\S]*\n02\. c\n$/)
    }

    // Markers behind a task box or a footnote label, and a list edited together with another block.
    assert.equal(typed('- [ ] 01. Body\n  02. b\n', (texts) => atEnd(texts[0]), '!'), '- [ ] 01. Body!\n  02. b\n')
    assert.equal(typed('[^note]: 01. Body\n\nx[^note]\n', (texts) => atEnd(texts[0]), '!'), '[^note]: 01. Body!\n\nx[^note]\n')
    {
        const source = '- 03. Body\n  07. X\n\nBody\n'
        editor.commands.setContent(carveToProseMirror(source, { engine }))
        const ends = []
        editor.state.doc.descendants((node, pos) => {
            if (node.isText && node.text === 'Body') ends.push(pos + node.nodeSize)
        })
        const tr = editor.state.tr
        for (const end of ends.reverse()) tr.insertText('!', end)
        editor.view.dispatch(tr)
        assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), '- 03. Body!\n  07. X\n\nBody!\n')
    }

    // An atom inserted before the extension stays where main put it; chained insertions stay outside together.
    editor.commands.setContent(carveToProseMirror(':cite[a]\n', { engine }))
    editor.commands.setTextSelection(1)
    editor.view.dispatch(editor.state.tr.replaceSelectionWith(editor.schema.nodeFromJSON(carveToProseMirror('@user\n', { engine }).content[0].content[0])))
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source: ':cite[a]\n' }), ':cite[@user{%%}a]\n')
    editor.commands.setContent(carveToProseMirror(':cite[a]\n', { engine }))
    editor.chain().setTextSelection(1).insertContent('(').insertContent(')').run()
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source: ':cite[a]\n' }), '():cite[a]\n')

    // Lists the writer numbered from the layout are not counted again; a block's own start attribute stays.
    {
        const source = '# Title\n\n:: A\n: 1. a\n: 1. b\n'
        editor.commands.setContent(carveToProseMirror(source, { engine }))
        let at = null
        editor.state.doc.descendants((node, pos) => {
            if (node.isText && node.text === 'b') at = pos + 1
        })
        editor.chain().setTextSelection(at).splitListItem('listItem').insertContent('c').run()
        assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), '# Title\n\n:: A\n: 1. a\n: 1. b\n  2. c\n')
    }
    assert.equal(typed('# Title\n\n::: note\n1. a\n\n{start=3}\ntext\n:::\n', (texts) => atEnd(texts.find(({ node }) => node.text === 'a')), '!'), '# Title\n\n::: note\n1. a!\n\n{start=3}\ntext\n:::\n')

    // A replacement made of a deletion and an insertion stays inside; a list start the edit changed is kept.
    editor.commands.setContent(carveToProseMirror(':cite[abc]\n', { engine }))
    editor.chain().setTextSelection({ from: 1, to: 2 }).deleteSelection().insertContent('X').run()
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source: ':cite[abc]\n' }), ':cite[Xbc]\n')
    {
        const source = '# Header\n\n> 1. Body\n'
        editor.commands.setContent(carveToProseMirror(source, { engine }))
        let list = null
        editor.state.doc.descendants((node, pos) => {
            if (node.type.name === 'orderedList') list = pos
        })
        editor.view.dispatch(editor.state.tr.setNodeAttribute(list, 'start', 4))
        assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), '# Header\n\n> 4. Body\n')
    }

    // Formatting chained with typing does not let the typed text into the key; untouched numbering stays.
    editor.commands.setContent(carveToProseMirror(':cite[abc] more\n', { engine }))
    editor.chain().insertContentAt(1, 'x ').setTextSelection({ from: 7, to: 11 }).setBold().run()
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source: ':cite[abc] more\n' }), 'x :cite[abc] *more*\n')
    for (const source of ['- [ ] 01. Body\n  07. X\n', '1. a\n3. b\n', '1. a\n. b\n  more\n']) {
        editor.commands.setContent(carveToProseMirror(source, { engine }))
        let body = null
        editor.state.doc.descendants((node, pos) => {
            if (body === null && node.isText) body = pos + node.text.length
        })
        editor.view.dispatch(editor.state.tr.insertText('!', body))
        const at = source.search(/Body|a\n/) + (source.includes('Body') ? 4 : 1)
        assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), `${source.slice(0, at)}!${source.slice(at)}`)
    }
    // The writer moves an attribute's start into the first marker; the source's `1.` would lose it.
    editor.commands.setContent(carveToProseMirror('{#items start=3}\n1. Body\n2. after\n', { engine }))
    editor.view.dispatch(editor.state.tr.insertText('!', 7))
    assert.equal(serializeToCarve(editor.getJSON(), { engine, source: '{#items start=3}\n1. Body\n2. after\n' }), '{#items}\n3. Body!\n4. after\n')

    // Items moved between lists take the writer's numbers; a fenced quote before a marker keeps both.
    {
        const source = '> 1. a\n>    1. b\n> 2. c\n'
        editor.commands.setContent(carveToProseMirror(source, { engine }))
        let b = null
        editor.state.doc.descendants((node, pos) => {
            if (node.isText && node.text === 'b') b = pos
        })
        editor.chain().setTextSelection(b).liftListItem('listItem').run()
        assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), '> 1. a\n> 2. b\n> 3. c\n')
    }
    {
        const source = '- ::: >\n  text\n  :::\n- 3. Body\n'
        editor.commands.setContent(carveToProseMirror(source, { engine }))
        let body = null
        editor.state.doc.descendants((node, pos) => {
            if (node.isText && node.text === 'Body') body = pos + 4
        })
        editor.view.dispatch(editor.state.tr.insertText('!', body))
        assert.equal(serializeToCarve(editor.getJSON(), { engine, source }), '- ::: >\n  text\n  :::\n- 3. Body!\n')
    }
    {
        // An engine whose layout leaves out the optional marker facts (C2-L-014).
        const bare = { ...engine, parseWithLayout: (text, options) => {
            const parsed = engine.parseWithLayout(text, options)
            return { ...parsed, layout: { ...parsed.layout, nodes: parsed.layout.nodes.map(({ markerRaw, ...entry }) => entry) } }
        } }
        editor.commands.setContent(carveToProseMirror('1. a\n2. b\n', { engine }))
        editor.view.dispatch(editor.state.tr.insertText('!', 4))
        assert.equal(serializeToCarve(editor.getJSON(), { engine: bare, source: '1. a\n2. b\n' }), '1. a!\n2. b\n')
    }

    // A caller's own writer layout keeps its formats.
    {
        editor.commands.setContent(carveToProseMirror('{table}\n```csv\nA,B\n1,2\n```\n', { engine }))
        const layout = engine.parseWithLayout('{table}\n```tsv\nA\tB\n1\t2\n```\n').layout
        assert.equal(serializeToCarve(editor.getJSON(), { engine, write: { layout } }), '{table}\n```tsv\nA\tB\n1\t2\n```\n')
    }

    const fenced = '1. a\n\n   ```\n   {start=3}\n   ```\n2. b\n'
    assert.equal(typed(fenced, (texts) => atEnd(texts[0]), '!'), fenced.replace('1. a', '1. a!'))
}

editor.destroy()
console.log('tiptap-edit-edges: ok')
