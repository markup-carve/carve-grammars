import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as engine from '@markup-carve/carve'

const window = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'KeyboardEvent']) {
    if (globalThis[name] === undefined) Object.defineProperty(globalThis, name, { value: window[name], configurable: true })
}
const { Editor } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')
const load = source => carveToProseMirror(source, { engine })
function check(source, run, options = {}) {
    const editor = new Editor({ extensions: [CarveKit.configure(options)], content: load(source) })
    const root = editor.view.dom
    const values = name => [...root.querySelectorAll('[' + name + ']')].map(node => node.getAttribute(name))
    const at = (text, offset = 0) => {
        let start
        editor.state.doc.descendants((node, pos) => {
            if (node.text === text && start === undefined) start = pos
        })
        assert.ok(start, text)
        editor.commands.setTextSelection(start + offset)
        return start
    }
    const tab = () => {
        const event = new window.KeyboardEvent('keydown', { key: 'Tab', keyCode: 9, bubbles: true, cancelable: true })
        root.dispatchEvent(event)
        assert.ok(event.defaultPrevented)
    }
    try {
        const expected = run({ editor, root, values, at, tab })
        const saved = serializeToCarve(editor.getJSON(), { engine, source })
        assert.equal(saved, expected ?? source)
        assert.equal(serializeToCarve(load(saved), { engine, source: saved }), saved)
    } finally {
        editor.destroy()
    }
}

// Mounted versions of the host's label, table and link cases (#1131).
check('= Plan\n\n= Plan\n\n{#Plan}\n- Item\n\n</#Plan> </#Plan-2> </#Plan-3> </#plan>\n', ({ values, root, at, editor }) => {
    assert.deepEqual(values('data-label'), ['</#Plan>', 'Plan', 'Plan', '</#plan>'])
    assert.equal(root.querySelectorAll('.is-unresolved').length, 2)
    at('Plan', 4)
    editor.commands.insertContent('s')
    assert.deepEqual(values('data-label'), ['</#Plan>', 'Plan', '</#Plan-3>', '</#plan>'])
    return '= Plans\n\n= Plan\n\n{#Plan}\n- Item\n\n</#Plan> </#Plan-2> </#Plan-3> </#plan>\n'
})
check('{#q}\n> {#img}\n> ![a](a.png)\n> ^ Figure #: Inner\n^ Figure #: Outer\n\n> Text\n^ Example #: Another\n\nSee </#q> and </#img>.\n', ({ values }) => {
    assert.deepEqual(values('data-label'), ['Figure 1', 'Figure 2'])
    assert.deepEqual(values('data-caption-number'), ['2', '1', '1'])
})
check('== Neue API\n\n== Neu ^[Notiz]\n\nSiehe </#Neue-API> und </#Neu>.\n\n*[API]: Expansion\n', ({ values }) => {
    assert.deepEqual(values('data-label'), ['Neue API', 'Neu'])
})
check('[^unused]: A^[ignored]\n\nText^[one *bold*]^[two] [^missing] [^a] [^b] [^a]\n\n[^a]: A[^c]\n[^b]: B\n[^c]: C\n', ({ values }) => {
    assert.deepEqual(values('data-number'), ['[^missing]', '3', '4', '3', '5'])
})

