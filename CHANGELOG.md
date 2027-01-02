# Changelog

All notable changes to `carve-grammars` are documented here.

## [Unreleased]

## [0.2.12] - 2027-01-02

Long lines of unclosed marks no longer freeze TextMate, Shiki or highlight.js, except a table row of many cells that each hold an unclosed `*`. Prism and highlight.js color tables, captions and quotes as the engine reads them, and a table cell in the Tiptap kit spans at most 1,000 columns.

### Fixes

- TextMate, VS Code and Shiki: a line with many unclosed `*`, `{*` or `{%` takes linear time, outside a table row. In 0.2.11 Shiki's JavaScript regex engine needed seconds from 25 of them on. The colors stay the same. (#1251, #1252, #1264)
- TextMate and highlight.js: an include option with an unclosed quote and many escaped quotes takes linear time. (#1250, #1264)
- highlight.js: a quoted line, a title or a table row of unclosed openers takes linear time. (#1253, #1264)
- Prism and highlight.js: long lines of unclosed attribute blocks take linear time. (#1242, #1266)
- TextMate: an unclosed bold run inside a link label, a footnote or an extension ends with it. The text and headings behind it were colored as bold. Thanks to Yheo-Nr1. (#1263, #1265, #1266)
- TextMate: task boxes, cell attributes and quote marks below list text have their scopes again. (#1258, #1266)
- Prism and highlight.js color a table that starts on the line of a list marker, and read the span marks `<` and `^` per head, body and foot of a table. Comments and links in cells have their colors. (#1243, #1245, #1262, #1266)
- Prism and highlight.js color quote marks in a paragraph, heading marks below quoted text and attribute blocks in a label as the engine reads them. (#1243, #1260, #1262, #1266)
- Prism and highlight.js leave the lines below a caption that no block takes as text. A `- ` there was colored as a list marker. (#1267, #1268)
- Prism colors code over several lines of a quoted paragraph as one code span, and leaves a line of a quoted div that only looks like a list item or a heading as text. (#1267, #1268)
- Prism and highlight.js color a comment block in a line block inside a quote from its first `%%%` to its last. (#1267, #1268)
- Tiptap kit: a cell spans at most 1,000 columns in the editor, which is what browsers render. A larger number in the editor JSON could build millions of cells and freeze the page. Saving keeps the number. (#1238, #1266)
- Tiptap kit: a pasted `<br>` stays a line break in a table cell, where it became a space before. Where a row would need more than 10,000 empty cells, its breaks become spaces, also after another edit such as a new column, so the document can still be saved. Shift+Enter in a full row is refused. (#1271)
- Tiptap kit: a pasted list with letters or Roman numerals keeps its markers and its start value. `<ol type="a">` was saved with a marker that holds no letter. (#1272)
- Tiptap kit: pasted code with backticks stays one code span, and a URL pasted into code stays code. (#1272)
- Tiptap kit: with `positions: false`, an edit no longer rewrites blocks that nobody touched. (#1272)
- Tiptap kit: notes inside a span or a snippet count, and a reference to a heading that holds one resolves. (#1272)
- Tiptap kit: only a header cell in a table head sets the alignment of its column, and a tall merged cell loads in linear time. (#1272)
- Tiptap kit: an empty `extensions` list of a supplied tree stays. (#1268)

### Known issues

- Prism: a document of nothing but quoted divs takes about 1.3 times as long as in 0.2.11. (#1268)
- TextMate, VS Code and Shiki: a table row of many cells that each hold an unclosed `*` still takes quadratic time, about 20% less than in 0.2.11. A 15 KB row takes seconds in Shiki without its time limit. (#1274)

## [0.2.11] - 2026-12-31

Prism no longer garbles a text that is highlighted twice, and highlight.js colors code fences on lettered and attributed list items as code again. Both broke in 0.2.10. Lists, quotes, notes and descriptions are read block by block in both grammars.

### Fixes

- highlight.js colors a code fence behind a lettered or Roman marker (`a.`, `i.`) or a marker with attributes (`-{.x}`) as code again. Since 0.2.10 its content was colored as markup. Such a fence without a closer is now code to the end of its item, too. (#1256)
- highlight.js: a CSV or TSV grammar that the application registered itself is no longer written to. A frozen one left the whole document uncolored in 0.2.10. (#1256)
- highlight.js: a quoted footnote with a list no longer changes the colors of the next document with the same lines. (#1256)
- highlight.js leaves a `<` in the first table column plain when the cell attributes hold an opening brace, as in `|{k=a{b} < |`. It and Prism color a `^` behind such attributes as a row span. (#1256)
- Prism: highlighting the same text a second time no longer mixes up its parts when it holds two or more raw inlines, as in `` `<br>`{=html} ``. Two equal snippets on a page were enough. (#1259)
- highlight.js and Prism read the lines of a document from the top. List markers, headings and fences below a footnote, a description, a quote, a caption or an attached block have the colors the engine gives them, such as the marker of an item directly below a footnote that starts with a list. (#1257, #1259)
- Prism and highlight.js color multi-line code inside a quoted note or description, and keep a paragraph that goes on below a quote plain. (#1259)
- Prism: with CRLF line ends, an unclosed code fence, `:::` block or inline note no longer doubles the time with every line below it. A few dozen lines could hang the page. (#1259)
- Prism: closed fences in descriptions inside list items no longer cost quadratic time when many follow each other, and CRLF line ends are not split at the end of a quoted entry. (#1259)

## [0.2.10] - 2026-12-31

The Prism, highlight.js, TextMate and Shiki grammars color headings, list markers, tables, includes and code fences closer to how the engines read them, and no longer slow down on most crafted lines. The Tiptap kit saves more edits and pastes, and Shift+Enter adds a line break in a table cell.

### Fixes

- The Prism, highlight.js and TextMate grammars highlight a line with many single-letter or Roman numeral list markers quickly. A short crafted line could hang the highlight.js and Prism grammars. Which markers are matched is unchanged. (#1193, #1194)
- The TextMate grammars keep the scopes of a quoted line with about twenty or more such markers. The regex engine gave up on the line before and left it uncolored. (#1194)
- Prism and highlight.js color a heading directly below an attribute line, a caption, a definition term, a div fence, a link definition or an include, and highlight.js colors `= Heading` inside a div. (#1219)
- Prism: with CRLF line ends, CSV and TSV fences, line blocks, code blocks in list items and unclosed comments no longer end between the CR and the LF, which browsers showed as an extra blank line. (#1219)
- Prism and highlight.js color a table row with a line comment behind its closing pipe (`| a | b | %% note`). All three grammars color an alignment mark with an attribute or text glued to it, and leave a line without a real closing pipe plain. (#1213)
- A `<` in the first column of a table is plain text in all three grammars, as it has no cell to its left. (#1221)
- Prism and highlight.js leave a `^` in a table plain when no cell above it can join it. TextMate does so in the first row. (#1227)
- highlight.js colors tables inside lists and quotes, and reads `header-rows` on a CSV or TSV fence. The first row was always the header before. (#1227)
- highlight.js shows the header row of a CSV or TSV fence in a document with CRLF line ends. (#1218)
- highlight.js: more list markers have the color the engine gives them: below headings, captions, attribute and definition lines, below indented text, below a `+` line that continues nothing, and lettered markers inside a div. A letter such as `a.` inside a paragraph is plain. An indented marker such as `2.` or `b.` directly below the text of an item stays plain, because only a bullet, a bare dot or the value 1 opens a list there. (#1219, #1227, #1229, #1236)
- An include such as `{{ intro.crv }}` is colored only on a line of its own, also with a path in curly quotes. Prism and highlight.js color each include when several stand on neighboring lines. (#1220)
- A code fence closed by a run indented past its opener ends there in all three grammars. The rest of the document was colored as code. (#1217)
- highlight.js: an unclosed code fence on a list marker line is code to the end of its item, and a fence longer than 32,768 characters keeps the colors of its language. (#1217)
- highlight.js and Prism color an unclosed code fence as code when it is indented outside a list item. Its body was colored as Carve text. (#1233)
- highlight.js grammar: a comment, string or other scope left open in a code fence or metadata block ends with it. It used to color the next fence of the same language. (#1228)
- TextMate grammars: a comment or string left open in a metadata block ends at its closing `---`. It used to color the rest of the document. (#1228)
- highlight.js grammar: documents with `carve` code fences nested five or more levels deep, or with several nested ones side by side, are highlighted. They used to turn into plain text. (#1235)
- highlight.js and TextMate end a deletion or highlight at its closer when an operator stands in front of it, as in `{-old ><=-} text`. The rest of the line was marked as deleted. (#1215)
- The highlight.js and Prism grammars read a lone carriage return as text of its line, as the engine does. A heading, list marker, table row or other block no longer starts behind one, and none ends at one. This includes CSV and TSV fences in highlight.js. (#1229)
- highlight.js and Prism no longer take quadratic time on long lines of attribute blocks, and Prism no longer does on documents with many headings or link definitions. highlight.js finds line starts without reading back to the start of the document. (#1216, #1219, #1222)
- highlight.js: a long run of spaces or tabs no longer takes quadratic time, in text, list items, table rows, quotes and divs. The Prism grammar reads a long line above a lone `+` faster too. The colors are unchanged. (#1237)
- highlight.js colors the attribute blocks at the start of a table cell, as in `|={>} Count |` and `|{.a}{.b} x |`. Prism and highlight.js read a table row whose attributes hold a quoted or an opening brace as the engine does. (#1241)
- Prism colors only the raw inline when a code span stands before it, as in a line with `` `code` `` above one with `` `<b>`{=html} ``. Everything between the two was colored as one block. (#1244)
- Inline markup that crosses the pipe of a table row is plain text, as in `| {^ a | b^} |`. Prism and TextMate colored it. (#1244)
- A `<` in a header cell or behind the attributes of a cell, as in `|= h |=< |`, is colored as a column span in all three grammars. (#1244)
- TextMate colors the attributes behind the last pipe of a table row, as in `| a | {.x}`, those behind an alignment sign, and the quotes of an image title. It and highlight.js leave `{#café}` plain, as attribute names are ASCII. (#1244)
- The task box behind a marker with attributes, as in `1.{.c} [x] a`, is colored in all three grammars. A box behind two spaces is text and no longer colored in Prism and TextMate. (#1244)
- highlight.js colors nested list markers and their attributes, also behind numbered markers and in quotes. (#1244)
- Prism and highlight.js color a caption below an include with `@code`. TextMate no longer colors a `^` line below another include. (#1244)
- Prism colors a quoted heading written with `=`, as in `> = Heading`. (#1244)
- `themes/carve-code.css` styles the marks that the highlight.js GitHub themes and the Prism themes leave plain: links, images, extensions and the `:` of a description for highlight.js, and letter list markers, inline code and `{_underline_}` for Prism. (#1244)
- highlight.js colors a blank footnote key as text, as in `[^ ]: d` or a `[^` at the end of a line with a CRLF line end. (#1239)
- highlight.js: the first document on a page is colored with about a quarter to 40% of the work. It could block a browser tab for several seconds. The colors are unchanged. (#1247)
- `require` of `highlightjs/carve.js` and `highlightjs/delimited.js` returns the language. It returned an empty object in Node. (#1208)
- Shiki: a lone carriage return no longer shifts the blank lines, and `lineOptionsTransformer` leaves the empty line behind the final line feed without a number or highlight. (#1208)
- Several Graphviz or D2 diagrams rendered at the same time share one renderer, a second D2 call with several diagrams finishes, and a failed load is tried again on the next call. (#1208)
- The documented TypeScript usage passes strict checking: `proseMirrorToTree()` returns a type that the engine's `write()` accepts, and the package root and `./shiki` have type declarations. (#1214)
- Tiptap kit: editing an item of a nested numbered list keeps its number (`01.`) and the untouched blocks when a quote follows the list. (#1191, #1196)
- Tiptap kit: an edit that would put an inline extension directly behind a mention, a tag or a symbol is refused, as it is behind a word. The save failed before. (#1196)
- Tiptap kit: text inserted before an inline extension stays outside it, also when the same command changes the block type. (#1191, #1196)
- Tiptap kit: with a host mark mapping, typing before a link that holds only a comment is no longer refused when an inline extension follows the link. (#1196)
- Tiptap kit: saving a document with a byte order mark and many edited blocks no longer hands the whole source to the writer for each block. (#1196)
- Tiptap kit: switching a tab or code group panel moves a selection out of the panel it hides, so the next edit no longer changes unseen text. The add, remove and move buttons do the same. (#1195, #1199)
- Tiptap kit: a table cell with a line break saves after an edit and keeps its rows. The save used to throw. (#1199)
- Tiptap kit: a letter typed directly before a symbol, a mention or a tag is refused, as it would turn it into text. (#1199)
- Tiptap kit: a tag, mention or abbreviation directly behind a letter outside the Basic Multilingual Plane, such as `𐍈` or `𠀀`, is saved as text, as behind any other letter. The save failed in Chrome 153 and Node 26. (#1246)
- Tiptap kit: a table pasted into a cell together with other content is pasted as text. Nothing was pasted before. (#1202)
- Tiptap kit: toggling a numbered list to bullets and back, or setting its start to 1, no longer makes the save throw. Bold over part of a footnote or citation formats that part instead of splitting the note. (#1203)
- Tiptap kit: a link's `title` and an image's `width` and `height`, as Tiptap's own commands set them, are saved. (#1203)
- Tiptap kit: a figure, table or definition list whose caption or term runs over two lines can be pasted. A pasted reference, note or citation keeps its own address and text beside one with the same key. (#1203)
- Tiptap kit: content pasted with formatting is no longer read for Carve marks, so a `*` in it stays a character. Plain text and source copied from VS Code still are. (#1203)
- Tiptap kit: Backspace and Delete at the edge of a tab panel or footnote no longer merge it with the next one. Confirming a tab name without a change keeps its links and formatting, and `---` typed at the start of a title or term stays text. (#1203)
- Tiptap kit: an address pasted over part of a link that the host's `isAllowedUri` denies is pasted as text, and pasting over part of a link with an id no longer leaves two links with that id. (#1204)
- Tiptap kit: a new `src` or `title` on a reference image, and text typed into a code fence that was loaded empty, are saved. A new size on an image with `Width` or `HEIGHT` replaces it, and clearing the title of a link removes it. (#1210, #1255, #1212)
- Tiptap kit: the editor's own HTML keeps a link title, image title or alt text such as `001` or `true`, and blank lines in a code block, raw block, comment or frontmatter. (#1209, #1210, #1212)
- Tiptap kit: a frontmatter quick field changes only its own value, also for YAML lists, flow lists and quoted text over several lines, JSON numbers, TOML multiline strings and quoted keys. The fields are disabled where no such line fits. (#1203, #1209, #1212)
- Tiptap kit: the quick fields and the buttons of tab sets and code groups follow `setEditable()`. (#1209)
- Tiptap kit: a table with a row that row spans cover completely loads as an editable table, and a short row below a row span no longer makes `addRowAfter` throw. Saving a table with many rows takes linear time. (#1211)
- Tiptap kit: a cell with a very large `colspan` no longer runs out of memory. A save writes at most 1,000 columns for it with an engine that has this limit. (#1226, markup-carve/carve-php#7987)
- Tiptap kit: a `colspan` in pasted HTML, or in HTML given to `setContent`, is limited to 1,000 columns, as in a browser. A larger one froze the editor. (#1239)
- Tiptap kit: the style tag that hides the other panels of a tab set goes with the last editor that needs it. (#1214)

### Improvements

- Tiptap kit: Shift+Enter in a table cell adds a line break, and `setHardBreak` does the same. A save writes it as a continuation row. Both were refused before. (#1230, markup-carve/carve#8724)
- Tiptap kit: a CSV or TSV table whose cell holds a line feed is saved as a pipe table with a line break there. The line feed became a space before. (#1230)
- highlight.js highlights plain text, code fences and nested lists with less work. (#1236, #1237)
- Tested against Carve 0.2.4 and carve-js 0.2.4. (#1240)

## [0.2.9] - 2026-12-19

Comments, raw blocks and figure media get their own nodes in the Tiptap kit, many more edited links and images save, and the grammars color fence and div attribute blocks.

### Breaking

- Comments, raw blocks and frontmatter are atoms in the Tiptap kit, with their text in the `value` attribute and a text field in the editor. Their text used to be node content. The kit converts stored editor JSON on load; `migrateProseMirrorJson` does it for JSON used elsewhere. Carve source does not change. A host that reads the editor JSON with carve-php or carve-rs needs 0.2.3 of that engine. (#1143, #1155)
- The image or display formula of a figure stands in a `carveMedia` node instead of a `paragraph`. Host code that looks for that paragraph needs the new name. (#1143, #1155)

### Fixes

- Highlighting keeps smart punctuation apart from operators and span delimiters: an arrow or sign next to `{=`, `{_` or a comparison no longer swallows the delimiter in the TextMate and Prism grammars. (#1185)
- A link or image whose address holds a space, a tab or a line feed saves from the Tiptap kit. The whitespace is removed at the edges and percent-encoded elsewhere, as the HTML import does. It used to throw. (#1160)
- Text with Windows line endings (CRLF) saves from the Tiptap kit like text with line feeds. It used to throw, or to leave a carriage return in code and table cells. (#1164)
- A document ending in a lone carriage return saves after an edit above it, and keeps that carriage return; an unedited save is unchanged. carve-js refuses a new block typed after it, as Carve 0.2.3 gives that character no canonical spelling. (#1188)
- A paragraph with a reference link to a heading saves after an edit when `serializeToCarve` gets the loaded `source`. It used to throw. (#1161)
- A document saves after the heading of a reference link was renamed or deleted. The link keeps the address it had: `[Head][]` is written as `[Head](#Head)`. (#1161, #1165, markup-carve/carve#8296)
- A link written as `[name][]` or `[name]` saves after its text was changed, as `[new text][name]`. It used to throw. (#1172)
- A reference link whose name holds a footnote, edited after its heading changed, points at the heading the document shows, also one from an included file. It could point at a heading of an unused footnote or at a new heading of the same name. (#1173, #1174)
- A reference link to nothing whose name holds a footnote, such as `[foo [^n]][]`, saves after its text was changed, as `[new text[^n]][]`. It still shows as text. It used to throw. (#1173, #1175, #1177)
- An image written as `![name][]` or `![name]` saves after its alt text was changed, as `![new text][name]`. It used to throw. (#1170)
- An address that a host sets on a reference link with `updateAttributes` is saved as an inline link. (#1161)
- An image saves when its alt text got line feeds, as from a host's dialog. They stay, without the spaces around them, and become spaces above a caption and in a table cell or block title. It used to throw for an image on a line of its own, in a figure or in a cell. (#1166, #1167, #1169, #1171, markup-carve/carve#8301)
- A display formula on a line of its own saves when it got a line feed. It used to throw. (#1169, markup-carve/carve#8301)
- An address pasted over selected plain, bold or italic text in a table cell, a caption or a block title links that text. Since 0.2.6 it replaced it. (#1162)
- `alignColumn` keeps a CSV or TSV table in its format, with `aligns` on the table. The table used to be written with pipes, which dropped spaces and line feeds at the edges and inside of cells. (#1162)
- `alignColumn` in a table without a header also counts for the cells a short row lacks, once they get text. (#1162)
- A block inserted with the caret in a figure's image line or caption goes beside the figure. Since 0.2.6 nothing was inserted. (#1143, #1155)
- Fence and div opener attributes: Prism and highlight.js stay fast on very long fence runs. TextMate and Shiki take only ASCII names in an opener's attribute block. Prism keeps a div label with a quote in it as a label and colors a class or id with a leading hyphen. highlight.js reads an info string past a lone carriage return. (#1178, markup-carve/carve#7275)
- Prism, highlight.js, TextMate and Shiki color the dashes of a hyphen run between operator characters, as in `<!--` or `a >--< b`. Releases after 0.2.0 left them as plain text. (#1183)
- Prism stays fast on many backtick fence openers that no closer follows, such as lines split by lone carriage returns, which took quadratic time, and skips the raw inline `{=format}` search where no `` `{= `` follows. (#1179, #1180)

### Improvements

- Text copied from the Tiptap editor no longer shows comments, raw blocks and frontmatter in another program, such as a mail. They come back when pasted into the editor. Copied on their own, they are still shown. (#1163)
- A comment line of a figure can be deleted, and the figure keeps its caption. (#1143, #1155)
- Backspace or Delete beside a comment, raw block or frontmatter selects it first. A second press deletes it. (#1143, #1155)
- What you type, paste or insert while a comment, raw block or frontmatter is selected goes behind it. It used to replace the block. (#1143, #1155)
- Prism, highlight.js, TextMate and Shiki color the attribute blocks that end a code fence or div opener (```` ```python {.numberLines} ````, `::: note {.x}`) as attributes, and keep the language, name and title colors before them. (#1176, markup-carve/carve#7275)

**Full Changelog**: https://github.com/markup-carve/carve-grammars/compare/v0.2.8...v0.2.9

## [0.2.8] - 2026-12-17

Editing around figures and tables in the Tiptap kit no longer damages the block next to the selection.

### Fixes

- Text typed into a cell behind the end of a short table row stays in its column in the Tiptap kit. With an empty cell before it, it used to move to the left on save. (#1154)
- Text pasted over selected table cells goes into them in the Tiptap kit. The cells used to be replaced, so a header cell became a body cell, and alignment, ids and classes were lost. (#1156)
- The plain text of a copy from the Tiptap editor leaves out comments, raw blocks and frontmatter, unless nothing else was copied. (#1156)
- An image or display formula with a braced comment on the line behind it saves from the Tiptap kit. It used to throw. (#1157)
- An edit over a selection that ends right before a figure leaves that figure whole. Enter, Backspace, typing, cutting or pasting moved its image into the text before and left the caption as a paragraph. (#1158)
- Enter over a selection of thousands of blocks is fast again. In 0.2.7 it took almost 2 seconds for 5,000 paragraphs. (#1158)

**Full Changelog**: https://github.com/markup-carve/carve-grammars/compare/v0.2.7...v0.2.8

## [0.2.7] - 2026-12-17

The Tiptap kit works on Tiptap 2 again and keeps more content when you paste and edit around figures, quotes and lists.

### Fixes

- The kit works on Tiptap 2 again. A document with an image crashed the editor there, and a loaded document without text could come out empty. CI runs the editor tests on both versions now. (#1152)
- Pasting an image over the selected image of a figure keeps the caption. 0.2.6 replaced the whole figure. (#1152)
- Bold, a link or a heading applied to a selection that holds a figure works. The edit used to be refused; now the figure's image or formula stays as it is and everything else changes. (#1152)
- Pasting over a selection that starts in a figure's image or caption keeps every pasted line and the unselected rest of the text. Some of these pastes did nothing. (#1152)
- A pasted part of a copied figure saves, as does text pasted out of a table cell, an image copied from the middle of a line and a caption number pasted or lifted out of its caption. (#1152)
- A pasted copy of a block whose id the document already has leaves the id with the original. (#1152)
- A list made of a heading or paragraph inside a quote keeps the ids and attributes of both. A callout, table or definition list lifted out of a quote keeps its own id, and the quote's moves to a block that can hold it. (#1152)
- Clearing the formatting of a block, or turning it into another block several times in a row, keeps its id and attributes. (#1152)
- Enter over a selection across blocks keeps the text behind the selection and is one undo step. (#1152)
- Lifting a quote out of nested figures keeps the quote's id and saves. (#1152)
- A figure group pasted into another one gives its blocks, or becomes a plain container when it has an id or classes, as Carve has no nested groups. Such a document could not be saved. (#1152)
- A list whose item ends with a comment line saves after an edit, and so does a loose list that is down to one item. (#1152)
- The `#` of a panel caption stays `#` when it is pasted as text. (#1152)
- Backspace behind a raw block in a quote no longer moves visible text into the raw block. (#1152)
- Enter over a selection that ends at the start of a list item keeps that item's task mark and attributes. (#1152)
- A copied comment stays hidden when it is pasted with other blocks into a caption. (#1152)

**Full Changelog**: https://github.com/markup-carve/carve-grammars/compare/v0.2.6...v0.2.7

## [0.2.6] - 2026-12-16

The Tiptap kit preserves more of your source when you edit links, tables, lists, and figures.

### Fixes

- Selecting everything and applying a heading, paragraph or code block no longer makes the next save throw. Neither does turning a tab of a code group into text (#1138).
- A heading, paragraph, code block or list applied to several blocks leaves frontmatter, comments and raw blocks alone. It used to turn metadata and hidden comments into visible text (#1138).
- A heading, paragraph or code block applied to several blocks keeps the id and attributes of each (#1138).
- A quote or list put around frontmatter, a footnote or a link definition saves; those blocks stay in the document, outside the quote or list (#1138).
- An empty heading, an emptied footnote, a definition without its term and a stray space at the start of a paragraph or the end of a title no longer refuse the save (#1138).
- Text joined behind a `%%` line comment, or a mark around one, saves the comment braced, so the comment no longer swallows the text or the closing marker (#1138).
- A list made of the paragraph before a `%%` comment saves the comment as a `%%%` block, which the list does not take in (#1138).
- A link keeps its destination, and an abbreviation its text, when an edit removes the definition (#1138).
- A hard break inside a line of a line block starts a new line (#1138).
- Code applied over text that already holds code, quotes, dashes, a formula or raw text saves (#1139).
- A space typed at the edge of a table cell is dropped. It used to turn the whole pipe table into a CSV data table. A table written as CSV or TSV keeps it, and stays CSV or TSV unless an edit puts something in it that only a pipe table can hold (#1139, #1141).
- An edited fenced quote (`::: >`) stays fenced, and a longer code or div fence keeps its length (#1146).
- A quote mark next to edited text saves. Deleting the space before a quoted word used to refuse the save (#1139).
- A table cell that spans rows past the header, or rows and columns at once, leaves empty cells below it. The cells beside it used to move one column to the left (#1139).
- A letter typed right behind an abbreviation, a tag or a mention saves. So does a tag, mention or symbol that ends up right behind a word (#1139).
- Joining two headings, or deleting or typing over a selection across them, moves an explicit id to the joined block. An edit that would leave one block with two ids is refused (#1145).
- Turning a block into a code block, or joining one with a code block, comment, raw block or frontmatter, no longer drops its images, math, references or inline notes: the edit is refused (#1145).
- A heading turned into a list item keeps its explicit id, unless it sits in a quote with an id of its own (#1145).
- Text never moves into a comment, raw block or frontmatter, where it would no longer be shown: Backspace at the start of the next paragraph, a selection deleted across the boundary and a pasted comment that would take in the rest of a line are refused (#1140, #1147).
- Edited paragraphs save even when a reference link points to a definition in another block (#1127).
- Tables keep their explicit `header-rows` count when saved (#1130).
- Pasting multiline text into a single-line field keeps the text on one line. Nested figure captions stay with their figures (#1135).
- Removing a wrapper preserves its attributes, splitting a block avoids duplicate IDs, and task items keep their checkbox state (#1133).
- Table commands keep column settings and widths with their cells. Using `setLink` without a selection inserts linked text (#1134).

### Improvements

- The editor updates reference labels as the document changes and supports column alignment with `alignColumn` (#1134).
- Hosts can translate metadata and panel controls with the `labels` option. Omitted labels stay in English (#1132).

**Full Changelog**: https://github.com/markup-carve/carve-grammars/compare/v0.2.5...v0.2.6

## [0.2.5] - 2026-12-15

The Tiptap kit keeps authored source spelling and mapped host mark identity through more editor changes.

### Fixes

- An edited numbered list keeps its original markers and indentation, including added items (#1122).
- A paragraph split at a soft break saves, including when a link spells that break at its edge (#1119).
- Edited paragraphs can use abbreviations defined in another block, and retyped blocks save with their source identity intact (#1121).
- Edited `#` headings keep their marker and the line feeds around neighbouring blocks (#1121).
- Legacy mark identity migrates to AST 3.0 core ids, and the published TypeScript types describe that shape (#1120, #1118).
- Mapped host marks retain identity, nesting and partial edits. Reserved or ignored editor attributes cannot silently change their source spelling (#1124, #1125).

### Improvements

- The pinned Carve specification advances to its published 0.2.2 tag.

**Full Changelog**: https://github.com/markup-carve/carve-grammars/compare/v0.2.4...v0.2.5

## [0.2.4] - 2026-12-14

Carve highlighting now matches the parser's smart typography around long shafts and escaped arrows, and the Tiptap kit saves lone images and display math.

### Fixes

- Prism, highlight.js, TextMate and compact TextMate scope smart typography around long shafts and escaped arrows exactly as the Carve 0.2.1 parser does: the dash run behind a refused shaft, an arrow behind an escaped `=` or `<`, and a comparison before a deletion closer (#1112).
- The highlight.js and TextMate grammars mark a dash run behind a refused long shaft, as in `{-a ---->---}` (#1108).
- They mark a comparison directly behind an arrow outside a closed span too, as in `a -->!= b` and the unclosed `{-a \--->!=}` (#1107).
- The Tiptap kit saves an image or display math that stands alone in a paragraph, and a loaded one that gained text beside it. Both made the save throw (#1110).

### Features

- The Tiptap kit's image takes a display-only `resolveSrc` option: a host shows an image from its own URL while the Carve source keeps the original destination (#1114).

## [0.2.3] - 2026-12-12

Carve highlighting keeps exact arrows and refused long shafts distinct beside other operator characters.

### Fixes

- Prism, highlight.js, TextMate, compact TextMate, and Shiki scope valid arrow suffixes after unrelated operators (#1091).
- Long hyphen shafts after `<` stay plain text, including runs longer than four (#1090).
- Refused long arrow shafts stay plain text beside other operators without leaking a dash or comparison scope (#1092).
- Prism leaves a braced highlight closer plain after a long arrow (#1094).
- Braced spans keep exact arrow scopes beside real and closer-like delimiter runs in Prism, highlight.js, TextMate, compact TextMate, and Shiki (#1095).
- Comparisons immediately after an exact arrow keep separate scopes in braced deletion and strong text (#1097).
- Prism scopes the exact arrow before a smart dash at a deletion closer (#1098).
- A dash run before a closer-like comparison in braced highlight text gets the exact two- and three-hyphen scopes that carve-js renders (#1099).
- An escaped hyphen no longer hides the following deletion arrow in highlight.js or TextMate (#1102).
- Exact arrows keep their scopes before smart dash runs at deletion closers (#1103).
- Four- and five-hyphen runs after deletion arrows receive separate exact dash scopes (#1104).
- Prism keeps refused long `<` shafts in braced deletions as text through the closer (#1106).

## [0.2.2] - 2026-12-12

Carve highlighting now follows the final 0.2.1 operator syntax.

### Fixes

- Prism, highlight.js, TextMate and compact TextMate scope only the twelve exact arrow spellings and exact comparison signs. Short arrows and longer or compound operators stay text (C2-I-115, C2-I-117, markup-carve/carve#8096, #8098, #1069).
- The equals signs in those text operators cannot be mistaken for smart punctuation or a bare highlight mark (C2-W-147, markup-carve/carve#8109).
- The Tiptap kit writes and keeps AST 3.0 trees, so editor saves work again with carve-js 0.2.1 (#1070, #1071).
- An arrow immediately before a braced highlight closer keeps its smart typography scope in Prism, highlight.js, TextMate and compact TextMate (#1072, #1077).
- highlight.js scopes a heading directly after a frontmatter closer (#1068, #1075).
- Smart dashes and arrows keep their scope next to a lone `>`, `=` or `!`, inside mixed operator runs, and before adjacent brackets (#1079, #1080, #1083, #1084, #1085, #1086, #1087).
- A column-0 plus after an invalid quote or list marker stays plain text, as the engines render it (#1081, #1082).
- The Tiptap kit preserves authored table span marks beside count-only spans, including untouched rows after an edit (#1065, #1067).
- The Tiptap kit keeps host identity metadata on text nodes through editor conversions (#1058).

### Improvements

- The column-0 plus that attaches a block to a list item or quote receives its marker scope in all shipped highlighters (#1060).
- Semantic attribute-span names have direct grammar coverage (#1063).

## [0.2.1] - 2026-12-04

Carve highlighting gains a smaller TextMate option for hosts with a grammar size limit, and reference links with a lone CR keep their link scope.

### Fixes

- The first Carve code block no longer fails with `Cannot read properties of undefined (reading 'startIndex')` in Shiki on a slow machine (#1055).
- highlight.js scopes reference link and image labels containing a lone CR as it does LF and CRLF (#1054).

### Improvements

- A compact TextMate grammar is available below 1 MiB for hosts with size limits. It uses coarser handling for quoted list items and diff fences while keeping the same scope names (#1047).

## [0.2.0] - 2026-12-04

The grammars and the Tiptap kit read Carve 0.2. Prism, highlight.js, TextMate and Shiki keep their `carve` and `crv` names and now highlight the 0.2 syntax; the Tiptap kit maps the 0.2 document tree.

### Breaking changes

- Carve 0.2 replaces the 0.1 grammars at the `carve` and `crv` names. The `prism/carve2.js`, `highlightjs/carve2.mjs`, and `textmate/carve2.tmLanguage.json` entries move to their `carve` paths; TextMate uses `source.carve` (#895, #903, #904, #908). The exports that do not depend on the grammar (`diagrams`, `diff`, `shiki/diff`, `fence-languages.json`) stay at their paths (#907).
- The 0.1 Tiptap editor kit, its serializer, `editor`, `editor.css` and `schema-map.json` are gone. `tiptap` is now the Carve 0.2 kit: `CarveKit`, `carveToProseMirror` and `serializeToCarve` keep their names, and the loader and serializer take the carve-js engine as `{ engine }`. The package root exports the Shiki setup. See `docs/migration-0.2.md` (#903, #913).
- The 0.1 substitution forms are gone from all three grammars: `~>` is text and a braced tilde is always strike (#965).

### Fixes

- TextMate and Shiki scope reference link and image labels that wrap across lines. Prism and highlight.js also recognize wrapped image labels (#1052).
- The TextMate grammar compiles under Oniguruma 6.9.9 (PHP mbstring, as Phiki and Torchlight use it) again, so `*bold*` keeps its scope there (#980).
- Long lines tokenize in linear time: a long attribute block in Prism (#952, #953), closed inline runs (#915), unclosed openers and comment-ended table rows (#912), long lines in Prism and highlight.js (#971), and links, spans and bracket runs with markup in TextMate (#968, #969).
- Shiki keeps the blank lines between Carve blocks (#897).
- Include openers, definition runs, unclosed bare openers, CRLF documents, glued attribute blocks and braced forms read in linear time (#991, #1004, #1009, #1010), with less work per line in highlight.js and Prism (#997, #1007, #1016, #1022).
- A definition under a list-item term, heading or comment is highlighted (#991, #996); CRLF reads as one line end in highlight.js (#993, #997, #1001).
- TextMate keeps its scopes on marker-line fences, continued labels and lazy definitions, nested brackets in notes and extensions, attributes in Phiki, and quoted or heading continuations (#999, #1008, #1012, #1018, #1019, #1027).
- TextMate highlights at most 64 nested divs (#1023). Prism keeps quoted comments inside blockquotes (#1017).
- The Tiptap kit restores the 0.1 editing behavior, keeps whitespace and line feeds through the HTML cycle, and keeps surrounding marks off mapped atoms unless the mapping sets `marks: true` (#1037, #1038, #1040, #1042).
- The Tiptap kit splits a marked span at a soft break in a line block, and keeps an unchanged paragraph at the nesting limit when another block is edited.
- The Tiptap kit refuses a ProseMirror mapping that declares the reserved attributes `id` or `class` (#1028).

### Improvements

- The TextMate grammar shrank from 9.49 MB to 1.38 MB while retaining its highlighting behavior (#1050).
- Prism, highlight.js and TextMate follow the 0.2 block and inline readings: definitions, item breaks and uppercase markers (#899), star breaks behind a quote prefix and nested footnote definitions (#901, #902), later typed metadata blocks, tag names, caption caret lines and heading continuation (#932, #958), unpartnered runs, front matter format words and unattached attribute blocks as text (#937, #939), unquoted attribute values without a pipe or backslash (#940), continuation lines of definitions, captions, terms and labels (#942, #961), blocks on quoted, attribute-glued and nested marker lines and headings on list marker lines (#946, #948, #962, #963), a heading that ends at an indented fence or block comment (#944), a bare dot before a spaced dot (#950), titled, anonymous and quoted div openers, Unicode word characters, dashes and comments in quotes (#973, #974, #975), and the gaps a differential against the 0.2 tree found (#966, #967, #968, #971).
- TextMate scopes snippet definitions (`{$name}: value`) and uses (`{{ $name }}`); a use no longer reads as an include path (#983).
- The Tiptap kit reads stock Tiptap spans, header rows, block images and foreign attributes (#926), loads a soft break as an editable `carveSoftBreak` leaf (#929), keeps code newlines (#928), shows a footnote reference as a superscript label (#921), keeps denied link and image destinations out of live attributes (#919), reports the doc node's own ignored attributes (#927), maps application nodes through a table with editor pointers for findings (#930), and keeps a mapped host block's place in the source (#931).
- Prism and highlight.js highlight snippet definitions and uses; an attribute line above a block snippet use is text (#987, #1005).
- Shared helpers show Carve code line options (line numbers, start number, highlighted lines) in Shiki and in the DOM (#1024, #1025).
- Leaf extension lines (`::youtube[ID]{width=640}`) and glued div names (`:::note`) are highlighted in all three grammars (#1045).

## [0.1.24] - 2026-11-12

### Fixes

- highlight.js no longer scopes a list marker as a bullet under a `: x` paragraph line that no `::` term reaches, including in a quote opened behind a list marker (`- > - w`) (#885, #886).
- TextMate scopes a description line under a tab-indented term (or a tab-indented description under a space-indented term) when the two sit at the same column, as in a footnote body (#888, #890).
- A bare span holding its own delimiter between two word characters (`*a*b*`, `_my_var_`, `/usr/local/`) is text in all three grammars, and a block glued to it is not attributes; a mirrored `*/b/c/*` is a bold run (#882, #892).
- A block glued to an inline host in a heading (`# *a b*{.q}`) is scoped as attributes in all three grammars (#882, #892).
- TextMate no longer scopes a block glued to punctuation that closes nothing (`*a*,{.q}`, `x.{.q}`) as attributes (#882, #892).

## [0.1.23] - 2026-11-12

The grammars and the editor kit follow the carve 0.1.14 readings, with carve-js 0.1.16 as the editor engine.

### Changes

- Front matter whose `---` opener has no closer runs to the end of the document in Prism, highlight.js and TextMate (markup-carve/carve#5016, #828).
- Cell alignment in braces leads a cell's attribute block (`|={>} Qty |`, `|{> .num} 1 |`) and is scoped as alignment in all three grammars; the editor writes the braced form (markup-carve/carve#5091, #828).
- The editor writes two spaces after a letter or roman list marker with a dot (`a.  item`), and a paragraph `a. alpha` stays unescaped (markup-carve/carve#4828, #828).
- The `=` of `!=`, `<=` and `>=` neither opens nor closes a highlight (markup-carve/carve#4197, #828).
- Prism, highlight.js and TextMate follow the 0.1.14 block readings: an indented `::` term opens a list without a host and takes no lazy line, a list marker interrupts a description body, a lone `+` on a quote's first line (one space after the last `>`) is the first-block marker, a bare `:::` interrupts a quote paragraph, an unclosed code fence interrupts a paragraph and takes every later line, an indented fence, quote or abbreviation definition at the document level opens its block, and a fence closes at or left of its opener's column (#828).
- Prism, highlight.js and TextMate no longer scope `->`, `<-`, `<->`, `(c)`, `(r)` or a one-space letter marker, which the 0.1.14 spec reads as text; an arrow needs its exact hyphen run (#831).
- The editor kit writes a thematic break it inserts as `***`, and keeps an authored spelling (#829).
- The editor bridge blanks a link, autolink, image or reference definition destination whose scheme the renderer denies (`javascript:`, `data:`) and reports `destination-denied` in `degraded`; the editor keeps an attribute pair the renderer refuses (`on*`, a denied scheme) out of the DOM (markup-carve/carve#6009, #861).
- The schema map lists `colwidth` under the new `layoutAttributes`: editor layout that a bridge leaves out of Carve without reporting a loss (markup-carve/carve-php#4948, #836).

### Fixes

- An escaped space (`10\ kg`) is scoped as an escape in all three grammars (#828).
- An unclosed code fence in a nested colon container keeps the outer closers as code in Prism too (#840).
- Prism and highlight.js read a description marker by the container it reaches: it is a marker when that container holds a definition list, in quotes, footnote bodies and tab-indented lists too; a term is never folded into a description, a `: +` description refuses a line left of its marker, and a marker line right below it stays a sibling description (#839).
- TextMate opens an indented heading at the document level, and an indented heading, fence, quote or abbreviation definition below a nested list item's content column (#841).
- An abbreviation definition in a description body, on its `: ` line too, is scoped as a definition in all three grammars instead of bold (TextMate) or text (#842).
- A standalone attribute line wraps only onto a non-blank line indented past its `{`: Prism and highlight.js no longer scope `{.a` over a flush-left `.b}` or across a blank line, and TextMate ends the run there (#843).
- Prism and highlight.js compare an attribute line's continuation with its `{` by column, tabs expanded to stops of 4, so a mixed tab-and-space indent reads as in the engine (#846).
- Prism and highlight.js attach a block glued to `}` only when that `}` closes forced emphasis or an attached block, so `{.b}` after a refused wrapped run, a literal `}`, a substitution or a critic comment stays text (#847, #863).
- TextMate opens a definition list whose term is on a list item's marker line (`- :: t`), with its markers and a definition on its `: ` line (#844).
- An abbreviation definition behind a quote prefix, an item marker inside a quote, or a quoted `: ` marker is scoped as a definition in all three grammars, and an empty expansion (`*[HTML]: `) stays text everywhere (#845).
- An abbreviation definition inside a div, admonition or figure group is scoped as a definition in all three grammars, as in every other container (markup-carve/carve#4874, #852).
- A code fence in a quote opened on a list item's marker line or behind an item marker inside a quote reads as code in Prism and TextMate, and in an indented quote in TextMate (#849, #855).
- An abbreviation definition or a term on a list item's marker line is scoped in all three grammars behind a glued attribute block (`-{#x} *[A]: x`), inside a quoted item, and in a quote opened on a quoted item's marker line (#850, #855).
- A quoted list marker on the line after quoted paragraph text stays paragraph text in all three grammars, and highlight.js opens no quote on a marker line that continues a paragraph; in TextMate that quoted paragraph still ends at a blank line or a block opener inside a list item (#851, #855, #870).
- A line block's (`::: |`) lines read as inline text in all three grammars, with no heading, list or definition scope, also in a container, on a marker line and in a quote (#853, #855).
- A marker line right after a quoted item opens its item but no definition in all three grammars, and Prism opens that item; a code span left open on a lazy line after a quote ends before a deeper quote line in TextMate and Prism (#856, #857).
- Prism reads a code span on a quoted line as code, with no emphasis inside, also when it crosses quoted lines, and ends a fence opened in a quote on a list marker line at a column-0 quote line (#858, #859, #860).
- An inline attribute block glued to a construct on a quoted line (`> *a*{.q}`) is scoped as attributes in Prism and highlight.js, and TextMate scopes a block after an underline (`_a_{.q}`) (#865).
- TextMate ends a fence inside a nested quote at its own depth: a code fence takes no lazy line and stops at a line with fewer quote markers, a comment fence closes on a `%%%` behind at most its own markers, and both open behind an indent and end with a quoted list item that holds them (#868, #881).
- A block glued to a `*`, `/`, `_`, `~` or `=` that closes no span (`a*{.q}`, `x _a_ b_{.q}`) is text in all three grammars (#867).
- Prism and highlight.js end a fence inside a list item, quote or note with its container: an unclosed code or comment fence takes the container's later lines and no lazy line, a fence opens behind a quote marker at any indent, and highlight.js scopes a quoted code fence as code (#871, #872, #873, #874).
- A tab-indented run no longer closes a fence opened after two spaces in Prism, highlight.js and TextMate (#828).
- An aligned cell after an escaped backslash (`| a \\|{>} b |`) keeps its alignment scope in Prism and highlight.js (#828).
- The editor mounts nested spans as a valid document, keeping the outermost span, and drops an empty code span inside a mark, which has no spelling (#828).
- The editor bridge keeps a blocked span marker's own alignment, and reports `degraded.table_cell` when a merged marker's alignment, attributes or header flag has no slot (#862, #864).
- A hyphen run that is a flag (`x --flag`, `a --. b`) stays text instead of a dash in all three grammars (#835).
- Highlight.js and Prism treat a lone CR as a line end (#821, #823).
- Padded link and image titles are highlighted (#816).
- Definition markers take the theme's keyword color (#817).

### Improvements

- Shared light and dark syntax palette, with caption roles, for Shiki and `carve-code.css` (#818, #820).
- Separate highlight.js caption scopes `title.caption` and `punctuation.caption-marker`, so stock themes keep coloring captions as titles (#819, #827).
- The diff helper finds captioned diff fences (`figure.diff > pre`) as well: `findDiffFences()`, `isDiffFence()`, `isDiffCodeBlock()` and `DIFF_FENCE_SELECTOR` (#824).

**Full Changelog**: https://github.com/markup-carve/carve-grammars/compare/v0.1.22...v0.1.23

## [0.1.22] - 2026-10-25

The editor kit now loads and saves every published task state with carve-js 0.1.15.

### Fixes

- Progress `[/]`, blocked `[!]`, and open alias `[_]` task items keep their state through editor round trips (#803, #809).

**Full Changelog**: https://github.com/markup-carve/carve-grammars/compare/v0.1.21...v0.1.22

## [0.1.21] - 2026-10-25

Editor scopes distinguish task states and table marker roles.

### Improvements

- Editor schema declares table separator metadata: column count and cell separator widths (#794).
- Prism and highlight.js assign alignment, span and continuation markers their own classes and colors. CSS that targets `table-operator` for these markers should use `table-alignment`, `table-span`, and `table-continuation-marker` (Prism) or `table-continuation` (highlight.js) (#796).
- Progress `[/]` and blocked `[!]` task markers receive distinct editor scopes; generated fenced language rules are current (#798).

**Full Changelog**: https://github.com/markup-carve/carve-grammars/compare/v0.1.20...v0.1.21

## [0.1.20] - 2026-10-24

Editor highlighting and table editing follow the latest definition-list and table rules.

### Fixes

- Definition lists in quoted footnotes and after list markers receive the correct scopes (#784).
- Table alignment defaults and marker spelling survive editor round trips (#788).
- The editor keeps a literal `: ` paragraph after a nested definition term and
  preserves a physical column's alignment behind a spanning header (#792, #793).
- TextMate highlights a lone `<` as a colspan marker in every padding form;
  empty left-aligned cells no longer serialize as `|< |` (#792, #793).

**Full Changelog**: https://github.com/markup-carve/carve-grammars/compare/v0.1.19...v0.1.20


## [0.1.19] - 2026-10-23

### Fixes

- Prism and highlight.js read a list marker under a paragraph line as lazy
  text that hosts no definition term: a `: ` line with no term above it, an
  empty marker line, or an indented line that no item continues (#780, #781).
- Prism and highlight.js scope a description at a footnote body's column
  below a deeper term, and count a tab in a footnote body from the body's
  column (#780, #781).
- highlight.js scopes a list after a leading blank line, where it scoped
  nothing and could take over a minute of CPU (#780, #781).

## [0.1.18] - 2026-10-23

### Fixes

- TextMate, Prism and highlight.js scope a lone `+` as the continuation
  marker only where the spec 0.1.11 column rule attaches it; any other `+`
  line reads as text (#753, #755).
- A `+` after quote prefixes needs one space after each `>`: `>+`, `>>+` and
  `>> +` read as text, also after a list marker (#759, #760, #761).
- Prism and highlight.js scope the first-block `+` of a quote opened on its
  own line in a list item (#764, #766).
- Prism and highlight.js scope a `:` description marker only at its
  definition list's column (#765, #766).
- Prism and highlight.js scope the first-block `+` of a quote held by an
  outer quote or nested several quotes deep, and before an unclosed fence at
  column 0, as carve-js reads it (#768, #769).
- Prism and highlight.js open an indented definition list only below an item
  or description whose column it reaches, also after a lazy item line, and in
  quoted lists after the `> ` prefix (#768, #770).
- TextMate scopes the `+` on a quote's marker line and a `:` at its term's
  column (#768, #770).
- Prism and highlight.js scope a quoted term hosted by a quoted list item or
  description (#772, #773).
- Prism and highlight.js read a list marker or description line under
  paragraph text as lazy text that hosts no indented term (#772, #774).
- highlight.js reads a term inside a column-0 description's paragraph as
  text, and a thematic break or attribute line ends the list (#772, #775).
- Prism and highlight.js count a tab to the next multiple of 4 when they
  align a description with its term, and a tab-indented term needs a host
  (#772, #776).
- Prism and highlight.js measure a tab after a two-column item or
  description from that container's column (#772, #777).
- Code fences opened on list, task and ordered marker lines highlight as
  blocks (#757).
- An attribute block glued to a `]` after an escaped `\[`, or to a `)` that
  closes no link destination, stays text (#739, #741).
- A valueless include option such as `@code` is scoped as an option (#744).
- Shiki keeps the padding around an include path outside its underline
  (#751).
- Tiptap mounts an empty line block with a placeholder paragraph, and a
  block appended after an unterminated fence stays a document sibling
  (#745).

### Improvements

- `csv` and `tsv` fences highlight separators, fields, quoted fields and the
  header row, through the new `textmate/csv.tmLanguage.json` and
  `textmate/tsv.tmLanguage.json` grammars and their `fence-languages.json`
  rows (#747, #750).
- TextMate scopes the leading `+` and `-` of a `{.diff}` language fence as
  inserted and deleted lines (#752).
- TextMate scopes the `kbd`, `abbr` and `time` span names in span
  attributes (#734).
- The Shiki themes give the continuation marker its own color (#754).

### Changed

- Requires `@markup-carve/carve` 0.1.13 and carries the Carve 0.1.11 spec
  corpus (#762).

## [0.1.17] - 2026-10-18

### Breaking

- Tiptap export rejects nodes, marks and document attributes that Carve cannot
  write. Pass `unsupported: "omit"` to retain the previous omission behavior
  (#730). Mark attributes without a Carve spelling follow the same rule (#731).

### Fixes

- Prism stops an unclosed fence at its nested container's closer (#727).
- Prism and highlight.js keep an unclosed fence from swallowing a following
  comment-only list item (#728).
- TextMate, Prism and highlight.js recognize empty link destinations and
  reference definitions (#726).
- Tiptap export omits the internal `carvePos` attribute (#729).

### Changed

- Pin the Carve 0.1.10 spec and carve-js 0.1.12. The corpus snapshots and
  conversion ledgers cover the new syntax, and an empty CSV or TSV table opens
  with an editable placeholder cell (#725).

## [0.1.16] - 2026-10-15

### Fixes

- TextMate: a closed code fence or `%%%` comment inside a `:::` container
  keeps a colon line of the container's width inside it, and the container
  ends at its own closer instead of the rest of the document showing as code.
  A nested container of the same width closes before its parent, and a bold
  run left open ends at a bare colon line. An unclosed fence in a container
  runs to the end of the document again, as it did before 0.1.15 (#720).
- highlight.js: a closed code fence longer than 32 KB ends at its closer
  instead of painting the rest of the document as code (#711, #713).
- Prism: a long run of spaces in a table cell or before an attribute block no
  longer takes quadratic time (#714).
- Prism: a line holding many `%%` runs is read once per line instead of once
  per run, so it no longer takes quadratic time. A table row starting with a
  byte order mark keeps its cell comments, and a `|` line that is not a table
  row ends its comment at the line end, as the parser does (#715).
- Prism: a lone `+` line is a continuation marker only under an open list
  item, footnote, quote or description, and a `+ ... |` line is a table row
  only directly under a row, as carve reads them. Elsewhere, such as at the
  start of a document, under a heading or table, or after a paragraph, both
  stay text (#721).
- Prism: a `+` line behind a `>` quote prefix is read the same way against
  the quoted lines above it, so a quoted `+` row continues the quoted row
  above it, and an indented `+` row continues an indented table only inside a
  list item or description (#723).

## [0.1.15] - 2026-10-14

### Fixes

- The editor model maps table continuation joins back to a space, as 0.1.13
  did. The `carveCellWrap` node, its `CarveCellWrap` export and the CarveKit
  option that 0.1.14 shipped by mistake are removed (#709).
- TextMate: an unclosed code fence inside a `:::` container ends at the
  container's closer instead of running to the end of the document (#708).
- An escaped character keeps the next construct closed: `\$` before a code
  span, `\:` before a symbol, `\{` before `{{` and an escaped closer before an
  attribute block stay text in all three grammars, and Prism and TextMate scope
  every ASCII punctuation escape (#707).
- highlight.js: a footnote definition's body gets inline highlighting instead
  of one symbol scope over the whole line.
- Prism and highlight.js: the `{empty}` sentinel of a footnote or description
  body is scoped as an attribute block.
- Prism and highlight.js: an unclosed code fence at column 0 is code to the end
  of the document or to its container's closer; a colon line of another width
  inside it stays code.
- TextMate: `: {.c}` outside a description list is text, not an attribute
  block.

## [0.1.14] - 2026-10-14

### Fixes

- Read an include option that butts directly onto the path or the section
  selector, so `{{ frag.crv#sec fmt=raw }}` and `{{ frag.crv fmt=raw }}`
  scope their options in all three grammars (#637).
- Editable quotes in the Tiptap editor render at document text contrast and
  keep the gap between their paragraphs (#639).
- The Tiptap bridge works with carve-js 0.1.11, which the `^0.1.9` range
  already installs: footnote references keep their labels instead of all
  becoming `note`, a raw block no longer gains a blank line on every save, and
  an ordered list keeps its default `.` delimiter so a converted list joins it
  (#680).
- The Tiptap writer keeps a table's separator row (`|---|:--:|`) instead of
  rewriting it as `|=` header cells (#680).
- Appending a block to a document whose footnote or link definitions sit on a
  list marker line no longer corrupts the authored source on save (#680).
- TextMate: `|< |` is an alignment marker on an empty cell, not a colspan; an
  editorial comment `{# ... #}` opened by `{# ` spans a line break even when its
  first line holds a `}` (#680).
- An include directive's padding is spaces only, in all three grammars: a tab
  next to `{{` or `}}` leaves the text literal, as the engine reads it (#680).

- TextMate: a leading `---` with no closer no longer turns the rest of the
  document into YAML; a column-0 line no YAML mapping starts ends the block (#698).
- TextMate: an unpartnered code span, inline math or literal closes on a
  matching backtick run on a later line instead of running to the paragraph end (#698).
- TextMate: a fenced code block inside a quote keeps its body verbatim, and
  quoted table rows, container fences and definition lists are scoped (#698).
- TextMate: list markers and `^ ` lines that continue a paragraph stay text (#698).
- TextMate: a quote opened on a list marker line and an inline footnote scope
  their inline markup, and an inline footnote may hold brackets (#698).
- TextMate: a `|` line without a closing pipe is a paragraph, not a table row (#698).
- TextMate: attribute blocks name their class, id, key, value and language parts
  without a nested `meta.attributes`, task markers carry `.unnumbered`, and a
  checkbox after `-{.c}` and a list opening a description body are scoped (#698).
- TextMate: an emphasis, highlight, strike, superscript, subscript or critic
  opener checks for a closer before scanning its body, so long lines of unclosed
  openers tokenize several times faster (#698).

- A braced emphasis span nests its own kind in all three grammars, so
  `*a {*b*} c*` scopes one bold run holding a nested one, and an empty `{**}`
  inside a run stays text instead of closing it (#673).
- Leave an attribute block glued after a delimited comment as text, so
  `*x*{% c %}{.k}` no longer scopes `{.k}` as attributes in any of the three
  grammars (#674).
- The Tiptap writer keeps the escapes an edited paragraph needs next to a marked
  run: a literal `{` before one (`\{*x*}`), a lone delimiter a later mark's
  delimiter would close (`\~a *x* b~`), and a literal `{,` that would open a
  subscript (#676).
- A `^ ` line below a quote made only of bare `>` lines is a paragraph, not a
  caption, in all three grammars, when the quote opens at the document start or
  after a blank line (#675).
- A `+` that is the whole content of a list item's, description's, quote's or
  footnote's first line (`- +`, `1. +`, `- [ ] +`, `-{.c} +`, `: +`, `> +`,
  `[^a]: +`) is scoped as the continuation marker in all three grammars. For a quote or a
  footnote, Prism and highlight.js require a flush-left line below it (#691).
- A heading title and a caption scope the full inline set (links, spans,
  footnotes, mentions, critic marks and more) in all three grammars, not only
  emphasis and code (#693).
- Link text, span text, extension content, definition terms and container titles
  and labels scope their inline markup in TextMate and Prism (#693).
- TextMate scopes the `{=format}` of a raw inline span, a math or literal sigil on
  a widened or unclosed backtick run, and an unclosed run inside a forced span; an
  unclosed run no longer swallows a `:::` closer line (#693).
- TextMate: a strong run cut by an inline comment (`*a %% c*`) stays text, and the
  forced strike's delimiters are named like the bare strike's (#693).
- TextMate: a fence closes on a longer run of its own character, as the engine
  reads it (#693).
- The Shiki themes color footnote, span, abbreviation, directive, extension,
  citation, literal, callout, label and front matter punctuation like other
  punctuation, and give citation keys, raw formats and figure-group fences their
  own colors (#693).
- A definition term and description body scope their inline markup in all three
  grammars, and the list ends at a paragraph after a blank line instead of
  swallowing it (#695).
- Prism: alternating unclosed braced openers on one line (`{*a {/b ...`) no
  longer take cubic time (#699).
- Prism: a closed code fence inside a quote keeps its body verbatim and scopes
  its fence and language (#699).
- Prism: an escape wins over the code span, tag, mention, autolink,
  cross-reference and braced opener it precedes (`\#tag`, `\{*a*}`) (#699).
- Prism: a list marker on a paragraph's continuation line, and a `^ ` line
  with no image, table, code, math, quote or figure group above it, stay text
  (#699).
- Prism: bare emphasis crosses one soft line break, a `|` line needs its
  closing pipe to be a table row, and a longer bare colon run inside an open
  container opens a nested one instead of closing the outer (#699).
- Prism: an inline note holds nested brackets, links and a soft line break; a
  fence info string scopes its title and label (#699).
- Prism: a container body and superscript or subscript no longer carry the
  `tag` or `important` alias, which stock themes painted purple or bold (#699).
- TextMate: a list stays open across a lazy line, so the marker after it is a
  list item again and an unclosed container inside the item ends there (#702).
- TextMate: a `^ ` line after a heading, a list, a `:::` container closer or at
  the document start is paragraph text, as the engine renders it (#702).
- TextMate: a code span, inline math or literal left open on a quote line runs
  on over the next quote lines to its closer or the paragraph end (#702).
- TextMate: a bare front matter block holding only a boolean, null or number
  stays front matter (#702).
- TextMate: a long line of unclosed `*` openers no longer rescans the line for a
  comment from every star (#702).
- Prism: tables, closed `:::` containers and definition lists inside a quote are
  scoped at any quote depth (#702).
- Prism: a closer candidate inside a code span, an escape, a link destination or
  an autolink no longer makes alternating unclosed openers slow (#702).
- highlight.js: a leading `---` with no closing dash line is a thematic break,
  not front matter running to the end of the document, and the closing `---` of
  typed front matter is scoped `meta` instead of as payload (#703).
- highlight.js: alternating forced openers with no closer (`{*a {/b ...`) no
  longer take seconds per line; the bare run checks for any closer first (#703).
- highlight.js: a list marker on a paragraph's continuation line outside a list
  item is text, and a `^ ` line is a caption only below a captionable host (#703).
- highlight.js: a bare colon fence closes only a container of its own width and
  opens a nested one otherwise, so a div's closer no longer leaves the rest of
  the document inside it (#703).
- highlight.js: a pipe-led line without a closing pipe is a paragraph with its
  inline markup, and table cells scope their inline markup (#703).
- highlight.js: link, span and reference text, extension content and inline
  footnotes scope their inline markup (#703).
- highlight.js: no rule refuses a match with `ignoreMatch()` in `on:begin` any
  more, which could make highlight.js skip text or loop; a `- ::: note` opener
  that folds into its item keeps its trailing comment as a comment (#703).
- The Tiptap bridge loads and writes a document's leading `***` or `___`
  rule with its marker, so two rules and a paragraph no longer come back as
  empty front matter; a task list keeps its attribute run on load, and Prism
  highlights an empty `---` / `---` front matter block (#650).
- The Tiptap writer drops empty list items (#654), escapes paragraph text that
  would read back as Carve syntax (#661), and keeps a line block's leading
  spaces ASCII after an edit (#666).
- Tiptap list commands convert a list's type in place instead of nesting it
  (#655), and toggling a list over mixed blocks keeps headings and nesting
  (#667).
- Typing `*x*`, `/x/`, `_x_`, `~x~`, `=x=`, `{^x^}` or `{,x,}` in the editor
  applies the Carve mark instead of the Markdown one (#659).
- The Tiptap loader reads the task-list class and the done task state (#668).
- The editor bridge loads a table `+` continuation row, mapping `cell_wrap`
  to the space it replaced instead of refusing the table (#701).
- TextMate: the block that closes a definition list keeps its scopes, and a
  table continuation row scopes its pipes and inline markup (#686).
- Prism and highlight.js no longer take exponential time on a line of
  unclosed bare delimiters (#696).
- The Tiptap writer keeps a table's attribute line, blocked `^` and `<` span
  markers, `+` continuation rows, a footnote reference's attributes inside link
  text and the combined `/*...*/` delimiter, and escapes a paragraph that
  starts like a row of blank cells (#706).

### Added

- The `fence-languages.json` export: one table of which grammar a fenced code
  block embeds for each info-string word, with the TextMate and sublime-syntax
  targets. Editor grammars that embed by a fixed list read it instead of keeping
  their own (#646).
- The TextMate grammar highlights a fenced code body with its language's grammar
  from `fence-languages.json`, a `=html` or `=latex` raw block with its format's,
  and a bare fence under `{.diff}` as a diff (#693).
- The highlight.js grammar highlights a fenced code body in the language its
  info string names when highlight.js has that language registered (inert text
  otherwise), the same for `=html`/`=latex` raw blocks and `{.diff}`, and scopes
  the language, title and label of the info string apart (#703).
- Done task items are muted in the editor and the checkbox takes the accent
  color (#665).
- A `::: >` quote fence keeps its form through the editor bridge, and a
  quote's attribute run loads (#669).
- The editor schema keeps a table's separator widths (#672).
- `./shiki/themes` exports the Shiki theme rules for browser highlighters
  (#687).
- Table markers are colored by meaning (header, span, separator) and TextMate
  scopes header-cell text as bold (#688).
- Heading, list and task markers inside a quote are scoped in all three
  grammars (#689).

## [0.1.13] - 2026-10-08

0.1.12 reached Packagist but never reached npm: the release gate refused the tag
because four merged fixes were cited nowhere, so the publish job did not run. A
version's source reference on Packagist cannot be moved, so this republishes the
same grammars under a new version rather than re-tagging. The code is identical to
0.1.12; only the changelog citations differ.

## [0.1.12] - 2026-10-05

This release fixes highlighting at logical line boundaries and inside list containers, and preserves named containers when their opener metadata is invalid.

### Fixes

- Use CR, LF and CRLF as logical line boundaries in Prism and highlight.js. Unicode line and paragraph separators remain content. Nested list headings keep their container scope (#615).
- Recover invalid metadata on named container openers and list marker lines while preserving their block content (#611, #613).
- Scope containers opened on list marker lines and bound metadata scanning. Preserve contextual heading boundaries (#610, #612, #614).
- Parse heading titles and caption content as inline runs. Preserve percent comments in quoted headings and captions, qualify quoted one-line blocks after checking their content, and keep Prism from rescanning verbatim spans after escapes in headings and captions (#600, #601, #602, #603, #604).
- Admit a digit-leading include section selector. Since carve 0.1.8 an include section is an `id_attribute`, so `{{ frag.crv #2024 }}` scopes as a selector in all three grammars (#625).
- Admit a digit-leading shorthand attribute id or class, which the spec spells as an `explicit_identifier`, so `{#2024}` and `{.2col}` scope as an attribute block (#627).
- Keep a quoted attribute value whole in Prism instead of tokenizing its contents as id, class or attribute names (#629).
- Write a collapsed Tiptap reference only when the label matches exactly, so an image with alt `logo` and a `[Logo]:` definition no longer serializes to an unresolvable `![logo][]` (#619).

### Spec and CI

- Update the pinned spec corpus to `05794807`, including table-body positional metadata coverage (#608, #599, #598, #588).
- Set timeouts on every CI job (#606).

## [0.1.11] - 2026-09-30

0.1.10 was tagged and withdrawn before it reached npm. The tag was visible on
Packagist for a few hours and no longer exists; everything it held ships here.

### Breaking

- The ProseMirror bridge keeps `non_breaking_space` as literal text and re-derives
  its source spelling on write. A tree stored under the old U+E000 marker now
  carries that character through the bridge as authored text, with no error and no
  version signal; reparsing the source is the only remedy. The shared schema map
  records the decision for engine bridges (markup-carve/carve#2337, #569).
- `tiptap/schema-map.json` gives `tag` its own entry, so a bridge resolving
  `carveTag` back to a Carve type reaches `tag` rather than `mention`. With it,
  `mention.pm` is the string `carveMention` where it was the array
  `["carveMention", "carveTag"]`. The map's `version` stays `1`; an engine that
  vendors it and special-cases `carveTag` can drop that workaround (#570).

### Fixes

- `serializeToCarve` keeps a run of consecutive `%%` line comments on
  consecutive lines. Each line is its own node and the serializer separated
  every adjacent pair with a blank line, so an editor round trip respelled one
  comment as several (#556).
- An unclosed pipe-led line no longer holds highlight.js table mode open into
  the paragraphs below it, an unclosed code span no longer spills a row past its
  source line, and an escaped final pipe no longer opens a continuation row. In
  Prism the delimiter color is limited to delimiter rows, so a body cell holding
  `-` stays content (#558, #559).
- `|< |` stays scoped as a colspan in TextMate while `|< span` stays an
  alignment marker (#560).
- A `%%%` fence folded into an inline run keeps `block` on the
  `carveCommentInline` node, where the converter and the schema each dropped the
  flag. The serializer still writes the `%%` line form, and now reports it as
  degraded and names the tail that spelling swallows, rather than storing a
  different document in silence (#572).
- Prism keeps a block marker's scope when a comment is all that follows it, so
  `# %% h` is a heading and `- %% h` a list item, which highlight.js and
  TextMate already had (#581).
- A trailing `%%` comment ends at the table cell in Prism, highlight.js and
  TextMate. Prism and TextMate ran it to the line end and swallowed every later
  separator; highlight.js bounded it but gave the cell text no comment scope
  (#582).
- Prism paints no container for a colon-fence opener that a trailing comment
  kills, so `::: note %% h` is scoped as the paragraph the engine renders. The
  comment on such a line is no longer highlighted, which is what lets the
  container rule refuse the line; `::: note "T" %% h` still paints (#583).
- Check table-comment openers before scanning row prefixes in Prism, and consume
  internal comment whitespace runs together to avoid repeated closing scans
  (#589).
- Preserve empty, blank and trailing-newline fenced code and raw payloads
  through editor serialization. Use Carve JS 0.1.9 for the bridge and refresh
  the complete specification corpus and projection-loss ledgers (#589).

### Improvements

- Table markup carries its own tokens on all three highlighters. Pipes take a
  muted boundary color, and header, span and alignment markers stay distinct
  from cell text. Prism and highlight.js consumers can opt into the matching
  colors through the new `./shiki/table-tokens.css` export; Shiki hosts get them
  from the theme. Horizontal and vertical alignment markers are scoped in
  TextMate as well (#557, #558, #560).
- `tiptap/schema-map.json` names a ProseMirror decision for `block_extension`,
  `directive`, `ruby` and `small_caps`, and CarveKit, the converter and the
  serializer build all four. `directive` is its own `carveDirective` node rather
  than an alias of `carveDiv`, so a bridge returning to the AST does not have to
  keep its own copy of the six directive kinds the schema enumerates (#561,
  #562).

## [0.1.9] - 2026-09-20

### Changed

- **Breaking:** a `carveSubstitution` node carries its halves as `old` and `new`, two arrays of inline nodes, in place of the `oldText` and `newText` strings. Both keys are required and an empty half is `[]`. A half holding emphasis, code or a reference keeps it now, where a string lost it. A consumer reading `oldText` / `newText` reads `old` / `new` instead, and a stored document written by an earlier version carries the old keys. Schema in markup-carve/carve#2095 (#466).

### Added

- The reserved include directive `{{ path #section @key:value }}` (PART 9 section 19, markup-carve/carve#291) scopes BY PART on all three surfaces: the path as a link/url scope, the selector as a section entity, and each option as a parameter name plus value. It used to shred into the constructs its own selector is spelled with, so `{{ ch.crv #intro }}` colored `#intro` as a hashtag (#403).
- Frontmatter quick fields are configurable. `CarveKit.configure({ carveFrontmatter: { fields: [...] } })` replaces the built-in `title` / `lang` / `author` / `description` list; a descriptor carries a `key` plus optional `label`, `placeholder`, `multiline` and a constrained `inputAttributes` allowlist, and an empty array renders the raw front matter editor alone. Omitting the option renders what it rendered before (#421).
- Reusable language-diff presentation helpers: a Shiki transformer (#414), its browser-safe entry point (#415), and a highlighter-agnostic DOM renderer (#431).
- Typed front matter payloads are highlighted, with the typed grammar delegated rather than re-spelled (#407, #408).
- CarveKit retains the non-rendered `carvePos` attribute on block nodes, and the schema map documents it for bridges that restore collected definitions to their authored position (#455).

### Fixed

- The manual performance sweep uses the median of seven interleaved timing pairs instead of failing on one scheduler stall. Linear and quadratic oracle workloads check both verdicts without relaxing the 3x cutoff (#423).
- A long run of spaces before plain text no longer takes quadratic time in highlight.js (#440).
- highlight.js reads the whole include-directive line for a closer OUTSIDE a quoted run instead of opening on any `}}` pair on it. A line whose only pair sits inside a terminated quoted run is no longer scoped as a directive, which is what TextMate and Prism already did (#419).
- The include directive's closer is the first `}}` outside a quoted run, on every surface (#418).
- A `}` inside a quoted include option value no longer ends the value (#413), and a quoted option value holding spaces is read as one value (#411).
- JSON front matter survives an edit through the metadata fields instead of being corrupted (#420).
- Bare emphasis, underline, strong, highlight and strike runs scope their content and find their closer the way the spec's executable grammar does, on all three surfaces. Measured on 52 shapes at carve `7bd6577`: TextMate disagreed on 27, Prism on 29 and highlight.js on 25, and all three now agree on every one (#473, #475, #476). A bold run also closes before a star, and opens before a brace only when that brace closes (#472, #474), and a braced span inside a forced emphasis, superscript or subscript is an atom the outer closer cannot reach into (#485, #486).
- `serializeToCarve` writes a glued emphasis mark in its forced form, so bolding part of a word no longer loses the mark (#484). It braces only the innermost mark around an empty code span (#453), and it reads the outermost mark past the ones a mount sorts ahead of it, so a run that has been through a real editor keeps its delimiters (#501).
- A link destination, its title and an autolink are opaque to a bare delimiter, so an emphasis run spanning one keeps its mark (#450). The opaque atom accepts only what the spec's productions accept (#454), a TextMate bold-italic body consumes an escape pair so an escaped bracket no longer starts a label (#457), and an escaped bracket opener is text in Prism (#460). An empty destination and a quote inside one follow the corpus at carve `ac1af6a` (#462, #464).
- An unclosed `{#` or `{%` inside a bold run is text, instead of a comment that takes the bold closer and colors to the end of the line (#461), and a critic comment holding a closing brace is scoped as one comment (#487, #490). The comment opener looks ahead for its closer before scanning the payload, so a document made of unclosed openers no longer pays the tempered scan at every one (#492).
- The highlight.js include opener requires the pad before `}}` and a path, which is what Prism and TextMate already required (#424, #434).
- An inline attribute block is syntax only where it attaches. With nothing to attach to, the braces are prose on all three surfaces (#467).
- A substitution splits only at an arrow outside code, math, a literal, a comment or an escape; with no such arrow the braces are a forced strikethrough (#471).
- A stock Tiptap `mention` node serializes by its id instead of vanishing (#477). Mention losses are reported under the keys and buckets carve-php and carve-rs use (#493), a sigil the producer left in the id is read past instead of doubled (#495), and an attribute on a mention or tag with neither an `id` nor a `label` is reported as dropped beside the node rather than going with it in silence (markup-carve/carve-php#2176).
- An empty code span survives the Tiptap bridge. The loader returned nothing for one, so its paragraph projected empty and a paragraph appended after it was dropped (#447). A bare closer also stops at a complete braced inline in Prism, highlight.js and TextMate (#445).
- A substitution's halves and a citation's parsed items stay out of the rendered HTML, where each entry became the string `[object Object]`. Reading that HTML back crashed the substitution's node view, and for a citation it wrote the stringified array into the Carve source as an authored attribute run (#504).
- An author's attribute run survives an HTML round trip. Seventeen node and mark types declared the key/value slot by hand, so Tiptap rendered the map itself and the pairs reached the DOM as `[object Object]`: `89-block-attribute-lines-2` came back without `key=val2`, and a link or image run was lost whole. Every one of them takes the slot from `attributeSlots` now (#506).
- An HTML read-back no longer invents an attribute run out of what a node rendered itself. Nine types collected their own rendered attributes, so a citation came back spelled `{raw="..." integral="false"}`, and the `aria-label`, `aria-labelledby`, `scope`, fence `title` and computed `style` the engines write turned presentation into source. Each type reserves what it renders, and `scope` is reserved on the header cell alone, so an authored `{scope=row}` on a row or a body cell survives (#507, #510). An authored pair whose name the node also renders, such as `{href=...}` on a link or `{title=...}` on an abbreviation, travels through the editor's own HTML in a `data-carve-reserved-kv` attribute instead of overwriting the node's own, so the link keeps its destination and the abbreviation its expansion (#519).
- Prism scopes a fenced code block's language word as `language class-name`. It carried the code body's class before, while TextMate and highlight.js already scoped it (#527).
- The editor's own HTML keeps more of a document through `getHTML()` and `setContent()`. An unresolved link reference stays a reference instead of becoming bare text, a resolved abbreviation no longer comes back with an authored `abbr` run, an aligned table cell no longer gains an authored `align` run, and a raw block stays a raw block instead of turning into a code block (#522, #531, #532). The converter unwraps a link nested inside a link to its text, as the engine renders it (#522).
- A code span inside another mark keeps that mark through the editor's HTML. CarveKit registers its own Code mark with no exclusions, since Carve lets any mark wrap a code span, and turns StarterKit's copy off, so applying code in the editor no longer strips the marks around it. `starterKit: { code: ... }` still configures the mark and `code: false` still removes it (#529).
- Every document the converter produces validates against the kit's schema. 203 of the 1740 corpus documents did not, so parsing the editor's HTML moved or dropped their content: a footnote's second block left the footnote, and a list item opening with a fence was emptied. A list or task item may open with any block or be empty, a footnote takes any blocks, a description and a div may be empty, and a term may stand alone. The converter gives an empty quote an empty paragraph and writes a mark nested in itself once (#537).
- Prism and TextMate read a lone `+` as a continuation marker, not a table row. Prism scopes it with a new `continuation-marker` token, and `table-continuation` keeps only the row form that ends in `|` (#523).
- A reference definition is scoped only where the line completes one, on all three surfaces, so `[a]: /u zzz` and a title after two spaces are prose. Prism scopes the title as `string` apart from the URL, highlight.js scopes the destination as `link` and the title as `string`, and Prism no longer scopes a footnote definition as a reference definition (#523, #533).
- The Tiptap entry declares every package it imports. Seventeen Tiptap extensions and the ProseMirror bundle were listed only as dev dependencies, so a consumer who installed the declared peers could not import `./tiptap`, and a strict pnpm install failed even with all of them present. They are optional peers now, with the other Tiptap peers' range, and the README lists the full set. The Shiki types package `shiki/diff` names in its typings is declared too (#541).
- A Shiki 4 project can install the package. The peer ranges for the Shiki themes and types packages stopped at 3, so npm refused the install with ERESOLVE; both accept `^2 || ^3 || ^4` now (#544).

## [0.1.8] - 2026-09-13

The include-directive scoping entry moved to the next release, because #403 merged after `v0.1.8` was tagged.

### Added

- Front matter now renders in Tiptap as a collapsible **Document metadata** card. Authors can edit common `title`, `lang`, `author`, and `description` fields or open the raw YAML/TOML payload for uncommon keys; updates are ordinary undoable editor transactions and preserve metadata the form does not know about.
- Preserved unsupported block and inline atoms expose their exact Carve source; footnotes, cross-references, and citations expose target pickers populated from the current document; abbreviation and link-reference definitions render as editable collapsible cards.
- Editor tables have explicit cell borders, header treatment, row striping, and selected-cell highlighting, while links use the theme's accessible accent states.
- Inline comments, literal inline content, and raw inline content are directly caret-editable in Tiptap: their payload now lives as child text instead of in `attrs.content`, and legacy stored ProseMirror JSON migrates on load without adding an undo-history entry (#404).
- Focused inline editing controls for mentions, tags, symbols, substitutions, math, citations, references, footnotes, and embeds (#404).
- Target navigation and clearer editor labels for definitions, captions, inline extensions, and empty marks (#404).

### Fixed

- Visual/Source tab buttons activate through semantic `click` events, so keyboard, touch, assistive-technology, and programmatic activation work alongside mouse input.
- Expanded definition and preserved-source editors use the host's raised/surface tokens instead of falling back to a white panel inside dark themes.
- Cross-reference pickers include generated heading IDs, picker actions have a clear primary/secondary hierarchy, and inline editors dock within small viewports.
- Tab bars expose their selected tab, use a single tab stop, and support Left/Right/Home/End navigation; inline editors identify themselves as labelled dialogs.
- Reference suggestions now render as a themeable searchable list instead of a browser-native datalist popup, with selected styling and Up/Down keyboard navigation.
- Code blocks place language selection in a compact, right-aligned footer after the editable code, without changing its width; Carve is included among the suggested languages.
- Table cells display inherited column alignment, including GFM delimiter-row alignment, while keeping inherited presentation separate from authored cell overrides.
- Editor blockquotes match the reader treatment, and task lists suppress redundant bullets while aligning checkboxes with their first content line.
- Block, inline, and editorial comments have distinct annotation styling so non-published author notes are clear in the editor.

- A non-space task state (`-`, `_`, `>`, `?`) survives a Tiptap load/save cycle instead of collapsing to `[ ]`. The bridge kept only `checked`; it now carries the engine's `list_item.taskState` onto the `taskItem` node and writes it back verbatim (#371).
- A blank line ends an unclosed bold run in the TextMate grammar. `repository.strong` is the only bare inline rule spelled `begin`/`end`, so an opener with no closer stayed open and `a *b c` coloured the next paragraph, the heading after it and the rest of the file. It stays `begin`/`end` deliberately - a TextMate `match` cannot cross a line break, and this is the one bare rule that reads `a *b` over `c* d` as one run the way the engine does. An opener with no closer in its own paragraph still colours to that paragraph's end (#393).
- A closer may not stand after whitespace in the highlight.js grammar. `bare_closer` requires a non-space in front of the delimiter, so the engine renders `a *b * d` literally and this grammar coloured it - on all five bare delimiters, since emphasis, underline, strong, highlight and strike share one helper. The nine braced constructs are unchanged: the engine does build `a {*b *} d`. The `empty-delimiters` snapshot had recorded the defect as correct and is regenerated (#392).
- The highlight rule's escape guard consumes the escape as a pair instead of counting the backslash run in a lookbehind. The old spelling was bounded at 32 pairs, so all three grammars refused a highlight the engine marks once a run reached 66 backslashes; the TextMate grammar also went inert in TextMate engines that decline a variable-length lookbehind, losing every highlight rather than one. Three shapes stay wrong and are pinned - `x =<== y`, `x =!== y`, `x =a== y` (#390).
- An escaped `=` no longer closes a highlight in any of the three grammars. `x =\= y` renders `x == y` with no mark - the escape makes the character literal - and every grammar closed on it and coloured a run the engine does not. The body may now step over an escaped delimiter as well, so `a =b c\= d= e` reaches the real closer beyond it. The generated sweep grew a backslash, from 1,555 documents to 2,801, which is what made the family visible (#385).
- A bold-italic body may hold the other order's delimiter in the TextMate and Prism grammars. The engine reads `a /*b*c*/ d` and `a */b/c/* d` as combined runs; each body was a run of anything but the closer's own first character, so both were declined and came back plain bold. The canonical body admits any asterisk that does not start the closer; the mirrored one admits a slash only between two word characters, and its opener now refuses a star followed by a star or a space. The measurement behind the asymmetry is at the rule in both grammars (#382).
- The Prism grammar reads an escaped flank the way the engine does. `a \!=b c= d` marks `b c` - the escape makes the `!` literal, so the `=` after it is an ordinary opener - and `a \=b c= d` marks nothing, because the `=` itself is escaped. The bare-highlight opener's lookbehind saw the character and not the escape, so it refused the first three and took the fourth (#380).
- The braced en dash `{--}` is scoped as smart typography in all three grammars, not as a CriticMarkup deletion. It reached the deletion rule as `{-` plus an empty body, so the run was coloured and said the document held a deletion where the engine renders an en dash. A deletion now needs one body character; `{- -}`, `{---}` and `{----}` are unchanged (#378).
- The mirrored bold-italic nesting `*/x/*` reads as bold-italic in the TextMate and Prism grammars. The engine renders it exactly as `/*x*/`; only the canonical order had a rule, so the mirrored one came back a bold run holding two literal slashes (#375).
- A bold-italic body must be non-space at both ends in all three grammars. `a /*b */ c` is an italic run holding literal asterisks, and each grammar read it as one combined run (#375).
- The TextMate grammar scopes `!=`, `+-`, `(c)`, `(r)` and `(tm)`. Its smart-typography rule carried fourteen alternatives where the Prism and highlight.js grammars carried nineteen, so five runs the engine renders were left uncoloured (#374).

## [0.1.7] - 2026-08-28

### Fixed

- A tab marked with bare `{selected}` now remains selected when wp-carve, carve-wysiwyg, or another consumer loads through the Carve AST. Bare attributes carry an empty-string value, so the bridge now checks for the key instead of treating its value as a boolean (#366).

### Changed

- Advanced the pinned Carve specification corpus from `b5b603d` to `9e40f98`, bringing the grammar and visual-editor gates onto the latest source-position and definition-body cases (#367).

## [0.1.6] - 2026-08-28

### Fixed

- Editing a source-sensitive Tiptap document no longer discards its authored columns, blank-line ownership, delimiter choices, escapes, or marker placement. The loader now records the canonical projection as a merge base and the serializer applies structured edits to the authored source with editor-wins conflict handling. Unchanged documents remain byte-identical, and the full 1,538-document corpus is covered without a whole-document opaque fallback.
- Abbreviation definitions and definition-resolved abbreviation uses are native Tiptap nodes and marks instead of opaque source atoms. An abbreviation semantic span can also keep companion ids, classes, and key/value attributes in its one authored attribute run.
- Numbered figure-caption placeholders (`#`) are editable caption text rather than opaque inline atoms; the rendered number remains correctly treated as a resolution artifact.
- The Tiptap serializer keeps a shared outer emphasis delimiter open across nested marks, so `*bold with /italic/ inside*`, `/italic with *bold* inside/` and `_underline with *bold*_` remain balanced instead of duplicating the outer delimiter around each ProseMirror text node (#362).
- Empty definition descriptions serialize as the canonical `: {empty}` form and stay glued to a following term, preserving the description boundary through an editable round trip.

### Changed

- The pinned Carve spec corpus advances from `e3b0333` to `b5b603d`, adding 60 documents across 12 recent definition-body, continuation-marker, invisible-line and unresolved-image categories. Prism and highlight.js carry reviewed goldens for every new document, and the Tiptap coverage ledger records which projections remain source-position dependent.

## [0.1.5] - 2026-08-27

### Added

- **Tab sets and code groups are editable as widgets.** Both render an interactive bar: click a label to switch, double-click to rename, `+` to add, `×` to remove (refused on the last panel), `‹`/`›` to reorder. A code group had no bar at all before this, so its per-block `[label]`s were invisible and it rendered as a plain stack of code blocks; a tab set had one that could only switch. Switching still dispatches nothing - it sets `data-active` and the stylesheet does the rest - so moving between panels never marks the document dirty. The other four are ordinary undoable edits.

  A code group deliberately stays a plain `carveDiv`: giving it node types to mirror the tab-set shape would change what the serializer sees for a change that is only about presentation, so the document shape and the round trip are untouched.

- **A `tiptap/editor.css` export** - the stylesheet the bars need. It is not decoration: switching is only an attribute, so without it every panel shows at once and clicking a label appears to do nothing. It shipped nowhere before, so wp-carve wrote its own copy of the tab-set rules and every other consumer had an inert bar. Reads carve-css tokens when present, falls back to literals otherwise.

### Fixed

- A bare `=` that begins or ends a smart-typography pattern opens no highlight in any of the three grammars. `Not an arrow: key => value stays literal, and p <= q is a comparison.` (corpus 386) scoped the whole sentence as one highlight: the `=` of `=>` opened and the `=` of `<=` closed it 48 characters later, where the engine renders no mark at all. `<=b c=`, `>=b c=` and `!=b c=` were the same defect on the comparisons (#325).
- highlight.js no longer scopes an empty highlight over a doubled run. `==x==`, `==doubled==` and the `==` of the `==>` arrow each opened and closed on the two delimiters of a run the engine renders literally, so `==>` colored as a highlight plus a stray `>` rather than as one arrow (#325).
- The TextMate grammar scopes the canonical doubled arrows (`-->`, `<--`, `<-->`, `==>`, `<==`, `<=>`) as one arrow. Its typography alternation listed only the single runs and matched them first, so `-->` scoped as an en dash plus a stray `>` - the defect Prism and highlight.js shed in #282, one surface over (#324, #326).
- highlight.js scopes a cross-reference with auto text (`</#id>`). It had no rule for one and the id was not left alone: the tag rule claimed `#id`, so every crossref scoped as a hashtag - the defect Prism carried until #308, one surface over (#317).
- highlight.js scopes a reference image (`![alt][ref]`) and a collapsed one (`![alt][]`) as images. Both fell through to the reference-LINK rule, which matches from the `[` and left the `!` as prose (#317).
- highlight.js scopes the combined bold-italic delimiter as one run. The emphasis rule already matched it, so it scoped italic and not bold (#317).
- highlight.js scopes `{=text=}` as a highlight, braces included. The bare `=text=` rule claimed the inner delimiters as a side effect and left the braces as prose, so the fifth braced spelling had no rule of its own where the other four do (#317).
- A `{% ... %}` comment and a `{# ... #}` editorial comment spanning a line break are one comment in TextMate. Both were line-bounded `match` rules, so a comment written across a break was not recognized at all and the markup inside it colored - 144 of 469 and 87 of 286 generated documents. Prism and highlight.js were given the multi-line reading in #312; this is the same fix on the TextMate side (#307, #320).
- An unpartnered verbatim run is a code span to the end of its paragraph in TextMate, as it is in the engine and in Prism, instead of leaving the rest of the paragraph live markup (#307, #320).
- TextMate and Prism scope a reference image (`![alt][ref]`) and a collapsed one (`![alt][]`) as images. Both fell through to the reference-LINK rule, which matched from the `[` and left the `!` as prose, so the alt text carried a link's scope (#307, #308).
- Prism scopes a cross-reference with auto text (`</#id>`). It had no rule for one, and the id was not left alone: the tag rule claimed `#id`, so every crossref colored as a hashtag, and a line carrying two of them colored the run between them as emphasis (#308).
- TextMate scopes `{=text=}` as a highlight. A rule for a CriticMarkup highlight, which Carve does not have, sat in front of the real one and claimed it under `markup.highlight.critic.carve` (#307).
- Prism closes a fenced code block the way PART 9 §2 states it - the same fence character at a length at least the opener's, at the opener's own column. `~~~` closed by `~~~~` was no block at all, and a run indented past the opener ended one early, so in both cases the payload's markers colored as markup (#312).
- An unpartnered verbatim run is a code span to the end of its paragraph in Prism, as it is in the engine, instead of leaving the rest of the paragraph live markup. A closing run must also be the WHOLE run, so a span no longer ends on half of a wider one (#312).
- A `{% ... %}` comment spanning a line break is one comment in Prism, and a `{# ... #}` one is in highlight.js. Both guards were line-bounded, so a comment written across a break colored the markup inside it (#312).
- An unpartnered backtick run in highlight.js stops at the paragraph break instead of scoping the rest of the document as code (#312).
- highlight.js keeps a fenced code block's payload inert. The opener and the closer were two independent single-line rules with nothing between them, so the body was handed to the full mode list: corpus 11-fenced-code-15, a document whose content reads `# not a heading` and `*not bold*`, was highlighted as a heading and a strong. The delimiters keep their `keyword` scope and the body is now `code` (#309, markup-carve/carve#1239).
- highlight.js recognizes the fence openers the engine accepts - ```` ```c++ ````, ```` ```text/html ````, a digit-led language, a `"title"` or a `[label]` after the language, and the raw ```` ```=html ```` block - each of which fell through to the inline code rule with its body live. The opener also stops at the end of its own line rather than taking the first line of the payload with it, and a closer longer than its opener closes the fence, as PART 9 §2 says it does (#309).
- Nine more braced inline constructs (`{~` `{-` `{+` `{^` `{_` `{=` `{,` `{/` `{*`) are linear instead of quadratic in both Prism and highlight.js. 48 KB of one opener took up to 1.9 s and now takes at most 43 ms; every construct moved from x4 to x2 per doubling. Highlighting is unchanged on all 1325 corpus documents and on the bodies that hold a non-closing delimiter, such as `{/a/b/}` (#300).
- Prism no longer scans to the end of the line from every position on an unclosed `{%` inline comment, so a document made of `{%` openers is linear instead of quadratic: 48 KB of them took 312 ms and now takes 9.5 ms. Highlighting is unchanged on every corpus document (#298).
- An unclosed `%%%` comment fence opened on a list item's marker no longer makes Prism and highlight.js backtrack exponentially: `- %%%` followed by a couple of dozen ordinary indented lines took hundreds of milliseconds and a thirty-line one did not finish, which hangs any page highlighting untrusted Carve. Flat at 2000 lines now, with highlighting unchanged (#294).
- Prism and highlight.js answer the `crv` fence word, so a ```` ```crv ```` block highlights on every surface this package ships rather than under Shiki alone. Prism also keeps `carvemd` and Shiki keeps `Carve` (#290).
- Prism and highlight.js scope the canonical doubled arrows (`-->`, `<--`, `<-->`, `==>`, `<==`, `<=>`) as one arrow instead of an en dash plus a stray `>`, and `=>` alone is no longer an arrow (#282, markup-carve/carve#1442).
- A hyphen run that opens a word after whitespace is a command-line flag in both highlighters: `--oneline` stays literal, while `1--10`, `Mon--Fri` and `a -- b` remain en dashes (#282, markup-carve/carve#1443).
- `package.json` is in `exports`, so the installed version can be read back through the package specifier instead of throwing `ERR_PACKAGE_PATH_NOT_EXPORTED`. Only that file is opened at the package root; every other path stays refused (#288, #287).
- The `empty-span-and-editorial-marks` wire fixture no longer spells an empty `{++}` or `{--}`, shapes no Carve source produces now that an empty brace pair is text. `carveEmptyMark` and the schema map are unchanged (#285).

### Changed

- TextMate scopes a table alignment run only when it is horizontal-first with a vertical partner (`<^`, `>v`); a lone `^` or `v` and a vertical-first pair (`^<`, `v>`, `~>`) stay ordinary cell content (#273, #277, #281).
- The Carve engine is an ordinary registry range (`^0.1.4`) instead of a pinned carve-js commit. Installing 0.1.4 cloned the engine over git, which skips npm's integrity check, needs git and GitHub reachability at install time, and stops tracking engine releases (#276, #274).

## [0.1.4] - 2026-08-18

### Breaking

- Carve attributes on stock ProseMirror nodes carry a `carve` prefix
  (`carveRef`, `carveDelim`, `carveOlType`, `carveHeader`, `carveKeyValues` and
  friends). A ProseMirror document stored by 0.1.3 or earlier is not read at the
  old keys (#236).

### Added

- A framework-independent `<carve-editor>` Web Component from
  `@markup-carve/carve-grammars/editor`, with declarative content, programmatic
  updates, `readonly`, `defineCarveEditor()` and a `carve-editor::part(editor)`
  hook (#209).
- TypeScript declarations for the root, `/tiptap` and `/editor` entry points,
  with a downstream-consumer compile in CI (#208).
- `carveToProseMirrorWithReport(source, options)`, so the bridge reports what
  the editor model could not hold: `preserved` (kept as exact source) and
  `degraded` (text survives, node does not) (#237).
- Semantic language attributes: `{:TAG}` and `{:}` highlight in Prism and
  highlight.js and survive the Tiptap HTML and AST paths (#213); TextMate
  accepts them, and the construct joins the shared sweep inventory that had let
  the gap ship green (#214).
- Composite figures are their own construct in all three grammars - a bare
  `::: figure` opener is a figure group rather than an admonition (#223,
  markup-carve/carve#1215).
- A composite figure is a node the editor holds: `CarveKit` registers
  `carveFigureGroup`, and opener, panels, closer and group caption round-trip
  (#225, markup-carve/carve#1122).
- `CarveKit` registers every authored Carve construct; ten node types leave the
  schema map's unmapped list, matching carve-php's bridge (#221,
  markup-carve/carve-php#1266).
- Eleven map-declared nodes are actually built rather than loading as opaque
  source atoms, including `carveInlineNote` with editable content and a new
  `carveInlineExtension` for the general `:name[content]` form (#235).
- `tiptap/wire-fixtures.json` pins 30 sources to the exact ProseMirror document
  a bridge must produce, and `schema-map.json` publishes attributes rather than
  only node names (#236).
- `carveAttrOrder` carries an attribute run's authored order, and `carveTight`
  records whether a list was written loose or tight (#236, #241).
- `aliasOf` in `tiptap/schema-map.json` names the owner when two Carve types
  share a ProseMirror name, so a sorted-map reader stops routing every labelled
  div down the admonition path (#224, markup-carve/carve-rs#993).
- `carveToProseMirror(source, { parse })` passes options through to the engine,
  so extension-gated constructs can load at all (#235).
- `{% … %}` delimited inline comments in Prism, highlight.js and TextMate,
  preserved by the Tiptap serializer, plus a CI gate that validates spec section
  citations against the pinned spec revision (#268).

### Fixed

- A quote's caption is a figure caption again (`carveFigure` + `carveCaption`)
  and survives an edit, following the withdrawal of `block_quote.attribution`
  in markup-carve/carve#1213 (#218, #220).
- A block opened on a list item's or block quote's marker line stays at the
  marker: a quote in all three grammars (#261), a `%%%` comment fence whose body
  stays hidden (#244, #246), and a fenced block in the serializer (#268).
- An unterminated `%%%` run no longer greys out the rest of the document in
  highlight.js; it degrades to a line comment as PART 9 section 28 requires
  (#262).
- A list marker glued to a language attribute (`-{:fr} item`) is still a list
  marker in Prism and highlight.js (#216).
- The `{:TAG}` language attribute reaches the editor, not only the highlighters:
  the bundled engine pin moves onto a commit that parses it (#217).
- A label closes at the MATCHING bracket in all three grammars, so
  `![t[z]](/i.png)` is highlighted and an unbalanced `[t[z](/u)` is not (#227).
- A container's closing fence no longer opens a phantom container in
  highlight.js, which had cost mode precedence for every construct sharing a
  div's opener (#223).
- No grammar rule scans to the end of the document any more. The citation body,
  bracket labels, link destinations, reference labels, autolinks, critic
  comments, footnote references, inline notes, fence info strings and inline
  code spans are bounded in Prism and highlight.js, moving nine opener shapes
  from quadratic to linear in document length (#228, #229). A construct longer
  than its bound stops being highlighted rather than being highlighted slowly.
- `carveDiv` records whether the author wrote a class or an admonition kind, and
  a container's `{#id}` and key/values are written back at all (#239).
- The bridge hands back the attribute run the author typed: `` `code`{.cls} ``
  keeps its run, a fence title is no longer also written as an attribute line,
  and a mark with no content (`[](https://example.com)`, `[]{.a}`, `{++}`,
  `{--}`) loads as a `carveEmptyMark` atom instead of vanishing (#241).
- An inline atom inside a mark keeps the mark, so `*:rocket:*` and
  `[see </#H>](/u)` stop losing the emphasis or moving the atom out of the link,
  and an authored attribute run survives on every construct that takes one
  (#235).
- highlight.js highlights document-start front matter and keeps malformed typed
  openers literal; TextMate scopes standalone multiline attribute blocks and
  bracketed span text rather than only its trailing attributes (#269).
- Table cell attributes serialize after their kind and alignment markers, and
  nested-list attribute lines indent to the parent content column (#266, #267).

### Changed

- The spec corpus pin moves from carve `c19d1a4` to the `22f7f47` freeze:
  892 to 1259 documents, 288 to 365 categories, every added category classified
  rather than regenerated (#250, #257, #264).
- The bundled `@markup-carve/carve` engine pin moves to carve-js `2dc3232e`,
  83 commits forward. Both projection ratchets moved in both directions:
  the source envelope 337 to 329 (18 in, 26 out) and the mounted projection
  240 to 239 (24 in, 25 out) (#263).
- Highlighter construct coverage: highlight.js 170 of 170 applicable, TextMate
  172 of 172, Prism 170 of 170. The only deliberate skips left are the two
  container-column reference-definition cases in the line-based engines (#269).
## 0.1.3 - 2026-08-10

### Fixed
- Tiptap's editor-shaped footnote reference and definition HTML now outranks
  the generic Superscript and ListItem parsers, so a getHTML/setContent cycle
  keeps them as footnotes instead of superscript text and an ordinary list.

### Changed
- **A preservation-mode load is lossless, and a document that cannot be written
  back exactly now arrives as one opaque block** (#171). `unsupported:
  'preserve'` promised that a load/save pass keeps the document and only
  enforced half of it: a construct with no rich mapping became a
  `carveUnsupported` atom, but a construct that HAD one was trusted to write
  back unchanged. Many do not. A list item's content column, a marker
  lookalike, a table's filler cells and other source-sensitive shapes normalize
  on the way out, so the editor handed back Carve that parses to a different
  document than the one it loaded. Silent alteration is the worst outcome
  available in this position, because nothing downstream can tell that it
  happened - the same reasoning that made an invented `{.class}` worse than a
  dropped one.

  The loader now serializes the rich document it just built, reparses it, and
  compares it against the AST it started from with positions, orders and the
  other volatile fields normalized away. On any difference - or on a throw from
  either step - it returns the whole source as a single `carveUnsupported`
  atom, and `serializeToCarve` short-circuits that exact shape straight back to
  its source instead of sending it through the block joiner and the edge
  trimmer, which is what would corrupt precisely the whitespace-sensitive
  documents the fallback exists for. All 281 corpus categories over 856 files
  are load/save lossless now, with 148 still keeping structured or source-local
  conversion.

  **This changes what a lossy document looks like to a consumer.** Such a
  document used to load as rich, editable nodes and write back subtly altered;
  it now loads as one opaque block and writes back byte-for-byte. An
  application built against the old behavior loses the editable tree for that
  class of input and gains an exact one, which is the trade the mode's name
  always claimed. Which documents are in the class is inspectable rather than a
  surprise: `tests/lib/coverage.js` keeps the 133 structured-conversion reasons
  as a fallback matrix, and the README states the contract. The default
  `unsupported: 'throw'` mode is untouched.

### Added
- **`CarveHeading`, a tiptap heading node that keeps the attributes the author
  wrote** (#170). `{#intro .lead lang=en}` on a heading survived as far as the
  converter and no further: tiptap's stock heading models `level` and nothing
  else, so an id was written onto a node whose schema had no slot for it, and a
  class or any key/value pair sent the whole heading to the
  `heading-with-attrs` fallback. An authored attribute run is the only way
  Carve gives a heading an id that can be linked to, so losing it is not a
  cosmetic loss. The new extension declares `id`, `class` and `keyValues` as
  real schema attributes, and it promotes the shared corpus categories for
  heading attributes, including
  `only-the-id-hoists-to-the-section-wrapper`.

  `CarveKit` registers it in StarterKit's place, so a consumer configuring the
  kit gets it without asking. `heading: false` opts out and `heading: {...}`
  configures it, matching every other node the kit swaps. A consumer that
  registers its own heading extension alongside `CarveKit` must now pass
  `heading: false`, since tiptap rejects two extensions under one name.

  The `id` attribute deliberately does NOT parse from HTML. Rendered Carve puts
  a GENERATED id on a heading inside a section wrapper, and HTML does not record
  whether an id was authored, so importing one would write `{#slug}` into a
  document that never carried it - an invented attribute, and worse than a
  dropped one for the reason above. Source conversion sets the attribute
  directly, and it is the only path that knows the answer.

### Fixed
- **Mounting the structured document in Tiptap no longer loses common authored
  metadata.** The real Tiptap 2 and 3 lifecycle now retains link titles, image
  attributes and reference metadata, paragraph/list/quote/rule attributes,
  span key/value attributes, div ids/key-values/labels, table row/cell
  attributes, inline-footnote source, and the required separator before an
  inline comment. Adjacent ProseMirror runs carrying one link or span serialize
  back as one construct. The mounted-corpus render-equivalence ratchet improves
  from 671/892 to 729/892.

- Tiptap documents no longer receive invalid empty text nodes from zero-width
  parser leaves, and an absent tab label that the editor schema materializes as
  `label: ""` no longer writes an authored `{label=""}` attribute.

- **An inline attribute block no longer scopes across a newline** (#164). A block
  glued to an inline construct pads and separates with `opt_ws` - "spaces/tabs
  only, no line breaks" (markup-carve/carve#897) - and only a standalone
  attribute LINE crosses a newline, through `attr_separator`'s continuation.
  Prism and highlight.js served both roles from one `\s`-separated pattern, so
  `*x*{.a` + newline + `.b}` coloured as an attribute block where every engine
  renders it as prose.

  The two roles are now two branches of the same token. The line-anchored one is
  a LOOKBEHIND that does not consume the indentation, so the match still starts
  at the `{` and token boundaries are unchanged everywhere the decision is
  unchanged - which is why exactly one corpus document moves, the one that should
  (`253-an-inline-attribute-block-does-not-span-lines-but-an-attribute-line-does`).
  Anchoring with `^` and the `m` flag is the wrong tool here for the reason
  already recorded on the hard-break rule: Prism applies a pattern to the
  remaining text chunk, so `^` matches at a chunk boundary rather than a line
  start.

  The TextMate grammar is untouched. It got the reported case right by accident -
  its attribute rule is single-line, so it also misses the standalone multi-line
  block, which is the other direction of the same bug. That is recorded as a skip
  on the new inventory entry rather than fixed here.
- **An empty attribute block no longer comes back from the tiptap serializer as
  a class named `class`** (#159). `[x]{}` and `[x]{ }` are valid Carve - an
  empty block is the explicit "make this a span" hook and yields a bare
  `<span>` - but the serializer wrote them back as `[x]{.class}`, so a document
  that passed through a tiptap editor gained a class it never had. The invented
  name was a fallback: a span mark has to write something after `[text]`, or
  the brackets stop being a span on the next parse, and the fallback filled the
  gap with `{.` + the mark's class + `}` even when there was no class to write.
  The empty block `{}` is what that position wants, so `[x]{}` now round-trips
  exactly. Dropping an attribute loses information; inventing one is worse,
  because nothing downstream can tell that it was invented.

  A span whose only class is `custom` still writes `{.custom}`. That string is
  CarveSpan's schema default, so at the serializer an editor-created span and an
  authored `[x]{.custom}` are the same object - only a schema change could
  separate them, and it is not this fallback's call to make.
- **A file that begins with a UTF-8 byte order mark keeps the highlighting on
  its first line** (#154). The mark is neither a space nor a tab, so it sat
  between the line start and the marker and defeated every line-anchored block
  opener in all three grammars: a heading, thematic break, list or task marker,
  quote marker, fence, div, table row or continuation, caption, definition term,
  abbreviation, reference or footnote definition, comment and front matter all
  lost their scope on line 1, and some degraded worse than that - a fence opener
  was claimed by the inline code rule in Prism and highlight.js, and a front
  matter `---` by the smart-typography rule in TextMate.

  A mark at the start of a document is not content (spec: "Line endings and a
  byte order mark"), and every engine strips it. The allowance is deliberately
  restricted to the document's start: a mark on any later line is an ordinary
  zero-width character that opens nothing in carve-rs and carve-php. Since every
  rule anchors with `^` under a multiline flag, the three grammars each needed
  their own document-start assertion - `(?<![\s\S])` in Prism and highlight.js,
  Oniguruma's `\A` in TextMate - which is written up in the README under "One
  rule, three spellings: a leading byte order mark".
- **An indented fence, blockquote or abbreviation definition at document level
  is no longer highlighted by the TextMate grammar** (#138). Carve opens a
  block at column 0, or at an enclosing container's content column - nowhere in
  between, so ` > q`, ` *[HTML]: HyperText` and an indented fence are all
  paragraphs at the top level, and below every open content column they are
  item text (the corpus 178 shape). Following `heading` (#149), the
  `fenced_code`, `blockquote` and `abbreviation` rules are now anchored at
  column 0, with `fenced_code_in_container`, `blockquote_in_container` and
  `abbreviation_in_container` carrying the indented forms - reachable only
  through `container_blocks`, so a fence, quote or abbreviation at a list
  item's content column highlights exactly as before.

  The Prism and highlight.js grammars keep their `^[ \t]*` anchors and are
  unchanged. They have no container model, so tightening them would stop
  highlighting every legitimately indented construct inside a list item or a
  block quote rather than only the invalid top-level one. That divergence is
  deliberate and is now written up in the README under "Where the three
  grammars deliberately differ", with a matching note in each engine grammar.
- **A colon in an attribute key no longer scopes as an attribute block in the
  Prism and highlight.js grammars** (#135). Both built their block from
  `[A-Za-z_][\w:-]*`, so `[x]{a:b}`, `[x]{a:b=v}` and `[x]{xmlns:x=y}` coloured
  as attributes on lines carve-js renders as literal text - `[x]{a:b}` is
  `<p>[x]{a:b}</p>`, braces and all. The damage was not only the brace run:
  once the payload read as attributes, the preceding `[x]` was claimed as a
  span (Prism) or a link label (highlight.js), so a line of prose came out
  looking like a resolved construct.

  An attribute name is the grammar's `identifier` production - a letter or `_`,
  then letters, digits, `_` and `-` - and PART 9 §14 makes one invalid name
  enough to leave the whole block literal. The TextMate grammar in this
  package already spelled it that way, as did both files' own list-marker
  guards, so the two engine grammars now agree with the third, with carve-js,
  and with the comment each file already carried. A colon belongs to the value
  grammar rather than the key, so `[x]{k=a:b}` and `[x]{k="a:b"}` are still
  attribute blocks; `{2=v}`, `{-a}` and `{#-id}` are unaffected and stay
  literal as before.
- **An abbreviation definition inside a div no longer scopes as a definition,
  and a tag inside a heading's literal trailing brace run now scopes as a
  tag** (#125). Two unrelated gaps in the shared grammars:

  In all three grammars, the div/admonition rule matched only its own
  delimiter LINE, leaving the body wide open to the full top-level pattern
  set - which incorrectly let `*[HTML]: Hyper Text` scope as an abbreviation
  definition inside `:::`/`:::`, even though PART 9 recognizes abbreviations
  at document level only (the sibling list-item and blockquote cases already
  read correctly, but only by accident of their own line mechanics, not
  because either detects the container). The div/admonition rule is now a
  real begin/end span (TextMate, highlight.js) or a backreferenced multi-line
  pattern (Prism), closing on an exact colon-run length match per PART 9's
  fence-depth rule, with everything else that already worked inside a div
  body - headings, nested divs, lists, blockquotes - unaffected; only
  `abbreviation`/`abbreviation-definition` is excluded from the body.

  Headings applied no (TextMate) or only a narrow emphasis-only (Prism,
  highlight.js) set of inline patterns to their own text, so `#id` inside a
  heading's literal `{#id .cls}` (headings take no trailing attribute block,
  so the brace run was already correctly left unscoped as attributes) got no
  tag scope either. Headings now recognize a tag inside their own text,
  narrowly - not the full inline set - and specifically exclude a `#`
  immediately after `</` so a heading cross-reference (`</#id>`) is not
  mis-claimed as a tag.

  As a side effect of the div fix, an admonition's own type word (`note`,
  `tip`, …) now gets `class-name` scope in Prism where it previously fell
  through unscoped - a pre-existing ordering gap the restructuring
  incidentally closed.

- **A bullet glued to an attribute block is a marker, and both marker rules now
  validate the payload** (#126). The ordered rule learned the glued form in #85;
  the bullet rule beside it never did, in any of the three grammars, so
  `-{#x} item`, `*{.c} item` and `-{title="a}b"} item` went uncoloured on lines
  that ARE list items. Four corpus documents already pinned the shape and were
  snapshotting the wrong answer - `90-list-item-attributes`, `-4`, `-5` and
  `172-attribute-braces-on-a-list-item-marker-line` - which a snapshot cannot
  report, since it pins whatever the grammar does.

  Copying the ordered guard verbatim would have REGRESSED
  `90-list-item-attributes-6`: `-{+a+} text` is a paragraph, because `{+a+}` is
  an insertion span rather than attributes, and a guard accepting any
  brace-delimited run colours the `-`. So the guard now requires valid attribute
  syntax, and both branches share it - the ordered rule had the same hole,
  unpinned only because no corpus document writes `1.{+a+} text`. Identifiers are
  strict (PART 9 §14) and admit no colon, matching carve-js and the TextMate
  grammar; Prism's and highlight.js's own standalone attribute rules still
  admitted one at the time, which #135 below closes.

  Known limitation, unchanged and shared with every Carve TextMate grammar: the
  checkbox after a glued block (`-{.c} [x] done`) is not scoped, because
  `task_item` runs first and has no glued branch. The bullet is scoped. The guard
  is a lookahead rather than a consuming group, so the attribute rule keeps the
  block - consuming it is the failure mode recorded in #85.
- **A mixed-case roman run is not an ordered marker.** All three grammars spelled a
  roman run as one class, `[ivxlcdmIVXLCDM]+`, which matches any mixture of the two
  cases - so `Vim. text`, `Mix. text` and `Ix. text` coloured as lists where carve-js
  renders paragraphs. Those are exactly the shape of a word starting a sentence,
  which is the risk the rule's own comment was written to avoid: it names `Note.` as
  the case to keep literal, and `Note` happens to fall outside the class while `Vim`
  does not. A roman numeral in Carve is case-consistent, so the fix is two classes.

  Not a length or dictionary rule: `mix.`, `civil.` and `did.` DO open lists
  (`type="i"`, start 1009 / 153 / 999), and `ivx.` and `IVX.` both do too. All five
  spellings are in the shared inventory now - the three mixed-case ones as `LITERALS`,
  which fail in all three grammars when the grammar files are reverted.
- **An ordered marker glued to an attribute block with no content is prose in
  all three grammars.** `1.{#x}` renders as a paragraph and `1.{#x} item` as a
  list item; every grammar scoped the marker in both. The guard was `(?= |\{)`,
  which accepts any brace, so the marker-requires-content rule never reached
  past the block.

  The fix spells the attribute block out in full rather than skipping it,
  because the block is not brace-balanced text: a quoted value may contain `}`
  and may escape its own quote, so `{title="a}b"} x` and `{title="a\"b"} x` are
  valid items that a `\{[^}]*\}` run truncates. Six shapes were checked against
  the engine before the grammars were touched, both outcomes.

  `#85` recorded this as TextMate-only, on the grounds that Prism and
  highlight.js match the closer in one pattern. Measured, both carry the same
  `(?= |\{)` guard and the same defect; all three are fixed here.

  The counter-examples live in the shared inventory as `LITERALS`, so all three
  sweeps assert them - a positive case cannot catch this, since the valid and
  the invalid shape differ only in what follows the block.
- **Prism scopes thematic breaks.** It had no rule for the construct at all, so
  `***` and `___` rendered as prose and `---` was claimed by the smart
  typography rule as an em dash - covered-looking output with nothing matching
  the block. Four Prism snapshots change; three gain the break, and ` ***`
  (indented, literal text at the top level) now colors as a break the way
  TextMate and highlight.js already did, so the three grammars make the same
  documented trade rather than two of three.
- **A list item tracks its own content column, in the TextMate grammar** (#94). A
  link-reference definition indented under a list item scoped as a definition at
  ANY indent: the rule allowed leading whitespace and nothing in the grammar knew
  where the item's content actually started. So `- a` over `  [r]: /u` (content
  column 2, line at 2) and `-   a` over `  [r]: /u` (content column 4, line at 2)
  both scoped, where the engines collect the first and leave `[r]` literal in the
  second.

  List items, task items and footnote definitions are now `begin`/`end`
  containers. One stays open across blank lines and closes on the first nonblank
  line indented below its own content column, and the document-level definition
  rule narrows to flush-left, so an indented definition is reachable only through
  a container that has already established the line sits at or beyond that
  column. A definition below every open content column is item text again.

  Exact for bullets at any indent and any separator width, for task items and
  footnote bodies (both measured at column 2 whatever the separator is), and for
  ordered markers up to five characters, which get one rule variant per width.
  Wider ordered markers (`10000.`, `civil.`) and attribute-glued markers
  (`-{#x} item`, `1.{#x} item`) are APPROXIMATE: `vscode-textmate` splices a
  begin-capture into the `end` pattern as literal text, so a captured run cannot
  be counted, and both approximations err toward holding the container open a
  column or two too long rather than closing it early. Every column was measured
  against carve-php, and spot-checked against carve-js, rather than reasoned from
  the spec text. Prism and highlight.js are untouched.
- **A tab after a heading marker leaves the line as prose, in the Prism grammar**
  (#140). The heading separator is a LITERAL SPACE and the pattern accepted
  `[ \t]+`, so a heading marker followed by a tab scoped as a heading where every
  engine renders that line as a paragraph. The separator is required and the run
  behind it stays optional, so whitespace AFTER the space is still heading text,
  and `# Heading`, `#   Heading`, `#Heading` and a bare `#` are all unchanged.
  The sibling markers were already right and are untouched: the quote arm never
  matched a tab and the caption pattern already required a space. highlight.js
  has always declined this line, so the two engines agree now.
- **One term alphabet for an abbreviation definition, in all three grammars.**
  `abbreviation_term` is `(letter | digit)+`, with `letter` enumerated `a`-`z`
  plus `A`-`Z`, and this repo spelled it three ways. TextMate and Prism both
  required `[A-Z][A-Z0-9]*`, so `*[dl]:` and `*[9]:` were prose; highlight.js
  took `[^\]]+`, so `*[e.g.]:` and `*[ß]:` scoped as definitions. All three now
  take the production. Every abbreviation sample in the corpus uses an uppercase
  multi-letter term - the single shape all three spellings agreed on - which is
  why 1210 pinned tokens caught none of it.

  Two Prism fixes fell out of writing the test. Its inner `symbol` was
  unanchored, so it also scoped every capital in the EXPANSION
  (`HyperText Markup Language` tokenized as eight alternating runs, and the
  goldens pinned it); and the expansion had no scope of its own, where TextMate
  has always scoped it `string.unquoted.abbreviation`. Both inner rules have to
  precede `punctuation`, since Prism applies them in order.
- **A description line scopes as a definition only inside a real entry** (#91).
  All three grammars matched a `:` description line unconditionally, per line,
  independent of whether a real `:: ` term preceded it. So a term line
  disqualified by a tab separator followed by `:  d`, and a bare `:  d` after
  ordinary prose with no term at all, both scoped as definition lists where every
  engine renders one paragraph. Corpus `176` and `216` were each snapshotted with
  the wrong answer.

  The rule is an ENTRY now in each grammar: it opens on a real `:: ` term line
  and runs forward through blank lines and lazy-continuation prose until another
  block opener - heading, list or task marker, blockquote, fence, hr, caption,
  table row - ends it, and a `:` description marker only colors while inside it.
  A folded term line and a definition separated from its term by one blank line
  still scope. Narrow trade in highlight.js: a lone `+` continuation marker and a
  `%%%` comment line nested inside a definition body lose their scope, because
  the entry's own `contains` is just the two definition sub-modes. The text is
  unaffected.
- **An indented comment fence closes, in the highlight.js grammar.** The `%%%`
  opener had always been column-free there; the CLOSER was anchored at column 0,
  so an indented fence never closed and the comment span ran to the end of the
  document. Corpus `186` is that shape, and its `tail` line - ordinary item
  content - highlighted as comment text. A comment is recognized at any column
  and closes nothing. Leading whitespace is not part of the delimiter, the `%`
  run is, so the width backreference still holds and `%%%%` does not close
  `%%%`. Prism and TextMate were already correct.
- **Block openers indented inside a container scope in Prism and highlight.js.**
  Carve has no indented code block, so a block construct sits at its container's
  content column: two spaces inside a list item is ordinary indentation. Both
  engines anchored most block rules at column zero, so a heading, caption,
  blockquote, admonition, table row or abbreviation definition inside a list item
  came out as unscoped prose - `- item`, a blank line, then `  # Title`
  reproduces it. This puts the two engines in the position the TextMate grammar
  already took: the same constructs indented at the TOP level, where they are
  literal text, now color as blocks too, because a line-based grammar cannot
  separate the two cases. 73 snapshots re-record. Front matter stays anchored in
  both. TextMate gained the `***` and `___` spellings of an indented thematic
  break along the way, its `hr` rule having listed only the hyphen.
- **A tab does not separate a marker from its content, in any grammar.** The spec
  pins this twice - corpus `176` for markers and `135`/`136`/`137` for the three
  definition kinds - and each of the three grammars highlighted some of the tab
  forms as real constructs where the engines render every one as a paragraph:
  `#`, `-`, `1.`, `::`, `^` and `- [x]` followed by a tab, and `[^a]:`, `[a]:`
  and `*[HTML]:` the same. The blockquote rule was already right in all three and
  is what the others now look like. Two narrower forms came out of review, both
  confirmed against the engine:
  `- [x]<TAB>a` is a bullet whose CONTENT is `[x]<TAB>a`, not a task item, and
  `- -<TAB>a` is a bullet whose content is `-<TAB>a`. highlight.js additionally
  did not test the definition separator at all, so a bare `[r]:` with nothing
  after it also read as a definition.
- **A marker followed only by whitespace is prose in Prism and highlight.js.**
  `# `, `- `, `1. `, `:: ` and `^ ` scoped as markers in both, and Prism also read
  `#` plus a RUN of spaces as a heading, `.+` matching it happily. carve-rs
  renders every one of them as a paragraph. TextMate was already correct, having
  taken the same rule for a bare marker. One snapshot moves the other way and is
  accepted rather than hidden: in `:  %%%` the comment is extracted first, so the
  definition marker then looks content-less and loses its scope. The engine
  renders that body empty - the line is a marker whose only content is a comment,
  a shape a line grammar cannot see - and reverting the guard to keep it would
  re-break the five real cases.
- **A marker alone on its line is prose, in the TextMate grammar**
  (markup-carve/carve#513). The rules did require a separator; they wrote it
  `\s+`, and `\s` matches the line's own newline, so the requirement never bit.
  `#`, `::`, `-`, `1.`, `.` and `^` each got their construct scope where carve-rs
  renders a paragraph. Trailing whitespace is not content either - `# ` renders
  `<p>#</p>` - so each rule now takes `[ \t]+` and a line-end lookahead. Prism
  and highlight.js were already correct on all six; this was a TextMate-only
  divergence, and TextMate is the grammar vscode-carve, intellij-carve and
  sublime-carve port from.

  Not `(?=\S)`, which is the obvious guard and is wrong: Oniguruma counts NBSP as
  whitespace and Carve does not, so a heading whose content starts with a NBSP
  lost its scope under it. An empty task item (`- [ ]` with nothing after) is a
  plain bullet holding the literal `[ ]`, which the task rule now declines and the
  bullet rule takes, matching the engine.
- **A blockquote marker takes a space, in all three grammars**
  (markup-carve/carve#525). None had noticed the space becoming mandatory, so
  `>>= operator` and `>=3 items` colored as quotes. Verified against carve-rs
  rather than read off the rule: `>no space`, `>>x`, `>> x` and a marker followed
  by a TAB are paragraphs, while `>` alone on its line, `> real` and `> > x` are
  quotes. Two surprises worth stating - `>>` is not a nested marker at all,
  nesting is written a space per marker, and a tab does not count as the
  separator. Leading indentation stays allowed.
- **Every ordered marker scopes, including the bare dot**
  (markup-carve/carve#472). A `.` alone continues an ordered sequence and is the
  only marker allowed to drop its value; no grammar here matched it, so a
  `.`-marked list rendered as prose in every editor these grammars reach.
  TextMate was further behind than that: `numbered_item` matched `\d+\.` only, so
  `1)`, `a.` and `iv.` were prose there while Prism and highlight.js had covered
  them for a while. It takes the same marker set as the other two now. All three
  also accept a marker glued to an attribute block (`3.{#x k=v}`, `.{#x}`), which
  is how corpus `88-list-item-attributes-2`/`-3` and
  `174-bare-dot-ordered-markers-3` write it; the old `(?=\s)` lookahead refused
  them.
- **A paragraph is no longer colored as a directive, in the TextMate grammar**
  (#68). `extension_block` scoped `::: name rest-of-line` as a recognized
  directive with a highlighted name and arguments. Measured against carve-js with
  every builtin extension loaded, that shape is not an opener at all -
  `::: note extra text`, `::: chart width=4`, `::: toc 2-4` and
  `::: details Click me` all render as paragraphs - so the rule is removed rather
  than rescoped. Coloring an invalid opener hides the author's mistake, which is
  worse than leaving a valid one uncolored. It was dead in two other ways as
  well: it matched exactly `:::` rather than `:{3,}`, so it could never fire on a
  nested container, and the strict opener rule that handles every width arrived
  after it.
- **Math has no closing dollar sentinel, in Prism and highlight.js.** Both
  required a trailing `$` to close a math span - `` $`x`$ `` inline,
  `` $$`y`$$ `` display. Carve has no such form: the `$` prefix opens a verbatim
  span, the backtick run ends it, and the prefix alone disambiguates currency. On
  spec-valid input Prism dropped the prefix to text and handed the span to
  `code`; highlight.js never matched its end pattern and ran the string mode to
  the end of the block, swallowing the following prose in `42-math` and the
  trailing attribute block in `42-math-2`. The corpus `.crv` files always used
  the correct syntax and the goldens had encoded the defect, which is why CI
  stayed green. `README.md` documented the trailing-sentinel form in three places
  and no longer does; the Tiptap serializer was always correct.
- **A footnote body keeps its blocks, and a definition-shaped paragraph is not
  rewritten** (#121). `carveFootnoteDefinition` only ever serialized a flat list
  of paragraphs, so any non-paragraph block in a footnote body - a table, a
  heading, a nested list, a second paragraph - was silently dropped past the
  first. Every content block serializes now, standalone and indented to the
  body's own fixed continuation column (carve-js's writer canonicalizes on three
  spaces independent of label width or source indentation, verified
  empirically).

  Separately, a top-level paragraph whose literal text starts with a
  `[label]:`-shaped run was escaped with a backslash to keep it from being read
  as a document-level definition at column 0. That backslash reparses into an
  `escaped_text` plus `text` pair where the original held a single plain `text`
  node. A single leading space defeats the same column-0 read without going
  through the escape machinery.
- **A no-break space survives the serializer, in both directions.** Two ways it
  was lost, neither visible to the round-trip test, which compares ASTs - and the
  AST is where both bugs agree with themselves.

  The engines publish U+E000 in a text node's `value` for a no-break space the
  PARSER resolved, from an escaped space or from preserved line-block
  indentation, and publish a literally typed U+00A0 as itself. This serializer
  wrote the private-use codepoint straight into Carve source, so the document
  came out holding a character no author typed and an editor drew a tofu box for
  it. It writes the escape now, except in the two positions where that changes
  the render: at the END of a block, where a trailing backslash is a hard break,
  and immediately before a mark's closing delimiter, where a resolved space kills
  the span (`*a\ *` parses as literal text, while the same run with a typed
  U+00A0 is still strong). Those two take a real U+00A0 instead, which loses only
  the resolved-versus-typed distinction.

  The final `String.prototype.trim` also stripped a real U+00A0 - whitespace to
  JavaScript, content to Carve - so a document whose first or last character was
  one lost it. Only ASCII layout whitespace is structural here.
- **A list marker's own metadata survives, and four inline marks nothing could
  produce now work.** Five defects in the Tiptap bridge, all the same shape: the
  construct is modeled in the Carve AST and dropped here, so a document that goes
  through an editor comes back as a different document.

  `INLINE_MARKS` keys are AST type names, and four named nothing any engine emits
  - `super`/`sub` predate the braced-only spelling, `critic-insert`/
  `critic-delete` predate the rename to `insert`/`delete` - so `{^a^}` threw
  `unsupported node type "superscript"`. `schema-map.json` declared all four
  correctly; nothing had ever compared the map to the converter that has to
  produce the marks, and that check now exists in both directions.

  A marker attribute belongs to the ITEM (PART 9 §15 A8), and ProseMirror drops
  any attribute a node does not declare, so `-{.c} A classed item.` came back as
  `- A classed item.`. The ordered marker style is carried too - Carve records
  `olType`, `delim` and `bareMarker`, where Tiptap's `OrderedList` declares only
  `start`, so `a. An alpha item.` came back as `1.`. Autolinks had no converter
  case at all and threw. A link's trailing attribute run (`[t](/u){#id .c}`) was
  dropped in silence, and is kept now behind two filters that keep the editor
  path honest: Tiptap fills `target` and `rel` in on every link it parses, and
  task-list HTML carries presentation classes no Carve engine emits, so writing
  either back would invent source the author never wrote.
- **The image half of the reference form, and a phantom definition per
  unresolved reference.** Reference LINKS were taught to the converter and the
  serializer; images were left out, so `![moon][m]` with its definition came back
  as `![moon](/moon.png)`, the reference form gone and the definition with it.
  Images carry `ref`/`rawRef` now and get the collapsed or full form the same way
  links do. The serializer also recorded a definition for any reference it saw,
  so `![moon][gone]` came back with a `[gone]: ` pointing at the empty string
  that the author never wrote; only references with a destination are recorded,
  on both the link and the image path.

  `carveFootnoteDefinition` had a serializer case and a registered extension and
  nothing had ever produced one: definitions live on `ast.footnoteDefs` rather
  than in `children`, and the converter walks children only, so every round trip
  dropped the definition and the note's body with it. The converter emits one per
  definition, appended after the body - a definition may be written anywhere and
  renders nothing where it sits, so its existence rather than its position is
  what has to survive.
- **The serializer keeps a reference link a reference link** (#101). `[click][a]`
  with its definition re-serialized to the resolved inline form, so the `rawRef`
  the pre-resolve AST records was gone on reparse. PART 12 §3a made the tree
  pre-resolve precisely so a reference survives a format cycle and stays
  distinguishable from an inline link; the serializer predates that clause. Three
  parts, because any two alone make it worse: the converter carries `ref`/`rawRef`
  onto the link mark; the Link mark DECLARES those attributes, since ProseMirror
  drops what a mark does not declare and the metadata otherwise survived only
  when the JSON never reached an editor; and the serializer writes the
  definitions the labels point at, emitting `[click][a]` without `[a]: …` being a
  worse round trip than the inline rewrite it replaces.

  The form comes from the label, not from replaying `rawRef`: collapsed when the
  label matches the link's own text, full otherwise, because the text may have
  been edited since and replaying the raw string would resurrect the old label.
  Definition POSITION is not preserved - they are collected and emitted together
  at the end - and a label used twice writes one definition.
- **A soft break converts to a newline, not a space** (#102). The
  Carve-to-ProseMirror converter emitted a space text node, so a two-line
  paragraph came back as one line and the serialized document no longer reparsed
  to the same AST. A following block-shaped line cannot arise to make that
  dangerous: a line that would OPEN a block interrupts the paragraph at parse
  time (PART 9 §10 I1), so a soft break is only ever followed by text that opens
  nothing. The safety is structural, not incidental.
- **Attributes on a math span survive serialization.** `` $`a^2` `` carrying an
  id, a class and a data attribute came back bare. Three layers each had a hole:
  `carveMath` declared only `src` and `display`, so there was nowhere to keep
  them (authored key/values travel together in one `keyValues` map, since a
  `data-` name cannot be known upfront); the serializer's math branch never
  called `serializeAttributes`, which every other attribute-bearing node already
  uses; and the bridge built the ProseMirror node from `content` and `display`
  only. Rendering hooks are not authored classes, so the classes carve-php and
  this node's own `renderHTML` add are not re-emitted - which needed a parse
  priority as well, because `CarveSpan` claims any span whose class is a single
  simple word and so re-read the editor's own rendered math as a generic
  attributed span.

  One fix reaches past math: `serializeAttributes` suppressed a `class` of
  `custom` for EVERY caller, because that is the value CarveSpan's class
  attribute defaults to. On every other node the default is `null`, so `.custom`
  there can only be a class the author wrote, and it was being dropped from
  headings and images.
- **Nested list blocks indent to the item's content column** (#45).
  `serializeToCarve` emitted list markers at a fixed two-space step per level and
  continuation blocks one step further, ignoring the enclosing item's real marker
  width. Bullet items (content column 2) were fine; ordered items are wider
  (`1. ` is 3, `10. ` is 4), so a nested sublist marker and a continuation block
  both landed below the content column and dedented out of the item on reparse.
  The serializer threads the literal indent string instead of a depth counter,
  and each item measures its own marker. A task item's `[ ]` is content of a
  plain `- ` bullet rather than part of the marker, so its content column stays 2
  regardless of the checkbox.
- **A list item's non-paragraph blocks survive serialization.**
  `serializeListItem` handled a lead `paragraph` and nested lists and nothing
  else: a second paragraph was emitted at column 0, so it dedented out of the
  list when reparsed, and a code block, block quote, div or table was dropped
  ENTIRELY, the function having no branch for it. Every child serializes now -
  the lead paragraph on the marker line, nested lists with their own marker
  indentation, any other block standalone and indented to the item content
  column, blocks separated by a blank line. One Carve-specific exception is
  preserved: a nested sublist stays TIGHT directly under its lead, since Carve
  nests a content-column marker without a blank line and adding one would render
  the list loose.

### Changed
- **Both grammar sweeps consume ONE construct inventory**
  (`tests/lib/constructs.js`, 120 constructs). They used to carry two
  hand-written case lists - 66 and 115 - that overlapped but neither derived
  from the other, so a construct could be exercised in one and absent from the
  other for as long as nobody noticed. That is how every block rule in Prism
  and highlight.js stayed anchored at column zero while the sweep that carried
  the in-list-item cases reported them green.

  What differs per sweep is now the assertion, not the case list: TextMate
  asserts the payload carries the scope the entry NAMES, the engine sweep only
  that the payload is scoped at all, since Prism and highlight.js use different
  vocabularies. Adding a construct forces the decision for all three at once,
  and an absence has to be written down as a `skip` with a reason that prints
  on every run - the covered-or-skip discipline `tests/lib/coverage.js` already
  applies per corpus category.

  Merging the lists exposed the Prism gap above, and four constructs that had
  no TextMate selector (a quoted attribute value, an escaped quote in one, an
  inline extension carrying attributes, and the numbered caption). One skip is
  recorded: highlight.js does not highlight front matter, because it has no
  document-start anchor and a `^---$` begin would swallow from a mid-document
  thematic break to the next one.
- **An unclosed inline delimiter no longer colors the rest of the document in
  highlight.js.** Every inline mark is a `begin`/`end` mode, and such a mode
  opens as soon as `begin` matches whether or not the closer ever arrives - so
  a lone `_` scoped every remaining character of the file as underline. The
  shapes that hit it are not typos: in `:_[x]` the `_` belongs to an inline
  extension and in `:_x:` to a symbol, and neither is a delimiter at all.
  Thirteen modes were written that way (emphasis, underline, strong,
  strikethrough, highlight, insert, delete, subscript, superscript and the four
  forced-intraword marks); each now requires its closer to exist before the
  paragraph ends. A mark may still span lines the way the engine does
  (`/multi`, newline, `line/` is one `<em>`) but cannot reach into the next
  block, and the closer is declared once so the guard and the mode's own `end`
  cannot drift apart.

  Nineteen highlight.js snapshots change. Most drop a false span outright; in
  seven the runaway had been swallowing a construct that now scopes correctly
  (`</#anchor>` cross-references, `[a][]` reference links). One,
  `129-emphasis-opener-slash-adjacency-3` (`/a/_b_`), trades the runaway for a
  narrower pre-existing over-match: the emphasis `end` guard `\/(?![\w/])`
  refuses to close before `_`, so `/a/` now scopes as nothing and `_b_` as
  underline where the engine renders `<em>a</em>_b_`. That end guard is a
  separate defect, not introduced here.

  Prism was never affected - its patterns require the closer in one match - so
  the new `tests/unclosed-delimiter-test.js` runs both engines and uses Prism
  as the control. It also asserts the other direction, that a mark WITH a
  closer still opens, so the fix cannot degrade into never opening the mode.
  Sixteen of its cases fail against the unfixed grammar.
- **The engine dependency pins a revision.** `@markup-carve/carve` was declared
  as `github:markup-carve/carve-js` with no ref, so npm resolved it to whatever
  the default branch held at install time - `npm update`, a lockfile
  regeneration or any consumer resolving without the lock took a different
  engine, and nothing recorded which one the grammars were verified against.
  The lockfile already pinned `857e45f`; the declared dependency now says so
  too. A scheduled `Engine drift` job reports the lag and fails if the pin
  stops being a real commit on carve-js main or drifts from the lockfile, the
  same shape as the existing `Spec drift` job. This records the current pin
  rather than moving it: the engine is 77 commits behind main, and bumping it
  is its own reviewed change.
- **Block constructs indented inside a list item now scope in TextMate.** A
  heading, block quote, caption, admonition, table row, table continuation or
  abbreviation definition at a list item's content column went uncolored,
  because those rules were anchored at column 0 while `fenced_code` was not.
  All seven now allow leading whitespace, so the block rules agree on which
  side of the trade-off they sit. The strict column-0 rule makes an indented
  opener literal text at the TOP level, and a line-based grammar cannot tell
  that apart from the valid in-container case - so this deliberately
  over-colors the rare invalid case rather than under-color the common valid
  one. The decision is recorded in a `comment` on every rule involved.
- **Seven constructs the corpus carries now scope in Prism and highlight.js.**
  Each was rendering as plain prose in one or both engines: the inline footnote
  `^[note]` (neither had a rule, though both scope the `[^a]` reference), the
  task states `[>]` `[-]` `[?]` `[_]` (both stopped at `[ ]`/`[x]`, while the
  spec's `task_state` is ` `, `x`, `X`, `-`, `_`, `>`, `?`), the definition term
  `:: term` (both scoped only the `: definition` line below it), and the table
  continuation row. Three more were parity gaps where one engine had the rule
  and the other did not: smart typography (`--`, `->`, ellipsis) missing in
  highlight.js, the hard break missing in Prism, and the lone `+` continuation
  marker missing in highlight.js.

  Found by running the TextMate sweep's 96 constructs through the other two
  engines - their own sweep carried 50, which is why these survived it. It now
  carries 58, and all seven cases fail against the unfixed grammars.

  Prism's hard-break rule is anchored on an explicit newline rather than an
  end-of-line assertion with the `m` flag: Prism applies a pattern to the
  remaining text chunk, so the assertion matched at a chunk boundary and scoped
  a mid-line backslash as a hard break. The corpus snapshots for
  `163-quote-flanking-after-an-escaped-character` and `137-inline-literal-3`
  caught that.
- **The ProseMirror test bridge accepts the split footnote types.** carve-js
  split `footnote` into `footnote_ref` and `inline_footnote`
  (markup-carve/carve#405); this repo pins a published carve that still emits
  the old name, so all three are accepted and either release order is safe.
  Without it a footnote silently stopped mapping to `carveFootnote`.
- **`CarveKit` installs on Tiptap 3 as well as 2.** The kit declared
  `"@tiptap/core": "^2"`, so a Tiptap 3 application could not install it as a
  peer at all, and two things break on 3.x once it is forced. The table extension
  dropped its default export, which fails at module load and takes down every
  suite touching the kit; it is read through a namespace import now that accepts
  whichever shape the installed major provides, and of the 17 tiptap packages the
  kit imports it is the only one affected. StarterKit also bundles Underline and
  Link on 3.x, both of which the kit pushes separately (underline carries Carve's
  `_text_` mapping, link the Carve attribute handling), so each mark registered
  twice; StarterKit is configured with `underline: false, link: false`, keys
  Tiptap 2's StarterKit has no notion of and ignores, so one config serves both
  majors. The peer ranges for core, StarterKit and the underline extension widen
  to `^2 || ^3`.
- **The serializer widens colon fences inward, from local depth.** A closer
  matches its opener's length exactly now (PART 9 §12), so nesting only needs the
  lengths to differ, and an outer container no longer has to outrank everything
  in its subtree. `carveDivFenceLength` was a whole-subtree scan for exactly that
  reason; it is the minimum fence plus the local depth now, threaded down through
  `serializeNode`. Output flips from a `::::` tab set holding a `:::` tab to a
  `:::` set holding a `::::` tab. The old form still parses - the lengths differ
  either way - but it is no longer what `carve fmt` emits in any engine, so a
  document leaving the editor would have been rewritten the first time anyone
  formatted it.
- **The published schema map gains an `accepts` field, and two decisions.** A
  bridge fed a payload from a plain Tiptap editor hits `mention`, the name the
  stock mention extension emits, and the map refused it - and Carve models
  mentions fully, so refusing the stock spelling made an editor fail on a concept
  the language already has. `accepts` names the spellings a bridge should
  recognize on the way IN, which leaves `pm` meaning "the name CarveKit
  registers" - the invariant the schema-map test checks, and widening `pm` would
  have traded a real check for a convenience. `textStyle` is an answered question
  now rather than an open one, and stays out: it is a carrier mark for color,
  font family and font size, so mapping it onto `span` would push presentational
  attributes into a Carve document; an application that wants that registers it
  itself. `abbreviation_def`, which carve-php gained as a real node class, is
  recorded as unmapped for the same reason `comment` and `frontmatter` are - it
  renders nothing of its own and carries document metadata rather than editor
  content.

### Added
- **`CarveCriticComment`, a tiptap mark for editorial comments (`{# ... #}`).**
  Editorial comments became their own node type in the engines
  (markup-carve/carve#401), and the bridge had nowhere to put them: `insert` and
  `delete` were marks, the comment was not, so it round-tripped as a plain span
  carrying a class - if it survived at all. The mark, the `schema-map.json`
  entry and the serializer token land together, so the map never names something
  CarveKit does not provide.
  It outranks `CarveSpan`, whose `span[class]` rule accepts any simple class
  name and would otherwise claim `<span class="critic-comment">` first.
  The serializer emits `{#...#}` and does NOT escape the content: an editorial
  comment is literal, so escaping it the way prose is escaped would put real
  backslashes into the comment. That extends to the `]` escaping used for link
  and span labels, which leaves a linked comment containing `]` with a label
  that ends early - visible, unlike silently altered comment text. The engine
  gap behind it is markup-carve/carve#403.
- **`carveToProseMirror` and `astToProseMirror`, so an editor loads through the
  AST.** This package could turn a ProseMirror document INTO Carve and not the
  other way round, so every consumer loaded by rendering Carve to HTML and
  handing that to Tiptap's `parseHTML` - fidelity then depends on each
  extension's HTML parsing rather than on the tree, and an attribute no extension
  claims is gone, silently, on load. The converter already existed as a test
  helper: unpublished, undocumented, reachable only by copying it. The round-trip
  test imports the published module now, so the thing that is tested is the thing
  that ships.

  ```js
  import { carveToProseMirror } from '@markup-carve/carve-grammars/tiptap'

  const doc = carveToProseMirror(source)                              // strict (default)
  const doc = carveToProseMirror(source, { unsupported: 'preserve' }) // lossless-on-save
  ```

  Strict, which throws, stays the default: correct for a test harness, wrong for
  an editor, where opening a document containing one admonition must not fail to
  open the document. In `preserve` an unrepresentable construct becomes a
  `CarveUnsupported` atom carrying its own Carve source, and `serializeToCarve`
  writes that source back out verbatim, so a load/save cycle through an editor
  that cannot EDIT a construct does not LOSE it. `@markup-carve/carve` moves to
  runtime `dependencies`, since the shipped loader imports it.
- **`tiptap/schema-map.json`, the Carve-to-ProseMirror mapping published as
  data** (reachable through the package exports). A bridge needs three
  vocabularies to agree - Carve node types, the ProseMirror node and mark names,
  and which Carve types the editor model cannot represent - and only the first
  was owned anywhere, so an engine building a bridge in another language had to
  rediscover the names, the attribute policy and the divergence set from this
  repo's source, and would drift exactly that way. Every Carve node type appears
  exactly once, either mapped with its ProseMirror name or names, or unmapped
  with a reason. The negative space is deliberately part of the contract: a
  bridge that silently drops table alignment or figure captions is worse than one
  that reports it cannot carry them.
- **Client-side diagram renderers for fenced Graphviz, D2 and PlantUML blocks.**
  The fenced-render presets split in two: Mermaid, WaveDrom, Vega-Lite and Chart
  each render themselves once their library is loaded, while PlantUML, D2 and
  Graphviz have no browser library and emit a hydration element that nothing
  turns into a diagram - so every integration that wanted them hand-rolled its
  own client.

  ```js
  import { renderDiagrams } from '@markup-carve/carve-grammars/diagrams'

  await renderDiagrams(container)                                  // graphviz + d2, offline
  await renderDiagrams(container, { kroki: { server: 'https://kroki.internal' } })
  ```

  `renderGraphvizDiagrams` and `renderD2Diagrams` run OFFLINE, on the WASM builds
  of the viz-js and Terrastruct D2 packages - both optional peer dependencies,
  imported lazily only when a matching block is present, with the engine instance
  reused. `renderKrokiDiagrams` covers PlantUML, which has no offline path: it
  POSTs the source as plain text, so no deflate or base64 dependency is needed,
  takes a `server` for a self-hosted instance, and carries a GDPR note, because
  the default `kroki.io` is a third party outside the caller's domain and the
  diagram source leaves their control. `renderDiagrams` leaves Kroki OFF unless
  asked for it.

  All rendered SVG, offline or from Kroki, rides in an inert
  `data:image/svg+xml` image element, so untrusted diagram output cannot run
  script or expose a `javascript:` link. Every renderer marks what it has handled
  and skips it afterwards, so calling after each content update is safe.
- **TextMate scopes citations and code callouts.** The highlight.js grammar here
  already had both and `textmate/carve.tmLanguage.json` had neither, so citation
  groups and `<N>` callout markers rendered as plain text in Shiki and VS Code.
  Citation groups scope with their integral `+`, per-item `-`/`+` modifiers and
  `;` separators; `<N>` scopes both as a leading annotation line and as a
  trailing marker inside a fenced block, whose body is scanned for it now.

  A bug in the ported rule was found and fixed in the same pass: the citation
  `begin` only checked for a key INSIDE the bracket and never the suffix, while
  its `end` refuses to close a `]` followed by `(`, `[` or `{` - so a link whose
  text happens to contain a mention opened a citation that could never close,
  running away over the line and swallowing the link. `begin` requires the
  closing `]` now, and that it is not followed by one of those three.

### Fixed
- **highlight.js scopes inline extension calls; Prism scopes caption lines.**
  Each engine was missing a rule the other had, so a construct the corpus has
  carried since its first release rendered as plain prose in one of them:
  `:kbd[Ctrl+C]` (corpus `45-inline-extensions`, also `:term[…]` and
  `:index[…]`) was unscoped in highlight.js, and `^ A caption` - image
  captions, blockquote attributions and the numbered `^ Figure #: …` form -
  was unscoped in Prism.
- **Prism no longer scopes an extension call carrying attributes as a span.**
  The `span` rule matches any `[x]` followed by `{`, so `:kbd[Ctrl]{.k}` was
  claimed by it with the `:kbd` left as prose. `extension` now precedes `span`.
  Neither engine's extension rule consumes the trailing attribute block any
  more: an attribute value may itself contain braces (`:kbd[x]{k="{y}"}`), so a
  `{[^}]*}` tail stopped at the inner brace and split the block. The existing
  attribute rules match it whole.
- **The cross-engine sweep covers seven more constructs** - inline extensions
  (bare and with attributes), symbol shortcodes, citations, code callouts, and
  captions (plain and numbered). The sweep exists to catch a construct with no
  rule at all, which snapshots happily as unscoped text; the two gaps above
  survived because it never reached them.
- **highlight.js: verbatim fences wider than two backticks no longer close
  early** (#52). Inline code, the inline literal and both math forms declared
  only the double and single widths, because highlight.js has no begin-to-end
  backreference. A fence of three or more therefore opened on the first two and
  closed at the first shorter run inside it, leaking the remainder as prose:
  `a $```p `` q``` b` lost `q` and mis-scoped the tail. Widened fences are the
  point of the widening rule, since content holding a backtick run needs a
  longer fence.

  The three families now share one `verbatimFence()` factory that captures the
  opening width, carries it in `resp.data`, and rejects a wrong-width closer
  with `ignoreMatch()` - the idiom highlight.js's bundled markdown grammar uses.
  Both patterns match a maximal run, so a longer run inside a narrower fence is
  content rather than a closer. Six tiered modes collapse to four dynamic ones,
  so the families can no longer drift apart.

  The width is read from `match[0]`, not a capture group: highlight.js
  concatenates every sibling mode's `begin` into one alternation, so group
  numbers shift with unrelated modes. An index-based read threw there, which
  made the mode disappear entirely instead of failing loudly.

  Twelve highlight.js snapshots improved as a result - each had pinned a
  truncated closing fence (` `` ` where the source has ` ``` `), which is the
  defect itself rather than a formatting difference.
- **A `%%%` comment fence is never a raw passthrough block.** Prism carried a
  dedicated `raw-block` token matching `%{3,}` plus an info word, and both
  highlighter grammars claimed in comments that `%%% format` was raw
  passthrough. The spec has no such form: a raw block is a *code* fence whose
  info string is `=FORMAT` (```` ```=html ````), and a percent run is always a
  comment. So `%%% TODO` - a natural thing to write - highlighted its body as a
  raw string instead of a comment. The `raw-block` token is gone; the
  `=FORMAT` raw form was already covered by the code-fence rule.
- **A `%%%` fence line tolerates a trailing tail, in all four grammars.** Only
  the leading run of `%` is structural (spec PART 9 §28), so `%%% TODO` opens
  and `%%% end` closes. Prism, highlight.js and TextMate all required a bare
  `%%%` line before, so a fence with any trailing text failed to open and the
  comment body leaked into the highlighted output.
- **The closer matches the opener width exactly**, so `%%%%` nests `%%%`.
  Prism and TextMate use a backreference; highlight.js, which has no
  begin-to-end backreference, carries the width in `resp.data` and rejects a
  wrong-width candidate with `ignoreMatch()`, the idiom its bundled markdown
  grammar uses.

  Known limitation, unchanged in kind: highlight.js and TextMate cannot look
  ahead for a closer, so an *unterminated* `%%%` still scopes to end of input
  rather than degrading to a line comment the way the spec requires. Prism
  matches the whole block in one pattern and gets this exactly right.

### Added
- **Inline literal** `` !`…` `` tokenizes across TextMate, Prism and
  highlight.js (Shiki inherits the TextMate grammar). A `!` prefix on a
  verbatim backtick run is scoped as prose rather than code, mirroring the
  `$`-prefixed math rules and ordered ahead of the inline-code rules so the
  leading `!` claims the span. A trailing `{…}` stays a separate attribute
  block, and `![` still opens an image.
- TextMate and highlight.js additionally handle multi-backtick literal fences
  (`` !``a ` b`` ``), matching Prism's run-length behavior: TextMate gains a
  `literal_inline_multi` rule closing on the same run length, and highlight.js
  splits double/single modes the way the inline-code modes already do. Unlike
  the math rules, a literal has no closing sentinel to anchor its end, so a
  bare `` `+ `` terminator would close early on the inner backtick.

## 0.1.2 - 2026-07-14

### Changed
- **Renamed to `@markup-carve/carve-grammars`.** The package now publishes under
  the org scope, matching every other JS package in the project
  (`@markup-carve/carve`, `@markup-carve/carve-components`, ...). The unscoped
  `carve-grammars` name stops at 0.1.1; update imports and install lines
  accordingly.
- Symbol shortcodes match the refined parser shape (carve#261): the first
  name character may be `+` or `-` (so `:+1:` / `:-1:` tokenize), and a
  left word-boundary guard keeps a colon glued to a word (`word:+1:`) from
  opening a symbol. TextMate, Prism and highlight.js updated together.

### Added
- TextMate: `:name:` symbol shortcodes (e.g. emoji) tokenize
  (`constant.language.symbol` name, `punctuation.definition.symbol` colons),
  mirroring the parser shape (name starts alphanumeric, then word chars,
  `+` or `-`).
- TextMate: reference-link definition lines (`[r]: url "Title"`) tokenize as
  `meta.link.reference.def` with label/url/title scopes; citation (`[@k]:`)
  and footnote (`[^f]:`) definition lines are excluded.
- highlight.js: `:name:` symbol shortcodes produce a `symbol` span.
- Shiki kit: light/dark token colors for the symbol scopes.

### Changed
- **BREAKING (follows carve #259): no bare superscript/subscript.** `^text^` and
  `,text,` are literal text; sup/sub are the braced `{^text^}` / `{,text,}` only.
  TextMate, Prism, highlight.js grammars drop their bare sup/sub patterns; the
  Tiptap serializer always emits the braced forms.
- Prism: the former `emoji` token is now `symbol` and matches the parser
  shape exactly (a leading `+` or `_` in the name no longer tokenizes;
  `:+1:` stays literal).
- Tiptap serializer emits bare `=highlight=` at word boundaries
  (brace form stays for intraword), and the canonical `::: tab [Label]` opener
  instead of a `{label="..."}` attribute line (kept as fallback for labels
  containing `]`).
- `carveTab` ingest lifts the `[label]` opener's rendered `div-label` paragraph
  into the label attribute, so canonical tabs round-trip through the editor.

### Fixed
- `carveDelete` / `carveInsert` outrank StarterKit's Strike for `<del>` parsing;
  `{-...-}` no longer degrades to `~...~` after an HTML round-trip.

## 0.1.1 - 2026-07-12

### Added
- Shiki kit: inline emphasis delimiters (`*` `/` `_` `~` `^` `,` `=`) render
  muted gray like code backticks; the content carries the styling.
- TextMate: word-boundary guards on bare `*bold*`, `~strike~` and `^sup^` so
  intraword delimiters stay literal per spec (matching italic/underline/highlight).
- Full TextMate sweep test (67 positive + 6 intraword-negative cases via Shiki)
  runs in CI.
- `@markup-carve/carve-grammars/shiki`: shared Shiki/VitePress kit (grammar + GitHub themes
  extended with Carve scope colors + styling transformer + companion CSS), so
  all Carve docs sites configure highlighting from one import.
- TextMate grammar shipped in the npm package (`textmate/carve.tmLanguage.json`).
- TextMate: bare subscript (`,text,`), brace superscript (`{^text^}`) and brace
  highlight (`{=text=}`) forms; inline/display math (`$` + backtick), inline
  footnotes (`^[...]`), cross-references (`</#id>`), hard breaks, definition
  lists, the full task-state set (`[-] [_] [>] [?]`), fence info strings
  (`"Title"` / `[Label]` / `=format`), and table alignment glyphs (`|=>`,
  glued `|<` overrides) now tokenize. Full 67-construct sweep passes.
- CarveEmbed: inline "Edit" control in the node view to change a media embed's URL / video id in place.

### Changed
- Spec corpus submodule bumped from 7c41ccc to 750ddfa (126 categories, 24 new).
  New categories classified in the per-grammar coverage matrix; snapshot goldens
  refreshed for the changed and added corpus files.
- Prism: inline link/image titles now match backslash-escaped quotes
  (`[t](/url "ti\"tle")`), and links with empty text (`[](url)`) are highlighted.

## 0.1.0 - 2026-07-02

Initial release. Syntax + editor integration for the Carve markup language.

### Grammars
- Prism.js language definition (`@markup-carve/carve-grammars/prism/carve.js`).
- highlight.js language definition (`@markup-carve/carve-grammars/highlightjs/carve.js`).

### Tiptap integration (`@markup-carve/carve-grammars/tiptap`)
- `CarveKit` - one Extension bundle: StarterKit plus Carve marks and nodes,
  keyboard map, and an in-block code-language picker.
- `serializeToCarve(json)` - convert a Tiptap/ProseMirror document to Carve
  markup; `escapeCarve` and `carveMediaDirective` helpers.
- Extensions: CarveInsert / CarveDelete (CriticMarkup), CarveDiv (admonitions),
  CarveSpan, CarveMath, CarveFootnote (+ definition), CarveEmbed, CarveAbbreviation,
  CarveDefinitionList, CarveMention / CarveTag, CarveKeymap.
- Parses the HTML that the reference parsers (carve-js / carve-php) actually
  render, so real documents round-trip: admonitions (`<aside class="admonition">`),
  math spans, footnote sections, media embeds (via a stamped `data-carve-source`),
  mentions/tags (`[@key]` citations), tight/loose lists, and task lists rendered
  as plain `<ul>` + checkboxes.
- Media embeds round-trip losslessly for every provider by reading the
  renderer-stamped `data-carve-source`, falling back to `:youtube[]` / `:vimeo[]`
  / `:media[]` reconstruction for un-stamped iframes.

### Tests
- Corpus round-trip, serializer, and a happy-dom HTML-parse harness verifying the
  editor path (HTML in -> Carve out).
