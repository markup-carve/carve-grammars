import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as carve from '@markup-carve/carve'

// Port of carve-grammars v0.1.24 tests/frontmatter-fields-test.js: each field is driven through its control
// and read back through the serializer.
const win = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'MouseEvent', 'KeyboardEvent', 'Event', 'FocusEvent']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? win : win[name], configurable: true, writable: true })
    }
}
const { Editor } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')

const engine = carve
const SOURCE = '---\ntitle: Original\nlang: en\nunknown: kept\n---\n\nBody.\n'
const mounted = []

function mount(options, source = SOURCE) {
    const element = document.createElement('div')
    document.body.appendChild(element)
    mounted.push(() => element.remove())
    const kit = options === undefined ? CarveKit : CarveKit.configure({ carveFrontmatter: options })
    const editor = new Editor({ element, extensions: [kit], content: carveToProseMirror(source, { engine }) })
    mounted.push(() => editor.destroy())
    return {
        editor,
        element,
        names: () => [...element.querySelectorAll('.carve-frontmatter-fields [name]')].map((field) => field.name),
        labels: () => [...element.querySelectorAll('.carve-frontmatter-fields label')].map((label) => label.firstChild.textContent),
        control: (key) => element.querySelector(`.carve-frontmatter-fields [name="${key}"]`),
        toggle: () => element.querySelector('.carve-frontmatter-summary'),
        carve: () => serializeToCarve(editor.getJSON(), { engine, source }),
    }
}
const change = (node, value) => {
    assert.ok(node, 'expected the control to exist')
    node.value = value
    node.dispatchEvent(new win.Event('change', { bubbles: true }))
}
const check = (fn) => {
    try {
        fn()
    } finally {
        while (mounted.length) mounted.pop()()
    }
}

check(() => {
    const view = mount(undefined)
    assert.deepEqual(view.names(), ['title', 'lang', 'author', 'description'])
    assert.deepEqual(view.labels(), ['Title', 'Lang', 'Author', 'Description'])
    assert.deepEqual([...view.element.querySelectorAll('.carve-frontmatter-fields [name]')].map((field) => field.tagName), ['INPUT', 'INPUT', 'INPUT', 'TEXTAREA'])
    assert.equal(view.control('title').value, 'Original')
    assert.match(view.toggle().textContent, /Original.*en/)
    change(view.control('title'), 'Edited')
    assert.equal(view.carve(), '---\ntitle: Edited\nlang: en\nunknown: kept\n---\n\nBody.\n')
})

check(() => {
    const view = mount({ fields: [{ key: 'title', label: 'Note title' }, { key: 'summary', multiline: true }] })
    assert.deepEqual(view.names(), ['title', 'summary'])
    assert.equal(view.labels()[0], 'Note title')
    assert.equal(view.control('summary').tagName, 'TEXTAREA')
    change(view.control('summary'), 'A short description')
    assert.equal(view.carve(), '---\ntitle: Original\nlang: en\nunknown: kept\nsummary: A short description\n---\n\nBody.\n')
})

check(() => {
    const view = mount({ fields: [{ key: 'title', placeholder: 'Optional title' }, { key: 'unknown' }] })
    assert.equal(view.control('title').placeholder, 'Optional title')
    assert.equal(view.control('unknown').value, 'kept')
})

check(() => {
    // An empty field is empty, not the next line.
    const view = mount(undefined, '---\ntitle:\nlang: en\n---\n')
    assert.equal(view.control('title').value, '')
    assert.equal(view.control('lang').value, 'en')
})

check(() => {
    // A block scalar is read and replaced whole.
    const source = '---\ntitle: x\ndescription: |\n  line one\n  line two\nlang: en\n---\n'
    const view = mount(undefined, source)
    assert.equal(view.control('description').value, 'line one\nline two')
    change(view.control('description'), 'Short')
    assert.equal(view.carve(), '---\ntitle: x\ndescription: Short\nlang: en\n---\n')
})