check('|= A |={>} B |\n|= C |={~} D |\n| x | y |\n', ({ root }) => {
    assert.equal(root.querySelector('td:last-child').style.textAlign, 'center')
})
check('|= A |= B |\n| x |{>} y |\n', ({ at, editor }) => {
    at('y')
    assert.ok(editor.chain().alignColumn('center').addRowAfter().run())
    return '|= A |={~} B |\n| x | y |\n| | |\n'
})
check('|={>} Sum |\n|{~} 1 |\n', ({ at, editor, root }) => {
    at('1')
    assert.ok(editor.commands.addRowAfter())
    assert.equal(root.querySelector('tr:last-child td').style.textAlign, 'right')
    return '|={>} Sum |\n|{~} 1 |\n| |\n'
})
check('|= A |= < |\n| x | y |\n', ({ at, editor }) => {
    at('y')
    assert.ok(editor.chain().alignColumn('right').addRowAfter().run())
    return '|= A |= < |\n| x |{>} y |\n| |{>} |\n'
})
check('| Foo | < |\n| abc | def |\n', ({ at, editor }) => {
    at('def')
    assert.ok(editor.chain().alignColumn('right').addRowAfter().run())
    return '| Foo | < |\n| abc |{>} def |\n| |{>} |\n'
})
check('|= A |\n| 1 | 2 | 3 |\n', ({ at, editor }) => {
    const cells = []
    editor.state.doc.descendants((node, pos) => { if (/^table(Cell|Header)$/.test(node.type.name)) cells.push(pos) })
    const third = cells[2] + 2
    editor.commands.insertContentAt(third, 'Z')
    at('2')
    assert.ok(editor.commands.alignColumn('right'))
    editor.commands.deleteRange({ from: third, to: third + 1 })
    return '|= A |\n| 1 |{>} 2 | 3 |\n'
})
check('| A | B | C |\n| X |\n', ({ at, editor }) => {
    const cells = []
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'tableCell') cells.push(pos) })
    editor.commands.insertContentAt(cells[5] + 2, 'Z')
    editor.commands.insertContentAt(cells[4] + 2, 'Y')
    at('B')
    assert.ok(editor.commands.alignColumn('right'))
    editor.commands.deleteRange({ from: cells[4] + 2, to: cells[4] + 3 })
    at('B')
    assert.ok(editor.commands.alignColumn('center'))
    return '| A |{~} B | C |\n| X | | Z |\n'
})
check('|= A |\n| 1 | 2 | 3 |\n', ({ at, editor }) => {
    const cells = []
    editor.state.doc.descendants((node, pos) => { if (/^table(Cell|Header)$/.test(node.type.name)) cells.push(pos) })
    editor.commands.insertContentAt(cells[2] + 2, 'Z')
    editor.commands.insertContentAt(cells[1] + 2, 'Y')
    at('2')
    assert.ok(editor.commands.alignColumn('right'))
    editor.commands.deleteRange({ from: cells[1] + 2, to: cells[1] + 3 })
    at('2')
    assert.ok(editor.commands.alignColumn('center'))
    return '{header-rows=1}\n|= A | | Z |\n| 1 |{~} 2 | 3 |\n'
})
check('| A | B | C |\n| X |\n', ({ at, editor }) => {
    const cells = []
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'tableCell') cells.push(pos) })
    at('B')
    assert.ok(editor.commands.alignColumn('right'))
    editor.commands.insertContentAt(cells[5] + 2, 'Z')
    at('A')
    assert.ok(editor.commands.addRowAfter())
    return '| A |{>} B | C |\n| |{>} | |\n| X | | Z |\n'
})
check('|= A |= B |= C |\n| X |\n', ({ at, editor }) => {
    const cells = []
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'tableCell') cells.push(pos) })
    editor.commands.insertContentAt(cells[2] + 2, 'Third')
    at('B')
    assert.ok(editor.commands.alignColumn('right'))
    return '|= A |={>} B |= C |\n| X | | Third |\n'
})
check('{header-rows=0}\n|= Ah |= Be |\n| abc | def |\n', ({ at, editor }) => {
    at('Ah')
    assert.ok(editor.commands.alignColumn('right'))
    return '{header-rows=0 body-rows=1 body-header-rows=1}\n|{>} Ah | Be |\n|{>} abc | def |\n'
})
check('{aligns=left,right widths=0.2,0.8}\n| A | B |\n', ({ at, editor, root }) => {
    at('A')
    assert.ok(editor.commands.addColumnAfter())
    assert.equal(root.querySelector('td:last-child').style.textAlign, 'right')
    return '{aligns=left,left,right widths=0.1,0.1,0.8}\n| A | | B |\n'
})
check('{aligns=left,right}\n|= A |= B |= C |\n| 1 | 2 | 3 |\n', ({ at, editor }) => {
    at('C')
    assert.ok(editor.commands.addColumnAfter())
    return '{aligns=left,right}\n|= A |= B |= C |= |\n| 1 | 2 | 3 | |\n'
})
check('| A | B |\n| C | ^ |\n', ({ at, tab, editor }) => {
    at('B')
    tab()
    assert.equal(editor.state.selection.$from.parent.textContent, 'C')
})
check('| A |{~} B |\n', ({ at, tab, editor }) => {
    at('B')
    tab()
    editor.commands.insertContent('X')
    return '| A |{~} B |\n| X |{~} |\n'
})

