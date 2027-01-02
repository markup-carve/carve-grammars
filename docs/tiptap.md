# Tiptap kit

`@markup-carve/carve-grammars/tiptap` edits Carve 0.2 in Tiptap 2 or 3. It has three parts:

- `CarveKit`: the Tiptap extensions for the 0.2 tree.
- `treeToProseMirror(tree)` and `carveToProseMirror(source, { engine })`: the loader from the carve-js tree to ProseMirror JSON.
- `proseMirrorToTree(json)` and `serializeToCarve(json, { engine, source })`: the way back to the tree, written to source by the carve-js writer.

The kit does not import carve-js. You pass it the engine you already bundle (`import * as carve from '@markup-carve/carve'`). Use carve-js 0.2.1 or later, whose writer reads the AST 3.0 trees the kit saves. The kit needs `parse` and `write`, and uses `treesEqual` and `parseWithLayout` when the engine has them. Migrate stored AST 2.0 trees with the engine's `migrateTree` before loading them into the editor.

## Loading and saving

```js
import { Editor } from '@tiptap/core'
import * as carve from '@markup-carve/carve'
import { CarveKit, carveToProseMirror, serializeToCarve } from '@markup-carve/carve-grammars/tiptap'

const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine: carve }) })

// Later, or in onUpdate:
const next = serializeToCarve(editor.getJSON(), { engine: carve, source })
```

To replace the content of a running editor, use `editor.commands.setCarveContent(json)`. Tiptap's `setContent` keeps the old doc node's attributes, and those hold the document's own fields, such as extension declarations.

With `source`:

- An unedited document returns `source` byte for byte.
- After an edit, the top-level blocks the edit did not touch keep their original text. The carve-js writer writes the changed blocks. A top-level code block or div keeps the length of its opening fence. A fenced quote stays fenced, and a CSV or TSV table keeps its format unless an edit put something in it that only a pipe table can hold. Both need a document loaded with `carveToProseMirror`: a parsed tree given to `treeToProseMirror` does not say how a block was written. If the spliced result does not read back as the writer's own output, the kit returns the writer's output for the whole tree instead.

Without `source`, `serializeToCarve` returns the writer's output. When the writer cannot spell an edited tree, the engine's `CarveWriteError` is thrown, for example for JSON with a line break inside bold text in a table cell.

## Host supplied node identities

AST 3.0 has a core `id` field on a node. It is separate from an authored `attrs.id` or a heading's `generatedId`. Each id must be nonempty and unique in the tree; the engine's `validateTree` checks supplied trees.

```js
import { treeToProseMirror, proseMirrorToTree } from '@markup-carve/carve-grammars/tiptap'

const parsed = carve.parse('First.\n\nSecond.\n')
const tree = {
  ...parsed,
  children: parsed.children.map((node, index) => ({
    ...node,
    id: `paragraph-${index + 1}`,
  })),
}
carve.validateTree(tree)
editor.commands.setCarveContent(treeToProseMirror(tree))

// After an edit, read the current tree rather than keeping an old JSON path.
const current = proseMirrorToTree(editor.getJSON())
const second = current.children.find((node) => node.id === 'paragraph-2')
```

The kit keeps opaque `data` and core ids in its `carve` attribute on nodes and marks. ProseMirror text nodes have no attributes, so the kit uses an internal `carveTextData` mark to keep their metadata through an editor round trip. Clearing formatting keeps that mark. If an edit splits a node, its id stays on the first fragment; the host supplies fresh ids for the others. Turning text into a code node changes its type and does not carry the old text id. A newly inserted node has no id until the host supplies one. A custom `mapping` callback handles its own nodes and must copy their `id` if it wants to keep those ids.

Carve source has no identity spelling. `serializeToCarve` writes the source without ids, and a plain parse of that source has none. Keep the editor tree as the identity-bearing state, or pass its prior tree to an engine editing session when reparsing source. `carveToProseMirror(source, { engine })` starts from a plain parse and therefore does not mint ids. When an older tree is loaded, the Tiptap projection moves its `carve.identity` ids to AST 3.0 core ids and removes the old namespace on save.

## Denied destinations

A link `href` or image `src` that the HTML renderer's URL policy denies (`javascript:`, `data:` and the rest of the engine's `DEFAULT_DENIED_SCHEMES`) is `null` in the editor attribute, so the editor never renders it. The value stays in the node's `carve` attribute, and the way back restores it, so the tree and the source are unchanged. Pass `urlPolicy` (`{ deny }` or `{ allow }`, as for carve-js `render`) to `treeToProseMirror(tree, { urlPolicy })` or `carveToProseMirror(source, { engine, urlPolicy })` to change the policy.

