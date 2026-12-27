import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as carve from '@markup-carve/carve'

// Port of carve-grammars v0.1.24 tests/panel-bar-test.js: every control is driven through the DOM the
// NodeView built, and the result is read back through the serializer.
const win = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'MouseEvent', 'KeyboardEvent', 'Event', 'FocusEvent']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? win : win[name], configurable: true, writable: true })
    }
}
const { Editor } = await import('@tiptap/core')
const { CarveKit, carveToProseMirror, serializeToCarve } = await import('@markup-carve/carve-grammars/tiptap')

const engine = carve
const TABS = '::: tabs\n:::: tab "First"\nAlpha\n::::\n\n:::: tab "Second"\nBeta\n::::\n:::\n'
const GROUP = '::: code-group\n```js [one.js]\na\n```\n\n```php [two.php]\nb\n```\n:::\n'

function mount(source) {
    const element = document.createElement('div')
    document.body.appendChild(element)
    const editor = new Editor({ element, extensions: [CarveKit], content: carveToProseMirror(source, { engine }) })
    return {
        editor,
        element,
        all: (selector) => [...element.querySelectorAll(selector)],
        one: (selector) => element.querySelector(selector),
        carve: () => serializeToCarve(editor.getJSON(), { engine, source }),
        destroy: () => {
            editor.destroy()
            element.remove()
        },
    }
}
const press = (node) => {
    assert.ok(node, 'expected the control to exist')
    node.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    node.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }))
}
const rename = (doc, prefix, index, value, key = 'Enter') => {
    doc.all(`.${prefix}-tab`)[index].dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    const input = doc.one(`.${prefix}-rename`)
    assert.ok(input, 'double-click did not open a rename input')
    input.value = value
    input.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
}
const tabTitles = (source) => carve.parse(source).children[0].children.map((tab) => tab.title?.map((inline) => inline.value).join('') ?? null)
const labels = (source) => carve.parse(source).children[0].children.map((block) => block.groupLabel ?? null)

let doc = mount(TABS)
assert.deepEqual(doc.all('.carve-tabset-bar .carve-tabset-tab').map((tab) => tab.textContent), ['First', 'Second'])
doc.destroy()

doc = mount(GROUP)
assert.deepEqual(doc.all('.carve-codegroup-bar .carve-codegroup-tab').map((tab) => tab.textContent), ['one.js', 'two.php'])
doc.destroy()

doc = mount('::: note "Title"\nBody.\n:::\n')
assert.equal(doc.one('.carve-codegroup-bar'), null)
assert.equal(doc.one('.carve-tabset-bar'), null)
assert.ok(doc.one('[data-carve-type="admonition"]'))
assert.equal(doc.carve(), '::: note "Title"\nBody.\n:::\n')
doc.destroy()

// Switching is view-local: it changes `data-active` and never the document.
doc = mount(TABS)
const wrapper = doc.one('.carve-tabset')
assert.equal(wrapper.getAttribute('data-active'), '0')
press(doc.all('.carve-tabset-tab')[1])
assert.equal(wrapper.getAttribute('data-active'), '1')
assert.equal(doc.all('.carve-tabset-tab')[1].getAttribute('aria-selected'), 'true')
doc.all('.carve-tabset-tab')[1].dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }))
assert.equal(wrapper.getAttribute('data-active'), '0', 'Home activates the first tab')
assert.equal(doc.all('.carve-tabset-tab')[0].tabIndex, 0, 'the active tab is the single tab stop')
assert.equal(doc.carve(), TABS, 'switching a tab edited the document')
doc.destroy()

doc = mount(TABS)
rename(doc, 'carve-tabset', 0, 'Renamed')
assert.deepEqual(tabTitles(doc.carve()), ['Renamed', 'Second'])
doc.destroy()

doc = mount(TABS)
rename(doc, 'carve-tabset', 0, 'Discarded', 'Escape')
assert.equal(doc.carve(), TABS, 'escape abandons a rename')
doc.destroy()