const href = 'https://example.com'
const link = '[' + href + '](' + href + ')'
check('Text hier.\n', ({ at, editor }) => {
    at('Text hier.', 10)
    assert.equal(editor.commands.setLink({ href: 'javascript:bad' }), false)
    assert.ok(editor.commands.setLink({ href }))
    editor.commands.insertContent('!')
    return 'Text hier.' + link + '!\n'
})
const figure = '{#logo .wide}\n![Logo](logo.png)\n%% keep\n^ Caption\n'
for (const before of [true, false]) {
    check(figure, ({ editor }) => {
        editor.commands.setTextSelection(before ? 2 : 3)
        assert.ok(editor.commands.setLink({ href }))
        return before ? link + '\n\n' + figure : figure + '\n' + link + '\n'
    })
}
check('= Plan\n\nSee </#Plan>.\n', ({ editor, values }) => {
    assert.deepEqual(values('data-label'), [])
    assert.ok(editor.commands.setLink({ href }))
}, { editingRules: false })
check('Ein [Text][ref] hier.\n\n[ref]: https://old.example\n', ({ at, editor }) => {
    at('Text', 1)
    assert.ok(editor.chain().extendMarkRange('link').setLink({ href }).run())
    return 'Ein [Text](https://example.com) hier.\n\n[ref]: https://old.example\n'
})
check('Ein [Text](https://old.example "Help") hier.\n', ({ at, editor }) => {
    at('Text', 1)
    assert.ok(editor.chain().extendMarkRange('link').setLink({ href }).run())
    return 'Ein [Text](https://example.com "Help") hier.\n'
})
check('{aligns=left,right widths=10,20,70}\n| A | B | C |\n', ({ at, editor }) => {
    at('B')
    assert.ok(editor.commands.alignColumn('left'))
    const anchorCell = at('A') - 2
    const headCell = at('B') - 2
    assert.ok(editor.commands.setCellSelection({ anchorCell, headCell }))
    assert.ok(editor.commands.deleteColumn())
    return '{widths=70}\n| C |\n'
})
check('{valigns=top,bottom}\n| A | B |\n', ({ at, editor, root }) => {
    at('A')
    assert.ok(editor.commands.addColumnAfter())
    assert.equal(root.querySelector('td:last-child').style.verticalAlign, 'bottom')
    return '{valigns=top,top,bottom}\n| A | | B |\n'
})
check('See ^[note words] [^b]\n\n[^b]: Named\n', ({ at, editor, values }) => {
    at('note words', 5)
    assert.ok(editor.commands.setLink({ href }))
    assert.deepEqual(values('data-number'), ['2'])
    return 'See ^[note ' + link + 'words] [^b]\n\n[^b]: Named\n'
})
check('[^unused]: = Foo\n\n= Foo\n\n</#Foo> </#Foo-2>\n', ({ values }) => {
    assert.deepEqual(values('data-label'), ['Foo', '</#Foo-2>'])
})
check('= Café\n\n= Hello @bob #plan <https://example.com>\n\n</#Cafe\u0301> </#Hello-bob-plan-https-example-com>\n', ({ values }) => {
    assert.deepEqual(values('data-label'), ['Café', 'Hello @bob #plan https://example.com'])
})
for (const label of ['[example]', '[example][]', '[example][example]']) {
    check(label + '\n\n[example]: https://old\n', ({ at, editor }) => {
        at('example', 3)
        assert.ok(editor.commands.setLink({ href }))
        return '[example](https://example.com)\n\n[example]: https://old\n'
    })
}
check('|= A |\n| x |{~} y |\n', ({ at, editor }) => {
    at('y')
    assert.ok(editor.commands.alignColumn('right'))
    return '|= A |\n| x |{>} y |\n'
})
check('|{>} A | B |\n| C | D |\n', ({ at, editor, root }) => {
    at('A')
    assert.ok(editor.commands.toggleHeaderRow())
    assert.equal(root.querySelector('td').style.textAlign, 'right')
    return '|={>} A |= B |\n| C | D |\n'
})
check('Hi ^[] [^a]\n\n[^a]: Named\n', ({ values }) => {
    assert.deepEqual(values('data-number'), ['2'])
})
check('= A %% comment\n\n= A :index[entry]B\n\n</#A> </#A-B>\n', ({ values }) => {
    assert.deepEqual(values('data-label'), ['A', 'A B'])
})
check('{#g}\n::: figure\n{#a}\n![A](a.png)\n^ Figure #: Inside\n:::\n^ Figure #: Outside\n\n</#a> </#g>\n', ({ values }) => {
    assert.deepEqual(values('data-label'), ['Figure 1a', 'Figure 1'])
    assert.deepEqual(values('data-caption-number'), ['1'])
})
check('[Text][ref]\n\n[ref]: https://old\n', ({ at, editor }) => {
    at('Text', 1)
    assert.ok(editor.chain().extendMarkRange('link').setLink({ href, target: '_self', class: 'foo' }).run())
    assert.equal(editor.getAttributes('link').target, '_self')
    assert.equal(editor.getAttributes('link').class, 'foo')
    return '[Text](https://example.com)\n\n[ref]: https://old\n'
})