## What the editor shows

| Carve 0.2 node | ProseMirror |
|---|---|
| `paragraph`, `heading`, `block_quote`, `code_block`, `thematic_break` | `paragraph`, `heading`, `blockquote`, `codeBlock` (`language` is the fence info), `horizontalRule` |
| `list`, `list_item` | `bulletList`, `orderedList`, `listItem`; `taskList`, `taskItem` when every item has a task |
| `table` and its rows and cells | `table`, `tableRow`, `tableHeader`, `tableCell` |
| `div`, `admonition` (`kind`), `directive` | `carveDiv`, `carveAdmonition`, `carveDirective`, with the title as a leading `carveTitle` |
| a node with a `caption` | `carveCaptioned`: the node, then its `carveCaption`. An image or display formula stands there in a `carveMedia` instead of a paragraph |
| `figure_group`, `section`, `footnote`, `block_extension` | `carveFigureGroup`, `carveSection`, `carveFootnote`, `carveBlockExtension` |
| `definition_list` | `carveDefinitionList` with `carveDefinitionTerm` and `carveDefinitionDescription` |
| `line_block`, `line` | `carveLineBlock`, `carveLine` |
| `comment`, `raw_block`, `frontmatter` | `carveComment`, `carveRawBlock`, `carveFrontmatter`: atoms with the text in `value` |
| `math`, `footnote_ref`, `image`, `hard_break`, `soft_break` | `carveMath` (`value`, `display`), `carveFootnoteRef` (`key`, shown as a superscript label), `image`, `hardBreak`, `carveSoftBreak` |
| `strong`, `emphasis`, `underline`, `strike`, `highlight`, `superscript`, `subscript`, `code`, `link` | the marks `bold`, `italic`, `underline`, `strike`, `highlight`, `superscript`, `subscript`, `code`, `link` |
| `insert`, `delete`, `small_caps`, `span`, `inline_footnote`, `inline_extension` | the marks `carveInsert`, `carveDelete`, `carveSmallCaps`, `carveSpan`, `carveInlineFootnote`, `carveInlineExtension` |
| any other node | `carveBlock` or `carveInline`, an atom that keeps the whole node |

A `soft_break`, the line end inside a wrapped paragraph, is the inline leaf `carveSoftBreak`. It renders as `<span data-carve-soft-break> </span>`, so the editor shows a space where HTML shows one, and the cursor passes it as one character. `getText()` and the plain-text clipboard give a space. The plain-text clipboard leaves out comments, raw blocks and frontmatter, unless nothing else was copied. The HTML clipboard keeps them as data that other programs do not show, and a paste into the editor restores them. This also covers a `clipboardSerializer` from a plugin of the host, as long as its output keeps the `pre` and `span` elements with their `data-carve-type` and `data-carve` attributes. One passed in `editorProps` replaces the kit's, and so does one from a plugin that comes before the kit's plugins. What a later plugin adds in `transformCopied` is not looked at: next to it, a comment copied on its own still shows in the HTML. Copy and paste inside the editor goes through that span and keeps the break. Plain text pasted from outside has no break to keep: its spaces and line ends are text, so the pasted paragraph saves as one line.

Every node and mark has a `carve` attribute. It holds the tree fields the editor does not edit: attributes, list markers, task marks (`data-task-state` in the HTML), keys, captions' short forms. A task item keeps its mark (`[?]`, `[-]`) until its checkbox is toggled, which writes `[x]` or `[ ]`. A numbered list without a Carve marker, such as a pasted `<ol type="a">`, is saved with the letters or roman numerals of its `type`; a loaded list keeps its marker. Splitting a node does not copy `carve`, so a new paragraph does not inherit an id. A list item or caption the editor leaves empty (what Enter or a list toggle leaves behind) is not written, unless the loaded document had it empty. The same goes for a heading, a footnote, a definition term and a definition description, since Carve has no spelling for an empty one.

A heading, paragraph, code block or list command over several blocks passes over frontmatter, comments and raw blocks. The blocks it converts keep their ids and attributes.