const LINKED = TABS.replace('"First"', '"[First](u) *b*"')
assert.notEqual(LINKED, TABS)
doc = mount(LINKED)
rename(doc, 'carve-tabset', 0, 'First b')
assert.equal(doc.carve(), LINKED, 'the same name keeps the link and the bold in it')
doc.destroy()

doc = mount(TABS)
press(doc.one('.carve-tabset-add'))
assert.deepEqual(tabTitles(doc.carve()), ['First', 'Second', 'Tab 3'])
doc.destroy()

doc = mount(TABS)
press(doc.all('.carve-tabset-tab')[1])
press(doc.one('.carve-tabset-remove'))
assert.deepEqual(tabTitles(doc.carve()), ['First'])
doc.destroy()

doc = mount('::: tabs\n:::: tab "Only"\nA\n::::\n:::\n')
press(doc.one('.carve-tabset-remove'))
assert.deepEqual(tabTitles(doc.carve()), ['Only'], 'the last tab cannot be removed')
doc.destroy()

for (const [select, button] of [[0, 1], [1, 0]]) {
    doc = mount(TABS)
    press(doc.all('.carve-tabset-tab')[select])
    press(doc.all('.carve-tabset-move')[button])
    assert.deepEqual(tabTitles(doc.carve()), ['Second', 'First'], `moving tab ${select} ${button === 1 ? 'right' : 'left'}`)
    doc.destroy()
}

doc = mount(TABS)
press(doc.all('.carve-tabset-tab')[0])
press(doc.all('.carve-tabset-move')[0])
press(doc.all('.carve-tabset-tab')[1])
press(doc.all('.carve-tabset-move')[1])
assert.equal(doc.carve(), TABS, 'moving past either end does nothing')
doc.destroy()

// A tab set with a title of its own: the title is no panel.
doc = mount('::: tabs "Set"\n:::: tab "A"\nx\n::::\n:::\n')
assert.deepEqual(doc.all('.carve-tabset-tab').map((tab) => tab.textContent), ['A'])
press(doc.one('.carve-tabset-add'))
assert.deepEqual(tabTitles(doc.carve()), ['A', 'Tab 2'])
assert.equal(carve.parse(doc.carve()).children[0].title[0].value, 'Set')
doc.destroy()

// Code groups: the label is the block's `[label]`, never its language.
doc = mount(GROUP)
rename(doc, 'carve-codegroup', 0, 'renamed.js')
assert.deepEqual(labels(doc.carve()), ['renamed.js', 'two.php'])
assert.equal(carve.parse(doc.carve()).children[0].children[0].syntax, 'js')
doc.destroy()

doc = mount(GROUP)
press(doc.all('.carve-codegroup-tab')[0])
press(doc.all('.carve-codegroup-move')[1])
assert.deepEqual(labels(doc.carve()), ['two.php', 'one.js'])
doc.destroy()

doc = mount(GROUP)
press(doc.one('.carve-codegroup-add'))
assert.deepEqual(labels(doc.carve()), ['one.js', 'two.php', 'Block 3'])
doc.destroy()

doc = mount(TABS)
press(doc.one('.carve-tabset-add'))
press(doc.all('.carve-tabset-tab')[0])
press(doc.all('.carve-tabset-move')[1])
press(doc.one('.carve-tabset-remove'))
const edited = doc.carve()
assert.deepEqual(carve.parseWithDiagnostics(edited).diagnostics.filter((item) => item.severity === 'error'), [], edited)
doc.destroy()

// Enter or Space on a control fires `click` without `mousedown`.
doc = mount(TABS)
doc.one('.carve-tabset-add').dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }))
assert.deepEqual(tabTitles(doc.carve()), ['First', 'Second', 'Tab 3'])
doc.destroy()

// The injected rules show a panel past any fixed count.
const many = `::: tabs\n${Array.from({ length: 40 }, (_, index) => `:::: tab "T${index}"\nx\n::::\n`).join('\n')}:::\n`
doc = mount(many)
const last = doc.all('.carve-tabset-tab')[39]
press(last)
assert.equal(doc.one('.carve-tabset').getAttribute('data-active-child'), '39')
assert.match(document.querySelector('style[data-tiptap-style-carve-panels]').textContent, /\[data-active-child="39"\] > \.carve-tabset-panels > :nth-child\(40\)/)
doc.destroy()