// References a nested span, a snippet or an inline note holds count where they stand (C2-H-087, C2-N-091).
const notes = '[^first]: Docs.\n[^second]: Tools.\n'
for (const [source, numbers] of [
    ['[Open [API[^first]]{.caps}]{.product} and tools[^second].\n\n' + notes, ['2']],
    ['[Open [API^[x]]{.caps}]{.product} and tools[^second].\n\n' + notes, ['2']],
    ['{$team}: Carve[^first]\n\n{{ $team }} and tools[^second].\n\n' + notes, ['2']],
    ['{{ $team }}\n\nTools[^second].\n\n{$team}: {{ $name }}\n\n{$name}: Carve[^first]\n\n' + notes, ['2']],
    ['{$team}: Carve[^first] {{ $team }}\n\nTools[^second] {{ $team }}.\n\n' + notes, ['1']],
    ['A^[{{ $team }}] B[^second]\n\n{$team}: Carve[^first]\n\n' + notes, ['2']],
    // A copy costs what the engine counts for it (C2-N-092, C2-N-094).
    [`{$x}: ${'x'.repeat(49_860)}^[note]\n\n${'{{ $x }} '.repeat(20)}then[^second].\n\n${notes}`, ['21']],
    [`*[API]: ${'x'.repeat(100_000)}\n\n{$x}: API^[note]\n\n${'{{ $x }} '.repeat(11)}then[^second].\n\n${notes}`, ['12']],
    ['{$x}: Hello^[{{ $x }}]\n\n{{ $x }} then [^first].\n\n[^first]: See [^second].\n[^second]: End.\n', ['2', '3']],
]) check(source, ({ values }) => assert.deepEqual(values('data-number'), numbers))
for (const [source, label] of [
    ['= [Open [API]{.caps}]{.product}\n\nSee </#Open-API>.\n', 'Open API'],
    ['= [Open [*API* `x`[^a] :index[no]{}]{.caps}]{.product}\n\nSee </#Open-API-x>.\n\n[^a]: Note\n', 'Open API x'],
    ['= {{ $team }} news\n\nSee </#Carve-news>.\n\n{$team}: Carve\n', 'Carve news'],
    ['= {{ $none }} news\n\nSee </#none-news>.\n', '{{ $none }} news'],
]) check(source, ({ values }) => assert.deepEqual(values('data-label'), [label]))
// Each use doubles the text, so the pass stops at the limit of the expansion.
{
    const levels = Array.from({ length: 15 }, (_, at) => `{$s${at}}: ${`{{ $s${at + 1} }}`.repeat(10)}\n\n`).join('')
    check(levels + '{$s15}: x\n\n= {{ $s0 }}\n', () => {})
    // Few nodes with a long text stop at the limit for its bytes (C2-N-094).
    const long = Array.from({ length: 4 }, (_, at) => `{$t${at}}: ${`{{ $t${at + 1} }}`.repeat(10)}\n\n`).join('')
    check(long + `{$t4}: ${'x'.repeat(60_000)}\n\n= {{ $t0 }} end\n\n</#end>\n`, () => {})
}

// A data cell in the head gives its column no alignment (C2-B-213).
check('{header-rows=1}\n| Name |{>} Cost |\n| Tea | 12 |\n', ({ root, at, editor }) => {
    const aligns = () => [...root.querySelectorAll('th, td')].map((cell) => cell.style.textAlign)
    assert.deepEqual(aligns(), ['', 'right', '', ''])
    at('12')
    assert.ok(editor.commands.alignColumn('center'))
    assert.deepEqual(aligns(), ['', 'center', '', 'center'])
    return '{header-rows=1}\n| Name |{~} Cost |\n| Tea |{~} 12 |\n'
})
check('{header-rows=1}\n| A | Cost |\n| Tea |{>} 12 |\n| Milk |{>} 3 |\n', ({ at, editor }) => {
    at('3')
    assert.ok(editor.commands.addRowAfter())
    return '{header-rows=1}\n| A | Cost |\n| Tea |{>} 12 |\n| Milk |{>} 3 |\n| |{>} |\n'
})
for (const colspan of [0, null]) {
    const json = load('| a |\n')
    json.content[0].content[0].content[0].attrs.colspan = colspan
    new Editor({ extensions: [CarveKit], content: json }).destroy()
}
check('{header-rows=2}\n|= Name |={>} Cost |\n| Tea | 12 |\n| Milk | 3 |\n', ({ root }) => {
    assert.equal(root.querySelector('tr:last-child td:last-child').style.textAlign, 'right')
})
// The width of a table with a row span takes one pass.
{
    const { Node } = await import('@tiptap/pm/model')
    const { child } = Node.prototype
    let reads = 0
    Node.prototype.child = function (index) {
        if (this.type.name === 'table') reads++
        return child.call(this, index)
    }
    const source = '|= Region |= Units |\n| West | 10 |\n| ^ | 11 |\n' + '| East | 12 |\n'.repeat(397)
    try {
        new Editor({ extensions: [CarveKit], content: load(source) }).destroy()
        assert.ok(reads < 4000, `${reads} row reads for 400 rows`)
    } finally {
        Node.prototype.child = child
    }
}