Frontmatter, footnotes and link, abbreviation and citation definitions stand only in the document. When an edit puts a quote or a list around one, the save writes frontmatter at the start of the document and the other definitions right behind the block. A link whose definition was deleted is written with its destination, an abbreviation as plain text. A reference link to a heading that was renamed or deleted is written with the address it had, so `[Head][]` becomes `[Head](#Head)`. `serializeToCarve` does this when the engine has `parse`; a tree from `proseMirrorToTree` still holds the reference. A new `href` on a reference link makes it an inline link; an empty one does not, since Tiptap empties an address whose scheme it does not allow. In the same way, a new `src` or `title` on a reference image makes it an inline image. An image whose reference has no definition has no address to write, so a new `title` on it is reported in `ignored`.

## Editing

Typing and pasting use the Carve 0.2 spellings. `*x*` makes bold text and `/x/` italic text when the delimiters can open and close as Carve reads them, so `a/b/c`, `**x**` and a delimiter inside a code span stay text. Every other mark is typed braced: `{_x_}`, `{~x~}`, `{=x=}`, `{^x^}`, `{,x,}`, `{+x+}`, `{-x-}`. The stock Markdown rules (`**x**`, `_x_`, `~~x~~`, `==x==`) are off. A typed span converts when its closer is typed, so a word character typed right after it does not undo the conversion, although Carve would read `*a*b` as text.

`toggleBulletList`, `toggleOrderedList` and `toggleTaskList` keep the document's structure. Over a selection that mixes lists with other blocks, each list converts in place with its nested lists, each paragraph becomes an item, and headings, code blocks and quotes stay where they are and split the list. When every list in the selection already has the target type, the toggle unwraps them one level. Inside a list of another type, the toggle converts that list instead of nesting a new one.

`setLink` without a selection inserts the destination as linked text. `alignColumn('left' | 'center' | 'right')` aligns the table column at the cursor, and new rows and columns keep the alignment. A CSV or TSV table gets `aligns` and stays one.

A comment, a raw block and frontmatter show their text in a field of its own (`textarea.carve-source`), so no edit of the text around one can reach into it. Enter on the selected block goes into the field, Escape selects the block again, and the arrow keys leave the field at its ends. Undo and redo in the field are the editor's. Backspace or Delete beside such a block selects it first, and a second press deletes it. What you type, paste or insert with a command while one is selected goes behind it. The text is the node's `value`:

```js
editor.commands.insertContent({ type: 'carveComment', attrs: { value: 'Check this date' } })
editor.commands.updateAttributes('carveRawBlock', { value: '<hr>' })
```

The line of a figure that holds its image or display formula takes no text and no marks. Typing beside the image starts a paragraph before or behind the figure.

The kit refuses edits that Carve cannot hold, such as a new line break in a caption, a block title or a definition term, or a letter typed directly before a symbol, a mention, a tag or an inline extension, which would turn it into text. Shift+Enter in a table cell adds a line break, which a save writes as a continuation row (`| a\ |` and `+ b |` below it); Enter still goes to the cell below. A mark such as bold closes before the break and opens again behind it, and a break inside a footnote, an inline extension or a span with an id in a cell is refused. A CSV or TSV table that gets a line break this way is saved as a pipe table, where a line feed in a cell becomes such a break (a space inside a footnote, an inline extension or a mark with an id, or where the row would need more than 10,000 empty cells). A pasted `<br>` stays a line break in a cell, or becomes a space inside a footnote, an inline extension or a span with an id, and where the row would need more than 10,000 empty cells. Pasted paragraphs become one line. Another edit that leaves a row above that number, such as a new column, turns its line breaks into spaces, first those of the cells it brought; Shift+Enter in a full row is refused. The kit keeps attributes, ids and task states when lists and quotes are lifted, joined or split. `CarveKit.configure({ editingRules: false })` turns these rules off, along with `alignColumn` and the live labels; the host then has to keep the document writable itself. Backspace and Delete at the edge of a tab panel or a footnote do not join it with the next one.

A command over several blocks skips what it cannot change. Bold over a whole document leaves a figure's image or display formula plain, and a heading command leaves captions and table cells alone. An image pasted over a figure's selected image replaces only that image.

A tab set (`::: tabs`) and a code group (`::: code-group`) show a bar of their panels. A tab's label is its title, and a code block's label is its `[label]`, or its language when it has none. Clicking a label shows that panel, and the arrow keys, Home and End move between labels; switching changes only the view (`data-active` on the `.carve-tabset` or `.carve-codegroup` wrapper), never the document. A selection in a panel that gets hidden moves to the start of the shown one, so the next edit changes text the user sees. Double-clicking a label renames the panel, and the bar's buttons move the shown panel left or right, add a panel and remove the shown one. The last panel cannot be removed. The kit adds a style tag (`data-tiptap-style-carve-panels`) that hides the other panels, and removes it with the last editor that needs it; with Tiptap's `injectCSS: false` the host styles `.carve-tabset-panels > *` and `.carve-codegroup-panels > *` itself.