check(() => {
    // A TOML key inside a table is not the top-level field.
    const view = mount(undefined, '---toml\n[meta]\ntitle = "Nested"\n---\n')
    assert.equal(view.control('title').value, '')
    change(view.control('title'), 'Top')
    assert.equal(view.carve(), '---toml\ntitle = "Top"\n[meta]\ntitle = "Nested"\n---\n')
})

check(() => {
    // A TOML multiline string is replaced up to its closing delimiter.
    const view = mount({ fields: [{ key: 'title', multiline: true }] }, '---toml\ntitle = \"\"\"hello\nworld\"\"\"\nlang = "en"\n---\n')
    assert.equal(view.control('title').value, 'hello\nworld')
    change(view.control('title'), 'One')
    assert.equal(view.carve(), '---toml\ntitle = "One"\nlang = "en"\n---\n')
})

check(() => {
    // An inline comment is not part of the value and stays on edit.
    const view = mount(undefined, '---\ntitle: Hello # note\nlang: "en" # code\n---\n')
    assert.equal(view.control('title').value, 'Hello')
    assert.equal(view.control('lang').value, 'en')
    change(view.control('title'), 'Bye')
    assert.equal(view.carve(), '---\ntitle: Bye # note\nlang: "en" # code\n---\n')
})

check(() => {
    // An indented comment line after a one-line value stays.
    const view = mount(undefined, '---\ntitle: Old\n  # keep this comment\nlang: en\n---\n')
    change(view.control('title'), 'New')
    assert.equal(view.carve(), '---\ntitle: New\n  # keep this comment\nlang: en\n---\n')
})

check(() => {
    // JSON frontmatter keeps its indent.
    const view = mount(undefined, '---json\n{\n    "title": "a",\n    "lang": "en"\n}\n---\n')
    change(view.control('title'), 'b')
    assert.equal(view.carve(), '---json\n{\n    "title": "b",\n    "lang": "en"\n}\n---\n')
})

check(() => {
    // A configured key is data, not a pattern.
    const view = mount({ fields: [{ key: 'a.b' }] }, '---\naxb: wrong\na.b: right\n---\n')
    assert.equal(view.control('a.b').value, 'right')
})

check(() => {
    const source = '---json\n{\n  "title": "Original",\n  "summary": "kept"\n}\n---\n'
    const view = mount({ fields: [{ key: 'summary' }] }, source)
    assert.equal(view.control('summary').value, 'kept')
    change(view.control('summary'), 'Edited')
    const out = view.carve()
    assert.match(out, /"summary": "Edited"/)
    assert.match(out, /"title": "Original"/)
})

check(() => {
    const view = mount({ fields: [{ key: 'title', inputAttributes: { required: true, maxlength: 120, pattern: '[A-Z].*' } }] })
    assert.equal(view.control('title').getAttribute('required'), '')
    assert.equal(view.control('title').getAttribute('maxlength'), '120')
    change(view.control('title'), 'lowercase')
    assert.equal(view.carve(), SOURCE, 'a value violating a configured constraint does not reach the document')
    change(view.control('title'), 'Uppercase')
    assert.match(view.carve(), /^title: Uppercase$/m)
})

check(() => {
    const view = mount({ fields: [{ key: 'title', inputAttributes: { required: false } }] })
    assert.equal(view.control('title').hasAttribute('required'), false)
})

for (const [fields, message] of [
    [[{ key: 'title', inputAttributes: { onclick: 'steal()' } }], /may not set the "onclick" attribute/],
    [[{ key: 'title', inputAttributes: { disabled: true } }], /may not set the "disabled" attribute/],
    [[{ key: 'title' }, { key: 'title', label: 'Again' }], /title is configured twice/],
    [[{ label: 'No key' }], /needs a non-empty string key/],
    ['title', /must be an array of field descriptors/],
]) {
    check(() => assert.throws(() => mount({ fields }), message))
}