// A selection in a panel that a switch hides moves to the shown panel, so the next edit changes text the user sees.
const cursorIn = (doc, text) => {
    let at = null
    doc.editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text === text) at = pos + 1
    })
    doc.editor.commands.setTextSelection(at)
    return at
}
const parentText = (doc) => doc.editor.state.selection.$from.parent.textContent

doc = mount(TABS)
cursorIn(doc, 'Alpha')
press(doc.all('.carve-tabset-tab')[1])
assert.equal(parentText(doc), 'Beta', 'the cursor starts at the body, not at the title')
doc.editor.commands.toggleHeading({ level: 1 })
assert.equal(doc.carve(), ':::: tabs\n::: tab "First"\nAlpha\n:::\n\n::: tab "Second"\n= Beta\n:::\n::::\n')
doc.editor.commands.undo()
assert.equal(doc.carve(), TABS)
doc.all('.carve-tabset-tab')[1].dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }))
assert.equal(parentText(doc), 'Alpha', 'the arrow keys switch the same way')
doc.destroy()

doc = mount(GROUP)
cursorIn(doc, 'a')
press(doc.all('.carve-codegroup-tab')[1])
doc.editor.commands.insertContent('x')
assert.match(doc.carve(), /```js \[one\.js\]\na\n[^]*\[two\.php\]\nxb\n/)
doc.destroy()

// A selection outside the set, or already in the shown panel, stays.
doc = mount(`Before\n\n${TABS}`)
let kept = cursorIn(doc, 'Before')
press(doc.all('.carve-tabset-tab')[1])
assert.equal(doc.editor.state.selection.from, kept)
kept = cursorIn(doc, 'Beta')
press(doc.all('.carve-tabset-tab')[1])
assert.equal(doc.editor.state.selection.from, kept)
doc.destroy()

// The bar's buttons change the shown panel too.
doc = mount(TABS)
cursorIn(doc, 'Alpha')
press(doc.one('.carve-tabset-add'))
doc.editor.commands.insertContent('new')
assert.match(doc.carve(), /tab "Tab 3"\nnew\n/)
doc.destroy()

doc = mount(TABS)
cursorIn(doc, 'Alpha')
press(doc.all('.carve-tabset-move')[1])
assert.equal(parentText(doc), 'Alpha', 'the cursor goes with the moved panel')
press(doc.one('.carve-tabset-remove'))
assert.equal(parentText(doc), 'Beta')
doc.destroy()

// A panel with only a title takes the cursor in the title, never in the next panel.
doc = mount('::: tabs\n:::: tab "First"\nAlpha\n::::\n\n:::: tab "Empty"\n::::\n\n:::: tab "Third"\nGamma\n::::\n:::\n')
cursorIn(doc, 'Alpha')
press(doc.all('.carve-tabset-tab')[1])
assert.notEqual(parentText(doc), 'Alpha')
assert.notEqual(parentText(doc), 'Gamma')
doc.destroy()

// Inside the shown panel the cursor goes to text that a nested set shows, too.
const NESTED = `::::: tabs\n:::: tab "One"\n${GROUP}::::\n\n:::: tab "Two"\nBeta\n::::\n:::::\n`
doc = mount(NESTED)
press(doc.all('.carve-codegroup-tab')[1])
cursorIn(doc, 'b')
press(doc.all('.carve-tabset-tab')[1])
assert.equal(parentText(doc), 'Beta')
press(doc.all('.carve-tabset-tab')[0])
assert.equal(parentText(doc), 'b', 'the nested group shows its second block')
doc.destroy()

// A switch leaves the document alone, the trailing paragraph included.
// The first transaction is the switch itself: any earlier one would add the paragraph.
doc = mount(TABS)
const loaded = doc.editor.state.doc
let updates = 0
doc.editor.on('update', () => { updates++ })
press(doc.all('.carve-tabset-tab')[1])
assert.equal(parentText(doc), 'Beta')
assert.ok(doc.editor.state.doc.eq(loaded) && updates === 0, 'switching a tab changed the document')
doc.destroy()

// The set's own title stays visible, so a cursor in it stays.
doc = mount(TABS.replace('::: tabs', '::: tabs "Set"'))
kept = cursorIn(doc, 'Set')
press(doc.all('.carve-tabset-tab')[1])
assert.equal(doc.editor.state.selection.from, kept)
doc.destroy()

// The visible title of a nested set comes before a block without text.
doc = mount(':::::: tabs\n::::: tab "One"\nAlpha\n:::::\n\n::::: tab\n:::: tabs "Inner"\n::: tab\n***\n:::\n::::\n:::::\n::::::\n')
cursorIn(doc, 'Alpha')
press(doc.all('.carve-tabset-tab')[1])
assert.equal(parentText(doc), 'Inner')
doc.destroy()

// Text comes before a block without text, which the next insertion would replace.
doc = mount(TABS.replace('Beta', '***\n\nBeta'))
cursorIn(doc, 'Alpha')
press(doc.all('.carve-tabset-tab')[1])
assert.equal(parentText(doc), 'Beta')
doc.destroy()

// A panel that opens with a bibliography or a list in a list: the cursor goes to the body text, not into a key or the empty line before the inner list.
for (const [body, expected] of [
    ['::: references\n:: doe\n: Doe, 2020.\n:::\n\nBeta', 'Beta'],
    ['- - Beta', 'Beta'],
    [':: term\n: Beta', 'Beta'],
    ['::: references\n:: doe\n: Doe, 2020.\n:::', 'doe'],
]) {
    doc = mount(`::::: tabs\n:::: tab "First"\nAlpha\n::::\n\n:::: tab "Second"\n${body}\n::::\n:::::\n`)
    cursorIn(doc, 'Alpha')
    press(doc.all('.carve-tabset-tab')[1])
    assert.equal(parentText(doc), expected, body)
    doc.destroy()
}

// A panel that is an empty paragraph right in the set.
doc = mount('::: tabs\nOne\n\nTwo\n:::\n')
{
    const at = cursorIn(doc, 'Two')
    doc.editor.view.dispatch(doc.editor.state.tr.delete(at - 1, at + 2))
    press(doc.all('.carve-tabset-tab')[0])
    assert.equal(parentText(doc), 'One')
    press(doc.all('.carve-tabset-tab')[1])
    assert.equal(parentText(doc), '')
}
doc.destroy()

// The bar follows a switch between read-only and editable, and keeps the shown panel.
doc = mount(TABS)
press(doc.all('.carve-tabset-tab')[1])
for (const [editable, update] of [[false, true], [true, false], [false, false], [true, true]]) {
    doc.editor.setEditable(editable, update)
    assert.equal(doc.all('.carve-tabset-controls').length, editable ? 1 : 0)
    assert.equal(doc.all('.carve-tabset-tab')[1].getAttribute('aria-selected'), 'true')
}
doc.destroy()

// The injected style goes with the last editor that needs it: a later one can have `injectCSS: false`.
{
    const styled = () => document.querySelector('style[data-tiptap-style-carve-panels]') !== null
    const open = (injectCSS) => new Editor({ element: document.createElement('div'), injectCSS, extensions: [CarveKit], content: carveToProseMirror(TABS, { engine }) })
    assert.equal(styled(), false)
    const plain = open(false)
    assert.equal(styled(), false)
    const [first, second] = [open(true), open(true)]
    first.destroy()
    assert.equal(styled(), true)
    second.destroy()
    assert.equal(styled(), false)
    plain.destroy()
    const again = open(true)
    assert.equal(styled(), true)
    // Another copy of the kit in the page uses the same tag.
    const other = {}
    document.querySelector('style[data-tiptap-style-carve-panels]').carveEditors.add(other)
    again.destroy()
    assert.equal(styled(), true)
    document.querySelector('style[data-tiptap-style-carve-panels]').remove()
    const last = open(true)
    assert.equal(styled(), true)
    last.destroy()
    assert.equal(styled(), false)
}

console.log('✓ Tab sets and code groups have an editing bar')