Frontmatter shows a card above its text with a summary line (title and language) and, behind it, quick fields: by default `title`, `lang`, `author` and `description`. A field reads its key from the frontmatter and writes it back on change, quoting a YAML value only when it needs it. Other lines stay as they were written. The fields are disabled in a read-only editor, and for JSON that does not parse or YAML that is a flow mapping, a list or indented, where no such line fits. The frontmatter text stays editable below the card.

```js
CarveKit.configure({
  carveFrontmatter: {
    fields: [
      { key: 'title', label: 'Note title', inputAttributes: { required: true, maxlength: 120 } },
      { key: 'summary', multiline: true, placeholder: 'One sentence' },
    ],
  },
})
```

A field descriptor has `key` and optional `label`, `placeholder`, `multiline` and `inputAttributes`. `inputAttributes` accepts only `required`, `autocomplete`, `inputmode`, `minlength`, `maxlength`, `pattern` and `aria-describedby`; any other name, a key configured twice, a descriptor without a key or a `fields` value that is not an array throws when the editor is created. A value that fails its field's constraints is not written. `fields: []` shows no quick fields.

`CarveKit.configure({ starterKit: { code: false } })` leaves the `code` mark out of the schema; such an editor cannot load a document with a code span. An object instead configures the kit's code mark, for example `{ code: { HTMLAttributes: { class: 'c' } } }`.

The HTML the editor writes (`getHTML()`) reads back through `setContent()` as the same nodes: a raw block, a comment and frontmatter stay themselves, and a link or image without a destination (an unresolved reference, a denied URL) keeps its mark or node. Text keeps its runs of spaces, in code spans, line block lines and plain text alike, and a code span keeps its line ends. HTML from elsewhere, such as a pasted web page, still collapses its source indentation as a browser shows it. A lone carriage return in text is the one exception: HTML reads it as a line feed, so after the cycle it saves as the HTML importer reads it, a soft break in a paragraph, a new line in a line block, and a space in a title or a cell that no data table can spell.

Pasted plain text is read for Carve's inline marks (`*bold*`). Content pasted with formatting is not: a `*` in it stays a character. Source copied from VS Code counts as plain text.

## Translating the editor controls

Pass complete messages to `CarveKit.configure`. Each omitted key keeps its English text, including keys within a group.

```js
CarveKit.configure({
  labels: {
    frontmatter: 'Dokument-Metadaten',
    untitled: 'Ohne Titel',
    comment: 'Kommentar',
    rawBlock: 'Rohausgabe',
    tabs: { rename: 'Reiter umbenennen', add: 'Reiter hinzufügen' },
    codeBlocks: { rename: 'Codeblock umbenennen' },
  },
})
```

The Tiptap entry exports the full English map as `DEFAULT_CARVE_LABELS` and its type as `CarveKitLabels`.
Both groups accept `rename` for the input's accessible name, `renameHint` for the tooltip, and
`moveLeft`, `moveRight`, `add` and `remove` for the buttons' accessible names.
Use `carveFrontmatter.fields` for field labels and placeholders.

## Editor JSON from 0.2.8 and earlier

Editor JSON changed in two places. The text of comments, raw blocks and frontmatter was their content and is now their `value`, and the image or display formula of a figure stood in a `paragraph` and now stands in a `carveMedia`. Carve source and the document tree are the same as before.

carve-php and carve-rs read the new JSON from 0.2.3 on. A host that turns editor JSON into Carve on the server needs that version.

The kit converts old JSON given as an editor's `content` or to `setContent`, `setCarveContent` and `insertContent`, and `proseMirrorToTree` and `serializeToCarve` read both shapes. Call `migrateProseMirrorJson` for JSON that goes elsewhere, such as a collaborative document. It also limits a very large `colspan`, which would otherwise run the editor out of memory (see below):

```js
import { migrateProseMirrorJson } from '@markup-carve/carve-grammars/tiptap'

const current = migrateProseMirrorJson(stored)
```

It returns current JSON as it is, so it can run on every load. Code that reads the new JSON needs both changes. A reader that only knows the old shape finds no text in these three blocks and does not know `carveMedia`.

Host code changes where it:

- reads or writes the content of these three nodes: use `attrs.value` (`node.textContent` still gives the text);
- puts the cursor into one of them: select the node, or focus its field;
- styles `pre.carve-comment > code` and the like inside the editor: the text is in `textarea.carve-source`. `getHTML()` writes the same `<pre><code>` as before;
- expects a `paragraph` as the first child of a figure with an image: it is a `carveMedia`.

## Content from a stock Tiptap editor

The way back also reads what a Tiptap setup without the kit's own content makes:

- A cell's `colspan` and `rowspan` attributes are the Carve spans: the cell's counts and the `<` and `^` marks of the cells it covers. On load the counts go to those attributes, so the editor shows the merged cell. A row span stops at the end of its table group, and a cell that spans rows and columns keeps only its columns, since a `^` below a cell of more than one column joins nothing. Empty cells fill the rest of a span that was cut.
- A `colspan` above 1,000 is written as 1,000 columns, and the engine's writer reports `field-unspellable` at the `colspan` in the tree. A cell loaded with more `<` cells keeps them until a cell or row is added to its table or a span is changed. With such a count, the tree of the table has counts and no `<` or `^` cells; the writer adds them. carve-js 0.2.3 and earlier have no limit and write every column. HTML that is pasted or set with `setContent` gets at most 1,000 columns for a `colspan`, as in a browser, and no report.
- A live editor builds an entry for each column, so it shows a cell with at most 1,000 columns, or as many as its loaded `<` cells give it if that is more. This applies to JSON given as an editor's `content` or to `setContent`, `setCarveContent`, `insertContent` and `insertContentAt`, and to what `treeToProseMirror` returns. In a table with such a cell, another cell also shows fewer columns where it would run into a row span from above. The loaded count stays in the cell's `carve` attribute as `$colspan: { count, shown }`. While the span is not edited, a save writes that count, so the tree keeps it and the writer cuts and reports it: `serializeToCarve` throws the `CarveWriteError` with `field-unspellable` at the `colspan`. After an edit of the span, the new count is saved. A `rowspan` has no limit, since the editor only reads it to the last row of the table.
- In a table without a head, the leading rows whose cells are all `tableHeader` are the head, as they are when the written source is parsed.
- A block-level `image` (Tiptap's Image default) is an image paragraph, the tree of `![alt](src)`.

`proseMirrorToTreeWithOrigins(json).ignored` lists every attribute the save did not read, as `{ path, type, attribute, value }` with `path` a JSON pointer into `json`, for example the `textAlign` of a TextAlign extension, a link's `target` or the `colwidth` of a resized column. Null values and the defaults the kit's Link gives every link are not listed. A host that must not lose editor state can refuse a save when the list is not empty.

A link's `title` attribute holds the link title, and an empty one removes it (a reference link takes its title from the definition), and an image's `width` and `height` save as `{width=… height=…}`.

The loader and the serializer round-trip every 0.2 conformance example and clause case: parse, load, edit nothing, serialize gives the same tree.

A Carve destination holds no whitespace. A save removes spaces, tabs and line feeds at the edges of a link's `href` and an image's `src` and percent-encodes them elsewhere, so `setLink({ href: 'my page.html' })` saves as `[text](my%20page.html)`.

An image's alt text keeps its line feeds, without the spaces around them. Above a caption, in a table cell and in a block title they save as spaces. A line of the alt text that would start another block, such as `| q |`, is escaped by carve-js 0.2.3 and later (`![a\n\| q |\nb](x)`); with earlier versions the whole alt text saves on one line (`![a | q | b](x)`).

A save reads a CRLF in text as a line feed. A carriage return without a line feed behind it is text; at the end of a line it has no Carve spelling, so the save throws there.

## Application nodes and marks

A node or mark of the host's own extensions, with no Carve node in the kit, is an error on save (`no Carve node for the ProseMirror inline "placeholderToken"`). Pass `mapping` to give it one. The same table goes to the way in and the way back: `treeToProseMirror(tree, { mapping })`, `carveToProseMirror(source, { engine, mapping })`, `proseMirrorToTree(json, { mapping })` and `serializeToCarve(json, { engine, mapping })`.

```js
const mapping = {
    nodes: {
        placeholderToken: { as: 'span', class: 'placeholder', attributes: ['name'] },
        poll: { as: 'div', class: 'poll', attributes: ['question'] },
    },
    marks: { textStyle: { as: 'span', class: 'text-style', attributes: ['color'] } },
}
const source = serializeToCarve(editor.getJSON(), { engine: carve, mapping })
// Dear []{.placeholder name=first} [red]{.text-style color=#f00}
```

A declared entry saves the node or mark as a `span` (inline) or `div` (block) with its `class`. Each listed attribute that has a value becomes a key/value pair: a string as it is, any other value as JSON. On load it is a string. A declared node is an atom; give it `content: true` to keep its content (inlines in a span, blocks in a div). A mark is always a `span` around the text it covers. Only a span or div of exactly that shape loads back as the host type: one class, the listed keys and nothing else. Any other span or div stays a kit node, so nothing it carries is lost.

Every mapped host mark, including one mapped by callbacks, receives `carve: { $id, $depth }` on load. `CarveKit` adds the `carve` schema attribute to host marks in Tiptap 2 and 3, so their extensions need no change. The metadata keeps adjacent identical spans separate and restores nesting when the editor orders marks by schema rank. A `carve` flag on a mark mapping is accepted but has no effect; the node flag described below still controls source placement for host nodes. The editor JSON gains a `carve` attribute on each loaded host mark.

Saving matches a loaded mark by its `$id` and the values it writes to Carve. Ignored and view-only attributes do not split an unchanged span; a missing or null declared attribute and string or numeric values that write identically have the same key. Callback marks may keep application-owned fields beside `$id` and `$depth` inside `carve`; those fields remain part of the save identity. Editing part of a link destination or a mapped mark's color therefore creates two containers, each with its own value. Editor JSON without the metadata, including a mark made by an older host schema, gets the lowest free depth starting at the marks already open. Saving it may rewrite its nesting once; loading the saved source gives the mark metadata for later stable saves. A mark applied beside an identical loaded mark remains a separate span, as with kit marks.

A mapped inline atom has no surrounding source marks by default, as in 0.1. Set `marks: true` on its node mapping to inherit them. A `fromTree` callback can instead return a `marks` field on the ProseMirror node; those explicit marks are preserved.

The `attributes` list cannot contain `id` or `class` in any letter case: Carve folds those names into its node id or classes (C2-A-034). A mark mapping also cannot declare `carve` as an owned attribute, because the kit reserves it for source metadata. A callback mark may use an object-valued `carve` attribute for its own fields; a scalar value is rejected on load. Use a `toTree`/`fromTree` callback pair and a key such as `data-id` when the host needs to keep a Carve key named `id`.

For anything else, an entry is a pair of callbacks. `toTree(pm, { position, blocks, inlines })` returns the tree node; `blocks(pm.content)` and `inlines(pm.content)` convert its content. `fromTree(node, { position, blocks, inlines })` returns the ProseMirror node, or `null` for a tree node that is not its own; there `blocks` and `inlines` load tree children. For a mark, `toTree(mark)` returns the inline container without `children`, and `fromTree(node)` returns the mark or `null`.

A type that is neither in the kit nor in `mapping` still throws. `ignored` lists an attribute of a declared node that its entry does not name.

With `source`, `serializeToCarve` keeps the text of the top-level blocks an edit left alone. It knows a loaded block by its place in the source, which the loader keeps in the node's `carve` attribute. A host node type has no such attribute, so a host block counts as new and is written again by the writer. To keep its text, give the host extension a `carve` attribute and set `carve: true` on its entry:

```js
const Poll = Node.create({
    name: 'poll',
    group: 'block',
    atom: true,
    addAttributes: () => ({ question: { default: null }, carve: { default: null, rendered: false, keepOnSplit: false } }),
    renderHTML: ({ HTMLAttributes }) => ['div', HTMLAttributes],
})
const mapping = { nodes: { poll: { as: 'div', class: 'poll', attributes: ['question'], carve: true } } }
```

## Editor positions for findings

`proseMirrorToTreeWithOrigins(json).pointers` maps each tree path to the JSON pointer of the ProseMirror node or mark the tree node came from. A lint finding of the saved source carries the tree path of its node, so `proseMirrorPointer(pointers, finding.path)` gives the editor node to mark:

```js
const { tree, pointers } = proseMirrorToTreeWithOrigins(editor.getJSON())
for (const finding of carve.lint(carve.write(tree))) {
    if (finding.path === undefined) continue // about the source, not a node
    const pointer = proseMirrorPointer(pointers, finding.path) // '/content/2' for the third top-level node
}
```

A tree node with no ProseMirror node of its own (a span mark cell, a table section, the content of a `carveBlock`) gets the pointer of its nearest ancestor that has one. An inline container made from a mark points at that mark on the first text it covers (`/content/1/content/3/marks/0`).