check(() => {
    const view = mount({ fields: [] })
    assert.equal(view.element.querySelector('.carve-frontmatter-fields'), null)
    assert.match(view.toggle().textContent, /Original.*en/)
    assert.equal(view.element.querySelector('.carve-frontmatter-card pre textarea').value, 'title: Original\nlang: en\nunknown: kept\n')
    view.toggle().click()
    assert.equal(document.activeElement, view.element.querySelector('.carve-frontmatter-card pre textarea'))
})

check(() => {
    const view = mount({ fields: [{ key: 'summary' }, { key: 'title' }] })
    view.toggle().click()
    assert.equal(document.activeElement, view.control('summary'), 'expanding focuses the first configured field')
})

// A list below its key without an indent, and comments between its items, belong to the value.
for (const [value, rest, shown] of [
    ['\n- A\n- B', '', '- A - B'],
    [' # who\n- A\n# and\n- B', '\n# next', '- A - B'],
    [' &x\n- A', '', '&x - A'],
    ['\n  - A\n  # and\n  - B', '', '- A - B'],
    // A flow collection or quoted text ends at its close, however its lines are indented.
    [' [A,\nB]', '', '[A, B]'],
    [' [\n  A,\n  B\n]', '\n# next', '[ A, B ]'],
    [' &x [it\'s, "]",\n# ]\nB] # who', '', '&x [it\'s, "]", # ] B] # who'],
    [' {a: "x\\"",\nb: \'}\'}', '', '{a: "x\\"", b: \'}\'}'],
    [' "A\n# B"', '', '"A # B"'],
    [' [A,  \nB]', '', '[A, B]'],
    [' [Jan  \n  \'t Hooft]', '\ntags: [\'math\']', '[Jan \'t Hooft]'],
    [' {? "a{b": Eve}', '\ntitle: use }', '{? "a{b": Eve}'],
    // One that is never closed takes no other line with it.
    [' [A,', '', '[A,'],
    [' "A', '\nx: "y"', '"A'],
    [' "A"  ', '\ntitle: 42"', 'A'],
    [' \'A', '', "'A"],
    [' # none', ' # none', ''],
    ['\n# none', '\n# none', ''],
    [' |', ' # keep', '|'],
    [' "First\n  #1 pick\n  last"', '', '"First #1 pick last"'],
    [' ["A #1",\n  "B"]', '', '["A #1", "B"]'],
]) {
    check(() => {
        const view = mount(undefined, `---\nauthor:${value}${value === rest ? '' : rest}\nlang: en\n---\n`)
        assert.equal(view.control('author').value, shown)
        change(view.control('author'), 'Eve')
        assert.equal(view.carve(), `---\nauthor: Eve${rest}\nlang: en\n---\n`)
        assert.equal(view.control('lang').value, 'en')
    })
}

// The single extensions follow a switch too.
{
    const { CarveFrontmatter } = await import('@markup-carve/carve-grammars/tiptap')
    const { default: StarterKit } = await import('@tiptap/starter-kit')
    const element = document.createElement('div')
    const editor = new Editor({ element, extensions: [StarterKit, CarveFrontmatter], content: { type: 'doc', content: [{ type: 'carveFrontmatter', attrs: { value: 'title: T\n' } }, { type: 'paragraph' }] } })
    const title = element.querySelector('[name="title"]')
    for (const editable of [false, true]) {
        editor.setEditable(editable)
        assert.equal(title.disabled, !editable)
    }
    editor.destroy()
}

// No line can be added to a flow mapping, an indented mapping or a list, so the fields are off.
for (const source of ['{author: Alice, lang: en}', '# c\n\n{author: Alice}', '  author: Alice', '- author: Alice']) {
    check(() => {
        const view = mount(undefined, `---\n${source}\n---\n`)
        assert.equal(view.control('author').disabled, true, source)
        change(view.control('author'), 'Eve')
        assert.equal(view.carve(), `---\n${source}\n---\n`)
    })
}

check(() => {
    const view = mount()
    view.editor.setEditable(false)
    assert.equal(view.control('title').disabled, true)
    view.editor.setEditable(true, false)
    assert.equal(view.control('title').disabled, false)
})

console.log('✓ Frontmatter quick fields read and write the frontmatter source')
