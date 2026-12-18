import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as carve from '@markup-carve/carve'
const win = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'MouseEvent', 'KeyboardEvent', 'Event', 'FocusEvent']) {
    if (globalThis[name] === undefined) {
        Object.defineProperty(globalThis, name, { value: name === 'window' ? win : win[name], configurable: true, writable: true })
    }
}
const { Editor } = await import('@tiptap/core')
const { CarveKit, DEFAULT_CARVE_LABELS, carveToProseMirror } = await import('@markup-carve/carve-grammars/tiptap')

const source = '---\nlang: de\n---\n\n::: tabs\n:::: tab "A"\nText\n::::\n:::\n\n::: code-group\n```js [a.js]\na\n```\n:::\n'
const english = {
    frontmatter: 'Document metadata',
    untitled: 'Untitled',
    comment: 'Comment',
    rawBlock: 'Raw output',
    tabs: {
        rename: 'Rename tab', renameHint: 'Double-click to rename this tab',
        moveLeft: 'Move this tab left', moveRight: 'Move this tab right',
        add: 'Add a tab', remove: 'Remove this tab',
    },
    codeBlocks: {
        rename: 'Rename code block', renameHint: 'Double-click to rename this code block',
        moveLeft: 'Move this code block left', moveRight: 'Move this code block right',
        add: 'Add a code block', remove: 'Remove this code block',
    },
}
const german = {
    frontmatter: 'Dokument-Metadaten',
    untitled: 'Ohne Titel',
    comment: 'Kommentar',
    rawBlock: 'Rohausgabe',
    tabs: {
        rename: 'Reiter umbenennen', renameHint: 'Diesen Reiter per Doppelklick umbenennen',
        moveLeft: 'Reiter nach links verschieben', moveRight: 'Reiter nach rechts verschieben',
        add: 'Reiter hinzufügen', remove: 'Diesen Reiter entfernen',
    },
    codeBlocks: {
        rename: 'Codeblock umbenennen', renameHint: 'Diesen Codeblock per Doppelklick umbenennen',
        moveLeft: 'Codeblock nach links verschieben', moveRight: 'Codeblock nach rechts verschieben',
        add: 'Codeblock hinzufügen', remove: 'Diesen Codeblock entfernen',
    },
}

function check(kit, expected) {
    const element = document.createElement('div')
    document.body.appendChild(element)
    const editor = new Editor({ element, extensions: [kit], content: carveToProseMirror(source, { engine: carve }) })
    try {
        const one = (selector) => element.querySelector(selector)
        assert.equal(one('.carve-frontmatter-card').getAttribute('aria-label'), expected.frontmatter)
        assert.equal(one('.carve-frontmatter-summary').textContent, `${expected.frontmatter} · ${expected.untitled} · de`)
        for (const [prefix, labels] of [['.carve-tabset', expected.tabs], ['.carve-codegroup', expected.codeBlocks]]) {
            const tab = one(`${prefix}-tab`)
            assert.equal(tab.title, labels.renameHint)
            for (const [action, key] of Object.entries({ left: 'moveLeft', right: 'moveRight', add: 'add', remove: 'remove' })) {
                assert.equal(one(`${prefix}-bar [data-action="${action}"]`).getAttribute('aria-label'), labels[key])
            }
            tab.dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true }))
            assert.equal(one(`${prefix}-rename`).getAttribute('aria-label'), labels.rename)
        }
    } finally {
        editor.destroy()
        element.remove()
    }
}

check(CarveKit.configure({ labels: german }), german)
check(CarveKit.configure({ labels: { tabs: { add: german.tabs.add } } }), {
    ...english, tabs: { ...english.tabs, add: german.tabs.add },
})
check(CarveKit, english)
assert.deepEqual(DEFAULT_CARVE_LABELS, english)
check(CarveKit.configure({ labels: {
    frontmatter: undefined, untitled: undefined, tabs: undefined, codeBlocks: { moveLeft: undefined },
} }), english)
