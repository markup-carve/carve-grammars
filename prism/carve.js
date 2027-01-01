/**
 * Prism.js grammar for the Carve markup language.
 *
 * Mirrors the canonical token set in markup-carve/carve
 * (`resources/grammar.ebnf`) and the TextMate grammar in vscode-carve
 * (`syntaxes/carve.tmLanguage.json`). Carve's inline delimiters differ from
 * Markdown/Djot: emphasis is `/italic/`, `*bold*`, `_underline_`,
 * `~strike~`, `=highlight=`, `^sup^`, `,sub,` (the doubled forms `==x==` /
 * `,,x,,` are literal in Carve; the forced brace forms `{=x=}` / `{,x,}` /
 * `{^x^}` render intraword).
 *
 * Usage (ESM):
 *
 * ```js
 * import Prism from 'prismjs';
 * import '@markup-carve/carve-grammars/prism/carve.js'; // registers Prism.languages.carve
 *
 * const html = Prism.highlight(src, Prism.languages.carve, 'carve');
 * ```
 *
 * Usage (browser / bundler): load `prismjs` first (which sets the global
 * `Prism`), then import this file for its side effect - it reads the global
 * `Prism` (`globalThis` / `window` / `global`) and registers the grammar.
 *
 * INDENTED BLOCK OPENERS, and why this file differs from the TextMate grammar
 * in the same package (carve-grammars#138, #89, #71):
 *
 * Carve opens a block at column 0, or at an enclosing container's content
 * column - nowhere in between. ` # H`, ` > q`, ` *[A]: x` and an indented fence
 * are all paragraphs at document level, while the same four openers at a list
 * item's content column are real blocks. Telling those apart needs block
 * context, and Prism is line-based: this grammar has no container model, so it
 * cannot ask the question.
 *
 * So every block opener here stays anchored `^[ \t]*` and knowingly
 * over-colours the indented-at-document-level case. Anchoring at column 0
 * instead would not buy accuracy - it would stop highlighting EVERY
 * legitimately indented construct inside a list item or a block quote, which
 * is the common valid shape, in exchange for correcting a rare invalid one.
 *
 * The TextMate grammar tracks a list item's content column (carve-grammars#137)
 * and therefore CAN split the two: its `heading`, `fenced_code`, `blockquote`
 * and `abbreviation` rules are anchored at column 0, with `_in_container`
 * twins reachable only from inside a container. That divergence is deliberate
 * and is written up in the README ("Where the three grammars deliberately
 * differ"). Do not "fix" the anchors here to match it.
 *
 * A LEADING BYTE ORDER MARK (carve-grammars#154):
 *
 * A byte order mark at the START OF THE DOCUMENT is not content - the spec says
 * so ("Line endings and a byte order mark"), and carve-js, carve-rs and
 * carve-php all strip it before the block scanner runs. It is neither a space
 * nor a tab, so without an allowance it sat between the line start and the
 * marker and defeated every opener below: a BOM-led heading went unscoped, and
 * a BOM-led fence was claimed by the inline `code` rule instead.
 *
 * The allowance is `(?:(?<![\s\S])\uFEFF)?`, and the assertion is the point.
 * These patterns carry the `m` flag, so a plain `^\uFEFF?` would admit the mark
 * at EVERY line start - and a mark that is not at offset 0 is an ordinary
 * zero-width character that opens nothing. Measured: `# T\n\n\uFEFF- item\n`
 * is a paragraph holding literal text in carve-rs and in carve-php. Only
 * carve-js reads it as a list, because JavaScript's own `\s` class is Unicode
 * White_Space plus U+FEFF (markup-carve/carve#806), and that is the outlier.
 * `(?<![\s\S])` is true only where nothing precedes, which is the document-start
 * anchor `^` cannot be under `m`.
 *
 * Inside a rule's `inside`, the sub-pattern runs against the matched token's own
 * text, whose first character IS the mark when the opener carried one. Most of
 * those sub-patterns have no `m` flag and match a single-line token, so there the
 * allowance is an unconditional `\uFEFF?` - `^` already means "start of this
 * token" and there is no second line for it to leak onto.
 *
 * Two sub-patterns DO carry `m` and run against a multi-line token: the
 * definition term inside `definition-list`, and `div-delimiter` inside `div`
 * (which needs `m` to reach the closing fence). Those keep the full assertion.
 * Without it, `:: first\ndef one\n\uFEFF:: second` scoped that second line as a
 * term, which is the over-match this whole allowance exists to avoid - a mark
 * below the first line opens nothing. The assertion resolves against the token's
 * own offset 0 there, which is sound because a token can only BEGIN with the mark
 * when the top-level opener, itself document-anchored, consumed one.
 *
 * The codepoint is always written as the escape `\uFEFF`. No file in this repo
 * holds a literal byte order mark: it is invisible, and an editor or a
 * normalizing filter can drop the one character a rule is about.
 *
 * @module @markup-carve/carve-grammars/prism/carve
 */
/*
 * Keep this function identical in prism/carve.js and highlightjs/carve.js.
 *
 * Whether the `{` at an offset opens no attribute block. The parts of a block end at blanks, so
 * the openers inside a block that fails fail for the same reason: one read answers for all of them.
 */
function brokenBlockReader(item) {
    const block = RegExp('\\{[ \\t]*' + item + '(?:[ \\t]+' + item + ')*[ \\t]*\\}', 'y');
    // A block up to its first quoted value or bad part. A quoted value may hold a block, and the
    // last opener before a quote may own it.
    const run = '[^\\s"\'\\\\|}]';
    const key = '[A-Za-z_][\\w-]*=';
    const read = RegExp('\\{[ \\t]*(?:(?!' + key + '["\'])' + item + '[ \\t]+)*(?:' + key + '(?:' + run + '+(?=[^\\S \\t]|[\\\\|]|$)|(?=' + run + '*["\'])' + run + '*(?=\\{)))?', 'y');
    let broken = { source: null, from: 0, to: 0 };
    return (source, at) => {
        if (source === broken.source && at >= broken.from && at < broken.to) return true;
        block.lastIndex = at;
        if (block.test(source)) return false;
        read.lastIndex = at;
        read.test(source);
        broken = { source, from: at, to: read.lastIndex };
        return true;
    };
}

/*
 * Keep this function identical in prism/carve.js and highlightjs/carve.js.
 *
 * WHICH LIST MARKERS OPEN AN ITEM, AND WHERE EACH FENCE ENDS. Both turn on every open
 * container above it, so the document is read once, forward, with a container stack as in the
 * engine's block pass (C2-B-008 to C2-B-058, C2-B-240 to C2-B-252). The result holds the offset
 * of each marker that opens an item, of its attribute block and of its task box.
 */
function blockScanner(attributeBlock, attributePart, isIncludeLine) {
    const ATTRIBUTES = '(?:' + attributeBlock + ')*';
    const CONTENT = '(?=[ \\t]*[^ \\t])';
    const LABEL = '(?=[^\\]]*[^ \\t\\]])(?:[^\\[\\]\\\\]|\\\\.)*\\]: ';
    const TITLE = '(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\')';
    // U+2028 is a character of its line.
    const shape = (source) => new RegExp(source, 'sy');
    const ATTRIBUTE_BLOCK = shape(attributeBlock);
    const isBrokenBlock = brokenBlockReader(attributePart);
    const BULLET = shape('([-*])(' + ATTRIBUTES + ') ' + CONTENT);
    const ORDERED = shape('([0-9]{1,9}|[A-Za-z]'
        + '|(?=[ivxlcdm]{2,9}[.)])m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})'
        + '|(?=[IVXLCDM]{2,9}[.)])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})'
        + ')?([.)])(' + ATTRIBUTES + ') ' + CONTENT);
    const TASK_BOX_MARK = shape('\\[[ xX_/!>?-]\\] ' + CONTENT);
    const ELLIPSIS = shape('[ \\t]*\\. ');
    const QUOTE = shape('>(?: |$)');
    const TERM = shape('::(?!:) ' + CONTENT);
    const DESCRIPTION = shape(':(?!:) ' + CONTENT);
    const HEADING = shape('(?:#{1,6}(?!#)|={1,6}(?!=)) ' + CONTENT);
    const CODE_FENCE = shape('(`{3,})[^`]*$');
    const COMMENT_FENCE = shape('%{3,}');
    const DIV_FENCE = shape('(:{3,})(?=[ A-Za-z0-9_-]|[ \\t]*$)[ \\t]*(.?)');
    // C2-B-127: with a title or a label it is a plain div.
    const FIGURE = shape(':{3,} *figure(?![A-Za-z0-9_-])(?! +(?:"(?:[^"\\\\]|\\\\.)*"|\\[[^\\]]*\\]))');
    const BREAK = shape('\\*{3,}[ \\t]*$');
    const LINE_COMMENT = shape('%%(?!%)');
    const REGION_MARKER = shape('%%[ \\t]*#(?:region|endregion)(?![A-Za-z0-9_-])');
    const INDENTED_REGION_MARKER = shape('[ \\t]*' + REGION_MARKER.source);
    const CAPTION = shape('\\^ ' + CONTENT);
    const FOOTNOTE = shape('\\[\\^' + LABEL + CONTENT);
    const ABBREVIATION = shape('\\*\\[[A-Za-z0-9]+\\]: ' + CONTENT);
    const LINK = shape('\\[(?!\\^)' + LABEL + ' *[^ \\t]+( ' + TITLE + ')?( ' + attributeBlock + ')?[ \\t]*$');
    const LINK_TITLE = shape(TITLE + '( ' + attributeBlock + ')?[ \\t]*$');
    const ATTRIBUTE_LINE = shape('(?:' + attributeBlock + ')+[ \\t]*$');
    const ID_IN_ATTRIBUTES = shape('(?:[^"\'#]|' + TITLE + '|(?<![{ \\t])#)*(?<=[{ \\t])#');
    const LEAF_NAME = shape('::[A-Za-z][A-Za-z0-9_-]*(?=\\[)');
    const LEAF_TAIL = shape(ATTRIBUTES + '[ \\t]*$');
    const SNIPPET_PART = '(?:\\.[A-Za-z0-9_-]+|:(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[A-Za-z_][A-Za-z0-9_-]*=(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'|[^\\s"\'}|\\\\]+)|[A-Za-z][A-Za-z0-9_-]*)';
    const SNIPPET_PARTS = SNIPPET_PART + '(?: +' + SNIPPET_PART + ')* *';
    // A snippet has no id (C2-B-236).
    const SNIPPET = shape('\\{\\$[A-Za-z0-9_][A-Za-z0-9_-]*(?: +' + SNIPPET_PARTS + ')?\\}(?:\\{ *' + SNIPPET_PARTS + '\\})*: ' + CONTENT);
    const SNIPPET_USE = shape('\\{\\{ +\\$[A-Za-z0-9_-]+ +\\}\\}[ \\t]*$');
    const METADATA = shape('--- ?[A-Za-z0-9]*[ \\t]*$');
    const TYPED_METADATA = shape('--- ?[A-Za-z0-9]+[ \\t]*$');
    const IMAGE_START = shape('!(?=\\[)');
    const IMAGE_REFERENCE = shape('\\[[^\\]]*\\]');
    const IMAGE_TITLE = shape(' ' + TITLE + ' *\\)');
    const INCLUDE_PATH = /^\{\{ +(?:"(?:\\.|[^"\\])*"|“[^”]*”|[^ @#]*)/;
    // An unquoted value may hold an apostrophe, so a quoted one starts right behind its `:`.
    const QUOTED_VALUES = /(@[A-Za-z_][\w-]*:)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g;
    const DISPLAY_MATH = shape('\\$\\$(`+)(?!`)(?:(?!\\1).)+\\1' + ATTRIBUTES + '[ \\t]*$');
    const ROW_TAIL = shape('( ?' + attributeBlock + ATTRIBUTES + ')?(?:[ \\t]+%%.*|[ \\t]*)$');
    const PLUS_ONLY = shape('\\+[ \\t]*$');
    const MAX_DEPTH = 200;
    const LIST_END_BLANKS = 3;
    const TEXT_LEAVES = new Set(['paragraph', 'heading', 'term', 'caption']);
    const FENCED_LEAVES = new Set(['code', 'comment', 'verse', 'metadata']);
    const INDENTED = new Set(['item', 'description', 'footnote']);
    const holdsIndented = (container) => INDENTED.has(container.kind);

    class BlockScan {
        constructor(text) {
            this.text = text;
            this.marks = new Set();
            this.fences = [];
            this.textLines = new Set();
            // The comment lines among them: no code span reaches over one.
            this.comments = new Set();
            // The starts of the lines whose caret opens a paragraph.
            this.carets = [];
            // The starts of the lines that close a div.
            this.divEnds = new Set();
            this.definitions = new Set();
            this.headings = [];
            // The line starts of the table rows, each with the offset of its first pipe.
            this.rows = new Map();
            // The same line starts, each with those of all rows of its table.
            this.tables = new Map();
            this.stack = [{ kind: 'document', column: 0, content: 0, style: '' }];
            // The open paragraph, label, fence, table or definition.
            this.leaf = null;
            this.blanks = 0;
            // The blank lines at the end of the open fence.
            this.heldBlanks = 0;
            // The stack depth where a caption or the pending attribute lines apply.
            this.captionDepth = -1;
            this.attributesDepth = -1;
            this.attributeLines = [];
            // Whether those lines hold an id.
            this.idAbove = false;
            // What a `+` attached.
            this.region = null;
        }

        readLine(start) {
            const feed = this.text.indexOf('\n', start);
            const end = feed === -1 ? this.text.length : feed;
            this.start = start;
            this.line = this.text.slice(start, feed > start && this.text[feed - 1] === '\r' ? feed - 1 : end);
            this.next = end + 1;
            // Whether column 0 of the line is column 0 of the document: not behind an attached block's host.
            this.atMargin = true;
            this.inQuote = false;
        }
        test(regex, at = this.pos) {
            regex.lastIndex = at;
            return regex.exec(this.line);
        }
        atEnd() { return this.pos >= this.line.length; }
        indent() { return this.column - this.origin; }
        top() { return this.stack[this.stack.length - 1]; }
        advance(to) {
            for (; this.pos < to; this.pos++) {
                if (this.line[this.pos] === '\t') this.column += 4 - (this.column % 4);
                // A character outside the BMP is one column.
                else if (!/[\uDC00-\uDFFF]/.test(this.line[this.pos])) this.column++;
            }
        }
        skipIndent() {
            while (this.line[this.pos] === ' ' || this.line[this.pos] === '\t') this.advance(this.pos + 1);
        }

        run() {
            for (let start = 0; start < this.text.length; start = this.next) {
                this.readLine(start);
                const from = start === 0 && this.line[0] === '\uFEFF' ? 1 : 0;
                if (start === 0 && this.test(METADATA, from)) this.leaf = { kind: 'metadata' };
                else if (this.region) this.regionLine();
                else this.scanLine(this.matchLine(from));
            }
            this.dropAttributes();
            return { marks: this.marks, fences: this.fences, textLines: this.textLines, comments: this.comments, carets: this.carets, divEnds: this.divEnds, definitions: this.definitions, headings: this.headings, rows: this.rows, tables: this.tables };
        }

        // How many stack entries the line carries (C2-B-008, C2-B-025).
        matchLine(from = 0) {
            this.pos = from;
            this.column = 0;
            this.origin = 0;
            this.margin = from;
            return this.matchFrom(1);
        }
        matchAttached() {
            this.pos = 0;
            this.column = this.region.column;
            this.origin = this.region.origin;
            return this.matchFrom(this.region.host + 1);
        }
        matchFrom(index) {
            this.skipIndent();
            for (; index < this.stack.length; index++) {
                const container = this.stack[index];
                if (container.kind === 'quote') {
                    if (!this.test(QUOTE)) break;
                    this.passQuote();
                } else if (holdsIndented(container) && !this.atEnd() && this.indent() <= container.column) break;
            }
            return index;
        }
        passQuote() {
            this.inQuote = true;
            this.marks.add(this.start + this.pos);
            this.advance(this.pos + 1);
            this.origin = this.column;
            this.skipIndent();
        }

        scanLine(matched) {
            if (this.continuesDefinition() || this.commentLine(matched)) return;
            if (this.leaf && !TEXT_LEAVES.has(this.leaf.kind)) {
                if (this.bodyLine(matched) || this.attachesBelow()) return;
                matched = this.closeBody(matched);
            } else if (this.attachesBelow()) return;
            if (this.atEnd()) this.blankLine(matched);
            else if (this.leaf) this.textLine(matched);
            else if (!this.opensMetadata(matched)) this.openLine(matched, this.captionsBlock(matched));
        }
        // A line below open text continues it or ends it.
        textLine(matched) {
            const { leaf } = this;
            const paragraph = leaf.kind === 'paragraph';
            const captions = paragraph ? this.captionsParagraph(matched) : false;
            const goesOn = paragraph || this.continuesLabel(matched);
            if (goesOn && !captions && !this.interrupts(matched)) {
                leaf.lines++;
                this.textLines.add(this.start);
                return;
            }
            this.leaf = null;
            this.openLine(matched, goesOn ? captions : this.captionsBlock(matched));
        }
        blankLine(matched) {
            this.closeTo(matched);
            this.blanks++;
            this.captionDepth = -1;
            this.dropAttributes();
        }
        // Attribute lines in an item that reach no block are text. Outside of one they keep
        // their color: the block may still follow.
        dropAttributes() {
            this.attributeLines.forEach((start) => this.textLines.add(start));
            this.attributeLines = [];
            this.attributesDepth = -1;
        }
        // C2-B-137, C2-B-138: a comment line is no line for the blocks, but a region marker line is.
        commentLine(matched) {
            if ((this.leaf && FENCED_LEAVES.has(this.leaf.kind)) || !this.test(LINE_COMMENT)) return false;
            if (this.test(REGION_MARKER)) {
                this.closeLeaf();
                this.closeUnowned(matched);
                this.captionDepth = -1;
                this.blanks = 0;
            } else if (this.leaf) {
                this.textLines.add(this.start);
                this.comments.add(this.start);
            }
            return true;
        }
        // C2-B-083, C2-B-084: indented lines below a definition may continue it.
        continuesDefinition() {
            const kind = this.leaf?.kind;
            if (kind !== 'link' && kind !== 'abbreviation') return false;
            if (this.atMargin && this.pos > 0 && !this.atEnd() && !this.test(LINE_COMMENT)) {
                if (kind === 'abbreviation') {
                    if (!this.interrupts(1)) return true;
                } else {
                    const title = this.leaf.title && this.test(LINK_TITLE);
                    if (title && !title[1]) {
                        this.leaf.title = false;
                        return true;
                    }
                    if (title || this.test(ATTRIBUTE_LINE)) {
                        this.leaf = null;
                        return true;
                    }
                }
            }
            this.leaf = null;
            return false;
        }

        addRow({ lines }) {
            this.rows.set(this.start, this.start + this.pos);
            this.tables.set(this.start, lines);
            lines.push(this.start);
        }
        // Whether the open fence or table takes the line.
        bodyLine(matched) {
            const owned = matched === this.stack.length;
            if (this.leaf.kind === 'table') {
                if (this.atEnd() || !owned || !this.isRow()) return false;
                this.addRow(this.leaf);
                return true;
            }
            if (owned || this.closesComment()) {
                this.fencedLine();
                return true;
            }
            if (this.atEnd()) return false;
            return (this.leaf.kind === 'verse' && this.continuesVerse(matched)) || this.endsBodyAsComment(matched);
        }
        fencedLine() {
            const { leaf } = this;
            const closes = leaf.kind === 'metadata' ? /^---[ \t]*$/.test(this.line) : this.bareRun(leaf.char) >= leaf.length;
            // The closer of a verse ends a comment that is open in it.
            if (leaf.run && /[^ \t]/.test(this.line) && !(closes && leaf.kind === 'verse')) leaf.run.end = this.start + this.line.length;
            if (this.atEnd() && leaf.kind !== 'metadata') {
                this.heldBlanks++;
                return;
            }
            this.heldBlanks = 0;
            if (closes) {
                if (leaf.run && leaf.kind !== 'verse') leaf.run.closed = true;
                this.leaf = null;
                this.captionDepth = leaf.kind === 'code' && !leaf.raw ? this.stack.length : -1;
                this.blanks = 0;
            } else if (leaf.kind === 'verse') this.verseLine();
        }
        // The length of the run of `char` that is all the line holds from the cursor on.
        bareRun(char) {
            let end = this.pos;
            while (this.line[end] === char) end++;
            return this.test(/[ \t]*$/y, end) ? end - this.pos : 0;
        }
        // C2-B-123: a comment block in a verse ends no stanza.
        verseLine() {
            const { leaf } = this;
            if (leaf.comment > 0) {
                if (this.bareRun('%') < leaf.comment) return;
                leaf.comment = 0;
                leaf.run.closed = true;
                leaf.run = null;
                return;
            }
            leaf.comment = this.test(COMMENT_FENCE)?.[0].length ?? 0;
            if (leaf.comment > 0) {
                leaf.commentColumn = this.indent();
                leaf.run = this.openRun('%');
            } else leaf.stanza = true;
        }
        closesComment() {
            const length = this.leaf.kind === 'comment' ? this.leaf.length : this.leaf.comment ?? 0;
            return length > 0 && this.bareRun('%') >= length;
        }
        continuesVerse(matched) {
            if (this.heldBlanks > 0 || !this.leaf.stanza || this.test(REGION_MARKER) || this.interrupts(matched)) return false;
            return this.test(LINE_COMMENT) !== null || !(this.test(HEADING) || this.test(QUOTE) || this.test(ATTRIBUTE_LINE) || this.isDefinition());
        }
        // C2-B-137, C2-B-138: a comment line that the fence's container does not own closes that container alone.
        endsBodyAsComment(matched) {
            if (!this.isComment()) return false;
            let index = this.stack.length - 1;
            while (index > matched && !holdsIndented(this.stack[index]) && this.stack[index].kind !== 'quote') index--;
            const quoted = this.stack[index].kind === 'quote';
            this.closeTo(['list', 'descriptions'].includes(this.stack[index - 1].kind) ? index - 1 : index);
            if (quoted) this.captionDepth = this.stack.length;
            return true;
        }
        closeBody(matched) {
            const fenced = this.leaf.kind !== 'table';
            this.closeLeaf();
            if (!fenced || this.atEnd() || this.captionsBlock(matched)) return matched;
            this.closeUnowned(matched);
            return this.stack.length;
        }
        closeLeaf() {
            if (this.leaf?.kind === 'table') this.captionDepth = this.stack.length;
            if (this.heldBlanks > 0) this.blanks = this.heldBlanks;
            this.heldBlanks = 0;
            this.leaf = null;
        }
        closeTo(depth) {
            this.closeLeaf();
            this.stack.length = Math.min(depth, this.stack.length);
        }
        // C2-B-026: below a marker the list of an item stays open.
        closeUnowned(matched) {
            if (matched < this.stack.length) this.closeTo(this.stack[matched].kind !== 'item' || this.marker() ? matched : matched - 1);
            if (this.top().kind === 'descriptions' && !this.keepsDescriptions(this.top())) this.closeTo(this.stack.length - 1);
        }
        keepsDescriptions(list) {
            return this.indent() === list.column && this.isDescriptionMark() && this.blanks < LIST_END_BLANKS;
        }

        isComment() { return this.test(LINE_COMMENT) !== null && !this.test(REGION_MARKER); }
        isDescriptionMark() { return (this.test(TERM) ?? this.test(DESCRIPTION)) !== null; }
        isDefinition() { return (this.test(FOOTNOTE) ?? this.test(LINK) ?? this.test(ABBREVIATION)) !== null; }
        isRow() { return this.closesRow('|') || this.closesRow('+'); }
        // The list marker at the cursor. `opens`: it may start a list in a paragraph (C2-B-015).
        marker(sibling) {
            const bullet = this.test(BULLET);
            if (bullet) return { style: bullet[1], opens: true, attributes: bullet[2] && this.pos + 1, end: this.pos + bullet[0].length };
            const ordered = this.test(ORDERED);
            if (!ordered) return null;
            const [found, value = '', delimiter, attributes] = ordered;
            const end = this.pos + found.length;
            // C2-B-036, C2-B-040, C2-B-043.
            const wide = delimiter === '.' && /^[A-Z]/.test(value);
            const isText = value === '' ? delimiter === ')' || this.test(ELLIPSIS, end) : wide && this.line[end] !== ' ';
            if (isText) return null;
            return {
                style: this.orderedStyle(value, delimiter, sibling), opens: /^(?:|0*1|[aiAI])$/.test(value),
                attributes: attributes && this.pos + value.length + 1, end: wide ? end + 1 : end,
            };
        }
        // C2-B-038, C2-B-039: an open list decides how its next letter reads.
        orderedStyle(value, delimiter, sibling) {
            if (!/^[A-Za-z]/.test(value)) return '1' + delimiter;
            const base = (/^[A-Z]/.test(value) ? 'A' : 'a') + delimiter;
            if (sibling && this.blanks < LIST_END_BLANKS) {
                if (sibling.style === base + 'roman' && /^[ivxlcdm]/i.test(value)) return sibling.style;
                if (sibling.style === base + 'letter' && value.length === 1) return sibling.style;
            }
            return base + (value.length === 1 && !/i/i.test(value) ? 'letter' : 'roman');
        }
        continuesList(list) { return list?.kind === 'list' && this.marker(list)?.style === list.style; }

        // Whether the line ends the open text (C2-B-014 to C2-B-024).
        interrupts(matched) {
            if (this.test(CODE_FENCE) || this.test(COMMENT_FENCE) || this.test(BREAK)) return true;
            if (this.test(DIV_FENCE)) return this.stack.length <= MAX_DEPTH;
            if (this.line[this.pos] === '|') return this.closesRow('|');
            if (this.isDescriptionMark()) return this.isSiblingMark(matched);
            if (matched === 1 && this.stack[1]?.kind === 'footnote' && this.isAtMargin() && this.isDefinition()) return true;
            const marker = this.marker();
            return marker !== null && this.markerInterrupts(matched, marker.opens);
        }
        isAtMargin() { return this.atMargin && this.pos === this.margin; }
        isSiblingMark(matched) {
            const inside = matched === this.stack.length;
            const container = inside ? this.top() : this.stack[matched];
            return container.kind === (inside ? 'descriptions' : 'description') && this.indent() === container.column;
        }
        markerInterrupts(matched, opens) {
            const { stack } = this;
            if (matched === stack.length) return opens && this.nestedMarkerInterrupts();
            const container = stack[matched];
            // At the cap only a sibling fits (C2-B-190).
            if (stack.length >= MAX_DEPTH && !(stack.length === MAX_DEPTH && this.continuesList(stack[matched - 1]))) return false;
            const outer = stack[matched - 2];
            if (container.kind === 'quote') return opens && holdsIndented(stack[matched - 1]);
            if (container.kind === 'item') return this.indent() <= container.column || holdsIndented(outer);
            if (!holdsIndented(container)) return false;
            return this.holdsList(matched) || (opens && container.kind === 'description' && this.indent() < container.column && holdsIndented(outer));
        }
        nestedMarkerInterrupts() {
            const { stack } = this;
            if (holdsIndented(this.top())) return stack.length < MAX_DEPTH;
            if (this.top().kind !== 'descriptions' || this.indent() === this.top().column) return false;
            return this.indent() > this.top().column ? holdsIndented(stack[stack.length - 2]) : stack.some(holdsIndented);
        }
        // Whether a list is open in the container at `index`, outside every quote in it (C2-B-020).
        holdsList(index) {
            const inner = this.stack.slice(index + 1).find(({ kind }) => kind === 'quote' || kind === 'list');
            return inner?.kind === 'list';
        }
        // C2-B-234.
        continuesLabel(matched) { return matched === this.stack.length && this.indent() > this.leaf.column; }
        captionsParagraph(matched) {
            if (!this.test(CAPTION)) return false;
            return matched < this.stack.length ? this.stack[matched].kind === 'quote' : this.leaf.lines === 1 && this.leaf.captioned;
        }
        captionsBlock(matched) {
            if (!this.test(CAPTION)) return false;
            return matched < this.stack.length ? this.stack[matched].kind === 'quote' : this.captionDepth === this.stack.length;
        }
        // C2-B-166, C2-B-175: whether the line is a row that starts with `first`. The last pipe outside code and the row's attributes closes it.
        closesRow(first) {
            const { line } = this;
            if (line[this.pos] !== first) return false;
            const last = this.lastPipe(line.length);
            if (first !== '|') return last !== -1 && this.test(/[ \t]*$/y, last + 1) !== null;
            if (last !== -1 && this.test(ROW_TAIL, last + 1)) return true;
            const pipes = /\|(?= ?\{)/g;
            pipes.lastIndex = this.pos + 1;
            for (let pipe = pipes.exec(line); pipe; pipe = pipes.exec(line)) {
                const at = pipe.index;
                const attributes = this.test(ROW_TAIL, at + 1)?.[1] ?? '';
                if (attributes !== '' && at + attributes.length >= last && this.lastPipe(at + 1) === at) return true;
            }
            return false;
        }
        // The last pipe before `end` outside code, or -1.
        lastPipe(end) {
            const line = this.line.slice(0, end);
            const lastRuns = this.lastRuns(line);
            let last = -1;
            let code = 0;
            const parts = /\\[^`]?|`+|\|/g;
            parts.lastIndex = this.pos + 1;
            for (let part = parts.exec(line); part; part = parts.exec(line)) {
                const [found] = part;
                if (found[0] === '`') {
                    if (code > 0) code = found.length === code ? 0 : code;
                    else if (lastRuns.get(found.length) > part.index) code = found.length;
                } else if (code > 0) {
                    // An escape in code is text, and so is a pipe.
                    if (found.length > 1) parts.lastIndex--;
                } else if (found === '|') last = part.index;
            }
            return last;
        }
        // The last backtick run of each length in the text.
        lastRuns(text) {
            return new Map(Array.from(text.includes('`') ? text.matchAll(/`+/g) : [], (run) => [run[0].length, run.index]));
        }
        // C2-B-238: the label ends at its matching bracket, and only attributes stand behind it.
        isLeafExtension() {
            const name = this.test(LEAF_NAME);
            const end = name ? this.labelEnd(this.pos + name[0].length) : -1;
            return end !== -1 && this.test(LEAF_TAIL, end) !== null;
        }
        // The offset behind the bracket that closes the one at `from`, or -1.
        labelEnd(from) {
            const lastRuns = this.lastRuns(this.line);
            const parts = /\\.?|`+|\{[%#]?|[[\]]/g;
            const ends = {};
            parts.lastIndex = from;
            let depth = 0;
            let code = 0;
            for (let part = parts.exec(this.line); part; part = parts.exec(this.line)) {
                const [found] = part;
                if (found[0] === '`') {
                    if (code > 0) code = found.length === code ? 0 : code;
                    else if (lastRuns.get(found.length) > part.index) code = found.length;
                } else if (code > 0) {
                    if (found.length > 1) parts.lastIndex--;
                } else if (found[0] === '{' && !isBrokenBlock(this.line, part.index) && this.test(ATTRIBUTE_BLOCK, part.index)) {
                    // C2-I-043: a valid attribute block comes first, and what it holds is no bracket or comment.
                    parts.lastIndex = ATTRIBUTE_BLOCK.lastIndex;
                } else if (found[0] === '{') {
                    if (found.length === 1) continue;
                    // A bracket in a braced comment is none (C2-I-025).
                    const closer = found[1] + '}';
                    ends[closer] ??= this.line.lastIndexOf(closer);
                    if (ends[closer] >= parts.lastIndex) parts.lastIndex = this.line.indexOf(closer, parts.lastIndex) + 2;
                } else if (found === '[') depth++;
                else if (found === ']' && --depth === 0) return part.index + 1;
            }
            return -1;
        }
        // Whether one image is all the line holds.
        isImage() {
            const label = this.test(IMAGE_START) ? this.labelEnd(this.pos + 1) : -1;
            if (label === -1) return false;
            const reference = this.test(IMAGE_REFERENCE, label);
            const end = reference ? label + reference[0].length : this.destinationEnd(label);
            return end !== -1 && this.test(LEAF_TAIL, end) !== null;
        }
        // The offset behind the parenthesis that closes the one at `from`, or -1.
        destinationEnd(from) {
            const { line } = this;
            if (line[from] !== '(') return -1;
            for (let at = from, depth = 0; at < line.length; at++) {
                const char = line[at];
                if (char === '\\') at++;
                else if (char === '(') depth++;
                else if (char === ')' && --depth === 0) return at + 1;
                else if (char === ' ' || char === '\t') return depth === 1 && this.test(IMAGE_TITLE, at) ? IMAGE_TITLE.lastIndex : -1;
            }
            return -1;
        }

        // C2-B-232.
        opensMetadata(matched) {
            if (!this.atMargin || !this.test(TYPED_METADATA, 0)) return false;
            if (this.stack.slice(1, matched).some(({ kind }) => !['list', 'item', 'descriptions', 'description'].includes(kind))) return false;
            if (this.attributesDepth === -1 ? this.blanks === 0 : this.attributesDepth !== 1) return false;
            this.closeTo(1);
            this.attributeLines = [];
            this.leaf = { kind: 'metadata' };
            this.blanks = 0;
            this.captionDepth = -1;
            this.attributesDepth = -1;
            return true;
        }
        openLine(matched, captions) {
            const depth = this.attributesDepth;
            this.idAbove = depth !== -1 && this.idAbove;
            if (captions) this.closeTo(matched);
            else this.closeUnowned(matched);
            if (depth > this.stack.length) this.dropAttributes();
            this.attributesDepth = -1;
            if (!this.test(ATTRIBUTE_LINE)) this.attributeLines = [];
            this.captionDepth = -1;
            if (captions) this.leaf = { kind: 'caption', column: this.indent() };
            else this.openBlocks();
            this.blanks = 0;
        }
        openBlocks() {
            this.noteContent();
            while (this.openContainer()) {
                if (this.atEnd()) return;
                this.noteContent();
                if (this.attachesBehindMarker()) return;
            }
            this.leaf = this.openLeaf();
        }
        noteContent() {
            if (this.top().content < 0) this.top().content = this.indent();
        }
        openContainer() {
            if (this.stack.length > MAX_DEPTH) return false;
            if (this.test(QUOTE)) {
                this.stack.push({ kind: 'quote', column: 0, content: 0 });
                this.passQuote();
                return true;
            }
            const marker = this.marker(this.top());
            if (marker) return this.openItem(marker);
            const isDescription = this.top().kind === 'descriptions';
            const mark = isDescription ? this.test(DESCRIPTION) : this.stack.length === 1 && this.isAtMargin() && this.test(FOOTNOTE);
            if (!mark) return false;
            if (!isDescription) this.definitions.add(this.start);
            this.stack.push({ kind: isDescription ? 'description' : 'footnote', column: this.indent(), content: -1 });
            this.advance(this.pos + mark[0].length);
            this.skipIndent();
            return true;
        }
        openItem({ style, attributes, end }) {
            const column = this.indent();
            // C2-B-050, C2-B-052.
            if (this.top().kind === 'list' && (this.top().style !== style || this.blanks >= LIST_END_BLANKS)) this.stack.pop();
            if (this.top().kind !== 'list') {
                if (this.stack.length >= MAX_DEPTH) return false;
                this.stack.push({ kind: 'list', column, content: 0, style });
            }
            this.stack.push({ kind: 'item', column, content: -1 });
            this.marks.add(this.start + this.pos);
            if (attributes) this.marks.add(this.start + attributes);
            this.advance(end);
            this.takeTaskBox();
            this.skipIndent();
            return true;
        }
        takeTaskBox() {
            const box = this.test(TASK_BOX_MARK);
            if (!box) return;
            this.marks.add(this.start + this.pos);
            this.top().content = this.indent();
            this.advance(this.pos + box[0].length);
        }

        openRun(ch) {
            const run = {
                at: this.start + this.pos,
                end: this.start + this.line.length,
                ch,
                closed: false,
                quoted: this.inQuote,
                depth: this.stack.filter(({ kind }) => kind === 'quote' || holdsIndented({ kind })).length,
            };
            this.fences.push(run);
            return run;
        }
        // The block at the cursor, or null for one that holds no further line.
        openLeaf() {
            const column = this.indent();
            if (this.test(HEADING)) {
                this.headings.push(this.start + this.pos);
                return { kind: 'heading', column };
            }
            const code = this.test(CODE_FENCE);
            if (code) return { kind: 'code', char: '`', length: code[1].length, column, raw: /^`+ ?=/.test(code[0]), run: this.openRun('`') };
            const comment = this.test(COMMENT_FENCE);
            if (comment) return { kind: 'comment', char: '%', length: comment[0].length, column, run: this.openRun('%') };
            if (this.test(BREAK) || this.test(LINE_COMMENT)) return null;
            const div = this.test(DIV_FENCE);
            if (div) return this.openDiv(div[1].length, div[2]);
            if (this.test(TERM)) {
                if (this.top().kind !== 'descriptions') this.stack.push({ kind: 'descriptions', column, content: 0 });
                return { kind: 'term', column };
            }
            if (this.closesRow('|')) {
                const table = { kind: 'table', lines: [] };
                this.addRow(table);
                return table;
            }
            if (this.test(ATTRIBUTE_LINE)) {
                this.attributesDepth = this.stack.length;
                this.idAbove ||= this.test(ID_IN_ATTRIBUTES) !== null;
                if (this.stack.length > 1 && /^[ \t]*$/.test(this.line.slice(0, this.pos))) this.attributeLines.push(this.start);
                return null;
            }
            if (this.isInclude() || this.isLeafExtension() || this.test(SNIPPET_USE)) return null;
            const definition = this.stack.length === 1 && this.isAtMargin() ? this.openDefinition() : undefined;
            if (definition !== undefined) {
                this.definitions.add(this.start);
                return definition;
            }
            if (this.test(CAPTION) && /^[\uFEFF \t>]*$/.test(this.line.slice(0, this.pos))) this.carets.push(this.start);
            return { kind: 'paragraph', lines: 1, captioned: this.isImage() || this.test(DISPLAY_MATH) !== null };
        }
        openDefinition() {
            if (!this.idAbove && this.test(SNIPPET)) return null;
            if (this.test(ABBREVIATION)) return { kind: 'abbreviation' };
            const link = this.test(LINK);
            if (!link) return undefined;
            return link[2] ? null : { kind: 'link', title: !link[1] };
        }
        isInclude() {
            const rest = this.line.slice(this.pos);
            if (!rest.startsWith('{{ ') || !isIncludeLine(rest)) return false;
            // C2-B-147: a code include takes a caption.
            if (/@code(?![\w-])/.test(rest.replace(INCLUDE_PATH, '').replace(QUOTED_VALUES, '$1'))) this.captionDepth = this.stack.length;
            return true;
        }
        // C2-B-125, C2-B-126.
        openDiv(length, sign) {
            for (let index = this.stack.length - 1; sign === '' && this.stack[index].kind === 'div'; index--) {
                const div = this.stack[index];
                if (div.length > length) continue;
                this.closeTo(index);
                this.divEnds.add(this.start);
                if (div.captioned) this.captionDepth = this.stack.length;
                return null;
            }
            if (this.stack.length > MAX_DEPTH) return { kind: 'paragraph', lines: 1, captioned: false };
            if (sign === '|') return { kind: 'verse', char: ':', length, column: 0, comment: 0, stanza: false };
            // Figure groups do not nest.
            const figure = this.test(FIGURE) !== null && !this.stack.some((open) => open.figure);
            this.stack.push({ kind: 'div', length, column: 0, content: 0, figure, captioned: sign === '>' || figure });
            return null;
        }

        // Whether the line below a `+` lets it attach (C2-B-243, C2-B-244).
        attachesNext(behindMarker) {
            const { start, line, next, pos, column, origin, margin, atMargin } = this;
            let attaches = false;
            while (this.next < this.text.length) {
                this.readLine(this.next);
                const matched = this.matchLine();
                // C2-B-243: a comment line at any indent stands between the two.
                const isComment = this.test(/[ \t]*%%(?!%)/y, 0) !== null;
                if (isComment && !behindMarker && !this.test(INDENTED_REGION_MARKER, 0)) continue;
                if (isComment || /^[ \t]/.test(this.line) || this.line === '') break;
                const item = this.stack.length - 1;
                attaches = !behindMarker || !(this.test(ATTRIBUTE_LINE, 0) || (matched === item && this.continuesList(this.stack[item - 1])));
                break;
            }
            Object.assign(this, { start, line, next, pos, column, origin, margin, atMargin });
            return attaches;
        }
        attachesBelow() {
            const { leaf } = this;
            const host = this.top();
            if (!this.atMargin || !this.test(PLUS_ONLY, 0) || !(host.kind === 'item' || host.kind === 'quote')) return false;
            const above = this.text.slice(this.text.lastIndexOf('\n', this.start - 2) + 1, Math.max(0, this.start - 1));
            if (this.start === 0 || /^[> \t\r]*$/.test(above) || !this.attachesNext(false)) return false;
            this.region = { host: this.stack.length - 1, opened: false, ...this.hostPrefix() };
            // C2-B-256: it ends a fence that opened left of the item's content.
            if (host.kind === 'item' && leaf?.comment > 0 && leaf.commentColumn < host.content) Object.assign(leaf, { comment: 0, run: null });
            else if (host.kind === 'item' && (leaf?.kind === 'code' || leaf?.kind === 'comment') && leaf.column < host.content) this.closeLeaf();
            if (this.leaf && FENCED_LEAVES.has(this.leaf.kind)) this.heldBlanks++;
            else this.blankLine(this.stack.length);
            return true;
        }
        attachesBehindMarker() {
            if (this.region || this.top().kind !== 'item' || !this.test(PLUS_ONLY) || !this.attachesNext(true)) return false;
            this.region = {
                host: this.stack.length - 1, opened: false, column: this.column, origin: this.origin,
                behindMarker: true, merges: true, boxed: this.line[this.pos - 2] === ' ' || this.line[this.pos - 2] === ']',
            };
            return true;
        }
        // C2-B-251: the columns that the containers of the host take in front of an attached line.
        hostPrefix(host = this.stack.length - 1) {
            let column = 0;
            let origin = 0;
            for (const container of this.stack.slice(1, host + 1)) {
                if (container.kind === 'quote') {
                    origin = column + 1;
                    column += 2;
                } else if (holdsIndented(container)) column = Math.max(column, origin + (container.content < 0 ? container.column + 2 : container.content));
            }
            return { column, origin };
        }
        regionLine() {
            const { region } = this;
            if (region.merges) {
                this.mergedLine();
                return;
            }
            if (!this.regionTakes()) {
                this.region = null;
                this.atMargin = true;
                this.scanLine(this.matchLine());
                return;
            }
            this.atMargin = false;
            const matched = this.matchAttached();
            const comment = this.isComment();
            this.scanLine(matched);
            this.noteTarget(comment);
        }
        // C2-B-252: the line goes on behind the marker.
        mergedLine() {
            const { region } = this;
            region.merges = false;
            this.pos = 0;
            this.column = region.column;
            this.origin = region.origin;
            this.atMargin = false;
            if (!region.boxed && this.test(TASK_BOX_MARK)) {
                this.takeTaskBox();
                this.skipIndent();
            }
            this.scanLine(this.stack.length);
            this.noteTarget(false);
        }
        noteTarget(comment) {
            const { region } = this;
            if (region.opened || comment || this.attributesDepth !== -1) return;
            region.opened = true;
            if (region.behindMarker) Object.assign(region, this.hostPrefix(region.host));
        }
        // C2-B-246 to C2-B-250.
        regionTakes() {
            const { region, stack } = this;
            const blank = /^[ \t]*$/.test(this.line);
            if (!region.opened) {
                const matched = this.matchLine();
                return this.atEnd() ? !blank : !(this.test(REGION_MARKER) && matched <= region.host);
            }
            const host = stack[region.host];
            const continuesHost = host.kind === 'item' && this.matchLine() === region.host && this.continuesList(stack[region.host - 1]);
            this.atMargin = false;
            const matched = this.matchAttached();
            if (this.leaf && FENCED_LEAVES.has(this.leaf.kind) && (matched === stack.length || this.closesComment())) return true;
            if (stack.some(({ kind }, index) => kind === 'div' && index > region.host && index < matched)) return true;
            if (continuesHost) return false;
            if (this.atEnd()) return !blank && matched > region.host + 1;
            return this.captionsTarget(matched) || this.isInTarget(matched);
        }
        captionsTarget(matched) {
            const { leaf } = this;
            if (leaf?.kind === 'paragraph' ? this.captionsParagraph(matched) : this.captionsBlock(matched)) return true;
            if (leaf?.kind === 'table' && matched === this.stack.length && this.test(CAPTION)) return true;
            return this.isComment() && this.captionDepth === this.stack.length;
        }
        isInTarget(matched) {
            const { leaf, stack } = this;
            const target = this.region.host + 1;
            if (this.isComment()) return leaf !== null || stack.length > target;
            if (leaf && TEXT_LEAVES.has(leaf.kind) && (leaf.kind === 'paragraph' || this.continuesLabel(matched)) && !this.interrupts(matched)) return true;
            if (leaf?.kind === 'verse' && this.continuesVerse(matched)) return true;
            if (leaf?.kind === 'table' && matched === stack.length && this.isRow()) return true;
            let depth = matched;
            if (stack[matched]?.kind === 'item' && !(this.continuesList(stack[matched - 1]) && this.blanks < LIST_END_BLANKS)) depth--;
            const top = stack[depth - 1];
            if (top.kind === 'descriptions' && !this.keepsDescriptions(top)) depth--;
            return depth > target;
        }
    }

    // The texts used last: the body of a fence is a text of its own, and the document goes on below it.
    const memo = new Map();
    return (text) => {
        const scan = memo.get(text) ?? new BlockScan(text).run();
        memo.delete(text);
        memo.set(text, scan);
        if (memo.size > 8) memo.delete(memo.keys().next().value);
        return scan;
    };
}

// What the rules below share. `blockScan` reads the blocks of a text.
const carveBlocks = (() => {
    const ATTRIBUTE_PART = '(?:[.#][\\w-]+|:(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[A-Za-z][\\w-]*|[A-Za-z_][\\w-]*=(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'|[^ \\t\\r\\n"\'}|\\\\]+))';
    const ATTRIBUTE_BLOCKS = '(?:\\{ *' + ATTRIBUTE_PART + '(?: +' + ATTRIBUTE_PART + ')* *\\})';
    const INCLUDE_OPTIONS = '(?: *@[A-Za-z_][\\w-]*(?::(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'|[^ \\t}@"\'][^ \\t}@]*))?)*';
    const INCLUDE_LINE = RegExp('^\\{\\{ +(?:"(?:[^"\\\\]|\\\\.)+"|“[^”]+”|[^#@} "“][^#@} "“]*)' + INCLUDE_OPTIONS + '(?: *#[A-Za-z0-9_][\\w-]*' + INCLUDE_OPTIONS + ')? +\\}\\}$');
    // Not `trim`: other white space is content. A regular expression for the end would be quadratic.
    const strip = (line) => {
        let end = line.length;
        while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end--;
        return line.slice(0, end).replace(/^\uFEFF?[ \t]*/, '');
    };
    function firstAtOrAfter(sorted, at) {
        var low = 0;
        var high = sorted.length;
        while (low < high) {
            var middle = (low + high) >>> 1;
            if (sorted[middle] < at) low = middle + 1;
            else high = middle;
        }
        return low;
    }
    const METADATA_RULES = new Set(['front-matter', 'metadata-block']);
    return { METADATA_RULES, ATTRIBUTE_BLOCKS, INCLUDE_LINE, strip, firstAtOrAfter, blockScan: blockScanner(ATTRIBUTE_BLOCKS, ATTRIBUTE_PART, (line) => INCLUDE_LINE.test(strip(line))) };
})();

(function (Prism) {
    if (!Prism) {
        return;
    }

    // Inline attribute block: {#id .class key="val"} - reused by spans, divs,
    // headings and extension calls.
    // The payload is STRICT (spec PART 9 S14): a class/id/key is the grammar's
    // `identifier` production, a letter or `_` then letters, digits, `_` and `-`.
    // So `{2=v}`, `{-a}` and `{a:b}` stay literal text rather than scoping as an
    // attribute block, and one invalid name is enough to leave the whole run
    // literal. A colon belongs to the VALUE grammar, not the key: an unquoted
    // value may contain dots and colons, so `{k=a:b}` is a real attribute block.
    var attrItem = /(?::(?:[A-Za-z0-9]{1,8}(?:-[A-Za-z0-9]{1,8})*)?|[.#][A-Za-z0-9_][\w-]*|[A-Za-z_][\w-]*(?:=(?:"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|[^\s"'{}|\\]+))?)/.source;
    // The parts of C2-I-029 to C2-I-032: an unquoted value holds no pipe or backslash.
    var strictAttrItem = /(?::(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[.#][\w-]+|[A-Za-z_][\w-]*=(?:"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|[^\s"'\\|}]+)|[A-Za-z][\w-]*)/.source;
    // In a table cell, where an unescaped pipe ends the cell before its attributes are read (C2-B-169).
    var cellAttrItem = strictAttrItem.split('\\\\\\r\\n]').join('\\\\\\r\\n|]');
    // The attribute blocks of a table row stand at most one space behind the pipe (C2-B-167).
    // A backtick there could close code that holds the pipe, so such a row stays text.
    var rowAttrItem = strictAttrItem.split('[^').join('[^`');
    var rowAttributes = '(?: ?(?:\\{[ \\t]*' + rowAttrItem + '(?:[ \\t]+' + rowAttrItem + ')*[ \\t]*\\})+)?';
    // Where the row has a backtick, one in the comment could close code that holds the pipe.
    var rowComment = '[ \\t]+%%(?![^|\\r\\n]*\\|)(?:[^`\\r\\n]*|(?<!`[^\\r\\n]*)[^\\r\\n]*)';
    // A LIST MARKER MAY BE GLUED TO AN ATTRIBUTE BLOCK (`-{#x} item`), so the
    // marker rule has to look past a whole block to decide it is a marker at
    // all. That lookahead spelled the item alternation out a second time, and
    // the copy went stale: when the language attribute (`{:fr}`) was added to
    // `attrItem`, `-{:fr} item` stopped scoping its `-` as a marker while
    // `-{.c} item` still did. Built from `attrItem` now, so there is one
    // spelling of what an attribute item is and the marker rule cannot drift
    // from the attribute rule again.
    var gluedAttrBlock =
        '(?=\\{\\s*(?:' + attrItem + '(?:\\s+' + attrItem + ')*\\s*)?\\}[ \\t]+[^ \\t\\r\\n])';
    var gluedAttrRun = '\\{\\s*(?:' + attrItem + '(?:\\s+' + attrItem + ')*\\s*)?\\}';
    // The blocks between a cell's pipe and its content; only the first may start with an alignment sign.
    var cellAttrs = cellAttrItem + '(?:[ \\t]+' + cellAttrItem + ')*';
    var cellBlocks = '(?:\\{(?![ \\t]*\\})(?:[<>~][\\^~v]?|\\?[\\^~v])?(?:[ \\t]*' + cellAttrs + ')?[ \\t]*\\}(?:\\{[ \\t]*' + cellAttrs + '[ \\t]*\\})*)?';
    // BALANCED BRACKET TEXT - the body of a link label, an image alt text and a
    // bracketed span.
    //
    // The spec (`resources/grammar.ebnf`, `link_text`) says the label ends at
    // the MATCHING `]`, and that the scan is escape-aware. A `[^\]]*` body says
    // neither: it stops at the FIRST `]`, so `![t[z]](/i.png)` closed the label
    // at `z]`, wanted a `(` and found the second `]`, and the whole image went
    // unscoped (carve-grammars#226). The same body also accepted an UNBALANCED
    // opener - `[t[z](/u)` scoped from the outer `[`, where the engine reads
    // `[t` as prose and `[z](/u)` as the link.
    //
    // Escape-awareness is not an extra: without it `\[` would read as an
    // unbalanced opener and `[t\[z](/u)` would STOP being scoped. It also makes
    // `[a\]b](/u)` a link, which it always was in the engine.
    //
    // LINKS NEVER NEST (grammar.ebnf, SEMANTIC CONSTRAINT): an inner bracket
    // run is part of the TEXT, never a second link, so there is one scope over
    // the whole construct and no `inside` recursion here.
    //
    // A regex cannot count, so the nesting is unrolled to FOUR levels. Deeper
    // than that the construct stays unscoped - which is what every depth did
    // before, so the bound loses nothing that used to work.
    // Every quantifier here is BOUNDED. Unbounded, the body is a scan to the
    // end of the document at every `[` the tokenizer tries, and Prism tries
    // each position - which is quadratic in the document, not in the label. An
    // escaped bracket is an ordinary body character, so `\[` repeated is one
    // long label candidate and was the worst shape of all.
    var bracketChar = /(?:[^\[\]\\]|\\[\s\S])/.source;
    var BRACKET_SCAN = '{0,512}';
    var bracketText = bracketChar + BRACKET_SCAN;
    for (var bracketDepth = 0; bracketDepth < 3; bracketDepth++) {
        bracketText = '(?:' + bracketChar + '|\\[' + bracketText + '\\])' + BRACKET_SCAN;
    }
    // An inline note's body: the same nesting, but a soft line break and not a
    // blank line.
    // A lone CR is a character of its line (C2-B-010).
    var noteChar = '(?:\\\\?(?:[^\\[\\]\\\\\\r\\n]|\\r(?!\\n))|\\\\[\\[\\]\\\\]|\\\\?\\r?\\n(?![ \\t]*\\r?\\n))';
    var noteText = noteChar + '{0,512}';
    for (var noteDepth = 0; noteDepth < 3; noteDepth++) {
        noteText = '(?:' + noteChar + '|\\[' + noteText + '\\])' + BRACKET_SCAN;
    }
    // The same body, required to be non-empty, for the rules that reject `[]`.
    var bracketTextNonEmpty = '(?!\\])' + bracketText;
    // ... and additionally not opening on the `^` that marks a footnote
    // reference, for the two span rules that guarded against it before.
    var bracketTextSpan = '(?![\\]^])' + bracketText;
    var extensionName = '(?:[A-Za-z]|[A-Za-z_][A-Za-z0-9_-]*[A-Za-z0-9])';
    var escapedColon = /(?<=(?<!\\)(?:\\\\){0,32}\\:)/.source;
    // Code spans of any tick width are opaque to the bracket count (C2-B-238).
    // Each unrolled level has its own capture, so its closer uses that level's
    // backreference rather than the code run of a different nested bracket.
    var leafCodeGroup = 0;
    function leafLabel(depth) {
        var group = ++leafCodeGroup;
        var codeName = `leafCode${group}`;
        var literalName = `leafLiteral${group}`;
        var code = '(?<!`)(?<' + codeName + '>`+)(?!`)(?:(?!(?<!`)\\k<' + codeName
            + '>(?!`))[^\\r\\n])*(?<!`)\\k<' + codeName + '>(?!`)';
        var literal = '(?<!`)(?<' + literalName + '>`+)(?!`)(?![^\\r\\n]*(?<!`)\\k<' + literalName + '>(?!`))';
        var nested = depth ? '|\\[' + leafLabel(depth - 1) + '\\]' : '';
        return '(?:' + code + '|' + literal + '|\\\\[^\\r\\n]|[^\\[\\]\\\\`\\r\\n]' + nested + '){0,512}';
    }
    var leafBody = leafLabel(3);
    // Attribute values can quote a brace; the tail still belongs to the leaf.
    var leafAttrBlock = /\{(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^{}"'\r\n])*\}/.source;
    // An escaped opener is text: `\[x](u)` is not a link (carve-grammars#460).
    // The lookbehind sits after the opener, so it only runs where one matched.
    var unescaped = function (opener) {
        return opener + '(?<!(?:^(?<![^\\r\\n])|[^\\\\])(?:\\\\\\\\)*\\\\' + opener + ')';
    };
    // Not behind an odd backslash run: an even run is escaped backslashes. Bounded at 32 pairs.
    var notEscaped = '(?<!(?<!\\\\)(?:\\\\\\\\){0,32}\\\\)';
    // Snippets (C2-B-236, C2-I-128), the TextMate rules' spelling. A
    // definition's marker parts and glued blocks take no id; the blocks glued
    // after a use may.
    var snippetName = '[A-Za-z0-9_][A-Za-z0-9_-]*';
    var snippetPartTail = /:(?:[A-Za-z0-9]{1,8}(?:-[A-Za-z0-9]{1,8})*)?|[A-Za-z_][A-Za-z0-9_-]*=(?:"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|[^\s"'{}|\\]+)|[A-Za-z][A-Za-z0-9_-]*/.source;
    var snippetDefinitionPart = '(?:\\.[A-Za-z0-9_-]+|' + snippetPartTail + ')';
    var snippetUsePart = '(?:[.#][A-Za-z0-9_-]+|' + snippetPartTail + ')';
    var snippetDefinitionHead = '\\{\\$' + snippetName + '(?:(?: +' + snippetDefinitionPart + ')+ *)?\\}'
        + '(?:\\{ *' + snippetDefinitionPart + '(?: +' + snippetDefinitionPart + ')* *\\})*:';
    // C2-I-026: the characters on the two sides of braced comments are tested as if glued.
    var bracedComments = '(?:\\{%(?:[^%]|%(?!\\})){0,4096}?%\\})*';
    // A mention or tag name (C2-I-092): runs of letters, digits, `_` and `-`
    // joined by single dots, holding a letter, not ending in a hyphen; a run
    // directly followed by a Unicode letter, number or mark is text. Needs `u`.
    var tagName = '(?!(?=(?<run>[A-Za-z0-9_.-]*))\\k<run>[\\p{L}\\p{N}\\p{M}])'
        + '(?=(?:[A-Za-z0-9_-]|\\.(?=[A-Za-z0-9_-]))*[A-Za-z])[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*(?<!-)';
    // An EMPTY block is valid only glued to a preceding `]` (`[x]{}` ->
    // <span>x</span>); a bare `{}` in prose is literal text (corpus 123).
    // An EMPTY attribute block is valid only where it is glued to a preceding
    // `]` (`[x]{}` -> <span>x</span>); a bare `{}` in prose is literal text
    // (corpus 123). Prism tokenizes left to right, so the span and its empty
    // block have to be ONE rule -- a lookbehind would lose its `]` to the span.
    var spanEmptyAttrs = {
        pattern: new RegExp(unescaped('\\[') + bracketTextSpan + '\\]\\{\\s*\\}'),
        inside: {
            'attr-value': { pattern: /\{\s*\}/, inside: { 'punctuation': /[{}]/ } },
            'string': new RegExp('\\[' + bracketText + '\\]'),
        },
    };
    // The glued attribute blocks that may end a code or div opener (C2-B-254).
    var openerAttrRun = '(?:\\{[ \\t]*' + strictAttrItem + '(?:[ \\t]+' + strictAttrItem + ')*[ \\t]*\\})+';
    // A fence's info string (grammar.ebnf `code_fence_info`), or a raw format, which takes no attributes (C2-B-105).
    // A quoted title, escape-aware like the engine's (C2-B-117).
    var fenceTitle = '"(?:\\\\.|[^"\\\\\\r\\n])*"';
    // No backtick anywhere in the info string (C2-B-118); checked once up front, a per-run check rescans the line.
    // `(?!`)` first: a fence run cut short fails at once instead of rescanning the line per length.
    var codeFenceInfo = '(?!`)(?![^\\r\\n]*`)(?:(?:[A-Za-z0-9_+#./-]+(?: +' + fenceTitle + ')?(?: +\\[[^\\]\\r\\n]*\\])?|' + fenceTitle + '(?: +\\[[^\\]\\r\\n]*\\])?|\\[[^\\]\\r\\n]*\\])(?: *' + openerAttrRun + ')?|' + openerAttrRun + ')|=[A-Za-z_][\\w-]*';
    // The attribute blocks ending a code fence opener whose fence follows `lead`; a raw fence takes none.
    var fenceAttributes = (lead) => ({
        pattern: RegExp('(^' + lead + '(?:`{3,}(?!`)|~{3,}(?!~))(?![^\\r\\n]*`)(?: ?(?:(?:[A-Za-z0-9_+#./-]+(?: +' + fenceTitle + ')?(?: +\\[[^\\]\\r\\n]*\\])?|' + fenceTitle + '(?: +\\[[^\\]\\r\\n]*\\])?|\\[[^\\]\\r\\n]*\\]) *)?)?)'
            + openerAttrRun + '(?=[ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n|$(?![\\s\\S])))'),
        lookbehind: true,
        alias: 'attr-value',
        inside: null,
    });
    var codeOpenerAttributes = fenceAttributes('\\uFEFF?[ \\t]*');
    var quotedCodeOpenerAttributes = fenceAttributes(' [ \\t]*');
    var itemCodeOpenerAttributes = fenceAttributes('');
    // A delimited comment joins no attribute run (carve#2932), so a glued block
    // fails when its run starts right after a comment's `%}`; the opener is
    // required because `{k=a%}` ends an attribute block the same way. Checked
    // only after a block matched; bounded, so a run past 64 blocks scopes its tail.
    // The closer a block glues to is not an escaped character: `x\]{.c}` is text.
    var afterEscape = '(?<!(?<!\\\\)(?:\\\\\\\\){0,32}\\\\[^\\r\\n])';
    var noCommentRun = '(?<!\\{%(?:[^%\\r\\n]|%(?!\\})|(?:\\r\\n|\\r(?!\\n)|\\n)(?![ \\t\\r]*(?:\\r\\n|\\r(?!\\n)|\\n))){0,4096}%\\}(?:[ \\t]{0,64}\\{[^{}\\r\\n]{0,512}\\}){1,64})';
    var linkDestinationBeforeAttr = '(?:(?=\\{)(?<=(?<!\\\\)(?:\\\\\\\\){0,32}\\[(?:[^\\[\\]\\\\\\n]|\\\\.){0,4096}\\]\\((?:[^()\\r\\n]|\\([^()\\r\\n]{0,256}\\)|\\([^()\\r\\n]{0,256}\\([^()\\r\\n]{0,256}\\)[^()\\r\\n]{0,256}\\)){0,2048}\\))|(?=\\{)(?<=(?:^(?<![^\\r\\n])|(?:\\r\\n|\\r(?!\\n)|\\n))[^\\[\\]\\r\\n]{0,4096}(?<!(?<!\\\\)(?:\\\\\\\\){0,32}\\\\)\\]\\((?:[^()\\r\\n]|\\([^()\\r\\n]{0,256}\\)|\\([^()\\r\\n]{0,256}\\([^()\\r\\n]{0,256}\\)[^()\\r\\n]{0,256}\\)){0,2048}\\)))';
    // `08-attributes.ebnf` `continuation`: an attribute line wraps only onto a
    // non-blank line indented past its `{`, so `{.a` + newline + `.b}` is text.
    // A regex cannot compare tab-expanded columns, so the pattern admits any
    // indented line and `pastOpenerColumn` checks the columns.
    var attrLineIndent = '[ \\t]+';
    var attrLinePad = '[ \\t]*(?:(?:\\r\\n|\\r(?!\\n)|\\n)' + attrLineIndent + ')?';
    var attrLineSep = '(?:[ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n)' + attrLineIndent + '|[ \\t]+)';
    var indentColumn = function (text, from) {
        var column = 0;
        for (var at = from; at < text.length; at++) {
            var c = text.charAt(at);
            if (c === ' ') column++;
            else if (c === '\t') column += 4 - column % 4;
            else break;
        }
        return column;
    };
    // Group 1 is the opener's indentation, set only on the line-anchored branch:
    // a match is kept when every line it wraps onto sits past the `{` column
    // (tab stops of 4, PART 7), else the search resumes after its `{`.
    // A block glued to a `}` that closes no forced emphasis needs that `}` to
    // close an attached block: `a}{.b}`, `x {.a}{.b}` and a refused `{.a` + `}`
    // run are text (carve-grammars#847). An empty `{}` joins only a bracketed
    // span's run (`[a]{}{.b}`; `*x*{}{.b}` is text).
    // A block snippet use takes no attribute line (C2-B-096, carve#6896): a run
    // of attribute lines right above one stays a paragraph of text.
    var attributeOnlyLine = RegExp('^\\uFEFF?[ \\t]*(?:\\{[ \\t]*' + attrItem + '(?:[ \\t]+' + attrItem + ')*[ \\t]*\\}[ \\t]*)+$');
    var blockUseLine = RegExp('^[ \\t]*\\{\\{ +\\$' + snippetName + ' +\\}\\}[ \\t]*$');
    var useRuns = { source: null, verdicts: null, plain: null };
    var lineFrom = function (source, start) {
        var end = start;
        while (end < source.length && source.charAt(end) !== '\r' && source.charAt(end) !== '\n') end++;
        return end;
    };
    var aboveBlockUse = function (source, at) {
        if (useRuns.source !== source) useRuns = { source: source, verdicts: new Map(), plain: new Set(), from: 0, to: 0 };
        // The last plain line, so a long line of blocks is scanned once.
        if (at >= useRuns.from && at < useRuns.to) return false;
        // The CR is looked up in the line only: a search through an LF document runs to its start.
        var start = at === 0 ? 0 : source.lastIndexOf('\n', at - 1) + 1;
        start += source.slice(start, at).lastIndexOf('\r') + 1;
        var run = [];
        var refused = false;
        for (;;) {
            if (useRuns.verdicts.has(start)) {
                refused = useRuns.verdicts.get(start);
                break;
            }
            var end = lineFrom(source, start);
            if (useRuns.plain.has(start) || !attributeOnlyLine.test(source.slice(start, end))) {
                useRuns.plain.add(start);
                if (run.length === 0) {
                    useRuns.from = start;
                    useRuns.to = end;
                }
                refused = run.length > 0 && blockUseLine.test(source.slice(start, end));
                break;
            }
            run.push(start);
            if (end >= source.length) break;
            start = end + (source.charAt(end) === '\r' && source.charAt(end + 1) === '\n' ? 2 : 1);
        }
        run.forEach(function (line) { useRuns.verdicts.set(line, refused); });
        return refused;
    };
    function pastOpenerColumn(pattern) {
        var gated = RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
        var probe = RegExp(pattern.source, pattern.flags.replace('g', '') + 'y');
        var lineBreak = /\r\n|\r(?!\n)|\n/g;
        // The `{` that opens the block a `}` at `close` ends: quoted values are skipped, -1 when none.
        var blockOpener = function (source, close) {
            var open = source.lastIndexOf('{', close - 1);
            if (open === -1 || !/["']/.test(source.slice(open, close))) return open;
            open = -1;
            for (var i = Math.max(0, close - 4096); i < close; i++) {
                var c = source.charAt(i);
                if (c === '\\') { i++; continue; }
                if (c === '{') { open = i; continue; }
                if (c === '}') { open = -1; continue; }
                if (open !== -1 && (c === '"' || c === "'")) {
                    for (var j = i + 1; j < close && source.charAt(j) !== c && source.charAt(j) !== '\n'; j++) {
                        if (source.charAt(j) === '\\') j++;
                    }
                    if (source.charAt(j) === c) i = j;
                }
            }
            return open;
        };
        // The `[` that opens the bracket closed by the `]` before `at`, -1 when none.
        var bracketOpener = function (source, at) {
            var depth = 0;
            for (var i = at - 1, stop = Math.max(0, at - 4096); i >= stop && source.charAt(i) !== '\n'; i--) {
                var c = source.charAt(i);
                if (source.charAt(i - 1) === '\\' && source.charAt(i - 2) !== '\\') { i--; continue; }
                if (c === '`') {
                    var run = 1;
                    while (source.charAt(i - run) === '`') run++;
                    var tick = source.lastIndexOf('`'.repeat(run), i - run);
                    var line = source.lastIndexOf('\n', i);
                    if (tick > line) { i = tick; continue; }
                    i -= run - 1;
                    continue;
                }
                if (c === ']') depth++;
                else if (c === '[' && --depth === 0) return i;
            }
            return -1;
        };
        // A bracketed span, not a footnote reference or a reference link (`[a][r]`).
        var closesSpan = function (source, at) {
            var open = bracketOpener(source, at);
            return open !== -1 && source.charAt(open + 1) !== '^' && !(source.charAt(open - 1) === ']' && bracketOpener(source, open) !== -1);
        };
        // A block glued to a bare delimiter needs a run of that kind to close
        // there: `a*{.q}` and `x _a_ b_{.q}` are text (carve-grammars#867). A run
        // crosses soft breaks, so the scan covers the paragraph.
        var bareRunRules = { '*': ['bold', 'bold-italic'], '/': ['italic', 'bold-italic'], '_': ['underline'], '~': ['strike'], '=': ['highlight'] };
        // The line start before `at`, looked up from the last one asked for.
        var lastLine = { source: null, at: 0, start: 0 };
        var lineStartOf = function (source, at) {
            var from = lastLine.source === source && lastLine.at <= at ? lastLine.at : 0;
            var lineBreakAt = source.slice(from, at).lastIndexOf('\n');
            var start = lineBreakAt === -1 ? (from ? lastLine.start : 0) : from + lineBreakAt + 1;
            lastLine = { source: source, at: at, start: start };
            return start;
        };
        var paragraphStart = function (source, at) {
            var start = lineStartOf(source, at);
            while (start > 0 && at - start < 8192) {
                var previous = source.lastIndexOf('\n', start - 2) + 1;
                if (/^[ \t\r]*$/.test(source.slice(previous, start - 1))) break;
                start = previous;
            }
            return start;
        };
        // Adds the ends of the runs of `scan` that start before `to`; a later call goes on from there.
        var addRunEnds = function (source, scan, to, ends) {
            while (scan.reached < to) {
                scan.rule.lastIndex = scan.next;
                var run = scan.rule.exec(source);
                if (!run) {
                    scan.reached = Infinity;
                    return;
                }
                // An escaped opener opens nothing: `x \*a*{.q}` is text.
                var opener = run.index + (scan.rule.guarded ? run[1].length : 0);
                var slashes = 0;
                while (source.charAt(opener - 1 - slashes) === '\\') slashes++;
                if (slashes % 2) scan.rule.lastIndex = opener + 1;
                else ends.add(scan.name + ':' + (run.index + run[0].length));
                scan.reached = run.index;
                scan.next = scan.rule.lastIndex;
            }
        };
        var runEnds = { source: null, paragraphs: null };
        var runRules = null;
        var closesBareRun = function (source, at) {
            if (runEnds.source !== source) runEnds = { source: source, paragraphs: new Map() };
            var from = paragraphStart(source, at);
            runRules = runRules || ['bold', 'bold-italic', 'italic', 'underline', 'strike', 'highlight'].map(function (name) {
                var rule = RegExp(inline[name].pattern.source, inline[name].pattern.flags.replace('g', '') + 'g');
                rule.guarded = inline[name].lookbehind === true;
                return [name, rule];
            });
            if (!runEnds.paragraphs.has(from)) {
                runEnds.paragraphs.set(from, {
                    ends: new Set(),
                    scans: runRules.map(function (entry) { return { name: entry[0], rule: entry[1], next: from, reached: -1 }; }),
                });
            }
            var paragraph = runEnds.paragraphs.get(from);
            paragraph.scans.forEach(function (scan) { addRunEnds(source, scan, at, paragraph.ends); });
            return bareRunRules[source.charAt(at - 1)].some(function (name) { return paragraph.ends.has(name + ':' + at); });
        };
        var memo = { source: null, hosts: null };
        // 'span', 'other', or null when the `}` before `at` closes nothing attached.
        var hostOf = function (source, at) {
            if (memo.source !== source) memo = { source: source, hosts: new Map() };
            if (!memo.hosts.has(at)) memo.hosts.set(at, findHost(source, at));
            return memo.hosts.get(at);
        };
        var findHost = function (source, at) {
            // The `=` of a header cell marker (`|={.c}`) is no delimiter.
            if (bareRunRules[source.charAt(at - 1)] && !/^\|=$/.test(source.slice(at - 2, at))) return closesBareRun(source, at) ? 'other' : null;
            if (source.charAt(at - 1) !== '}') return source.charAt(at - 1) === ']' && closesSpan(source, at) ? 'span' : 'other';
            var brace = blockOpener(source, at - 1);
            if (brace !== -1) {
                if (/^\{[ \t]*\}$/.test(source.slice(brace, at))) return hostOf(source, brace) === 'span' ? 'span' : null;
                probe.lastIndex = brace;
                var host = probe.exec(source);
                if (host && brace + host[0].length === at) return valid(source, host) ? hostOf(source, brace) : null;
            }
            return /[*\/_~=^,+-]/.test(source.charAt(at - 2)) ? 'other' : null;
        };
        var valid = function (source, match) {
            if (aboveBlockUse(source, match.index)) return false;
            if (match[1] === undefined) return hostOf(source, match.index) !== null;
            var opener = indentColumn(match[1], 0);
            var end = match.index + match[0].length;
            lineBreak.lastIndex = match.index;
            for (var found; (found = lineBreak.exec(source)) && found.index < end;) {
                if (indentColumn(source, lineBreak.lastIndex) <= opener) return false;
            }
            return true;
        };
        gated.exec = function (source) {
            var match;
            while ((match = RegExp.prototype.exec.call(this, source))) {
                if (valid(source, match)) return match;
                this.lastIndex = match.index + 1;
            }
            return null;
        };
        return gated;
    }
    var attributes = {
        // TWO ROLES, ONE TOKEN. A standalone attribute LINE may span lines; an
        // INLINE block glued to a construct may not - `attributes` pads and
        // separates with `opt_ws`, "spaces/tabs only, no line breaks"
        // (markup-carve/carve#897), and only `attr_separator`'s continuation
        // crosses a newline. One `\\s`-separated pattern served both, so
        // `*x*{.a` + newline + `.b}` coloured as a block where every engine
        // renders it as prose (#164).
        //
        // The line-anchored branch is a LOOKBEHIND, and it does not consume the
        // indentation: the match still starts at the `{`, so token boundaries are
        // unchanged everywhere the decision is unchanged. Anchoring with `^` and
        // the `m` flag is the wrong tool here for the reason recorded on the
        // hard-break rule - Prism applies a pattern to the remaining text chunk,
        // so `^` matches at a chunk boundary rather than a real line start.
        pattern: pastOpenerColumn(RegExp(
            // `(?=\{)` first: every branch starts at `{`, and checking it before the
            // line-prefix lookbehinds keeps a long run of spaces linear.
            // A block at a line start must fill its line: `{.c} para` and `- {.c} text` are text.
            '(?=\\{)(?:(?<=(?:^(?<![^\\r\\n])|(?:\\r\\n|\\r(?!\\n)|\\n))([ \\t]*))\\{(?!__\\})' + attrLinePad + attrItem + '(?:' + attrLineSep + attrItem + ')*' + attrLinePad + '\\}' + '(?=(?:[ \\t]*\\{(?:"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|[^{}"\'\\r\\n])*\\})*[ \\t]*(?:(?:\\r\\n|\\r(?!\\n)|\\n)|$(?![^\\r\\n])))'
            + '|(?:(?<=[*/_~=`>}:\\]$<|])|' + linkDestinationBeforeAttr + ')' + afterEscape + '\\{(?!__\\})[ \\t]*' + attrItem + '(?:[ \\t]+' + attrItem + ')*[ \\t]*\\}' + noCommentRun
            // Inside a lookbehind the engine reads right to left, so the `(?<=\.)` after
            // each marker lookahead tests the `.` before its 4096-character scan (#988).
            + '|(?<=(?:^(?<![^\\r\\n])|(?:\\r\\n|\\r(?!\\n)|\\n))[ \\t]*(?:[-+*]|\\d{1,9}[.)]|[A-Za-z]{1,8}(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})(?<=\\.))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. )(?<=\\.)))' + '\\{(?!__\\})[ \\t]*' + attrItem + '(?:[ \\t]+' + attrItem + ')*[ \\t]*\\}'
            + '|(?<=(?:^(?<![^\\r\\n])|(?:\\r\\n|\\r(?!\\n)|\\n))[ \\t]*(?:[-+*]|\\d{1,9}[.)]|[A-Za-z]{1,8}(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})(?<=\\.))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. )(?<=\\.))(?:\\{[^{}\\r\\n]*\\})?(?:[ \\t]+\\[[ xX]\\])?[ \\t]+)' + '\\{(?!__\\})' + attrLinePad + attrItem + '(?:' + attrLineSep + attrItem + ')*' + attrLinePad + '\\}' + '(?=[ \\t]*(?:(?:\\r\\n|\\r(?!\\n)|\\n)|$(?![^\\r\\n])))' + ')',
        )),
        greedy: true,
        alias: 'attr-value',
        inside: {
            // FIRST, so nothing inside a quoted value reads as an item.
            'string': /"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'/,
            // Anchored on an item start, so `.3` in `widths=33.3` stays value.
            'id': { pattern: /(^(?<![^\r\n])|[\s{])#[A-Za-z0-9_][\w-]*/, lookbehind: true },
            'class-name': { pattern: /(^(?<![^\r\n])|[\s{])\.[A-Za-z0-9_][\w-]*/, lookbehind: true },
            // Only the first letter of a name run may start a match: a later one shares
            // its end, and retrying each of them was quadratic on a long run (#951).
            'attr-name': /(?<![A-Za-z_][\d-]*)[A-Za-z_][\w-]*(?==)/,
            'language': {
                pattern: /(^(?<![^\r\n])|[\s{]):(?:[A-Za-z0-9]{1,8}(?:-[A-Za-z0-9]{1,8})*)?/,
                lookbehind: true,
            },
            'punctuation': /[{}=]/,
        },
    };

    // A block-attribute line as a whole body, such as the `{empty}` sentinel.
    var bodyAttributes = function (marker) {
        return {
            pattern: RegExp('(?=\\{)(?<=(?:^(?<![^\\r\\n])|(?:\\r\\n|\\r(?!\\n)|\\n))(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*' + marker + '[ \\t]+)'
                + '\\{(?!__\\})[ \\t]*' + attrItem + '(?:[ \\t]+' + attrItem + ')*[ \\t]*\\}(?=[ \\t]*(?:(?:\\r\\n|\\r(?!\\n)|\\n)|$(?![^\\r\\n])))'),
            greedy: true,
            alias: 'attr-value',
            inside: attributes.inside,
        };
    };

    /*
     * A `%%` INSIDE A CODE SPAN IS CODE CONTENT (carve-grammars#601,
     * markup-carve/carve#2682). In a PARAGRAPH the greedy `code` token already
     * won this on position; under a heading or caption the block rule wraps the
     * prefix into a token before `code` is reached, leaving the rewind nothing
     * to span. `commentAfterPrefix` walks the line forward instead, and a `%%`
     * opens a comment only where the walk arrives outside every span. A run with
     * no closer on the line is text (C2-I-017), so the walk passes it.
     *
     * FORWARD, NOT A LOOKBEHIND: width needs a backreference and an escape
     * needs reading left to right, and a JS lookbehind matches right-to-left.
     * The prefix is capture 1, which `lookbehind: true` strips.
     *
     * THE OPENER'S WIDTH IS BOUNDED AND MAXIMAL, which is what keeps it linear.
     * An unbounded ``+` backtracks over every width of a long run and pays a
     * closer check of that width at every byte inside it: 48000 backticks on one
     * line took 13.6 s against 412 ms. Sixteen is the bound the `code` token
     * uses, so a wider run opens no span here either.
     */
    var codeSpanRun = '(?<!`)(`{1,16})(?!`)(?:[^\\r\\n`]|(?!(?<!`)\\2(?!`))`)*(?<!`)\\2(?!`)';
    // A run with no closer on the line is text (C2-I-017), so the walk passes it.
    var unpartneredOnLine = '(?<!`)(`{1,16})(?!`)(?![^\\r\\n]*?(?<!`)\\3(?!`))';
    var outsideSpans = '(?:[^\\r\\n`\\\\]|\\\\[^\\r\\n]|' + codeSpanRun + '|' + unpartneredOnLine + ')*?';
    // C2-B-040: one blank stands before a task box, two behind an uppercase marker with a dot.
    var taskBox = '(?<=[^ ] |(?<![A-Za-z])(?:[A-Z]|[IVXLCDM]{2,9})\\.(?:\\{[^{}\\r\\n]*\\})? {2})\\[[ xX\\-_>\\/!?]\\]';
    var listMarkerBeforeBlock =
        '[ \\t]*(?:(?:[-*] +)*[-*] +(?:\\[[ xX\\-_>\\/!?]\\] +)?'
        + '|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2}))) +|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. ) +)';
    var markerCodeForms = [];
    for (var depth = 1; depth <= 8; depth++) {
        markerCodeForms.push([Array(depth).fill('[-*] ').join(''), depth * 2]);
        markerCodeForms.push([Array(depth).fill('[-*] ').join('') + '\\[[ xX\\-_>\\/!?]\\] ', depth * 2]);
    }
    for (var digits = 1; digits <= 9; digits++) {
        markerCodeForms.push(['[0-9]{' + digits + '}[.)] ', digits + 2]);
    }
    for (var roman = 2; roman <= 6; roman++) {
        markerCodeForms.push(['(?:[ivxlcdm]{' + roman + '}|[IVXLCDM]{' + roman + '})\\) ', roman + 2]);
        markerCodeForms.push(['(?:[ivxlcdm]{' + roman + '}|[IVXLCDM]{' + roman + '})\\.  ', roman + 3]);
    }
    markerCodeForms.push(['[A-Za-z]\\) ', 3], ['[A-Za-z]\\.  ', 4], ['\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. ) ', 2]);

    // A list marker does not interrupt a paragraph: a marker line whose block
    // began with a plain unindented line (after a blank line, the start, or a
    // one-line block) continues that paragraph. Indented lines stay ambiguous.
    // 'list' is greedy so this lookbehind reads the real lines, not a fragment.
    var lonePlusBlock = '(?:\\+|[ \\t]*(?:> )+\\+)[ \\t\\r]*(?=(?:\\r\\n|\\r(?!\\n)|\\n))';
    var lonePlusLine = '(?:\\+|[ \\t]*(?:> )+\\+)[ \\t\\r]*(?:\\r\\n|\\r(?!\\n)|\\n)';
    var oneLineBlock = '(?:[ \\t]*(?:> ?)*(?:#{1,6} |(?:-{3,}|\\*{3,}|_{3,})[ \\t\\r]*(?=(?:\\r\\n|\\r(?!\\n)|\\n))|\\||:{2,}|`{3,}|~{3,}|\\{|%%|\\^ |\\*?\\[[^\\]\\r\\n]*\\]: )|' + lonePlusBlock + ')';
    var markerLine = '(?:: +|[-*][ {]|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})))[ {]|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. )[ {])';
    // A lone `+` line, and an attribute line right after one, attach the next
    // block to the container, so neither starts a paragraph run.
    // A lookbehind matches right to left, so each line start is asserted right
    // after its `[^\n]*`: a mid-line split then fails at once.
    // A quoted item's paragraph takes no unquoted marker line (carve-grammars#856).
    var quotedItemLine = '>(?: ?>)* +' + markerLine;
    // A deeper quote below one opens a paragraph of its own.
    var deeperThanQuotedItem = '(?<![^\\r\\n])>[ \\t]+' + markerLine + '[^\\r\\n]{0,4096}(?:\\r\\n|\\r(?!\\n)|\\n)(?=>[ \\t]*>)'
        + '|(?<![^\\r\\n])>[ \\t]*>[ \\t]+' + markerLine + '[^\\r\\n]{0,4096}(?:\\r\\n|\\r(?!\\n)|\\n)(?=>[ \\t]*>[ \\t]*>)';
    var notParagraphContinuation = '(?<!(?:(?<![\\s\\S])|(?<![^\\r\\n])[ \\t\\r>]*(?:\\r\\n|\\r(?!\\n)|\\n)'
        + '|(?!' + lonePlusLine + ')(?!(?<=(?<![^\\r\\n])' + lonePlusLine + ')[ \\t]*\\{)(?=' + oneLineBlock + ')(?<![^\\r\\n])[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)'
        + '|' + deeperThanQuotedItem + ')'
        + '(?![ \\t\\r]|' + markerLine + '|' + oneLineBlock + '|' + quotedItemLine + ')(?<![^\\r\\n])[^\\r\\n]+(?:\\r\\n|\\r(?!\\n)|\\n)'
        + '(?:(?![ \\t\\r]*(?:\\r\\n|\\r(?!\\n)|\\n))(?!' + oneLineBlock + ')(?<![^\\r\\n])[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)){0,16})';
    var quoteLineStart = '(?:(?<![\\s\\S])\\uFEFF)?(?:[ \\t]*>(?= |$)|'
        + notParagraphContinuation + listMarkerBeforeBlock + '>(?= |$))';
    var commentAfterPrefix = '^(?<![^\\r\\n])(?!' + quoteLineStart + ')('
        + outsideSpans + '[ \\t])%%(?!%)';


    // A caption needs a host above it, past any blank lines: an image alone on
    // its line (its reference label ends at the first `]`, C2-I-076, C2-B-197),
    // a table row, a code fence, a `$$` math line, a quote line, or the closer
    // of a `::: figure` group or a `::: >` quote. 'caption' is greedy so this
    // reads the real lines above it.
    var captionNl = '(?:\\r\\n|\\r(?!\\n)|\\n)';
    // A fence, a table row, a `***` break or a block comment ends a label even when indented (C2-B-234).
    var labelEnd = '(?:`{3,}|:{3,}|%|\\|[^\\r\\n]*\\||\\*{3,}[ \\t]*$(?![^\\r\\n]))';
    // The lines a label holds below its marker line: indented past the marker,
    // whose indent the named group holds, with comment-only lines between.
    var refDestination = ' [^\\S\\r\\n]*(?:\\S|\\uFEFF)+';
    var refTitle = '(?:"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\')';
    var refAttrs = '\\{[^{}\\r\\n]*\\}';
    // One indented tail line of a link definition.
    function refTail(shape) {
        return '(?:' + captionNl + '[ \\t]+(?:' + shape + ')[ \\t]*$(?![^\\r\\n]))';
    }
    function labelLines(indent) {
        return '(?:' + captionNl + '(?:[ \\t]*%%(?!%)(?![ \\t]*#(?:region|endregion)\\b)[^\\r\\n]*' + captionNl + ')*'
            + '\\k<' + indent + '>[ \\t]+(?![ \\t]|' + labelEnd + '|$(?![^\\r\\n]))[^\\r\\n]*)*';
    }
    // The image's alt text may span lines; its destination or label may not.
    var captionImage = '!\\[(?:[^\\[\\]\\r\\n]|\\[[^\\[\\]\\r\\n]*\\]|' + captionNl + '(?![ \\t]*' + captionNl + ')){0,1024}\\]'
        + '(?:\\([^\\r\\n)]*\\)|\\[[^\\]\\r\\n]*\\])(?:\\{[^\\r\\n]*\\})?[ \\t]*';
    var captionHost = '(?<=(?:(?<![^\\r\\n])(?:' + listMarkerBeforeBlock + '|[ \\t]*)(?:!\\[[^\\r\\n]*\\](?:\\([^\\r\\n]*\\)|\\[[^\\]\\r\\n]*\\])(?:\\{[^\\r\\n]*\\})?[ \\t]*|' + captionImage + ')'
        + '|(?<![^\\r\\n])(?:[ \\t]*\\|[^\\r\\n]*|[ \\t]*\\+[^\\r\\n]*\\|[ \\t]*'
        + '|[ \\t]*(?:`{3,}|~{3,})[ \\t]*|[ \\t]*\\$\\$`[^\\r\\n]*`[ \\t]*|[ \\t]*>[^\\r\\n]*'
        + '|(?<=(?<![^\\r\\n])[ \\t]*:{3,} +(?:figure|>)[ \\t]*' + captionNl + '(?:[^\\r\\n]*' + captionNl + '){0,256}?)[ \\t]*:{3,}[ \\t]*))'
        + captionNl + '(?:[ \\t]*' + captionNl + ')*'
        // A code include right above, comment-only lines passed (C2-B-147). A gate below checks the line.
        + '|(?<![^\\r\\n])\\uFEFF?[ \\t]*(?:(?:[-*]|[0-9]{1,9}[.)]) +)?\\{\\{ [^\\r\\n]*@code[^\\r\\n]*\\}\\}[ \\t]*' + captionNl
        + '(?:[ \\t]*%%(?!%)[^\\r\\n]*' + captionNl + ')*)';

    var namedContainerRanges = { source: null, ranges: [] };
    var namedContainerPrefix = ':{3,} *[-0-9A-Za-z_]+';
    var namedContainerLine = RegExp('^(?<![^\\r\\n])\\uFEFF?[ \\t]*' + namedContainerPrefix);
    var markerNamedContainerLine = RegExp('^\\uFEFF?' + listMarkerBeforeBlock + namedContainerPrefix);

    function metadataRanges(source) {
        if (namedContainerRanges.source === source) return namedContainerRanges.ranges;
        var lines = [];
        var linePattern = /[^\r\n]*(?:\r\n|\r|(?:\r\n|\r(?!\n)|\n)|$(?![^\r\n]))/g;
        var match;
        while ((match = linePattern.exec(source)) && match[0].length) {
            var text = match[0].replace(/[\r\n]+$(?![^\r\n])/, '');
            lines.push({ text: text, start: match.index, end: match.index + text.length });
        }
        var ranges = [];
        for (var index = 0; index < lines.length; ++index) {
            var line = lines[index];
            var opener = namedContainerLine.exec(line.text);
            if (!opener) {
                opener = markerNamedContainerLine.exec(line.text);
                var next = lines[index + 1];
                if (opener && next && next.text && !/^(?<![^\r\n])[ \t]/.test(next.text)) opener = null;
            }
            if (opener) ranges.push({ start: line.start + opener[0].length, end: line.end });
        }
        namedContainerRanges = { source: source, ranges: ranges };
        return ranges;
    }

    // Cache opener tails in one forward pass. Looking backward to the start
    // of the line at every comment opener makes long comment runs quadratic.
    /*
     * A candidate (`head`, group 1 its lookbehind) taken through to its line end
     * unless its line opens a block. The regex form tested that with a
     * lookbehind walking back to the line start at every candidate, which is
     * quadratic on a line of many `%%` runs; here the prefix is read once per
     * line. A line holding a bare `\r` keeps the exact per-candidate test.
     */
    var BLOCK_OPENER_PREFIX = '[ \\t]*(?:> )*(?:(?::{3,}(?: *[-0-9A-Za-z_]+)?|#{1,6}|[-*]|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. ))|\\||\\^)';
    // The fallback comment rule uses skipQuotedLines; those lines belong to
    // the quote grammar, including when an item marker precedes the quote.
    function toLineEndOutsideBlockOpeners(head, skipQuotedLines) {
        var opener = RegExp(BLOCK_OPENER_PREFIX, 'y');
        var exact = RegExp('(?<!^(?<![^\\r\\n])' + BLOCK_OPENER_PREFIX + '[^\\r\\n]*)', 'my');
        var quote = skipQuotedLines && RegExp(quoteLineStart, 'my');
        var line = { source: null, start: 0, end: -1, stop: -1, bareReturn: false, openerEnd: -1, quoted: false };
        var gated = RegExp(head.source, head.flags.includes('g') ? head.flags : head.flags + 'g');
        gated.exec = function (source) {
            var match;
            while ((match = RegExp.prototype.exec.call(this, source))) {
                var at = match.index + match[1].length;
                if (line.source !== source || at < line.start || at > line.end) {
                    line.source = source;
                    line.start = Math.max(source.lastIndexOf('\n', at - 1), source.lastIndexOf('\r', at - 1)) + 1;
                    var nextBreak = /[\r\n]/g;
                    nextBreak.lastIndex = at;
                    var breakMatch = nextBreak.exec(source);
                    line.end = breakMatch ? breakMatch.index : source.length;
                    line.stop = line.end;
                    if (quote) {
                        quote.lastIndex = line.start;
                        line.quoted = quote.test(source);
                    }
                    if (line.quoted) {
                        this.lastIndex = line.end;
                        continue;
                    }
                    line.bareReturn = source.slice(line.start, line.stop).indexOf('\r') !== -1;
                    opener.lastIndex = line.start;
                    line.openerEnd = opener.test(source) ? opener.lastIndex : -1;
                }
                if (line.quoted) {
                    this.lastIndex = Math.max(match.index + 1, line.end);
                    continue;
                }
                var blocked;
                if (!line.bareReturn && line.openerEnd === -1) blocked = false;
                else if (!line.bareReturn && at >= line.openerEnd) blocked = true;
                else {
                    exact.lastIndex = at;
                    blocked = !exact.test(source);
                }
                if (blocked) {
                    this.lastIndex = match.index + 1;
                    continue;
                }
                var end = line.stop;
                if (line.bareReturn) {
                    var cr = source.indexOf('\r', at);
                    if (cr !== -1 && cr < end) end = cr;
                }
                var result = [source.slice(match.index, end), match[1]];
                result.index = match.index;
                result.input = source;
                this.lastIndex = end;
                return result;
            }
            return null;
        };
        return gated;
    }

    function outsideContainerMetadata(pattern) {
        var filtered = RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
        var baseExec = Object.prototype.hasOwnProperty.call(pattern, 'exec') ? pattern.exec : RegExp.prototype.exec;
        filtered.exec = function (source) {
            var ranges = metadataRanges(source);
            var match;
            while ((match = baseExec.call(this, source))) {
                var offset = match.index + (match[1] ? match[1].length : 0);
                var low = 0;
                var high = ranges.length;
                while (low < high) {
                    var middle = (low + high) >>> 1;
                    if (ranges[middle].start <= offset) low = middle + 1;
                    else high = middle;
                }
                var range = ranges[low - 1];
                if (!range || offset >= range.end) return match;
                this.lastIndex = Math.max(match.index + 1, range.end);
            }
            return null;
        };
        return filtered;
    }

    var bracedCommentPattern = RegExp(notEscaped + /\{%(?:[^%\r\n]|(?:\r\n|\r(?!\n)|\n)(?![ \t\r]*(?:\r\n|\r(?!\n)|\n))){0,4096}(?:%(?!\})(?:[^%\r\n]|(?:\r\n|\r(?!\n)|\n)(?![ \t\r]*(?:\r\n|\r(?!\n)|\n))){0,4096}){0,32}%\}/.source);

    // A bare delimiter cannot close through a braced inline. Keep each member
    // of the brace-pair family atomic while a surrounding bare span searches
    // for its closer. The bodies use the same bounded, tempered shape as the
    // individual forced/editorial rules below.
    var bracedKinds = ['\\*', '/', '_', '\\^', ',', '~', '=', '\\+', '-', '#', '%'];
    function bracedInline(kinds) {
        return '\\{(?:' + kinds.map(function (kind) {
            return kind + '(?:[^' + kind + '\\r\\n]|' + kind + '(?!\\})){1,4096}' + kind;
        }).join('|') + ')\\}';
    }
    var opaqueBracedInline = bracedInline(bracedKinds);
    // A braced emphasis span nests its own kind (carve#2904), and `{**}` is
    // literal text that never closes the run around it. The body never reads
    // `{` before its own delimiter as text, so the scan stays unambiguous.
    function sameKindBraced(kind, depth) {
        var body = '\\\\[^\\r\\n]|[^' + kind + '\\r\\n{\\\\]|' + kind + '(?!\\})|(?:\\r\\n|\\r(?!\\n)|\\n)(?![ \\t\\r]*(?:\\r\\n|\\r(?!\\n)|\\n))'
            + '|\\{' + kind + kind + '\\}|\\{(?!' + kind + ')'
            + (depth > 0 ? '|' + sameKindBraced(kind, depth - 1) : '');
        return '\\{' + kind + '(?!' + kind + '\\})(?:' + body + '){1,4096}' + kind + '\\}';
    }
    function sameKindAtoms(kind) {
        return '\\{' + kind + kind + '\\}|' + sameKindBraced(kind, 3);
    }

    // Link destinations and autolinks are opaque too (PART 9 section 9 E2a): the
    // `/` in `/see [x](http://a.b/c) now/` does not close the italic. Each part
    // accepts only what its production does: a complete label before `](`
    // (`link_text`, four levels deep), the destination and title escapes, one
    // space before a title, and the `url_char` and `email_autolink` alphabets.
    // Parentheses nest two levels inside a destination.
    var labelLineEnd = '(?:\\r\\n|\\r(?!\\n)|\\n)(?![ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n))';
    var labelComment = '#(?:[^#\\r\\n]|#(?!\\})|' + labelLineEnd + '){1,512}#\\}';
    var labelCode = [3, 2, 1].map(function (n) {
        var run = '```'.slice(0, n);
        return run + '(?:[^`\\r\\n]|' + (n > 1 ? '`(?!' + run.slice(1) + ')|' : '') + labelLineEnd + '){1,512}' + run + '(?!`)';
    }).join('|');
    var labelChar = '\\\\(?:[^\\r\\n]|(?=(?:\\r\\n|\\r(?!\\n)|\\n)))|' + labelCode + '|\\{' + labelComment
        + '|\\{(?!' + labelComment + ')|[^\\[\\]\\\\`{\\r\\n]|' + labelLineEnd;
    var opaqueLabel = '(?:' + labelChar + '){0,512}';
    for (var labelDepth = 0; labelDepth < 3; labelDepth++) {
        opaqueLabel = '(?:' + labelChar + '|\\[' + opaqueLabel + '\\]){0,512}';
    }
    // `email_autolink` letters are Unicode letters. Without the `u` flag any
    // non-ASCII character that is not whitespace stands in for one.
    var emailClass = function (chars) {
        return '(?:[A-Za-z' + chars + ']|[^\\x00-\\x7F\\s])';
    };
    var destChar = '\\\\[()\\\\]|\\\\(?![()\\\\])|[^ \\t\\r\\n()\\\\]';
    var destination = '(?:' + destChar + '|\\((?:' + destChar + '|\\((?:' + destChar + '){0,256}\\)){0,256}\\)){0,2048}';
    var nonEmptyDestination = '(?![ \\t\\r\\n)])' + destination;
    var titled = function (quote) {
        return quote + '(?:\\\\' + quote + '|\\\\(?!' + quote + ')|[^' + quote + '\\\\\\r\\n]){0,512}' + quote;
    };
    // `url_char` outside ASCII excludes C1 controls, White_Space and format
    // characters; a format character above the BMP is caught at its surrogates.
    var urlChar = '(?:[A-Za-z0-9\\-._~:/?#\\[\\]@!$&\'()*+,;=%]'
        + '|(?!\\uD804[\\uDCBD\\uDCCD]|\\uD80D[\\uDC30-\\uDC3F]|\\uD82F[\\uDCA0-\\uDCA3]|\\uD834[\\uDD73-\\uDD7A]|\\uDB40[\\uDC01\\uDC20-\\uDC7F])'
        + '[^\\x00-\\xA0\\xAD\\u0600-\\u0605\\u061C\\u06DD\\u070F\\u0890\\u0891\\u08E2\\u1680\\u180E\\u2000-\\u200F\\u2028-\\u202F\\u205F-\\u2064\\u2066-\\u206F\\u3000\\uFEFF\\uFFF9-\\uFFFB])';
    // The same `url_char` for a pattern built with the `u` flag, where an astral
    // character is one code point rather than a surrogate pair.
    var urlCharUnicode = urlChar.replace(/\(\?!\\uD804.*?\)(?=\[\^)/,
        '(?![\\u{110BD}\\u{110CD}\\u{13430}-\\u{1343F}\\u{1BCA0}-\\u{1BCA3}\\u{1D173}-\\u{1D17A}\\u{E0001}\\u{E0020}-\\u{E007F}])');
    var linkTail = '\\]\\((?:' + nonEmptyDestination + '(?: (?:' + titled('"') + '|' + titled('\'') + '))?'
        + '|[ \\t]*(?=\\))| (?:' + titled('"') + '|' + titled('\'') + ')[ \\t]*)\\)';
    // Only a title directly before the closing `)` is a string.
    var linkTitle = /(?<= )(?:"(?:\\"|\\(?!")|[^"\\\r\n])*"|'(?:\\'|\\(?!')|[^'\\\r\n])*')(?=[ \t]*\)$(?![^\r\n]))/;
    var opaqueInline = '(?:' + opaqueBracedInline
        + '|\\[' + opaqueLabel + linkTail
        + '|<[a-zA-Z][a-zA-Z0-9+.\\-]{0,2047}:' + urlChar + '{1,2048}>'
        + '|<' + emailClass('0-9\\-_.+') + '{1,512}@(?:' + emailClass('0-9\\-_') + '{1,512}\\.){1,64}' + emailClass('') + '{1,512}>'
        + ')';

    // The bare run as markup-carve/vscode-carve#258 reads it: a closed code span
    // and a braced span of ANOTHER kind are atoms, and a delimiter of its own
    // kind is body text where it cannot close. Built with the `u` flag.
    var bareCode = '```(?:[^`\\r\\n]|`(?!``)){1,4096}```(?!`)|``(?:[^`\\r\\n]|`(?!`)){1,4096}``(?!`)|`[^`\\r\\n]{1,4096}`(?!`)';
    // A braced span's body: a braced span of another kind, a closed code span
    // and a link destination or autolink are atoms, so the closer is the first
    // one outside all three. `kinds` is empty for an insertion or deletion,
    // which closes at its first closer.
    function forcedBody(delimiter, kinds) {
        var atom = '(?:' + (kinds === undefined ? sameKindAtoms(delimiter) + '|' + bracedInline(bracedKinds.filter(function (kind) { return kind !== delimiter; })) + '|' : '')
            + bareCode + '|\\[' + opaqueLabel + linkTail
            + '|<[a-zA-Z][a-zA-Z0-9+.\\-]{0,2047}:' + urlChar + '{1,2048}>'
            + '|<' + emailClass('0-9\\-_.+') + '{1,512}@(?:' + emailClass('0-9\\-_') + '{1,512}\\.){1,64}' + emailClass('') + '{1,512}>)';
        // The cheap scan, tempered on the delimiter, fails fast where no closer
        // exists at all.
        var run = '(?:[^' + delimiter + '\\r\\n]|(?:\\r\\n|\\r(?!\\n)|\\n)(?![ \\t\\r]*(?:\\r\\n|\\r(?!\\n)|\\n))){0,4096}';
        return '(?=' + run + '(?:' + delimiter + '(?!\\})' + run + '){0,32}' + delimiter + '\\})'
            + '(?:' + atom + '|\\\\[^\\r\\n]|(?!' + atom + ')[^\\r\\n\\\\]|(?:\\r\\n|\\r(?!\\n)|\\n)(?![ \\t\\r]*(?:\\r\\n|\\r(?!\\n)|\\n))){0,4096}?';
    }

    // An OTHER block opener ends a definition-list entry: a heading, a
    // list/task marker, a blockquote, a fence (code/div), a horizontal rule,
    // a caption or a table row. Blank lines and lazy-continuation prose are
    // NOT block openers and fold into the entry instead - that is what keeps
    // a folded term line (`term_continuation_line`, corpus
    // 25-definition-lists-6) and a definition separated from its term by one
    // blank line (corpus 25-definition-lists-7) scoped correctly.
    var otherBlockOpener = /[ \t]*(?:#{1,6} |-{3,}[ \t]*$(?![^\r\n])|\*{3,}[ \t]*$(?![^\r\n])|_{3,}[ \t]*$(?![^\r\n])|`{3,}|~{3,}|:{3,}|>(?: |$(?![^\r\n]))|\^ |\||[-*][ \t]|[-*]\{|\d+[.)][ \t]|[A-Za-z]+(?:\)|\.(?= {2}|\{[^}\r\n]{0,4096}\} {2}))[ \t]|\.(?! [ \t]*\. |\{[^}\r\n]{0,4096}\}[ \t]+\. )[ \t])/.source;

    function bareRun(delimiter) {
        var braced = bracedInline(bracedKinds.filter(function (kind) { return kind !== delimiter; }));
        var opaque = '(?:' + sameKindAtoms(delimiter) + '|' + braced
            + '|\\[' + opaqueLabel + linkTail
            + '|<[a-zA-Z][a-zA-Z0-9+.\\-]{0,2047}:' + urlCharUnicode + '{1,2048}>'
            + '|<' + emailClass('0-9\\-_.+') + '{1,512}@(?:' + emailClass('0-9\\-_') + '{1,512}\\.){1,64}' + emailClass('') + '{1,512}>'
            + ')';
        // The whitespace and letter cases must be disjoint: repeated `*a`
        // otherwise gives the closer search exponentially many partitions.
        // An own delimiter between two word characters ends the run: no span
        // forms (PART 9 §9 R2), so `*a*b*` and `_my_var_` stay text.
        var atom = '(?:\\\\[^\\r\\n]|' + bareCode + '|' + opaque
            + '|(?<=\\s' + bracedComments + ')' + delimiter + '(?!' + bracedComments + '[\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}]\\p{M}*' + bracedComments + ')' + delimiter + '(?=' + bracedComments + '[\\p{L}\\p{N}])';
        // One soft break, never a blank line or a line opening another block.
        var softBreak = '(?:\\r\\n|\\r(?!\\n)|\\n)(?![ \\t\\r]*(?:(?:\\r\\n|\\r(?!\\n)|\\n)|$))(?!' + otherBlockOpener + ')';
        // A cheap scan for a possible closer in the paragraph, so an
        // opener with none fails without walking the atoms (each braced one
        // scans its line).
        // Escapes, code spans, links and autolinks are stepped over whole, so
        // a delimiter inside one is not taken for a closer the run can reach.
        // Every inner scan is bounded and stops at the next bracket: unbounded,
        // each `[` or backtick rescanned the rest of the line for every opener.
        var step = '(?:\\\\[^\\r\\n]|\\\\(?![^\\r\\n])|`[^`\\r\\n]{0,4096}`|`(?![^`\\r\\n]{0,4096}`)'
            + '|\\[[^\\[\\]\\r\\n]{0,512}\\]\\([^\\s)]{0,2048}\\)|\\[(?![^\\[\\]\\r\\n]{0,512}\\]\\([^\\s)]{0,2048}\\))'
            + '|<[a-zA-Z][a-zA-Z0-9+.\\-]{0,2047}:[^\\s<>]{0,2048}>|<(?![a-zA-Z][a-zA-Z0-9+.\\-]{0,2047}:[^\\s<>]{0,2048}>)|[^\\r\\n\\\\`\\[<])';
        var closerAhead = '(?=(?:' + step + '|(?:\\r\\n|\\r(?!\\n)|\\n)(?![ \\t\\r]*(?:(?:\\r\\n|\\r(?!\\n)|\\n)|$))){0,8192}?(?<=\\S)' + delimiter + '(?![\\p{L}\\p{N}]))';
        // The `=` of a comparison neither opens nor closes (PART 9 §9).
        if (delimiter === '=') atom += '|[>!]=|<=(?![=>])';
        var line = atom + '|(?!' + opaque + ')[^' + delimiter + '\\\\\\r\\n`]){1,4096}?';
        // A span runs over the lines of its paragraph, comment-only lines included (C2-I-024).
        return closerAhead + line + '(?:' + softBreak + line + '){0,31}?';
    }

    // Backtick runs pair from the left within a block, so a code span before a
    // raw inline keeps its closer. One walk per text finds every raw inline.
    function rawInlineMatcher() {
        var span = /(?<!`)(`{1,16})(?!`)(?:(?!(?<!`)\1(?!`))[^`]|(?!(?<!`)\1(?!`))`){1,4096}?(?<!`)\1(?!`)/.source;
        var format = '(\\{=[A-Za-z_][\\w-]*\\})';
        var run = RegExp('\\\\[^\\r\\n]|\\{%(?:[^%]|%(?!\\})){0,4096}%\\}|(?<!\\S)%%[^\\r\\n]*|' + span.replace('(?<!`)', '') + format + '?|`+', 'g');
        // Lines that end a paragraph, blocks of one line that do not, and item markers.
        var boundary = /^(?:$|`{3}|%{3}|:{3}|\|.*\||\*{3,}$)/;
        var header = /^(?:(?:#{1,6}|={1,6}|::?|\^) |%%)/;
        var item = /^(?:[-*]|\d+[.)]|(?:[A-Za-z]|[ivxlcdm]+|[IVXLCDM]+)[.)]) /;
        var memo = { text: null, found: [] };
        var collect = function (text) {
            var found = [];
            var block = 0;
            var walk = function (end) {
                var part = text.slice(block, end);
                if (part.includes('`{=')) for (var m of part.matchAll(run)) if (m[2]) found.push(Object.assign(m, { index: m.index + block, input: text }));
                block = end;
            };
            // What the block above is: nothing open, a list item or a paragraph.
            var open = '';
            var quoted = false;
            for (var line of text.matchAll(/[^\r\n]*(?:\r\n|\r(?!\n)|\n|$)/g)) {
                // Below a paragraph outside a quote, a `>` is text.
                if (!open) quoted = /^\uFEFF?[ \t]*>/.test(line[0]);
                var content = line[0].replace(quoted || !open ? /^\uFEFF?[ \t]*(?:>[ \t]*)*/ : /^[ \t]*/, '').replace(/(?<![ \t])[ \t]*[\r\n]*$/, '');
                var ends = boundary.test(content);
                var marker = open !== 'paragraph' && item.test(content);
                if (ends || !open || marker) walk(line.index);
                if (ends || (!open && header.test(content))) open = '';
                else if (marker) open = 'item';
                else open = open || 'paragraph';
            }
            walk(text.length);
            return found;
        };
        // The source stays a rule of its own, for the code that copies it.
        var matcher = RegExp(span + format, 'g');
        matcher.exec = function (text) {
            if (text !== memo.text) memo = { text: text, found: text.includes('`{=') ? collect(text) : [] };
            var low = 0;
            var high = memo.found.length;
            while (low < high) {
                var middle = (low + high) >> 1;
                if (memo.found[middle].index < this.lastIndex) low = middle + 1;
                else high = middle;
            }
            var hit = memo.found[low];
            this.lastIndex = hit ? hit.index + hit[0].length : 0;
            // A copy: Prism changes the index of the match it gets.
            return hit ? Object.assign(hit.slice(), { index: hit.index, input: text }) : null;
        };
        return matcher;
    }

    // Tries a block at each `{` that is not known to open none.
    function unattachedBlockMatcher() {
        var isBroken = brokenBlockReader(strictAttrItem);
        var matcher = RegExp(notEscaped + '\\{[ \\t]*' + strictAttrItem + '(?:[ \\t]+' + strictAttrItem + ')*[ \\t]*\\}', 'g');
        var sticky = RegExp(matcher.source, 'y');
        matcher.exec = function (source) {
            for (var at = source.indexOf('{', this.lastIndex); at !== -1; at = source.indexOf('{', at + 1)) {
                if (source[at - 1] !== '\\' && isBroken(source, at)) continue;
                sticky.lastIndex = at;
                var match = sticky.exec(source);
                if (match) {
                    this.lastIndex = sticky.lastIndex;
                    return match;
                }
            }
            this.lastIndex = 0;
            return null;
        };
        return matcher;
    }

    // Shared inline emphasis/markup, referenced from block tokens that contain
    // running text (headings, list items, table cells, quotes).
    var inline = {
        // BOTH NESTING ORDERS. The engine renders `/*both*/` and `*/both/*`
        // identically - each is <strong><em>both</em></strong> - and only the
        // canonical order had a branch, so the mirrored one fell through to
        // 'bold' and came back a bold run holding two literal slashes
        // (carve-grammars#375).
        //
        // The mirrored branch carries guards the canonical one must not have,
        // and each is the engine's own asymmetry:
        //
        //   - `x/*b*/y` IS bold-italic and `x*/b/*y` is `x*<em>b</em>*y`,
        //     because the mirrored opener leads with `*` and a `*` glued to a
        //     word opens nothing.
        //   - a `/` before the opener makes the pair ambiguous with a canonical
        //     opener: `a /*/a/* b` is `a <em>*/a</em>* b`.
        //   - the closer may not follow a `*`: `a */b*/* c` is
        //     `a <strong>/b</strong>/* c`, while `a */*b/* c` IS combined - so
        //     it is the character before the closer that decides.
        //
        // THE CANONICAL BODY IS TEMPERED (carve-grammars#382): it admits any `*`
        // that does not start the closer. The MIRRORED body admits no `/`: one
        // between two word characters stops the inner italic from forming
        // (PART 9 §9 R2), so `a */b/c/* d` is a bold run, and any other is
        // ambiguous with a canonical opener (carve-grammars#882). The table
        // below measured the word-flanked temper this removed.
        //
        // The opener's `(?!\*[\s*])` is what pays for it. Over all 21,844
        // documents `x */ body /* y` for every body of up to seven characters
        // drawn from `* / space a`, judged by asking whether the engine renders
        // the WHOLE body as one combined run:
        //
        //   strict (before)                    over 440   missed 603   wrong 1043
        //   any non-closing slash (rejected)   over 5091  missed 161   wrong 5252
        //   word-flanked slash alone           over 510   missed 461   wrong 971
        //   word-flanked + opener guard (this) over 226   missed 461   wrong 687
        //
        // The temper alone RAISES over-colouring, and every shape it adds is
        // one the opener guard refuses - `a */**a/a/* d` and `a */* a/a/* d`
        // are bold runs in the engine. The guard costs nothing: `missed` is
        // unchanged with and without it. Repeated over `* / space a .` to
        // separate a word-character flank from a non-space one, the word-
        // character spelling wins there too (311 wrong against 454).
        //
        // Both bodies are non-space at each end, and both may cross a line
        // without crossing a blank one - corpus 208 is a combined run spanning
        // two lines, and the highlight.js rule spells the same body. `a /*b */ c`
        // is `<em>*b *</em>` and not a combined run; the old `[^*]+` body,
        // guarded only at the opener, read it as one.
        'bold-italic': {
            pattern: /\/\*(?=\S)(?:[^*\r\n]|\*(?!\/)|(?:\r\n|\r(?!\n)|\n)(?!\s*(?:\r\n|\r(?!\n)|\n))){1,4096}(?<=\S)\*\/|(?<![\p{L}\p{N}*/])\*\/(?=\S)(?!\*[\s*])(?:[^/\r\n]|(?:\r\n|\r(?!\n)|\n)(?!\s*(?:\r\n|\r(?!\n)|\n))){1,4096}(?<![\s*])\/\*(?![\p{L}\p{N}])/u,
            alias: 'important',
        },
        // Bare runs require non-space flanks. Forced runs do not: braces make
        // `{~ ~}` unambiguous, and the body only has to be non-empty.
        // Forced intraword family (PART 9 S22): `{*x*}` `{/x/}` `{_x_}` `{~x~}`.
        // Content may contain the delimiter -- `{/a/b/}` is <em>a/b</em> -- so the
        // run ends at the closing `X}`. These MUST precede 'attributes', or
        // `{_path_}` reads as a boolean attribute instead of <u>path</u>.
        // UNROLLED SO AN UNCLOSED OPENER GIVES UP AT THE NEXT DELIMITER.
        // Written `[^\n]*?` these scan to end of LINE from every position, so a
        // document made of openers is quadratic in its own length - the same
        // defect `{%` had in #298, on nine more rules (#300; `{~` at 145 ms and
        // `{-`/`{+` at 211-215 ms on 24 KB, x4 per doubling, in a file the
        // package ships). Each body is now a run that stops at the closer's own
        // first character, then a bounded repetition of that character NOT
        // followed by `}` plus another such run. Same language - the content may
        // still contain the delimiter, so `{/a/b/}` is one <em> - but every step
        // is forced. Bounds match the `{%` rule's `{0,4096}`/`{0,32}`; a body
        // past them is simply not matched and the `{` stays plain text, which is
        // the safe direction.
        'forced-bold': {
            pattern: RegExp(notEscaped + '\\{\\*(?!\\*\\})' + forcedBody('\\*') + '\\*\\}'),
            alias: 'bold',
        },
        'forced-italic': {
            pattern: RegExp(notEscaped + '\\{/(?!/\\})' + forcedBody('/') + '/\\}'),
            alias: 'italic',
        },
        'forced-underline': {
            pattern: RegExp(notEscaped + '\\{_(?!_\\})' + forcedBody('_') + '_\\}'),
            alias: 'underline',
        },
        'forced-strike': {
            // An arrow is body text here: `changed` runs first and takes a
            // top-level one.
            // `(?!~\})` rejects the empty `{~~}` while admitting whitespace
            // as real content, including the corpus spelling `{~ ~}`.
            pattern: RegExp(notEscaped + '\\{~(?!~\\})' + forcedBody('~') + '~\\}'),
            alias: 'deleted',
        },
        'bold': {
            // A `*` glued to a closer opens nothing: `*a**b* c` bolds only `a`.
            pattern: new RegExp('(?<![\\p{L}\\p{N}*]' + bracedComments + ')' + notEscaped + '\\*(?![\\s*])' + bareRun('\\*') + '(?<=\\S)(?<!\\s(?=\\{%)' + bracedComments + ')\\*(?!' + bracedComments + '[\\p{L}\\p{N}])', 'u'),
            alias: 'bold',
        },
        'italic': {
            // The leading guard avoids URLs and paths.
            // A lookbehind, not a captured character: a capture would start the
            // match inside the token before it, which Prism then drops.
            pattern: new RegExp('(?<=^(?<![^\\r\\n])|[^\\p{L}\\p{N}/])(?<![\\p{L}\\p{N}/]' + bracedComments + ')' + notEscaped + '/(?![\\s/])' + bareRun('/') + '(?<=\\S)(?<!\\s(?=\\{%)' + bracedComments + ')/(?!' + bracedComments + '[\\p{L}\\p{N}])', 'u'),
            alias: 'italic',
        },
        'underline': {
            pattern: new RegExp('(^(?<![^\\r\\n])|[^\\w_/])' + notEscaped + '_(?![\\s_])' + bareRun('_') + '(?<=\\S)_(?![\\p{L}\\p{N}])', 'u'),
            lookbehind: true,
            alias: 'underline',
        },
        'strike': {
            pattern: new RegExp('(?<![\\w~])' + notEscaped + '~(?![\\s~])' + bareRun('~') + '(?<=\\S)~(?![\\p{L}\\p{N}])', 'u'),
            alias: 'deleted',
        },
        'highlight': {
            // A BARE `=` THAT BEGINS OR ENDS A SMART-TYPOGRAPHY PATTERN IS NOT
            // AN OPENER (grammar.ebnf, Inline parsing precedence: "a delimiter
            // that begins a multi-char smart-typography pattern: `=>` is the
            // arrow, never a highlight opener - the pattern is consumed
            // first"). Corpus 386's third paragraph is the shape it cost -
            // `key => value stays literal, and p <= q is a comparison` renders
            // with no mark, and the `=` of `=>` reached the `=` of `<=` and
            // scoped the sentence (carve-grammars#325). The guard is one
            // character on each side: not AFTER `<`, `>` or `!`, which is
            // every character the language puts in front of a `=` to make a
            // comparison (grammar.ebnf `comparison`) or an arrow tail (`<==`);
            // and not BEFORE `>`, which is `=>` and the tail of `==>`.
            //
            // ALL FOUR ARE LOAD-BEARING HERE and only here, which is a fact
            // about Prism rather than about the language: Prism applies TOKENS
            // IN THE ORDER THEY ARE DECLARED, and 'highlight' is declared
            // before 'typography', so this rule reaches a `<=` before the rule
            // that owns it does. highlight.js and the TextMate family resolve
            // by POSITION instead, so there the comparison starts one column
            // earlier and wins on its own; each of those grammars carries only
            // the characters that changed a measurement when reverted, which
            // is why the three spellings are not identical.
            //
            // AND AN ESCAPED FLANK IS NOT A FLANK (carve-grammars#380). A
            // lookbehind sees a character, not whether it was escaped, so
            // `a \!=b c= d` - where the `!` is literal and the `=` after it is
            // an ordinary opener the engine marks - was refused, and
            // `a \=b c= d`, whose `=` cannot open at all, was taken.
            //
            // BACKSLASHES NEST, so both halves count them rather than looking
            // at one character: the opener needs an EVEN run behind it (`\\=`
            // is a literal backslash and an ordinary opener) and the admission
            // needs an ODD one in front of the flank (`\\!=` is a literal
            // backslash and a comparison, which the engine leaves alone). A
            // first draft looked one character back and got both of those
            // backwards.
            //
            // THE PAIR REPETITION IS BOUNDED, like every other scan in this
            // file. Written as an unbounded repetition inside a lookbehind it
            // backtracks superlinearly over a long backslash run - measured at
            // 7 / 30 / 91 / 346 ms for 4K / 8K / 16K / 32K backslashes, four
            // times per doubling, and 4 / 3 / 8 / 7 ms bounded. 64 backslashes
            // in front of a highlight opener is not a document; past the bound
            // the run does not open, which is the safe direction.
            //
            // A LOOKBEHIND IS WHAT THIS RULE HAS TO USE. Moving the `escape`
            // token in front of this one does not help: the rule is `greedy`,
            // so Prism runs it against the ORIGINAL text from the current
            // offset and the lookbehind still sees the flank an earlier token
            // consumed. Measured - with `escape` moved ahead of the inline
            // family, `a \!=b c= d` still scoped nothing. The other two
            // grammars need none of this, because their escape rule really
            // does consume the flank before the highlight rule is asked.
            // THE `=` OF A COMPARISON NEITHER OPENS NOR CLOSES (PART 9 §9), so
            // the body takes `<=`, `>=` and `!=` whole and the closer refuses an
            // unescaped `<`, `>` or `!` before it: `x =y z<= w` marks nothing. AN ESCAPE IS A
            // DIFFERENT QUESTION (carve-grammars#385): an escaped `=` is not a
            // delimiter at all, so `x =\= y` renders `x == y` with no mark and
            // this rule closed on it. THE BODY CONSUMES AN ESCAPE AS A PAIR and
            // refuses a bare backslash, which settles both directions at once -
            // the escaped `=` is eaten before the closer can see it, and a body
            // that could not hold one would stop there and never reach the real
            // closer past it, so `a =b c\= d= e`, which the engine marks, would
            // have gone from wrongly-coloured to uncoloured. The closer needs no
            // guard of its own as a CONSEQUENCE, not a simplification: the body
            // can only get past a backslash by taking the pair, so the position
            // immediately before an escaped `=` is never a body end.
            // #385 COUNTED THE RUN IN A LOOKBEHIND on the closer and its odd
            // twin on the body, and carve-grammars#390 replaced both. Every
            // bound is reachable: at `{0,32}` the guard stopped seeing the run
            // at 66 backslashes and this rule refused a highlight the engine
            // marks. A pair has no bound - and the same spelling is what the
            // TextMate family had to use, since one TextMate engine refuses a
            // variable-length lookbehind outright. The OPENER's two lookbehinds
            // stay: they are the escaped-FLANK guard from carve-grammars#380,
            // which is a different question and which this rule cannot avoid
            // for the `greedy` reason above.
            // ONE SHAPE IT COSTS: `<https://e.example>=hi=`, where the `>`
            // closes an autolink rather than opening a comparison; a
            // fixed-width lookbehind cannot tell the two apart, and this takes
            // the under-colouring side of that trade.
            // THE BOUND COUNTS ATOMS, and an escape pair is two characters, so
            // the worst case is 8192 characters rather than 4096. That is still
            // a constant per position, which is all the bound is for; measured,
            // an all-escape body costs what a plain body of the same LENGTH
            // costs. Halving it to keep the character count would halve every
            // ordinary body too.
            // ONE TOKEN, TWO FORMS, so the bare `=x=` alternative shares a
            // line with the braced one. Its `[^=\n]+?` was never the defect
            // this rule was fixed for - the class already excludes its own
            // closer, so an unclosed `=` gives up at the next one - but it is
            // the last unbounded quantifier on a line that spells a braced
            // construct, and the derived family check below reads lines. Given
            // a bound, at the same 4096 the rest of the file uses.
            pattern: new RegExp(
                notEscaped + '\\{=(?!=\\})' + forcedBody('=') + '=\\}|'
                + /(?:(?<=(?:^(?<![^\r\n])|[^\\])(?:\\\\){0,32})(?<![\w=<>!])|(?<=(?:^(?<![^\r\n])|[^\\])(?:\\\\){0,32}\\[<>!]))=(?=\S)(?![>=])/.source
                + bareRun('=')
                + /(?<=\S)(?<!(?<!\\)(?:\\\\){0,32}[>!])(?:(?<!(?<!\\)(?:\\\\){0,32}<)=|=(?=[=>]))(?![\p{L}\p{N}])/.source,
                'u',
            ),
            alias: 'important',
        },
        // Braced-only: a bare `^` / `,` is literal text (no bare sup/sub).
        'superscript': {
            pattern: RegExp(notEscaped + '\\{\\^(?!\\^\\})' + forcedBody('\\^') + '\\^\\}'),
            alias: 'symbol',
        },
        'subscript': {
            pattern: RegExp(notEscaped + '\\{,(?!,\\})' + forcedBody(',') + ',\\}'),
            alias: 'symbol',
        },
    };

    // A delimited comment is an inline leaf, so it does not split the strong
    // or emphasis span that contains it. `greedy` lets the outer token reclaim
    // a comment Prism found first; the nested rule then restores the comment
    // scope without interpreting its hidden payload.
    for (var emphasisName of [
        'bold-italic', 'forced-bold', 'forced-italic', 'forced-underline',
        'forced-strike', 'bold', 'italic', 'underline', 'strike', 'highlight',
        'superscript', 'subscript',
    ]) {
        inline[emphasisName].greedy = true;
        inline[emphasisName].inside = {
            'comment': { pattern: bracedCommentPattern, greedy: true },
        };
    }

    // A term line and the lines definitionListLines gave the term (C2-B-069).
    function termLinesMatcher() {
        var matcher = /(?:)/g;
        // MARKER REQUIRES CONTENT: `::<space>` with nothing after it is prose.
        var line = /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*:: +(?![ \t]*$(?![^\r\n]))[^\r\n]*$(?![^\r\n])/gm;
        matcher.exec = function (text) {
            line.lastIndex = this.lastIndex;
            var found = line.exec(text);
            if (!found) {
                this.lastIndex = 0;
                return null;
            }
            var stop = found.index + found[0].length;
            var entry = carveBlocks.lastEntry && carveBlocks.lastEntry.text === text ? carveBlocks.lastEntry : null;
            var to = entry && entry.termEnds.get(entry.base + text.indexOf('::', found.index));
            if (to !== undefined && to !== null && to - entry.base > stop) stop = to - entry.base;
            var match = [text.slice(found.index, stop)];
            match.index = found.index;
            match.input = text;
            this.lastIndex = stop;
            return match;
        };
        matcher.readsEntry = true;
        return matcher;
    }

    // Definition-list term: `:: term` (grammar.ebnf `definition_term`).
    // Reused as a nested rule inside 'definition-list' below - not registered
    // as a top-level token, so it only ever colors a term that
    // 'definition-list' has already decided is inside a real entry.
    var definitionTerm = {
        pattern: termLinesMatcher(),
        greedy: true,
        alias: 'title',
        inside: Object.assign({
            'punctuation': /^(?<![^\r\n])\uFEFF?[ \t]*::/,
        }, inline),
    };

    // A backtick a quoted attribute value used up opens no code span
    // (carve#2074): `[a]{title="`"} and [n](u)` is a span, a text run and a
    // link. The attribute rules run after 'code', so the guard is here.
    var attrValueFree = '(?<!\\{[^{}\\r\\n]{0,512}=["\'][^"\'\\r\\n]{0,512})';
    // A quote line interrupts a paragraph, so a paired span does not reach it.
    var quoteOpener = '[ \\t]*>(?:[ \\t]|$(?![^\\r\\n]))';
    // A sigil span opens on a maximal run and closes on a run of the same width in its
    // paragraph. A run with no partner opens nothing, sigil included (C2-I-017).
    var sigilSpan = '(`+)(?!`)(?:[^`]|[^`](?:[^\\r\\n]|(?:\\r\\n|\\r(?!\\n)|\\n)(?![ \\t\\r]*(?:\\r\\n|\\r(?!\\n)|\\n))(?!' + quoteOpener + '))*?[^`])(?<!`)\\1(?!`)';

    /**
     * One PART of an include directive - what sits between two spaces inside
     * `{{ ... }}` - with a `}` admitted inside a quoted run.
     *
     * `quoted_value` is `character - '"' - '\' - newline`, so a brace between
     * the quotes is the value's. A part run spelled `[^\s}]+` stopped at it and
     * killed the WHOLE match: `{{ ch.crv @label:"a}b" }}` carried no scope
     * anywhere on the line, and the `#section` of such a directive fell back to
     * the tag rule - the defect the owning rule exists to prevent
     * (carve-grammars#412).
     *
     * THE QUOTE DECIDES THE BRANCH. A quote's two alternatives carry lookaheads
     * that negate each other, so exactly one is ever viable, and the ordinary
     * class excludes both quote characters so nothing else can claim one. The
     * alternation therefore offers the engine no second path to re-enter. That
     * is what keeps the scan linear: as a plain alternation a `"` is both an
     * opener and an ordinary character, and a directive with no closer on the
     * line makes the engine try both at every quote
     * (scripts/scan-superlinear.mjs, tests/scans-are-bounded-test.js).
     *
     * A QUOTED RUN MAY HOLD THE `}}` PAIR, and the directive's closer is the
     * first pair OUTSIDE one (markup-carve/carve#2013, superseding the
     * `\}(?!\})` bound of #413). It is the QUOTE'S TERMINATION that decides,
     * not the pair: `@label:"a }} more" }} end` closes at the second pair
     * because the run is terminated, while an unterminated quote opens no run,
     * falls to the negative branch above, and leaves the closer at the first
     * pair - which is what still leaves a malformed directive as text (#403,
     * #409).
     *
     * @param {string} quote - `"` or `'`.
     * @returns {string} that quote's two alternatives, as regex source.
     */
    function includeQuotedPart(quote) {
        var body = '(?:\\\\[^\\r\\n]|[^' + quote + '\\\\\\r\\n])*';
        return quote + '(?=' + body + quote + ')' + body + quote
            + '|' + quote + '(?!' + body + quote + ')';
    }

    var includePart =
        '(?:' + includeQuotedPart('"') + '|' + includeQuotedPart("'") + '|[^\\s}"\'@])';

    /*
     * DEFINITION-LIST LINES BY OWNER (PART 0 CARVE-P0-003, CARVE-P0-024 S2/S3).
     *
     * A `: ` line is a description marker when the deepest open frame it
     * reaches (item, description, footnote body or quote) holds a definition
     * list; a `:: ` term opens or continues one there, and any other block in
     * that frame ends it. One forward pass per input, memoized; a tab in the
     * indentation counts from each frame's column (PART 9 §24 C5).
     * `terms` and `markers` hold the offsets of the `::` and `:`, and `lists`
     * the [start, end) of each outermost list from its first term.
     * Keep this block identical in prism/carve.js and highlightjs/carve.js.
     */
    var definitionListMemo = [];
    function definitionListLines(text) {
        for (var m = 0; m < definitionListMemo.length; m++) {
            if (definitionListMemo[m].text === text) return definitionListMemo[m];
        }
        var result = { text: text, terms: new Set(), markers: new Set(), termEnds: new Map(), termLines: new Set(), lists: [], fenced: new Set() };
        definitionListMemo.unshift(result);
        if (definitionListMemo.length > 4) definitionListMemo.pop();

        var frames = [{ kind: 'document', width: 0, list: null }];
        var para = -1;
        var fence = null;
        // The open term: its frame, the column of its `::` and the offset of the mark.
        var openTerm = null;
        var region = null;
        // A `+` that hands the next visible line to a frame, and the blank run.
        var attach = null;
        var blanks = 0;
        var lineRe = /[^\r\n]*(?:\r\n|\r|\n)?/g;
        var start = text.charCodeAt(0) === 0xFEFF ? 1 : 0;
        lineRe.lastIndex = start;
        var listMarker = /^(?:[-*]|\.(?! [ \t]*\. |\{[^}\r\n]{0,4096}\}[ \t]+\. )|[0-9]+[.)]|[A-Za-z]+\)|[A-Za-z]+\.(?= {2}|\{[^}\r\n]{0,4096}\} {2}))( +(?=[^ \t])|$)/;
        var opener = /^(?:#{1,6}(?:[ \t]|$)|`{3,}|~{3,}|%{3,}|:{3,}|>|\[\^[^\]\r\n]+\]:|\|[^\r\n]*\|(?:\{[^{}\r\n]*\})?[ \t]*$|\^ |(?:-[ \t]*){3,}$|(?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$)/;
        // The lines that end a label even indented past its marker (C2-B-234).
        var labelEnd = /^(?:`{3,}|:{3,}|%{3,}|%%[ \t]*#(?:region|endregion)\b|\|[^\r\n]*\||\*{3,}[ \t]*$)/;
        var line, at, end;
        // Closerless front matter runs to the end of the text.
        var frontMatter = start === lineRe.lastIndex && /^\uFEFF?---(?: ?[A-Za-z0-9]+)?[ \t]*(?:\r\n|\r|\n|$)/.test(text.slice(start));

        function closeTo(depth) {
            while (frames.length - 1 > depth) frames.pop();
            if (para > depth) para = -1;
        }
        function endList(frame) {
            frame.list = null;
        }
        function extend(to) {
            if (region) region[1] = to;
        }
        function openList(frame, offset) {
            if (frame.list) return;
            frame.list = {};
            var inside = false;
            for (var f = 0; f < frames.length; f++) if (frames[f] !== frame && frames[f].list) inside = true;
            if (!inside || !region) {
                region = [offset, offset];
                result.lists.push(region);
            }
        }
        function walk(line, plain) {
            var i = 0;
            var carry = 0;
            var reached = 0;
            var shifted = -1;
            var starts = [0];
            for (var k = 1; k < frames.length; k++) {
                var frame = frames[k];
                starts[k] = i;
                var useShift = frame.shift !== undefined && (frame.list || k + 1 < frames.length) && k !== plain && shifted === -1;
                if (frame.kind === 'quote') {
                    var q = /^[ \t]*>/.exec(line.slice(i));
                    if (!q) {
                        if (!useShift) break;
                        shifted = k;
                        reached = k;
                        continue;
                    }
                    i += q[0].length;
                    carry = 0;
                    if (line.charAt(i) === ' ') i++;
                    reached = k;
                    continue;
                }
                if (/^[ \t]*$/.test(line.slice(i))) {
                    reached = k;
                    continue;
                }
                var need = useShift ? frame.shift : frame.width;
                var col = carry;
                var j = i;
                while (col < need && j < line.length && (line.charAt(j) === ' ' || line.charAt(j) === '\t')) {
                    col = line.charAt(j) === '\t' ? col + 4 - (col % 4) : col + 1;
                    j++;
                }
                if (col < need) break;
                if (useShift) shifted = k;
                i = j;
                carry = col - need;
                reached = k;
            }
            return { i: i, carry: carry, reached: reached, shifted: shifted, starts: starts };
        }
        function anyList() {
            for (var f = 0; f < frames.length; f++) if (frames[f].list) return true;
            return false;
        }

        while (lineRe.lastIndex < text.length) {
            at = lineRe.lastIndex;
            line = lineRe.exec(text)[0];
            if (!line) break;
            end = at + line.replace(/(?:\r\n|\r|\n)$/, '').length;
            line = text.slice(at, end);
            if (frontMatter) {
                if (at !== start && /^(?:---|\.\.\.)[ \t]*$/.test(line)) frontMatter = false;
                continue;
            }

            // S2: walk the open frames from the outside in. A frame holding a
            // list that a `+` attached reads that list's lines from the
            // attached column first.
            var blank = /^[ \t]*$/.test(line);
            var walked = walk(line, -1);
            if (walked.shifted !== -1) {
                var shiftedRest = line.slice(walked.i).replace(/^[ \t]*/, '');
                if (!(walked.reached > walked.shifted || (frames[walked.shifted].list && /^::? +[^ \t]/.test(shiftedRest)))) walked = walk(line, walked.shifted);
            }
            var i = walked.i;
            var carry = walked.carry;
            var reached = walked.reached;
            var lead = /^[ \t]*/.exec(line.slice(i))[0];
            var indent = carry;
            for (var c = 0; c < lead.length; c++) indent = lead.charAt(c) === '\t' ? indent + 4 - (indent % 4) : indent + 1;
            var rest = line.slice(i + lead.length);
            var restAt = at + i + lead.length;

            if (fence) {
                // An item's open fence keeps every line indented past the marker, short of the content column too.
                if (reached === fence.owner - 1 && frames[fence.owner].kind === 'item' && indent > frames[fence.owner].column) reached = fence.owner;
                // A fence ends with its frame. A comment fence closes on an
                // exact-width run anywhere, a lazy one included.
                var closes = fence.ch === '%'
                    ? /^%{3,}/.test(rest) && /^%+/.exec(rest)[0].length === fence.len
                    : reached === fence.owner && /^(`{3,}|~{3,})[ \t]*$/.test(rest)
                        && rest.charAt(0) === fence.ch && /^[`~]+/.exec(rest)[0].length >= fence.len;
                if (reached >= fence.owner || closes) {
                    if (closes) fence = null;
                    result.fenced.add(at);
                    if (anyList()) extend(end);
                    continue;
                }
                fence = null;
            }
            // A term holds the lines indented past its `::`; a comment-only line between is not seen (C2-B-069, C2-B-234).
            if (openTerm && /^%%(?!%)(?![ \t]*#(?:region|endregion)\b)/.test(rest)) openTerm.comments.push(at);
            else if (openTerm) {
                if (!blank && rest && reached >= openTerm.depth && indent > openTerm.indent && !labelEnd.test(rest)) {
                    result.termEnds.set(openTerm.at, end);
                    openTerm.comments.push(at);
                    openTerm.comments.forEach(function (line) { result.termLines.add(line); });
                    openTerm.comments = [];
                    blanks = 0;
                    extend(end);
                    continue;
                }
                openTerm = null;
            }
            // S1: a line comment and a one-line link definition are erased.
            if (/^%%(?!%)/.test(rest) || /^\[(?!\^)[^\]\r\n]+\]:(?:[ \t]+[^ \t]+)?[ \t]*$/.test(rest)) {
                blanks = 0;
                continue;
            }
            // A `%%%` comment span ends the paragraph and leaves every frame open.
            if (/^%{3,}/.test(rest)) {
                fence = { owner: reached, ch: '%', len: /^%+/.exec(rest)[0].length };
                para = -1;
                blanks = 0;
                if (anyList()) extend(end);
                continue;
            }
            if (blank || !rest) {
                para = -1;
                attach = null;
                closeTo(reached);
                // Three blank lines end every open list.
                if (++blanks >= 3) {
                    for (var b = 0; b < frames.length; b++) endList(frames[b]);
                    region = null;
                }
                continue;
            }
            blanks = 0;
            var owner = frames[reached];
            var term = /^::( +)(?![ \t]*$)(?!:)/.test(rest);
            var marker = /^:( +)(?![ \t]*$)/.test(rest) && !/^::/.test(rest);
            // The line after an accepted `+` belongs to its host whatever its
            // column, unless it is a term, a marker or an attribute line.
            if (attach) {
                var host = attach;
                attach = null;
                if (host.frame.kind === 'quote' && frames[host.depth] === host.frame && reached >= host.depth) {
                    // A quoted line after it is the quote's first block as written, marker and all.
                    var from = walked.starts[host.depth];
                    lead = /^[ \t]*/.exec(line.slice(from))[0];
                    rest = line.slice(from + lead.length);
                    restAt = at + from + lead.length;
                    indent = 0;
                    reached = host.depth;
                    owner = host.frame;
                    endList(owner);
                    term = marker = false;
                } else if (frames[host.depth] === host.frame && reached >= host.parent && reached < host.depth
                    && (reached > host.parent || indent >= host.column)
                    && !(host.frame.kind === 'description' && /^::? /.test(rest)) && !/^\{[^\r\n]*\}[ \t]*$/.test(rest)) {
                    // An attached block keeps its later lines at the attached column.
                    if (reached === host.parent) host.frame.shift = host.frame.kind === 'quote' ? 0 : host.column;
                    reached = host.depth;
                    owner = host.frame;
                    indent = 0;
                    if (para !== -1 && para < host.depth) para = -1;
                }
            }
            // A lone `+` at the marker column of the frame just past its owner
            // hands that frame the next line; any other `+` is a letter.
            if (/^\+[ \t]*$/.test(rest) && reached + 1 < frames.length && frames[reached + 1].column === indent) {
                attach = { frame: frames[reached + 1], depth: reached + 1, parent: reached, column: indent };
                para = -1;
                continue;
            }
            // A line short of the open paragraph's frames is lazy text unless it opens a block there.
            if (reached < frames.length - 1 && para !== -1 && !term && !(marker && owner.list)
                && !opener.test(rest) && !(listMarker.test(rest) && frames[para].kind !== 'document' && frames[para].kind !== 'quote')) {
                if (anyList()) extend(end);
                continue;
            }
            closeTo(reached);
            if (!anyList()) region = null;

            // S3: read the line's form in its owner, opening containers in turn.
            for (var guard = 0; guard < 64; guard++) {
                owner = frames[frames.length - 1];
                var depth = frames.length - 1;
                var termMatch = /^::( +)(?![ \t]*$)(?!:)/.exec(rest);
                var markerMatch = !termMatch && !/^::/.test(rest) && /^:( +)(?![ \t]*$)/.exec(rest);
                var item = !termMatch && !markerMatch && listMarker.exec(rest);
                if (termMatch) {
                    openList(owner, restAt);
                    result.terms.add(restAt);
                    openTerm = { depth: depth, indent: indent, at: restAt, comments: [] };
                    para = -1;
                    break;
                }
                if (markerMatch && owner.list) {
                    result.markers.add(restAt);
                    var width = indent + 1 + markerMatch[1].length;
                    frames.push({ kind: 'description', width: width, column: indent, list: null });
                    rest = rest.slice(1 + markerMatch[1].length);
                    restAt += 1 + markerMatch[1].length;
                    indent = 0;
                    para = frames.length - 1;
                    if (/^\+[ \t]*$/.test(rest)) {
                        attach = { frame: frames[frames.length - 1], depth: frames.length - 1, parent: depth, column: frames[frames.length - 1].column };
                        para = -1;
                        break;
                    }
                    if (/^::( +)(?![ \t]*$)(?!:)/.test(rest)) continue;
                    break;
                }
                if (!termMatch && !markerMatch && /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(rest)) {
                    endList(owner);
                    para = -1;
                    break;
                }
                if (item && !((owner.kind === 'document' || owner.kind === 'quote') && para === depth)) {
                    endList(owner);
                    frames.push({ kind: 'item', width: indent + item[0].length, column: indent, list: null });
                    rest = rest.slice(item[0].length);
                    restAt += item[0].length;
                    indent = 0;
                    para = -1;
                    // A task box is content: the item's column stays at its marker's.
                    var box = /^\[[ xX\-_>\/!?]\]( +(?=[^ \t])|$)/.exec(rest);
                    if (box) {
                        rest = rest.slice(box[0].length);
                        restAt += box[0].length;
                        indent = box[0].length;
                    }
                    if (/^\+[ \t]*$/.test(rest)) attach = { frame: frames[frames.length - 1], depth: frames.length - 1, parent: depth, column: frames[frames.length - 1].column };
                    if (!rest || attach) break;
                    continue;
                }
                if (/^>/.test(rest)) {
                    endList(owner);
                    frames.push({ kind: 'quote', width: 0, column: indent, list: null });
                    var after = rest.charAt(1) === ' ' ? 2 : 1;
                    rest = rest.slice(after);
                    restAt += after;
                    if (/^%%(?!%)/.test(rest) || /^\[(?!\^)[^\]\r\n]+\]:(?:[ \t]+[^ \t]+)?[ \t]*$/.test(rest)) rest = '';
                    lead = /^[ \t]*/.exec(rest)[0];
                    indent = 0;
                    for (var d = 0; d < lead.length; d++) indent = lead.charAt(d) === '\t' ? indent + 4 - (indent % 4) : indent + 1;
                    rest = rest.slice(lead.length);
                    restAt += lead.length;
                    para = -1;
                    if (!rest) break;
                    continue;
                }
                var footnote = /^\[\^[^\]\r\n]+\]:/.exec(rest);
                if (footnote) {
                    endList(owner);
                    frames.push({ kind: 'footnote', width: indent + 2, column: indent, list: null });
                    var body = /^[ \t]*/.exec(rest.slice(footnote[0].length))[0].length;
                    rest = rest.slice(footnote[0].length + body);
                    restAt += footnote[0].length + body;
                    indent = 0;
                    para = -1;
                    if (!rest) break;
                    continue;
                }
                var fenceOpen = /^(`{3,}|~{3,}|%{3,})/.exec(rest);
                if (fenceOpen) {
                    // A `%%%` comment span is invisible to the list around it.
                    if (fenceOpen[1].charAt(0) !== '%') endList(owner);
                    fence = { owner: depth, ch: fenceOpen[1].charAt(0), len: fenceOpen[1].length };
                    para = -1;
                    break;
                }
                if (opener.test(rest) || /^\{[^\r\n]*\}[ \t]*$/.test(rest)) {
                    endList(owner);
                    para = -1;
                    break;
                }
                if (para !== depth) {
                    endList(owner);
                    para = depth;
                }
                break;
            }
            if (anyList()) extend(end);
            else region = null;
        }
        return result;
    }

    // The sorted term and marker offsets of a definitionListLines result.
    function markIndex(lines) {
        if (!lines.index) {
            var marks = [];
            lines.terms.forEach(function (at) { marks.push(at); });
            lines.markers.forEach(function (at) { marks.push(at); });
            marks.sort(function (x, y) { return x - y; });
            lines.index = { marks: marks, starts: lines.lists.map(function (range) { return range[0]; }) };
        }
        return lines.index;
    }
    var firstAtOrAfter = carveBlocks.firstAtOrAfter;

    /**
     * The entries of the definition lists in a text, for a greedy rule (which
     * hands `exec` the whole text). An entry runs from a term or marker line
     * over the lines below it that open no other block, across blank lines only
     * into another term or marker line, and never past the list's last line.
     * An unquoted entry whose line holds more than indentation before its `:`
     * or `::` matches from the marker, any other from the line start.
     *
     * @param {boolean} quoted - match the quoted entries, else the unquoted ones.
     * @returns {RegExp} the matcher.
     */
    function definitionListLineMatcher(quoted) {
        var matcher = /(?:)/g;
        var prefix = /^\uFEFF?[ \t]*(?:>(?: ?>)*[ \t]*)?/;
        // A `+` line (a lone marker, a continuation row) is left to the
        // top-level rules, which read the lines above it.
        var other = RegExp('^(?:' + otherBlockOpener + '|%%|\\[[^\\]\\r\\n]+\\]:|\\+)');
        matcher.exec = function (text) {
            var lines = definitionListLines(text);
            var from = this.lastIndex;
            var index = markIndex(lines);
            var marks = index.marks;
            var lineEnd = function (at) {
                var stop = /[\r\n]/g;
                stop.lastIndex = at;
                return stop.exec(text) ? stop.lastIndex - 1 : text.length;
            };
            var nextLine = function (end) {
                return text.charAt(end) === '\r' && text.charAt(end + 1) === '\n' ? end + 2 : end + 1;
            };
            var isMark = function (lineStart, stop) {
                var m = firstAtOrAfter(marks, lineStart);
                return m < marks.length && marks[m] < stop;
            };
            for (var n = firstAtOrAfter(marks, from); n < marks.length; n++) {
                var best = marks[n];
                var lineStart = best;
                while (lineStart > 0 && text.charAt(lineStart - 1) !== '\n' && text.charAt(lineStart - 1) !== '\r') lineStart--;
                var before = text.slice(lineStart, best);
                if ((before.indexOf('>') !== -1) !== quoted) continue;
                var limit = text.length;
                var list = lines.lists[firstAtOrAfter(index.starts, best + 1) - 1];
                if (list && best < list[1]) limit = list[1];
                var end = lineEnd(best);
                // The entry is cut at its first fence, so no line below that is read.
                var scan = carveBlocks.blockScan(text);
                if (!scan.fenceStarts) scan.fenceStarts = scan.fences.map(function (run) { return run.at; });
                var fence = scan.fences[firstAtOrAfter(scan.fenceStarts, best)];
                // The content column of the run's last marker line: past blank
                // lines a line indented to it is still that description's.
                var bodyColumn = -1;
                var markerAt = function (lineStart, stop) {
                    var marker = /^\uFEFF?([ \t]*(?:>(?: ?>)*[ \t]*)?):( +)/.exec(text.slice(lineStart, stop));
                    if (marker && lines.markers.has(lineStart + marker[1].length)) bodyColumn = marker[1].length + 1 + marker[2].length;
                };
                markerAt(lineStart, end);
                // A walk that comes to a line as an earlier one did ends where that one ended.
                var walks = scan[quoted ? 'quotedWalks' : 'walks'] ??= new Map();
                var walk = { end: 0 };
                for (var at = nextLine(end); at < limit && !(fence && at > fence.at);) {
                    var known = walks.get(at);
                    if (known && known.column === bodyColumn && known.limit === limit && known.fence === fence) {
                        end = Math.max(end, known.walk.end);
                        break;
                    }
                    walks.set(at, { column: bodyColumn, limit: limit, fence: fence, walk: walk });
                    var stop = lineEnd(at);
                    var body = text.slice(at, stop);
                    var lead = prefix.exec(body)[0];
                    if (lines.termLines.has(at)) {
                        // An item below an attached term.
                        if (lead && scan.marks.has(at + lead.length)) break;
                        end = stop;
                        at = nextLine(stop);
                        continue;
                    }
                    if ((lead.indexOf('>') !== -1) !== quoted) break;
                    var content = body.slice(lead.length);
                    if (!content) {
                        // Past blank lines only into a term or marker line.
                        var ahead = nextLine(stop);
                        while (ahead < limit && !text.slice(ahead, lineEnd(ahead)).replace(prefix, '')) ahead = nextLine(lineEnd(ahead));
                        if (ahead >= limit) break;
                        var below = text.slice(ahead, lineEnd(ahead));
                        if (!isMark(ahead, lineEnd(ahead))
                            && !(bodyColumn !== -1 && /^[ \t]*/.exec(below)[0].length >= bodyColumn && !other.test(below.replace(prefix, '')))) break;
                        at = ahead;
                        continue;
                    }
                    if (!isMark(at, stop) && (other.test(content) || (!lead && scan.marks.has(at)))) break;
                    markerAt(at, stop);
                    end = stop;
                    at = nextLine(stop);
                }
                walk.end = end;
                // A fence in the entry is a token of its own, a quoted one with its first line.
                if (fence && fence.at < end) {
                    var fenceLine = text.lastIndexOf('\n', fence.at);
                    // Never between a CR and its LF.
                    end = quoted ? fenceLine - (text.charAt(fenceLine - 1) === '\r' ? 1 : 0) : fence.quoted && fence.ch !== '%' ? text.indexOf('>', fenceLine + 1) : fence.at;
                    if (end < best) continue;
                }
                // As a paragraph does, an entry at the end of the text takes its last line break.
                if (/^(?:\r\n|\r(?!\n)|\n)$/.test(text.slice(end))) end = text.length;
                // Never before `lastIndex`: a list marker in front is a token already.
                var start = Math.max(from, quoted || /^\uFEFF?[ \t]*$/.test(before) ? lineStart : best);
                var match = [text.slice(start, end)];
                match.index = start;
                match.input = text;
                this.lastIndex = end;
                carveBlocks.lastEntry = { source: text, text: match[0], base: start, markers: lines.markers, termEnds: lines.termEnds };
                return match;
            }
            this.lastIndex = 0;
            return null;
        };
        return matcher;
    }

    /**
     * The fences inside a container (an item, a description, a footnote or a
     * quote), as blockScan reads them: each runs to its closer or to
     * the end of its container and takes no lazy line (PART 0 S1, S2). Used
     * after the regex rules, for the fences they miss.
     *
     * @param {function(object): boolean} test - which fences to match.
     * @param {boolean} [inDocument] - match the indented fences outside every container instead.
     * @returns {RegExp} the matcher, for a greedy rule.
     */
    function containerFenceMatcher(test, inDocument) {
        var matcher = /(?:)/g;
        matcher.exec = function (text) {
            // The text of an indented div, which is read apart from the item that may hold it.
            if (inDocument && /^[ \t]+:{3}/.test(text) && /[\r\n][ \t]*:{3,}[ \t]*$/.test(text)) {
                this.lastIndex = 0;
                return null;
            }
            var scan = carveBlocks.blockScan(text);
            var runs = scan.fences;
            if (!scan.fenceStarts) scan.fenceStarts = runs.map(function (run) { return run.at; });
            for (var n = firstAtOrAfter(scan.fenceStarts, this.lastIndex); n < runs.length; n++) {
                var run = runs[n];
                if ((run.depth === 0) !== !!inDocument || !test(run)) continue;
                var start = run.at;
                var line = start;
                while (line > 0 && text.charAt(line - 1) !== '\n' && text.charAt(line - 1) !== '\r') line--;
                // A quoted code fence starts at its line's first quote marker,
                // an indented fence at its line start: a later line-anchored
                // greedy rule would take the line over otherwise.
                if (run.quoted && run.ch !== '%') start = text.indexOf('>', line);
                else if (/^[ \t]*$/.test(text.slice(line, start))) start = line;
                if (inDocument && start === run.at) continue;
                if (start < this.lastIndex) continue;
                // Never between a CR and its LF.
                var end = text.slice(run.end - 1, run.end + 1) === '\r\n' ? run.end - 1 : run.end;
                var match = [text.slice(start, end)];
                match.index = start;
                match.input = text;
                this.lastIndex = end;
                return match;
            }
            this.lastIndex = 0;
            return null;
        };
        return matcher;
    }
    // The entry definitionListLineMatcher returned last, which Prism tokenizes
    // right away: its markers, with the entry's offset in the whole text.
    carveBlocks.lastEntry = null;

    /**
     * The description markers of the entry being tokenized: `lead` (regex
     * source) is the text before the `:` on its line, which the match takes
     * too unless `bare`, and then the match is the `:` alone.
     *
     * @param {string} lead - the text before the marker on its line.
     * @param {boolean} bare - match the `:` alone.
     * @returns {RegExp} the matcher, for a greedy rule.
     */
    function entryMarkerMatcher(lead, bare) {
        var matcher = /(?:)/g;
        var shape = RegExp('(' + lead + '):(?!:) +', 'y');
        matcher.exec = function (text) {
            var entry = carveBlocks.lastEntry && carveBlocks.lastEntry.text === text ? carveBlocks.lastEntry : null;
            var at = this.lastIndex;
            while (entry && at < text.length) {
                var lineStart = at === 0 || /[\r\n]/.test(text.charAt(at - 1)) ? at : null;
                if (lineStart === null) {
                    var br = /[\r\n]/g;
                    br.lastIndex = at;
                    if (!br.exec(text)) break;
                    at = br.lastIndex;
                    continue;
                }
                shape.lastIndex = at;
                var found = shape.exec(text);
                if (found && entry.markers.has(entry.base + at + found[1].length)) {
                    var match = bare ? [':'] : [found[0]];
                    match.index = bare ? at + found[1].length : at;
                    match.input = text;
                    this.lastIndex = match.index + match[0].length;
                    return match;
                }
                at++;
            }
            this.lastIndex = 0;
            return null;
        };
        matcher.readsEntry = true;
        return matcher;
    }

    // A list item's MARKER, as it may appear before a block opener on the same
    // line (the marker branches of the 'list' pattern below, plus the optional
    // task box). Used by the marker-line comment fence.
    // EVERY SEPARATOR IS A LITERAL SPACE, never a tab: `-<TAB>a`, `1.<TAB>a` and
    // `- [x]<TAB>a` are paragraphs in the engine, which the shared block battery
    // already pins per marker. Written `[ \t]+` this admitted `-<TAB>%%%` as a
    // marker-line fence, and once the quote rules started sharing the prefix it
    // would have coloured `-<TAB>> q` as a quote on a line the language renders
    // as prose (carve-grammars#259).

    // A line that is blank, or indented by at least one column. A COLUMN-0 line
    // is neither, and that is the point: it ends the container and with it an
    // open fence, so the scan for a closer must not cross one (corpus 326-6 -
    // `- %%%` / `c` / `%%%` leaves `c` and the trailing paragraph VISIBLE).
    // Both alternatives are DISJOINT and each decomposes ONE way, which is what
    // keeps the repetition below linear. `[ \t]+[^\n]*\n` was neither: a
    // whitespace-only line satisfies it AND the blank branch, and `[^\n]`
    // itself accepts a space, so `  x` splits two ways at the same end
    // position. A `*?` repetition of that group then had 2^n parses of an n-line
    // body, and an UNCLOSED fence makes the engine walk all of them before it
    // gives up - `- %%%` plus 24 indented lines took 421 ms, plus 30 does not
    // finish (carve-grammars#294). Requiring a NON-BLANK character after the
    // indent removes both: the branches no longer overlap, and `[ \t]+` can no
    // longer trade characters with what follows it. The matched LANGUAGE is
    // unchanged - a whitespace-only indented line is still the blank branch -
    // so no highlighting moves.
    var blankOrIndentedLine = '(?:[ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n)|[ \\t]+[^ \\t\\r\\n][^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n))';

    // A `:::` container opens at a line start, or on a LIST ITEM'S OWN MARKER
    // LINE (`- ::: note`), which the spec nests inside the item (corpus
    // 116-fence-opener-with-a-nested-list-body-inside-a-list-item-2). Without
    // the second form the opener was prose and its indented closer opened a
    // container running to the NEXT closer instead.
    //
    // The marker-line form keeps the marker in group 1, a Prism lookbehind, so
    // the leftover `- ` has no content of its own and 'list' leaves it
    // unscoped - the marker-line comment fence's trade. Its closer scan stops
    // at a column-0 line, which ends the item, so it cannot pair with a later
    // item's closer. A column-0 line straight after the opener is lazy text and
    // demotes the opener (corpus 364-2); a next line indented but still below
    // the content column demotes it too (corpus 161, 482), which a regex cannot
    // measure, so that case over-colours.
    // Any other colon fence line in a body opens a nested container, which must
    // close at its own exact length before the outer closer counts. The inner
    // run is made atomic (lookahead plus backreference) so it never re-splits.
    // An inner body past 512 lines leaves the outer unclosed; unbounded, a run
    // of unclosable inner openers goes quadratic.
    var colonFenceLine = '[ \\t]*(:{3,})(?=[ \\t]*$(?![^\\r\\n])| +[^ \\t\\r\\n])';
    // A column-0 code fence in a body is skipped whole through its own closer, so
    // a colon line inside it neither nests nor closes. An unclosed one takes the
    // rest of the document (PART 0 S1), so its container never reaches a closer.
    // Atomic, and a fence line takes no other branch.
    var bodyFenceOpener = '(?:`{3,}|~{3,})(?: ?(?:' + codeFenceInfo + '))?[ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n)';
    // A nested body skips its own closed fences the same way; an unclosed one
    // leaves the nested container unclosed too (carve-grammars#840).
    var containerBody = '(?:(?=(^(?<![^\\r\\n])' + colonFenceLine + '[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)'
        + '(?:(?=(((`|~)\\8{2,})(?: ?(?:' + codeFenceInfo + '))?[ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n)(?:[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)){0,512}?\\7\\8*[ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n)))\\6'
        + '|(?!' + bodyFenceOpener + ')[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)){0,512}?[ \\t]*\\5[ \\t]*$(?![^\\r\\n])(?:\\r\\n|\\r(?!\\n)|\\n)))\\4'
        + '|(?=(((`|~)\\11{2,})(?: ?(?:' + codeFenceInfo + '))?[ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n)(?:[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)){0,512}?\\10\\11*[ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n)))\\9'
        + '|(?!' + colonFenceLine.replace('(:{3,})', ':{3,}') + '|' + bodyFenceOpener + ')[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n))*?';
    var containerPattern = function (opener) {
        return RegExp(
            '^(?<![^\\r\\n])((?:(?<![\\s\\S])\\uFEFF)?' + listMarkerBeforeBlock + '(?=:))(:{3,})' + opener
            + '(?!(?:\\r\\n|\\r(?!\\n)|\\n)[^ \\t\\r\\n])(?:(?:\\r\\n|\\r(?!\\n)|\\n)' + blankOrIndentedLine + '*?[ \\t]+\\2[ \\t]*$(?![^\\r\\n]))?'
            + '|^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*(:{3,})' + opener + '(?:(?:\\r\\n|\\r(?!\\n)|\\n)' + containerBody + '^(?<![^\\r\\n])[ \\t]*\\3[ \\t]*$(?![^\\r\\n]))?',
            'm',
        );
    };

    // A BLOCK-QUOTE marker run, as it appears before a block opener on the same
    // line. `> `, not `>+` and not `>\s`: the separator is a literal space and
    // nesting is written one marker per space (`> > x`), which is what the
    // 'blockquote' pattern below already enforces.
    //
    // The run may itself sit after a LIST ITEM'S MARKER (`- > %%%`), which is
    // why `listMarkerBeforeBlock` is an alternative to the plain indent rather
    // than a separate pattern: a quote opens on an item's own marker line and
    // takes the rest of it, and carve-js nests both the quote and whatever
    // follows the marker inside the item. carve-grammars#246 left this out
    // because two of the three grammars here could not reach it; both can now,
    // so the reason for leaving it out has inverted - a shape one grammar
    // handles and two do not is exactly the drift `tests/lib/
    // marker-line-fences.js` exists to prevent.
    var quoteMarkerBeforeBlock = '(?:' + listMarkerBeforeBlock + '|[ \\t]*)((?:> )+)';

    // A line that carries a quote marker. Everything from a quote-marked fence
    // opener to its closer has to be one of these: an UNMARKED line is where
    // the quote can end, and a fence that scanned across one would hide text
    // the engine renders (see the note on the quote branch below).
    var quoteMarkedLine = '(?:[ \\t]*>[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n))';

    var continuationInside = {
        'punctuation': /\+/,
    };

    // The continuation marker at RELATIVE column 0 (markup-carve/carve#3445,
    // CARVE-P9-031). A lone `+` is the marker only where the lines around it
    // prove it: it sits at the marker column of an item, quote, description or
    // footnote opened above and still open, and the next line starts at that
    // column. Everything else is text. Lookbehinds read right to left, so a
    // group is captured on the `+` line before the lines above it are read;
    // the `(?=\+)` in front of each keeps them off every other position.
    function relativePlusSource(g) {
        var item = '(?:[-*]|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. ))';
        var notItem = '(?!' + item + '(?:[ \\t]|\\r?$|\\{))';
        // A list item does not interrupt a paragraph, so one under prose opens nothing.
        var notUnderProse = '(?<!(?<![^\\r\\n])[^ \\t\\r\\n>|#:`~*\\-+\\d[{%][^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n))';
        var listOpener = notUnderProse + item + '(?:[ \\t]|\\{)';
        var holderOpener = '(?:>|:[ \\t]|\\[\\^[^\\]\\r\\n]+\\]:[ \\t])';
        var opener = '(?:' + listOpener + '|' + holderOpener + ')';
        var comment = '[ \\t]*%%[^\\r\\n]*';
        // `(?=[^\\r\\n])` is each inner lookbehind's sentinel: these lines are never empty.
        var underText = '(?=[^\\r\\n])(?<=(?<![^\\r\\n])[ \\t>]*[^ \\t\\r\\n>][^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n))';
        var lazyText = '(?!#{1,6}(?:[ \\t]|\\r?$)|[>|:{]|%%|\\^[ \\t]|[`~]{3}|\\$\\$|\\[\\^|[-*+](?:[ \\t]|\\r?$)|(?:[-*_][ \\t]*){3,}\\r?$)[^ \\t\\r\\n][^\\r\\n]*';
        var lineAt = '(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?((?:> )*)( *)';
        var lone = '\\+[ \\t]*(?=(?:\\r\\n|\\r(?!\\n)|\\n)';
        // The lines between the opener and the `+` that keep the container
        // open, for quote prefix `q` and column `s`. The classes are disjoint,
        // so a run that reaches no opener fails once rather than once per way
        // of splitting it. A list item stays open across a blank line and a
        // comment; the other containers take neither. Bounded twice: 512 lines
        // between two `+` and 8 earlier `+` lines, so a document of `+` lines
        // costs a constant per line.
        var run = function (q, s, list) {
            var deeper = q + s + '[ \\t]+[^ \\t\\r\\n][^\\r\\n]*';
            var sibling = q + s + opener + '[^\\r\\n]*';
            var lazy = underText + q + '(?!' + s + opener + ')' + lazyText;
            var plus = q + s + '\\+[ \\t]*(?:\\r(?!\\n))?';
            // The lines of the block an earlier `+` attached, up to a blank line.
            var attached = '(?=[^\\r\\n])(?<=(?<![^\\r\\n])' + plus + '(?:\\r\\n|\\r(?!\\n)|\\n)(?:[ \\t>]*[^ \\t\\r\\n>][^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)){0,64})'
                + '(?!' + deeper + '|' + sibling + '|' + plus + '(?:\\r\\n|\\r(?!\\n)|\\n)|' + comment + '|' + lazy + ')[ \\t>]*[^ \\t\\r\\n>][^\\r\\n]*';
            var kept = '(?<![^\\r\\n])(?:' + deeper + '|' + sibling + '|' + lazy + '|' + attached
                + (list ? '|[ \\t]*|[ \\t]*(?:>[ \\t]*)+|' + underText + q + '(?!' + s + opener + ')' + comment : '') + ')(?:\\r\\n|\\r(?!\\n)|\\n)';
            return '(?:(?:' + kept + '){0,512}(?<![^\\r\\n])' + plus + '(?:\\r\\n|\\r(?!\\n)|\\n)){0,8}(?:' + kept + '){0,512}';
        };
        var at = function (n) { return { q: '\\' + n, s: '\\' + (n + 1) }; };
        // Under a list item, a list item below is a sibling, not the attached block.
        var a = at(g);
        var listed = '(?=\\+)(?<=(?<![^\\r\\n])' + a.q + a.s + listOpener + '[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)' + run(a.q, a.s, true) + lineAt + ')'
            + lone + a.q + a.s + '(?![ \\t])' + notItem + '[^\\r\\n])';
        var b = at(g + 2);
        var held = '(?=\\+)(?<=(?<![^\\r\\n])' + b.q + b.s + holderOpener + '[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)' + run(b.q, b.s, false) + lineAt + ')'
            + lone + b.q + b.s + '(?![ \\t])[^\\r\\n])';
        // A quote's own first line (`> +`, `  > > +`), one branch per depth k:
        // the line above is no quote line of depth exactly k, and then the `+`
        // is the marker whatever follows. Every `>` needs its space
        // (markup-carve/carve#3421): `>+`, `>>+`, `>> +` are text.
        var opened = [];
        for (var k = 1; k <= 8; k++) {
            opened.push('(?=\\+)(?<=(?:(?<![\\s\\S])\\uFEFF?|(?<![^\\r\\n])(?!(?:[ \\t]*(?:' + item + ') +)*(?:[ \\t]*>){' + k + '}(?![ \\t]*>)[ \\t\\r\\n])[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n))(?:[ \\t]*>(?= )){' + k + '} )'
                + '\\+[ \\t]*(?![^\\r\\n])');
        }
        opened = opened.join('|');
        // A quote's own first line inside a list item or description (`- a` /
        // `  > +`), at or right of the item's content column and under no quote
        // line: the follower is lazy text at the host's column 0, or a non-list
        // block at the quote's column with fewer `> ` prefixes (depth 8 at most).
        // The host may itself sit in a quote (`> - a` / `>   > +`), up to two
        // levels. One branch per prefix, indent and depth, so no group is captured.
        // An opening fence with no closer ahead is lazy text too (carve-js 0.1.13
        // folds it into the quote paragraph); a closed one is a block. The closer
        // scan is bounded to 32 KB.
        // A closer must carry the opener's own prefix `P`, no more and no less.
        // Group `f` captures the opening run. Past 32 KB with neither a closer nor
        // the end of its container the fence counts as closed.
        var unclosedFence = function (P, f) {
            return '(`{3,}(?!`)|~{3,}(?!~))(?=[\\s\\S]{0,32768}?(?:$(?![\\s\\S])|(?:\\r\\n|\\r(?!\\n)|\\n)(?!' + P + ')))(?![^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)[\\s\\S]{0,32768}?(?<![^\\r\\n])' + P + '[ \\t]*\\' + f + '(?:(?<=`)`|(?<=~)~)*[ \\t]*(?:(?:\\r\\n|\\r(?!\\n)|\\n)|$(?![\\s\\S])))[^\\r\\n]*';
        };
        // `base` is the number of the first group this branch captures: the
        // prefix of a quote holding the host (often empty). The `+` line's own
        // prefixes are captured too, so a follower with fewer of them is one
        // check rather than one branch per depth.
        var hostedAt = function (base) {
            var next = base;
            var P = '\\' + next++;
            // The host sits in a quote: the captured prefix is not empty.
            var held = '(?!' + P + '(?<![^\\r\\n]))';
            var pf = '\\' + next++;
            var f = next++;
            var hosted = [];
            var follow = [];
            // An indented quote with fewer `> ` than the `+` line attaches too.
            var q = next++;
            var quoteFollow = held + '(?= )(?<=(?<![^\\r\\n])' + P + ' +((?:> ){2,})\\+[ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n)' + P + ') +(?!\\' + q + ')(?:> )+(?![ \\t>])' + notItem + '[^\\r\\n]|';
            for (var n = 1; n <= 12; n++) {
                var host = '(?=[^\\r\\n]{0,' + n + '}(?=[^ \\t\\r\\n])(?<=(?<![^\\r\\n])' + P + '[ \\t]*(?:' + item + '|(?=:)(?<=(?<![^\\r\\n])' + P + '[ \\t]*::?[ \\t][^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)' + P + '[ \\t]*):)[ \\t]+)[^ \\t\\r\\n])';
                hosted.push('(?=\\+)(?<=(?<![^\\r\\n])' + P + host + '[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)(?:' + P + '(?:[ \\t]*|[ \\t]+[^ \\t\\r\\n][^\\r\\n]*)(?:\\r\\n|\\r(?!\\n)|\\n)){0,64}' + P + ' {' + n + '}(?:> )+)'
                    + '(?=\\+)(?<=(?<![^\\r\\n])' + P + '(?![ \\t]*(?:' + item + '[ \\t]+)*>)[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)' + P + ' {' + n + '}(?:> )+)');
                var k = next++;
                follow.push('(?= {' + n + '})(?<=(?<![^\\r\\n])' + P + ' {' + n + '}((?:> )+)\\+[ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n)' + P + ') {' + n + '}(?!\\' + k + ')(?:> )*');
            }
            // Under an outer quote, lazy text and an unclosed fence may drop
            // prefixes, and any non-list block indented past the prefix attaches.
            return '(?=\\+)(?<=[ ]> )(?=\\+)(?<=(?<![^\\r\\n])((?:> )*) +(?:> )+)(?:' + hosted.join('|') + ')' + lone
                + '(?:(?!' + P + '> )((?:> )*)(?:' + lazyText + '|' + unclosedFence(pf, f) + ')|' + P
                + '(?:' + held + ' +(?!>(?: |\\r?$))' + notItem + '[^ \\t\\r\\n]|' + quoteFollow + '(?:' + follow.join('|') + ')(?![ \\t>])' + notItem + '[^\\r\\n])))';
        };
        // Openers on one line with a quote innermost (`- > +`): the block
        // below starts at column 0 or at that line's column.
        // Every `>` needs its space: `- >+`, `- > >+` and `- >> +` are item text.
        var d = at(g + 4);
        var stacked = '(?=\\+)(?<=' + lineAt + '(?:(?:[-*] +(?:\\[[ xX\\-_>\\/!?]\\] +)?|' + item + ' +)+)(?:> )+)'
            + lone + '(?:' + d.q + d.s + ')?(?![ \\t])' + notItem + '[^\\r\\n])';
        // The hosted branches capture groups numbered after all of the above.
        var groups = function (source) { return RegExp(source + ')|').exec('').length - 1; };
        var before = '(?:' + listed + '|' + held + '|' + opened + '|' + stacked;
        return before + '|' + hostedAt(g + groups(before)) + ')';
    }

    var plusListMarker = '(?:[-*]|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. ))';
    // A `+ ... |` line is a row only directly under a row at its indent: a
    // table row, not the separator under a header, or a `+` row continuing one.
    var plusRowSeparator = '[ \\t]*\\|(?:[ \\t]*:?-+:?[ \\t]*\\|)+[ \\t\\r]*(?:\\r\\n|\\r(?!\\n)|\\n)';
    // Group 1 is empty for a row at column 0, group 2 the indent of a row inside a
    // list item or description; the rule spells the indent as `\1\2`.
    // Read backwards from the `+` line, so the comment has the plain form: the check of `rowComment` would run at each character.
    var plusRowLine = '\\|[^\\\\\\r\\n]*(?:\\\\.[^\\\\\\r\\n]*)*\\|(?:(?:\\{[^{}\\r\\n]*\\}|' + rowAttributes + ')[ \\t\\r]*|' + rowAttributes + '[ \\t]+%%[^|`\\r\\n]*)(?:\\r\\n|\\r(?!\\n)|\\n)';
    var plusRowAbove = '(?<=(?<![^\\r\\n])(?!' + plusRowSeparator + '(?<=\\|[ \\t\\r]*(?:\\r\\n|\\r(?!\\n)|\\n)[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)))'
        + '(?:()' + plusRowLine
        + '|(?<=(?<![^\\r\\n])[ \\t]*(?:' + plusListMarker + '|:)[ \\t]+[^ \\t\\r\\n][^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)'
        + '(?:(?<![^\\r\\n])(?:[ \\t\\r]*|[ \\t]+[^ \\t\\r\\n][^\\r\\n]*)(?:\\r\\n|\\r(?!\\n)|\\n)){0,256})([ \\t]+)' + plusRowLine + '))';
    var plusRowOnMarker = '(?<=(?<![^\\r\\n])[ \\t]*(?:(?:[-*:]|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. )) +)+'
        + '\\|[^\\r\\n]*\\|(?:\\{[^{}\\r\\n]*\\})?[ \\t\\r]*(?:\\r\\n|\\r(?!\\n)|\\n))';
    var plusRowTail = '\\+[^\\r\\n]*\\|[ \\t]*(?![^\\r\\n])';

    function delimitedBody(separator) {
        var escaped = separator === ',' ? ',' : '\\t';
        var string = {
            // A field opens at a separator or a row start; the row-start indent is a container's.
            pattern: new RegExp('(?<=(?:^|(?:\\r\\n|\\r(?!\\n)|\\n))' + (separator === ',' ? '[ \\t]*' : ' *') + '|' + escaped + ')"(?:[^"]|"")*"(?!")'),
            greedy: true,
            inside: { escape: { pattern: /""/, alias: 'char' } },
        };
        var punctuation = { pattern: new RegExp(escaped), alias: 'operator' };
        return {
            header: {
                pattern: /(?<![\s\S])[^\r\n]+/,
                inside: {
                    string: string,
                    separator: punctuation,
                    field: { pattern: new RegExp('[^' + escaped + '\\r\\n]+'), alias: 'property' },
                },
            },
            string: string,
            separator: punctuation,
            field: { pattern: new RegExp('[^' + escaped + '\\r\\n]+'), alias: 'string' },
        };
    }
    var csvBody = delimitedBody(',');
    var tsvBody = delimitedBody('\t');

    Prism.languages.carve = {
        // Block comments %%% ... %%% and line comments %% ...
        // A `%%%` fence line is a DELIMITER plus an INSIGNIFICANT TAIL (spec
        // PART 9 §28): only the leading run of `%` is structural, so
        // `%%% TODO` opens and `%%% end` closes. `%%%` carries NO info string -
        // a raw passthrough block is a CODE fence whose info string is
        // `=FORMAT` (```=html), matched by #code-block below - so `%%% html`
        // is a comment and its body must stay scoped as one.
        'comment': [
            {
                // Inline comment `{% ... %}`. The body may contain a `%` that
                // is not the closer's (`{% 50% off %}` is one comment in the
                // engine), so the scan cannot simply exclude `%` the way the
                // critic rule excludes `}` - but written `[^\n]*?` it scans to
                // end of LINE from every position and never finds a closer in
                // a document made of openers, which is quadratic in the
                // document (carve-grammars#298: 5.2 ms at 6 KB, 312 ms at
                // 48 KB, x4 per doubling, and it ships).
                //
                // Unrolled instead: a run of non-`%`, then any number of `%`
                // that is NOT the closer followed by another such run. Same
                // language - "no newline and no `%}`" - but every step is
                // forced, so an unclosed `{%` gives up at the next `%` rather
                // than at the end of the line, and both repetitions are
                // BOUNDED, which is what `tests/scans-are-bounded-test.js`
                // pins. The run bound matches the critic comment's `{0,4096}`
                // next door, and raising it costs nothing on an unclosed
                // opener - the run stops at the next `%` either way, so the
                // bound caps a body, not a failure. A body past the bounds
                // (over 4 KB between two `%`, or over 32 non-closing `%`) is
                // not matched and the `{%` stays plain text, which is the safe
                // direction.
                //
                // A LINE BREAK IS PART OF THE BODY. `a {% x` / `*b* y %} z`
                // renders `<p>a  z</p>` - one comment, spanning the break -
                // and the line-bounded class matched none of it, so the run
                // inside a hidden comment coloured as bold
                // (carve-grammars#312). The newline is TEMPERED rather than
                // admitted: a BLANK line ends the paragraph and therefore the
                // comment, measured - `a {% x` / `` / `*b* y %} z` is two
                // paragraphs with the delimiters literal in both.
                //
                // The unrolling is untouched by that. `[^%\n]` and
                // `\n(?![ \t]*\n)` are disjoint, so each character is still
                // matched by exactly one branch and an unclosed `{%` still
                // gives up at the next `%` rather than scanning ahead.
                pattern: outsideContainerMetadata(bracedCommentPattern),
                greedy: true,
            },
            {
                // A fence may open on a list item's MARKER LINE (`- %%%`), and
                // then its body is hidden exactly as it is anywhere else - §24
                // S2 and §28 make a comment's body verbatim and invisible
                // WHEREVER the fence sits (corpus 337). The column-anchored
                // pattern below cannot reach that shape, so the hidden body
                // came back as LIVE syntax: the reference definition inside the
                // fence scoped as a `reference-definition`, and the real closer
                // as a separate line comment.
                //
                // The marker is capture group 1 and `lookbehind` keeps it out
                // of the token, so it stays available to the 'list' rule -
                // tree-sitter-carve models it the same way, with the
                // `fenced_comment_block` INSIDE `list_item_content` beside the
                // `list_marker_*` rather than over it.
                //
                // The closer is group 2 (group 1 being the lookbehind), matched
                // as a backreference for the exact-width rule, and it must be
                // INDENTED: a column-0 run is a different block (see
                // `blankOrIndentedLine`).
                pattern: RegExp(
                    '^(?<![^\\r\\n])((?:(?<![\\s\\S])\\uFEFF)?' + listMarkerBeforeBlock + ')'
                    + '(%{3,})(?!%)[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)' + blankOrIndentedLine + '*?[ \\t]+\\2(?!%)[^\\r\\n]*$(?![^\\r\\n])',
                    'm',
                ),
                lookbehind: true,
                greedy: true,
            },
            {
                // The same rule at a BLOCK-QUOTE marker (`> %%%`): §24 S2 and
                // §28 hide a comment's body WHEREVER the fence sits, and corpus
                // 70 pins this spelling - `> q` / `> %%%` / `> x` / `> %%%` /
                // `> body` renders the quote with `q` and `body` only.
                // The column-anchored pattern below cannot reach it either, so
                // the two `%%%` runs scoped as trailing line comments while the
                // hidden `x` between them came back as live quote content.
                //
                // The marker run is group 2 inside the group-1 lookbehind, so
                // it stays available to the 'blockquote' rule. tree-sitter-carve
                // splits it the same way: the `fenced_comment_block` sits inside
                // the quote's `content`, beside the `block_quote_marker`.
                //
                // The closer repeats the marker run (`\2`) as well as the fence
                // width (`\3`), so a fence opened at `> > ` is not closed at
                // `> `. Every line between them must carry a marker of its own:
                // an unmarked line is where the quote can END, and the engine
                // degrades an unclosed opener to a line comment rather than
                // hiding anything (`> %%%` / `> c` / blank leaves `c` VISIBLE).
                // The engine does absorb an unmarked LAZY continuation into a
                // fence that closes later; refusing it here costs a mis-scope
                // on that shape and buys never hiding a visible block.
                pattern: RegExp(
                    '^(?<![^\\r\\n])((?:(?<![\\s\\S])\\uFEFF)?' + quoteMarkerBeforeBlock + ')'
                    + '(%{3,})(?!%)[^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n)' + quoteMarkedLine + '*?[ \\t]*\\2\\3(?!%)[^\\r\\n]*$(?![^\\r\\n])',
                    'm',
                ),
                lookbehind: true,
                greedy: true,
            },
            {
                // The closer is a backreference, so it matches the opener's
                // length EXACTLY: a longer run does not close a shorter fence
                // (hence the `(?!%)`), which is what lets `%%%%` nest `%%%`.
                //
                // THE SCAN IS BOUNDED, for the reason the highlight.js grammar
                // states beside its own copy of this rule: proving there is no
                // closer costs a scan to end of input, and a document can hold
                // one unmatched run per fence WIDTH, so an adversarial file pays
                // it many times over. 2000 runs of increasing width (2 MB) took
                // 1801 ms here unbounded, and 8 MB took 14.2 s; the bounded form
                // grows linearly (carve-grammars#260).
                //
                // A closer further than 8000 characters below its opener is not
                // found and the run degrades to the unterminated pattern below,
                // which is the SAFE direction: a run that opens nothing leaves
                // the text under it VISIBLE.
                pattern: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*(%{3,})(?!%)[^\r\n]*(?:\r\n|\r(?!\n)|\n)[\s\S]{0,8000}?^(?<![^\r\n])[ \t]*\1(?!%)[^\r\n]*$(?![^\r\n])/m,
                greedy: true,
            },
            {
                pattern: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*%%(?!%)[^\r\n]*$(?![^\r\n])/m,
                greedy: true,
            },
            {
                // A comment fence in a container ends with it (carve-grammars#873).
                pattern: containerFenceMatcher(function (run) { return run.ch === '%'; }),
                greedy: true,
            },
            {
                // An UNTERMINATED `%%%` run opens nothing (PART 9 §28); it
                // degrades to a line comment, so it must still scope as one.
                // Placed after the block form, which consumes matched fences.
                pattern: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*%{3,}[^\r\n]*$(?![^\r\n])/m,
                greedy: true,
            },
            {
                // trailing comment after whitespace (Prism lookbehind, no JS
                // lookbehind: the leading space is captured and excluded).
                // An unterminated percent run degrades to a line comment,
                // except in the metadata tail owned by a named container. Corpus
                // `326-...-6` (`- %%%` / `c` / `%%%`) pins the opener keeping
                // its comment scope.
                pattern: outsideContainerMetadata(RegExp('([ \\t])%{3,}[^\\r\\n]*$(?![^\\r\\n])', 'm')),
                lookbehind: true,
                greedy: true,
            },
            {
                // A comment that follows NOTHING BUT A BLOCK MARKER is left to
                // the block rule, which then scopes the marker and colours the
                // comment in its own `inside`. Without the exclusion the comment
                // is carved out first, the leftover `# ` / `- ` fails MARKER
                // REQUIRES CONTENT, and the marker loses its scope although the
                // engine renders a real heading or item (carve-grammars#578).
                // THE EXCLUSION IS SPACE-ONLY, because the block rules are:
                // a marker separated by a TAB leaves the line as prose (MARKER
                // SEPARATORS), so no block rule would claim `#<TAB>%% h` and the
                // comment has to stay a comment here.
                //
                // A named container owns its complete metadata tail. Leaving
                // percent runs in place lets valid labels retain their scope
                // and marks a rejected title or label as invalid metadata.
                // THE MARKER EXCLUSION SITS BEHIND THE `%%`. As a leading
                // lookbehind it would run at every space in the line, the
                // quadratic shape carve-grammars#576 took out of the row rule next
                // door. Same question either way - a marker, a LITERAL SPACE, then
                // the run - so the tab form is untouched.
                pattern: outsideContainerMetadata(RegExp(
                    commentAfterPrefix
                    + '(?<!^(?<![^\\r\\n])[ \\t]*(?::{3,}(?: *[-0-9A-Za-z_]+)?|#{1,6}|[-*]|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. )) %%)'
                    + '[^\\r\\n]*$(?![^\\r\\n])',
                    'm',
                )),
                lookbehind: true,
                greedy: true,
            },
            {
                /*
                 * A CONTINUATION LINE, which the line-local walk cannot answer: a
                 * paragraph's span may open on an EARLIER line, and locally an
                 * unpartnered opener and an unpartnered closer are the same text.
                 * This entry takes the closer reading, confined to lines where that
                 * is the only one available.
                 *
                 * A line that OPENS A BLOCK starts its own inline run, so a run on
                 * it can only be an opener and the walk's refusal is final. Corpus
                 * 516-...-5 (a heading in a quote) and 532-...-5 (a container
                 * label) both get the comment back if this entry reaches them.
                 *
                 * A QUOTE MARKER IS NOT ITSELF SUCH AN OPENER, so it is consumed
                 * before the test: `> y` + backtick continues a paragraph, while
                 * `> # a` behind the same marker opens a block.
                 */
                pattern: outsideContainerMetadata(toLineEndOutsideBlockOpeners(RegExp(
                    '((?<!^(?<![^\\r\\n])[ \\t]*(?::{3,}(?: *[-0-9A-Za-z_]+)?|#{1,6}|[-*]|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. ))) |\\t)%%(?!%)',
                    'm',
                ), true)),
                lookbehind: true,
                greedy: true,
            },
        ],

        // Typed front matter. Bare `---` is YAML; an opener with no closer runs to
        // the end of the document (carve#5016). Known payloads receive their
        // native Prism grammar when the host registered it, with compact local
        // fallbacks so the standalone Carve grammar still provides useful
        // highlighting. Unknown format tokens remain opaque metadata.
        'front-matter': [
            {
                pattern: /^(?<![^\r\n])\uFEFF?--- ?json[ \t]*(?:(?:\r\n|\r(?!\n)|\n)|$(?![\s\S]))(?:(?:[\s\S]*?(?:\r\n|\r(?!\n)|\n))?---[ \t]*(?:(?:\r\n|\r(?!\n)|\n)|$(?![^\r\n]))|[\s\S]*)/,
                greedy: true,
                inside: Object.assign({
                    'frontmatter-delimiter': { pattern: /^(?<![^\r\n])\uFEFF?--- ?json|^(?<![^\r\n])---[ \t]*$(?![^\r\n])/m, alias: 'punctuation' },
                }, Prism.languages.json || {
                    property: { pattern: /(^(?<![^\r\n])|[^\\])"(?:\\.|[^"\\])*"(?=\s*:)/, lookbehind: true },
                    string: { pattern: /(^(?<![^\r\n])|[^\\])"(?:\\.|[^"\\])*"/, lookbehind: true },
                    comment: /\/\*[\s\S]*?\*\/|\/\/.*/,
                    number: /\b-?(?:0x[\dA-Fa-f]+|\d*\.?\d+(?:[Ee][+-]?\d+)?)\b/,
                    punctuation: /[{}[\],]/,
                    operator: /:/,
                    boolean: /\b(?:false|true)\b/,
                    null: { pattern: /\bnull\b/, alias: 'keyword' },
                }),
            },
            {
                pattern: /^(?<![^\r\n])\uFEFF?--- ?toml[ \t]*(?:(?:\r\n|\r(?!\n)|\n)|$(?![\s\S]))(?:(?:[\s\S]*?(?:\r\n|\r(?!\n)|\n))?---[ \t]*(?:(?:\r\n|\r(?!\n)|\n)|$(?![^\r\n]))|[\s\S]*)/,
                greedy: true,
                inside: Object.assign({
                    'frontmatter-delimiter': { pattern: /^(?<![^\r\n])\uFEFF?--- ?toml|^(?<![^\r\n])---[ \t]*$(?![^\r\n])/m, alias: 'punctuation' },
                }, Prism.languages.toml || {
                    comment: /#.*/,
                    table: { pattern: /^(?<![^\r\n])\s*\[\[?.*?\]\]?\s*$(?![^\r\n])/m, alias: 'class-name' },
                    key: { pattern: /^(?<![^\r\n])[ \t]*[A-Za-z0-9_-]+(?=\s*=)/m, alias: 'property' },
                    string: /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'[^']*'/,
                    number: /\b[+-]?(?:0x[\dA-Fa-f_]+|0o[0-7_]+|0b[01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[Ee][+-]?\d[\d_]*)?)\b/,
                    boolean: /\b(?:false|true)\b/,
                    punctuation: /[=[\]{},.]/,
                }),
            },
            {
                pattern: /^(?<![^\r\n])\uFEFF?---(?: ?(?:yaml|yml))?[ \t]*(?:(?:\r\n|\r(?!\n)|\n)|$(?![\s\S]))(?:(?:[\s\S]*?(?:\r\n|\r(?!\n)|\n))?---[ \t]*(?:(?:\r\n|\r(?!\n)|\n)|$(?![^\r\n]))|[\s\S]*)/,
                greedy: true,
                inside: Object.assign({
                    'frontmatter-delimiter': { pattern: /^(?<![^\r\n])\uFEFF?---(?: ?(?:yaml|yml))?|^(?<![^\r\n])---[ \t]*$(?![^\r\n])/m, alias: 'punctuation' },
                }, Prism.languages.yaml || {
                    comment: /#.*/,
                    key: { pattern: /(^(?<![^\r\n])|(?:\r\n|\r(?!\n)|\n))[ \t]*[\w.-]+(?=\s*:)/, lookbehind: true, alias: 'property' },
                    string: /"(?:\\.|[^"\\])*"|'(?:''|[^'])*'/,
                    number: /\b[+-]?(?:0x[\dA-Fa-f]+|\d*\.?\d+(?:[Ee][+-]?\d+)?)\b/,
                    boolean: /\b(?:false|true|null)\b/,
                    punctuation: /---|[[\]{},:>|-]/,
                }),
            },
            {
                pattern: /^(?<![^\r\n])\uFEFF?--- ?[A-Za-z0-9]+[ \t]*(?:(?:\r\n|\r(?!\n)|\n)|$(?![\s\S]))(?:(?:[\s\S]*?(?:\r\n|\r(?!\n)|\n))?---[ \t]*(?:(?:\r\n|\r(?!\n)|\n)|$(?![^\r\n]))|[\s\S]*)/,
                alias: 'comment',
                greedy: true,
                inside: { 'frontmatter-delimiter': { pattern: /^(?<![^\r\n])\uFEFF?--- ?[A-Za-z0-9]+|^(?<![^\r\n])---[ \t]*$(?![^\r\n])/m, alias: 'punctuation' } },
            },
        ],

        // A fence opened on a list marker line leaves the marker to the list rule.
        'code-block-on-marker-line': markerCodeForms.map(function (form) {
            return {
                pattern: RegExp('^(?<![^\\r\\n])' + notParagraphContinuation
                    + '((?:(?<![\\s\\S])\\uFEFF)?([ \\t]*)' + form[0] + ')'
                    + '((`|~)\\4{2,})[ \\t]*[^\\r\\n]{0,512}(?:\\r\\n|\\r(?!\\n)|\\n)'
                    + '(?:[ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n)|\\2[ ]{' + form[1]
                    + '}[ \\t]*[^ \\t\\r\\n][^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n))*?'
                    + '\\2[ ]{' + form[1] + '}[ \\t]*\\3\\4*[ \\t]*$(?![^\\r\\n])', 'm'),
                lookbehind: true,
                greedy: true,
                alias: 'code-block',
                inside: null,
            };
        }),

        // Fenced code blocks: ``` lang ... ``` or ~~~ lang ... ~~~
        'code-block': {
            // Anchored `^[ \t]*` on purpose - no container model here, see the
            // indented-block-openers note in the module docblock (carve-grammars#138).
            //
            // THE CLOSER MATCHES ITS OPENER on three counts, and `\1` alone
            // carried only one of them (carve-grammars#312):
            //
            //   SAME CHARACTER, group 3. `\1` already gave that, since it
            //   repeats the opener's own run.
            //
            //   AT LEAST AS LONG, `\2\3*`. PART 9 §2 is `len(close) >=
            //   len(open)`, and the engine agrees: `~~~` closed by `~~~~` is
            //   ONE code block. On an exact-width `\1` the fence stayed
            //   unmatched and `*b*` under it coloured as bold - a payload the
            //   engine keeps verbatim, scoped as markup.
            //
            //   AT ANY INDENT (C2-B-109). An indented opener may sit in an item, so a
            //   closer past it counts only while no line returns to column 0.
            //
            // The width rule is the code fence's and not the colon fence's,
            // which wants an exact length (§12) - the same distinction
            // `fencedVerbatim` states next to highlight.js's copy of this rule.
            pattern: RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?([ \\t]*)((`|~)\\3{2,})[ \\t]*[^\\r\\n]{0,512}(?:'
                + '(?<=(?<![^\\r\\n])\\uFEFF?`[^\\r\\n]*)(?:\\r\\n|\\r(?!\\n)|\\n)[\\s\\S]*?^(?<![^\\r\\n])[ \\t]*'
                + '|(?:(?:\\r\\n|\\r(?!\\n)|\\n)(?:[ \\t][^\\r\\n]*)?)*?(?:\\r\\n|\\r(?!\\n)|\\n)[ \\t]*(?=\\2\\3*[ \\t]*$(?![^\\r\\n]))'
                + '|(?:\\r\\n|\\r(?!\\n)|\\n)[\\s\\S]*?^(?<![^\\r\\n])(?:\\1|(?!\\1[ \\t])[ ]*)'
                + ')\\2\\3*[ \\t]*$(?![^\\r\\n])', 'm'),
            greedy: true,
            inside: {
                // An info string's quoted title and bracketed label, on the
                // opener line only.
                'csv-body': {
                    pattern: /(^\uFEFF?[ \t]*(?:`{3,}|~{3,})[ \t]?[cC][sS][vV](?![^\s"\[])[^\r\n]*(?:\r\n|\r(?!\n)|\n))[\s\S]*(?!(?<=\r)\n)(?=(?:\r\n|\r(?!\n)|\n)[^\r\n]*$)/,
                    lookbehind: true,
                    inside: csvBody,
                },
                'tsv-body': {
                    pattern: /(^\uFEFF?[ \t]*(?:`{3,}|~{3,})[ \t]?[tT][sS][vV](?![^\s"\[])[^\r\n]*(?:\r\n|\r(?!\n)|\n))[\s\S]*(?!(?<=\r)\n)(?=(?:\r\n|\r(?!\n)|\n)[^\r\n]*$)/,
                    lookbehind: true,
                    inside: tsvBody,
                },
                'attributes': codeOpenerAttributes,
                // The title only right after the fence or language, so a quote inside a label is no title.
                'string': { pattern: /(^\uFEFF?[ \t]*(?:`{3,}|~{3,})[ \t]*(?:[^\s"\[`~]+ +)?)"(?:\\.|[^"\\\r\n])*"/, lookbehind: true },
                'symbol': { pattern: /(^[^\r\n]*?)\[(?:[^\]\r\n`]|`[^`\r\n]*`)*\]/, lookbehind: true },
                // BEFORE `punctuation`, which consumes the opening fence this
                // rule's lookbehind needs. Listed after it the language word
                // never matched, and carried the same class as the code body
                // while TextMate names it `fenced_code.block.language` and
                // highlight.js scopes the opener `keyword` (#523).
                'language': {
                    pattern: /(^(?<![^\r\n])\uFEFF?(?:`{3,}|~{3,})[ \t]*)[^\s`~]+/,
                    lookbehind: true,
                    alias: 'class-name',
                },
                'punctuation': /^(?<![^\r\n])\uFEFF?(?:`{3,}|~{3,})|(?:`{3,}|~{3,})$(?![^\r\n])/,
            },
        },

        // An indented fence outside every container that the rules above leave. An unclosed one
        // runs to the end, closers of the divs around it included (C2-B-111), so it goes before them.
        'code-block-unclosed-indented': {
            pattern: containerFenceMatcher(function (run) { return run.ch !== '%'; }, true),
            greedy: true,
            alias: 'code-block',
        },

        // Thematic break: a whole line of three or more `-`, `*` or `_`.
        // Prism had no rule at all, so `***` and `___` rendered as prose and
        // `---` was claimed by the smart-typography rule as an em dash - the
        // construct looked covered while nothing was matching the block. It
        // sits AFTER `code-block`, which is greedy, so a `---` line inside a
        // fence stays code; and after `front-matter`, whose greedy pattern owns
        // the document's opening delimiters. A table delimiter row (`|---|`)
        // is not a whole-line run, so the anchors exclude it.
        'thematic-break': {
            pattern: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$(?![^\r\n])/m,
            alias: 'punctuation',
        },

        // ATX headings # .. ######
        'title': {
            // `.+` matches a run of spaces, so `#<space><space>` was a heading.
            // MARKER REQUIRES CONTENT: carve-rs renders it `<p>#</p>`.
            //
            // THE SEPARATOR IS A LITERAL SPACE. `[ \t]+` accepted a tab, so
            // `#<TAB>Heading` was scoped as a heading where every engine renders
            // it as a paragraph (spec markup-carve/carve#802, corpus
            // `231-a-tab-after-a-heading-quote-or-caption-marker-leaves-the-line-as-prose`,
            // carve-grammars#140). Whitespace AFTER the separator space is still
            // heading text, which is why the run stays optional behind it.
            // Anchored `^[ \t]*` on purpose - no container model here, see the
            // indented-block-openers note in the module docblock (carve-grammars#138).
            pattern: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*#{1,6} [ \t]*(?![ \t]*$(?![^\r\n]))[^\r\n]+$(?![^\r\n])/m,
            alias: 'important',
            inside: Object.assign({
                'punctuation': /^(?<![^\r\n])\uFEFF?#{1,6}/,
                // A heading's inline run holds a trailing comment, and the
                // top-level comment rule steps aside when the comment is all
                // that follows the marker (carve-grammars#578). First in the
                // set so a comment body is never read as emphasis.
                // Same prefix walk as the top-level rule: that rule now steps
                // aside for a `%%` inside a code span, so this one must too, or
                // the comment simply reappears one level down. `^` here is the
                // start of the heading LINE - the title token's own text - which
                // is where the walk has to begin. No marker exclusion: the
                // top-level rule owns that case, and a marker-only comment is
                // meant to land here (carve-grammars#578).
                'comment': { pattern: RegExp(commentAfterPrefix + '[^\\r\\n]*$(?![^\\r\\n])'), lookbehind: true, greedy: true },
                // A tag is still a tag even inside a heading's literal
                // trailing brace run (carve-grammars#125, corpus 213): a
                // heading takes no trailing attribute block, so `{#id .cls}`
                // is ordinary heading text (that half already worked - it was
                // never scoped as 'attributes'), but `#id` inside it is still
                // a tag construct. Deliberately narrow: the rest of the
                // shared `inline` set already covers emphasis; the full
                // inline repertoire (links, mentions) is not added here,
                // matching this repo's preference for a targeted fix over
                // modeling everything a heading could theoretically hold.
                //
                // NOT the same regex as the top-level 'tag' token below: this
                // one also excludes a `#` immediately after `</`, because this
                // nested set does not offer 'cross-ref' - without the
                // exclusion this rule claimed the `#a` inside a heading
                // cross-reference `</#a>` and broke corpus 118 (`# A </#a>`),
                // which pins the whole thing staying unscoped. Until
                // carve-grammars#307 this comment read "Prism has no
                // cross-reference token at all", and the exclusion was the
                // only place in the file that knew the construct existed: at
                // document level the unguarded 'tag' token coloured every
                // `</#id>` as a hashtag. The `(?<!<\/)` is real JS lookbehind
                // (already used elsewhere in this file, e.g. 'highlight'
                // above) rather than Prism's own single-char lookbehind
                // trick, because the exclusion needs to see two characters
                // back.
                'tag': {
                    pattern: RegExp(/(^(?<![^\r\n])|[^\p{L}\p{N}])(?<!<\/)/.source + notEscaped + '#' + tagName, 'u'),
                    lookbehind: true,
                    alias: 'variable',
                },
            }, inline),
        },

        // Composite figure ::: figure  (PART 9 §4c, markup-carve/carve#1215)
        //
        // The kind word `figure` is RESERVED among the `:::` types: a BARE
        // opener - the fence, its separator, the word `figure`, and NOTHING
        // else - is ONE figure of ordered panels, not an admonition. It gets
        // its own token so a consumer can tell the two readings apart, and it
        // sits BEFORE 'div' because both patterns match the same line and
        // Prism takes the first rule that does.
        //
        // The `[ \t]*$` tail is the whole distinction. An opener carrying a
        // quoted title or a [label] (`::: figure "T"`, `::: figure [g]`) does
        // not match here at all and falls through to 'div', which is the
        // generic Tier-2 container the clause says it stays.
        //
        // The separator is a SPACE run, never a tab (grammar.ebnf PART 7,
        // MARKER SEPARATORS; corpus 254 renders `:::<TAB>note` as a paragraph).
        // A tab-separated opener is not claimed here and falls to 'div', which
        // over-colours it exactly as it does today - a pre-existing trade this
        // rule neither widens nor fixes. Trailing whitespace after the kind
        // word is insignificant and may be a tab.
        //
        // The whole-container span, the lazy tail and the `\1` backreference
        // to the opener's colon run are 'div' below, unchanged - see its
        // comment for why the pattern reaches its own closer.
        //
        // GROUPS DO NOT NEST: a bare `::: figure` inside an open group is a
        // generic container, which is what the `inside` composed after this
        // object literal arranges (the group's body holds no 'figure-group').
        // A line block (`::: |`) holds lines of text with hard breaks, so its
        // body is inline only (PART 9 line block, carve-grammars#853). It nests
        // nothing: the first colon line of the opener's exact length closes it,
        // and an unclosed one runs to the end. On a marker line its body ends
        // at the first unindented line, with the item.
        'line-block': {
            pattern: RegExp(
                '^(?<![^\\r\\n])' + notParagraphContinuation + '((?:(?<![\\s\\S])\\uFEFF)?' + listMarkerBeforeBlock + '(?=:))(:{3,}) +\\|[^\\r\\n]*$(?![^\\r\\n])'
                + '(?:(?:\\r\\n|\\n|\\r(?!\\n))(?![ \\t]*\\2[ \\t]*$(?![^\\r\\n]))(?:[ \\t][^\\r\\n]*)?(?![^\\r\\n]))*(?:(?:\\r\\n|\\n|\\r(?!\\n))[ \\t]+\\2[ \\t]*$(?![^\\r\\n]))?'
                + '|^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*(:{3,}) +\\|[^\\r\\n]*$(?![^\\r\\n])'
                + '(?:(?:\\r\\n|\\n|\\r(?!\\n))(?![ \\t]*\\3[ \\t]*$(?![^\\r\\n]))[^\\r\\n]*)*(?:(?:\\r\\n|\\n|\\r(?!\\n))[ \\t]*\\3[ \\t]*$(?![^\\r\\n]))?',
                'm',
            ),
            lookbehind: true,
            greedy: true,
            alias: 'div',
            inside: Object.assign({
                'div-delimiter': {
                    pattern: /^\uFEFF?[ \t]*:{3,} +\|[^\r\n]*(?=[\r\n]|$)|(?<=[\r\n])[ \t]*:{3,}[ \t]*$/,
                    inside: {
                        'punctuation': /:{3,}/,
                        'class-name': /\|/,
                    },
                },
            }, inline),
        },

        'figure-group': {
            pattern: containerPattern(' +figure(?: *' + openerAttrRun + ')?[ \\t]*$(?![^\\r\\n])'),
            lookbehind: true,
            inside: {
                // THIS container's own two delimiter lines, each claimed whole
                // by one sub-pattern, for the same reason 'div-delimiter' below
                // is: an ungrabbed run on a delimiter line is re-scanned as its
                // own fresh string and a `^`-anchored body pattern can match
                // into it.
                //
                // Deliberately NOT `m`-flagged, which is where this differs from
                // 'div-delimiter'. That rule wants every delimiter line in its
                // token, because a nested `:::` is the SAME rule. Here a nested
                // one is not: an `m`-flagged pattern claimed the inner opener of
                // `::: figure` > `:::: figure` as a group delimiter, which is
                // the one shape PART 9 \u00A74c says degrades. So the two
                // alternatives anchor to the token's own ends instead - the
                // first alternative to its start (`^` with no `m` is offset 0
                // of the token, and the token begins at the opener), the second
                // to its end (`$` with no `m` is the end of the token, and an
                // unclosed group has no closer line to match).
                'figure-group-delimiter': {
                    pattern: RegExp('^(?<![^\\r\\n])\\uFEFF?[ \\t]*:{3,} +figure(?: *' + openerAttrRun + ')?[ \\t]*(?=(?:\\r\\n|\\r(?!\\n)|\\n)|$(?![^\\r\\n]))|(?<=(?:\\r\\n|\\r(?!\\n)|\\n))[ \\t]*:{3,}[ \\t]*$(?![^\\r\\n])'),
                    inside: {
                        'attributes': { pattern: RegExp(openerAttrRun + '(?=[ \\t]*$)'), alias: 'attr-value', inside: null },
                        'punctuation': /:{3,}/,
                        'class-name': /figure/,
                    },
                },
            },
        },

        // Container divs ::: class  /  :::
        // A separated kind word opens a container even when its metadata is
        // invalid (carve#2693). Sigil and typeless forms keep strict syntax.
        //
        // The pattern spans the WHOLE container (opener through its matching
        // closer), not just the opener line (carve-grammars#125): a per-line
        // match left the body wide open to the full top-level pattern set,
        // which let block rules see a closer as body text. The optional tail is a lazy scan up to a closer that
        // backreferences the SAME colon run captured by the opener (group 1),
        // so it closes on an EXACT length match (PART 9's colon-fence depth
        // rule: a longer or shorter run does not close it, which is what lets
        // equal-length fences nest and `::::` hold `:::`). The tail is
        // OPTIONAL so an unclosed opener still matches as a div on its own
        // line rather than failing to match at all.
        //
        // `inside` is composed below (after the grammar object is built) from
        // the full language minus 'abbreviation-definition', plus a
        // self-reference for nested divs - see the assignment after this
        // object literal. That preserves everything else that already worked
        // inside a div body (headings - corpus 170, nested lists, blockquotes)
        // while suppressing only the one construct this fix targets.
        'div': {
            pattern: containerPattern(
                '(?: +(?:\\||\\\\|>)[^\\r\\n]*| *[-0-9A-Za-z_]+[^\\r\\n]*| +"(?:\\\\.|[^"\\\\\\r\\n])*"[^\\r\\n]*| +\\[[^\\]\\r\\n]*\\]| +\\S[^\\r\\n]*)?[ \\t]*$(?![^\\r\\n])',
            ),
            lookbehind: true,
            inside: {
                // Any delimiter line (opener OR closer - the same shape as
                // the whole match this rule used to be, before
                // carve-grammars#125) is claimed WHOLE by one sub-pattern,
                // rather than several independently-anchored siblings
                // (punctuation/string/symbol/class-name used to be top-level
                // keys here). That is load-bearing now that the body
                // patterns are also present below: Prism re-scans an
                // unmatched "gap" between two matches as its own fresh
                // string, so a `^`-anchored body pattern (e.g. 'table') could
                // match at the START of that gap even when it is really
                // mid-line residue after the type/title/label, not a real
                // line start - `::: |` mis-scoped its own `|` layout token
                // as a table row. Leaving nothing ungrabbed on a delimiter
                // line closes that gap.
                'div-delimiter': [
                    {
                        pattern: RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*:{3,}(?: +(?:\\||\\\\|>)[^\\r\\n]*|(?:(?: *[-0-9A-Za-z_]+(?: +"(?:\\\\.|[^"\\\\\\r\\n])*")?(?: +\\[[^\\]\\r\\n]*\\])?| +"(?:\\\\.|[^"\\\\\\r\\n])*"(?: +\\[[^\\]\\r\\n]*\\])?| +\\[[^\\]\\r\\n]*\\])(?: *' + openerAttrRun + ')?| +' + openerAttrRun + '))?[ \\t]*$(?![^\\r\\n])', 'm'),
                        inside: {
                            // Not on a sigil div, which takes no attributes (C2-B-254).
                            'attributes': { pattern: RegExp('(?=\\{)(?<!^\\uFEFF?[ \\t]*:{3,} +[|\\\\>][^\\r\\n]*)' + openerAttrRun + '(?=[ \\t]*$)'), alias: 'attr-value', inside: null },
                            // Label, then title, each at its own position after a name or sigil, so a quote inside a label is no title.
                            'symbol': { pattern: /(^\uFEFF?[ \t]*:{3,}(?: *[-0-9A-Za-z_]+| +[|\\>])?(?: +"(?:\\.|[^"\\\r\n])*")? +)\[[^\]\r\n]*\]/, lookbehind: true },
                            'string': { pattern: /(^\uFEFF?[ \t]*:{3,}(?: *[-0-9A-Za-z_]+| +[|\\>])? +)"(?:\\.|[^"\\\r\n])*"/, lookbehind: true },
                            'punctuation': /:{3,}/,
                            'class-name': /[-0-9A-Za-z_]+|\||\\|>/,
                        },
                    },
                    {
                        pattern: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*:{3,} *[-0-9A-Za-z_]+[^\r\n]*$(?![^\r\n])/m,
                        inside: {
                            'invalid-metadata': {
                                pattern: /(^(?<![^\r\n])\uFEFF?[ \t]*:{3,} *[-0-9A-Za-z_]+)(?![-0-9A-Za-z_])[^\r\n]+/,
                                lookbehind: true,
                                alias: 'error',
                            },
                            'punctuation': /:{3,}/,
                            'class-name': /[-0-9A-Za-z_]+/,
                        },
                    },
                    {
                        pattern: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*:{3,} +"(?:\\.|[^"\\\r\n])*"[^\r\n]*$(?![^\r\n])/m,
                        inside: {
                            'invalid-metadata': { pattern: /(^[^"]*"(?:\\.|[^"\\\r\n])*")[^\r\n]*\S[^\r\n]*/, lookbehind: true, alias: 'error' },
                            'string': /"(?:\\.|[^"\\\r\n])*"/,
                            'punctuation': /:{3,}/,
                        },
                    },
                ],
            },
        },

        // A delimiter row has no inline content, so recognize the whole line
        // before the general table rule splits it around code and escapes.
        // An unclosed fence at column 0 interrupts a paragraph and runs to the end
        // of the document, closers of the divs around it included (PART 0 S1).
        // Greedy, so it runs over the
        // bare colon lines the div rule took as openers. An indented or quoted
        // fence may sit in a list or quote, so it is left alone.
        'code-block-unclosed': {
            pattern: RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?(?:`{3,}|~{3,})(?: ?(?:' + codeFenceInfo + '))?[ \\t]*$(?![^\\r\\n])[\\s\\S]*', 'm'),
            greedy: true,
            alias: 'code-block',
            inside: {
                'attributes': codeOpenerAttributes,
                // Title and label only at their own positions, so a quote inside a label is no title.
                'symbol': { pattern: /(^\uFEFF?[ \t]*(?:`{3,}|~{3,}) ?(?:[A-Za-z0-9_+#.\/-]+ +)?(?:"(?:\\.|[^"\\\r\n])*" +)?)\[[^\]\r\n]*\]/, lookbehind: true },
                'string': { pattern: /(^\uFEFF?[ \t]*(?:`{3,}|~{3,}) ?(?:[A-Za-z0-9_+#.\/-]+ +)?)"(?:\\.|[^"\\\r\n])*"/, lookbehind: true },
                'language': { pattern: /^(\uFEFF?[ \t]*(?:`{3,}|~{3,}) ?)[A-Za-z0-9_+#.\/=-]+/, lookbehind: true, alias: 'class-name' },
                'punctuation': { pattern: /(^\uFEFF?[ \t]*)(?:`{3,}|~{3,})/, lookbehind: true },
            },
        },
        // A code fence in a container ends with it (carve-grammars#871).
        'code-block-in-container': {
            pattern: containerFenceMatcher(function (run) { return run.ch !== '%' && !run.quoted; }),
            greedy: true,
            alias: 'code-block',
        },
        'table-separator': {
            pattern: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*\|(?: *:?-+:? *\|)+[ \t]*$(?![^\r\n])/m,
            inside: {
                'table-operator': /:?-+:?/,
                'table-boundary': /\|/,
            },
        },

        // Table rows: | a | b |   (plus header `|=`, caption `^`, span markers)
        'table': {
            // A row ends at its closing pipe, which no backslash escapes. A row attribute block and a
            // line comment may stand behind it (C2-B-166, C2-B-167). The comment is left out of the match: taking its
            // token back costs Prism a new pass for each row. So does a comment in a cell (`%%` or `{%`),
            // and a row with both is left out.
            pattern: new RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*\\|[^\\\\\\r\\n]*(?:\\\\.[^\\\\\\r\\n]*)*\\|(?:(?:[ \\t]*\\{[^{}\\r\\n]*\\})?[ \\t]*$(?![^\\r\\n])|'
                + rowAttributes + '(?=(?:' + rowComment + '|[ \\t]*)$(?![^\\r\\n]))(?<!(?:[ \\t]%|\\{)%[^\\r\\n]*))', 'm'),
            greedy: true,
            inside: Object.assign({
                // A row attribute block may stand a space after the closing pipe.
                'row-attributes': { pattern: /(\|[ \t]+)\{[^{}\r\n]*\}(?=[ \t]*$)/, lookbehind: true, alias: 'attr-value', inside: attributes.inside },
                'code': /(?!)/,
                'escape': /(?!)/,
                // rowspan `^` / colspan `<` markers - must precede `punctuation`
                // so the surrounding `|` is not consumed first.
                'table-span': {
                    pattern: RegExp('((?<!\\\\)(?:\\\\\\\\)*\\|=?' + cellBlocks + ')[ \\t]*(?:(?<!=)\\^|(?<!^\\uFEFF?[ \\t]*\\|=?' + cellBlocks + '[ \\t]*)<)(?=[ \\t]*\\|)'),
                    lookbehind: true,
                    // Matched against the whole row, so `^` is its start.
                    greedy: true,
                },
                'table-alignment': [
                    {
                        pattern: /(\|)=(?:[<~>][\^~v]?|\?[\^~v])(?= |\{)/,
                        lookbehind: true,
                        inside: { 'table-header': /^=/ },
                    },
                    {
                        pattern: /(\|)(?:[<~>][\^~v]?|\?[\^~v])(?= |\{)/,
                        lookbehind: true,
                    },
                ],
                'table-header': {
                    pattern: /\|=(?= |\{)/,
                    inside: { 'table-boundary': /^\|/ },
                },
                'table-boundary': /\|/,
                // Braced cell alignment leads the cell's attribute block, whose first part may be glued to it: `|={>} a |`, `|{>.num}1 |` (C2-B-182).
                'attributes': [{
                    pattern: new RegExp('(?<=(?<!\\\\)(?:\\\\\\\\)*\\|=?)\\{(?:[<>~](?:[\\^~v]|(?![\\^~v]))|\\?[\\^~v])(?:(?:[ \\t]+' + attrItem + ')*(?=[ \\t]*\\} )|(?:[ \\t]*' + cellAttrItem + '(?:[ \\t]+' + cellAttrItem + ')*)?)[ \\t]*\\}'),
                    greedy: true,
                    alias: 'attr-value',
                    inside: Object.assign({
                        'table-alignment': { pattern: /(^\{)(?:[<>~][\^~v]?|\?[\^~v])/, lookbehind: true },
                    }, attributes.inside),
                }, attributes],
                'url': new RegExp(unescaped('\\[') + /[^\]]+\]\([^\s)]+\)/.source),
            }, inline),
        },

        // A continuation ROW carrying cells (`continuation_row`, corpus
        // 63-table-multi-line-cell-continuation). It has to end in `|`, so
        // `one + two` in prose stays literal.
        'table-continuation': {
            pattern: RegExp('^(?<![^\\r\\n])(?=[ \\t]*\\+[^\\r\\n]*\\|[ \\t]*$(?![^\\r\\n]))(?:'
                + plusRowAbove + '\\1\\2' + plusRowTail + '(?:(?:\\r\\n|\\r(?!\\n)|\\n)\\1\\2' + plusRowTail + ')*'
                + '|' + plusRowOnMarker + '([ \\t]+)' + plusRowTail + '(?:(?:\\r\\n|\\r(?!\\n)|\\n)\\3' + plusRowTail + ')*)', 'm'),
            greedy: true,
            inside: Object.assign({
                'code': /(?!)/,
                'escape': /(?!)/,
                'table-continuation-marker': /^(?<![^\r\n])\uFEFF?[ \t]*\+/m,
                'table-boundary': /\|/,
            }, inline),
        },

        // Caption / attribution line: `^ text` (corpus 08-image-with-caption,
        // 07-blockquote-with-attribution, and the numbered `^ Figure #: …`
        // form). Placed after `table`, whose rows use `^` as a rowspan marker
        // INSIDE a `|` row - that rule claims those lines first, so this one
        // only sees a caret opening its own line. The body keeps inline
        // markup: a caption is ordinary inline content.
        'caption': {
            // Column 0 only. An INDENTED caret is literal text at top level
            // (corpus 156-indented-image-and-caption-stay-literal), and inside
            // a list item a caption sits at the item's content column - which a
            // highlighter cannot track. Allowing leading whitespace here scoped
            // that literal line as a caption; highlight.js has always been
            // strict about this, so the two engines now agree.
            // MARKER REQUIRES CONTENT: `^` followed by whitespace only is prose,
            // the same as every other marker - carve-rs renders `^ ` as `<p>^</p>`.
            // AN EMPTY QUOTE IS NO HOST (CARVE-P9-080): below a run of bare `>`
            // lines opened at the start or after a blank line, the caret line is
            // a paragraph. The sentinel lookahead keeps the lookbehind off every
            // other line start, and each caret line reads back only over its own
            // run, so the lookbehind needs no bound. Below a prose line the run may close a quote
            // that line continues lazily, which a pattern cannot see; and the
            // start alternative is a token boundary too, so it needs the `>`
            // right there (a quote line can end in a comment token).
            pattern: RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?(?=[ \\t]*\\^ )' + captionHost
                + /(?<!(?:(?<![\s\S])\uFEFF?|(?:\r\n|\r(?!\n)|\n)[ \t]*(?:\r\n|\r(?!\n)|\n))(?:>[ \t]*(?:\r\n|\r(?!\n)|\n))+(?:[ \t]*(?:\r\n|\r(?!\n)|\n))*)(?<capIndent>[ \t]*)\^ +(?![ \t]*$(?![^\r\n]))[^\r\n]*$(?![^\r\n])/.source
                + labelLines('capIndent'), 'm'),
            alias: 'title',
            greedy: true,
            inside: Object.assign({
                // Greedy, so a trailing comment the top-level rule found is
                // reclaimed; the same walk as the heading's restores it.
                'comment': { pattern: RegExp(commentAfterPrefix + '[^\\r\\n]*$(?![^\\r\\n])', 'm'), lookbehind: true, greedy: true },
                'punctuation': { pattern: /^(?<![^\r\n])(\uFEFF?[ \t]*)\^/, lookbehind: true },
            }, inline),
        },

        // Blockquotes: a `>` marker followed by a SPACE, or alone on its line.
        //
        // Not `>+`, and not `\s`. Verified against carve-rs: `>> x` is a
        // paragraph (nesting is written `> > x`, each marker taking its own
        // space), `>no space` is a paragraph, and a TAB does not separate -
        // `>\tx` is a paragraph too. Matching a run, or accepting any
        // whitespace, colored `>>= operator` and `>=3 items` as quotes when the
        // language calls them prose (markup-carve/carve#525).

        // List markers: -, * and ordered (1. a) i.), task [ ]/[x]. The
        // definition-list description marker `:  ` used to be a third branch
        // here, matched unconditionally - see 'definition-list' below for why
        // it moved out.
        //
        // `task_state` is ` `, `x`, `X`, `-`, `_`, `/`, `!`, `>` or `?` (grammar.ebnf
        // `task_state`). Only `x`/`X` render checked; the rest are still task
        // markers, and corpus 06-task-lists-2 covers the named states.
        // A marker line right after a quoted item with text is lazy: the item
        // opens, but a definition on it defines nothing (corpus 383,
        // carve-grammars#856).
        'lazy-marker-definition': {
            pattern: RegExp('^(?<![^\\r\\n])' + notParagraphContinuation
                + '(?<=(?<![^\\r\\n])[ \\t]*>(?: ?>)*[ \\t]+(?!#{1,6} |\\||`{3}|~{3}|:{2,}|%%|\\{|\\^ |\\*?\\[[^\\]\\r\\n]{0,512}\\]: )[^ \\t\\r\\n][^\\r\\n]{0,4096}(?:\\r\\n|\\r(?!\\n)|\\n))'
                + '[ \\t]*(?:(?:[-*] +)*[-*](?:\\{[^{}\\r\\n]{0,512}\\})? +(?:\\[[ xX\\-_>\\/!?]\\] +)?|(?:[0-9]+[.)]|[A-Za-z][.)])(?:\\{[^{}\\r\\n]{0,512}\\})? +)'
                + '(?:> (?:(?:[-*]|[0-9]+[.)]) +)*)*(?=\\*\\[[A-Za-z0-9]+\\]: +[^ \\t\\r\\n])[^\\r\\n]{0,4096}', 'm'),
            greedy: true,
            inside: { 'punctuation': /^[^*]+/ },
        },
        'list': {
            // A ROMAN RUN IS CASE-CONSISTENT: two classes, not one
            // `[ivxlcdmIVXLCDM]`, which matched any mixture and coloured `Vim. text`
            // and `Mix. text` as lists where the engine renders paragraphs (#118).
            // `mix.`, `civil.` and `did.` DO open lists, so the fix is the case split,
            // not rejecting multi-letter words.
            // A BULLET MAY BE GLUED TO AN ATTRIBUTE BLOCK too, and then the space
            // comes after the block - `-{#x} item` went uncoloured while the ordered
            // branch already had the guard (#126). Same guard, and it is a lookahead
            // rather than a consuming group so the attribute rule keeps the block.
            // MARKER REQUIRES CONTENT: each branch ends with a line-end lookahead,
            // so `- ` and `1. ` with nothing after them stay prose. The
            // ordered branch spells out a glued attribute block in full rather
            // than skipping it, because `1.{#x}` with nothing after the block
            // is a paragraph too, and a `\{[^}]*\}` run stops in the wrong
            // place: a quoted value may contain `}` and may escape its own
            // quote, and `{title="a}b"} x` is a valid item (#85).
            pattern: RegExp(
                '^(?<![^\\r\\n])' + notParagraphContinuation + '(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*(?:(?:[-*] +)*[-*](?:(?= )|' + gluedAttrBlock
                + ')(?: *(?![ {])|' + gluedAttrRun + ' +(?![ {])|(?= *\\{))(?:' + taskBox + '(?: +(?![ {])|(?= +\\{)))?(?![ \\t]*$(?![^\\r\\n]))|(?:(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. ))(?:(?= )|'
                + gluedAttrBlock + ')(?: *(?![ {])|' + gluedAttrRun + ' +(?![ {])|(?= *\\{))(?:' + taskBox + '(?: +(?![ {])|(?= +\\{)))?(?![ \\t]*$(?![^\\r\\n])))'
                // A marker whose whole content is a comment takes the comment
                // with it, so the marker keeps its scope and the comment is
                // coloured by the set below. The top-level comment rule steps
                // aside for exactly this shape (carve-grammars#578); without the
                // tail the comment would be left unscoped instead.
                + '(?:%{2}(?!%)[^\\r\\n]*$(?![^\\r\\n]))?',
                'm',
            ),
            alias: 'punctuation',
            greedy: true,
            inside: {
                'comment': { pattern: /%%(?!%)[^\r\n]*$(?![^\r\n])/, greedy: true },
                // A glued block is taken with its marker, so the rest of the
                // line starts at the content (carve-grammars#947).
                'attributes': { pattern: RegExp(gluedAttrRun), alias: 'attr-value', inside: attributes.inside },
                'constant': /\[[ xX\-_>\/!?]\]/,
            },
        },
        // A lone `+` is grammar.ebnf `continuation_marker`, which attaches a
        // block to a list item, quote, footnote or description; it is not
        // table syntax (#523). AFTER 'list', so the same pattern also takes a
        // `+` left alone on a marker line once 'list' has the marker (`- +`).
        // A quote's or footnote's own first line takes it only when a
        // non-blank flush-left line follows (markup-carve/carve#3105).
        'continuation-marker': [
            {
                pattern: RegExp(relativePlusSource(1), 'm'),
                greedy: true,
                inside: continuationInside,
            },
            // On a list marker line once 'list' has the marker (`- +`).
            {
                pattern: /(?=\+)(?<=(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*(?:[-*] +(?:\[[ xX\-_>\/!?]\] +)?|(?:(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\)|\.(?= {2}|\{[^}\r\n]{0,4096}\} {2})))|\.(?! [ \t]*\. |\{[^}\r\n]{0,4096}\}[ \t]+\. )) +)+)\+[ \t]*$(?![^\r\n])/m,
                greedy: true,
                inside: continuationInside,
            },
            // After a marker glued to an attribute block (`-{.c} +`): 'list'
            // took only the marker, so the fragment opens on the block, which
            // stays in the lookbehind group for 'attributes'. `(?<![\s\S])`
            // is the fragment start, so a line merely beginning with a block
            // does not match - except as the document's first line.
            {
                pattern: RegExp('(^(?<![\\s\\S])' + gluedAttrRun + ' +)\\+[ \\t]*$(?![^\\r\\n])', 'm'),
                lookbehind: true,
                inside: continuationInside,
            },
            {
                pattern: /(^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?\[\^[^\]\r\n]+\]: +)\+[ \t]*(?=(?:\r\n|\r(?!\n)|\n)(?!(?:[-*]|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\)|\.(?= {2}|\{[^}\r\n]{0,4096}\} {2})))|\.(?! [ \t]*\. |\{[^}\r\n]{0,4096}\}[ \t]+\. ))(?:[ \t]|\r?$|\{))[^ \t\r\n])/m,
                lookbehind: true,
                greedy: true,
                inside: continuationInside,
            },
        ],
        // AFTER 'list', deliberately, and that placement is the whole of the
        // marker-line fix (carve-grammars#259).
        //
        // A quote may open on a list item's OWN MARKER LINE - `- > x`, `1. > x`,
        // `- - > x`, `- [ ] > x` - and it takes the rest of that line: carve-js
        // renders `<ul><li><blockquote><p>x</p></blockquote></li></ul>`. This
        // pattern is line-anchored and cannot see past a marker, so while it ran
        // BEFORE 'list' the whole line reached 'list', the marker was scoped and
        // everything after it carried no scope at all.
        //
        // Run after 'list', the marker is a token before this rule is reached and
        // what is left of the line is a string beginning at the `>`, which `^`
        // matches - so both scopes land: the marker stays a list (its checkbox
        // included) and the quote takes the rest. That is tree-sitter-carve's
        // split too, with the `block_quote` inside `list_item_content` beside
        // the `list_marker_*` rather than over it.
        //
        // A LOOKBEHIND WAS THE OTHER OPTION AND IS WORSE. Keeping the marker in
        // a Prism `lookbehind` group leaves `- ` as a fragment with nothing
        // after it, and 'list' requires content past its marker (MARKER REQUIRES
        // CONTENT, below), so the marker ends up scoped as nothing - which is
        // what the marker-line comment fence above does today. Measured both
        // ways against the 2490 goldens: the same 20 move either way, and only
        // this one keeps the marker.
        //
        // No line-start conflict is created by the move: 'list' needs a bullet
        // or ordered marker at the line start and this rule needs a `>` there,
        // so no line can match both at the same position, and only the leftover
        // of a marker line behaves differently.
        'blockquote': [
            {
                // A closed code fence inside a quote, every line carrying the
                // opener's marker run; its body stays verbatim. A line's own
                // indent is its container's, as on a marker line (`- > ```).
                pattern: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*((?:> )*>) ((`|~)\3{2,})(?:(?!\3)[^\r\n]){0,512}(?:(?:\r\n|\r(?!\n)|\n)[ \t]*\1(?: [^\r\n]*|\r(?!\n))?(?![^\r\n]))*?(?:\r\n|\r(?!\n)|\n)[ \t]*\1 \2\3*[ \t]*$(?![^\r\n])/m,
                greedy: true,
                inside: {
                    'code-block': [
                        {
                            pattern: /((?:\r\n|\r(?!\n)|\n)[ \t]*(?:> )*>) [ \t]*(?:`{3,}|~{3,})[ \t]*$/,
                            lookbehind: true,
                            inside: { 'punctuation': /`{3,}|~{3,}/ },
                        },
                        {
                            pattern: /^(\uFEFF?[ \t]*(?:> )*>) [^\r\n]+/,
                            lookbehind: true,
                            inside: {
                                'attributes': quotedCodeOpenerAttributes,
                                'language': {
                                    pattern: /(^ [ \t]*(?:`{3,}|~{3,})[ \t]*)[^\s`~]+/,
                                    lookbehind: true,
                                    alias: 'class-name',
                                },
                                'punctuation': /^ [ \t]*(?:`{3,}|~{3,})/,
                            },
                        },
                        { pattern: /((?:\r\n|\r(?!\n)|\n)[ \t]*(?:> )*>)(?! >)[^\r\n]+(?=[\r\n]|$)/, lookbehind: true },
                    ],
                    'punctuation': /^(?<![^\r\n])\uFEFF?[ \t]*>(?: >(?= |$))*/m,
                },
            },
            {
                // A closed fence behind an item marker inside a quote (`> - ```,
                // carve-grammars#849). Its body lines are indented past the quote
                // marker; a line back at the quote's content column ends the
                // item, and then this does not match.
                pattern: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*((?:> )*>) (?:[-*](?: +\[[ xX\-_>\/!?]\])?|[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\)|\.(?= {2}))) +((`|~)\3{2,})(?:(?!\3)[^\r\n]){0,512}(?:(?:\r\n|\r(?!\n)|\n)[ \t]*\1(?: {2}[^\r\n]*| ?(?:\r(?!\n))?)(?![^\r\n]))*?(?:\r\n|\r(?!\n)|\n)[ \t]*\1 +\2\3*[ \t]*$(?![^\r\n])/m,
                greedy: true,
                inside: {
                    'code-block': [
                        {
                            pattern: /((?:\r\n|\r(?!\n)|\n)[ \t]*(?:> )*>) +(?:`{3,}|~{3,})[ \t]*$/,
                            lookbehind: true,
                            inside: { 'punctuation': /`{3,}|~{3,}/ },
                        },
                        {
                            pattern: /(^\uFEFF?[ \t]*(?:> )*> [^ \t\r\n]+(?: +\[.\])? +)(?:`{3,}|~{3,})[^\r\n]*/,
                            lookbehind: true,
                            inside: {
                                'attributes': itemCodeOpenerAttributes,
                                'language': {
                                    pattern: /(^(?:`{3,}|~{3,})[ \t]*)[^\s`~]+/,
                                    lookbehind: true,
                                    alias: 'class-name',
                                },
                                'punctuation': /^(?:`{3,}|~{3,})/,
                            },
                        },
                        { pattern: /((?:\r\n|\r(?!\n)|\n)[ \t]*(?:> )*>)[^\r\n]+(?=(?:\r\n|\r(?!\n)|\n))/, lookbehind: true },
                    ],
                    'list': {
                        pattern: /(^\uFEFF?[ \t]*(?:> )*>) [^ \t\r\n]+(?: +\[.\])?(?= )/,
                        lookbehind: true,
                        inside: { 'punctuation': /[\s\S]+/ },
                    },
                    'punctuation': /^(?<![^\r\n])\uFEFF?[ \t]*>(?: >(?= |$))*/m,
                },
            },
            {
                // Anchored `^[ \t]*` on purpose - no container model here, see the
                // indented-block-openers note in the module docblock (carve-grammars#138).
                pattern: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*>(?: [^\r\n]*)?$(?![^\r\n])/m,
                inside: Object.assign({
                    'punctuation': /^(?<![^\r\n])\uFEFF?[ \t]*>/,
                }, inline),
            },
        ],

        // Definition-list entry: `:: term` through its `:  def` line(s)
        // (grammar.ebnf `definition_entry`). `:::` opens a div and that rule
        // runs earlier - the space required after exactly two colons keeps
        // the two apart in any case.
        //
        // A `:` description line scopes only INSIDE an entry that a real
        // `:: ` term opened (carve-grammars#91) - it used to be matched by
        // the 'list' token unconditionally, so a bare `:  d` with no term
        // above it (or a term the separator rule disqualified, e.g.
        // `::\tterm` - the marker separator is a literal space per the
        // tab-and-separator ruling on markup-carve/carve#698, a tab never
        // satisfies it) was scoped as a definition even though the engines
        // render it as a paragraph. Which lines are terms and markers is
        // definitionListLines' call, one token per line.
        'definition-list': {
            pattern: definitionListLineMatcher(false),
            greedy: true,
            inside: {
                // The description marker itself; the body text is left for
                // the inline rules to tokenize as ordinary content.
                'punctuation': {
                    pattern: entryMarkerMatcher('[ \\t]*'),
                    greedy: true,
                },
                'definition-term': definitionTerm,
                'description-attributes': bodyAttributes(':'),
                'continuation-marker': {
                    pattern: RegExp(relativePlusSource(1) + '|(?=\\+)(?<=(?<![^\\r\\n])[ \\t]*: +)\\+[ \\t]*$(?![^\\r\\n])', 'm'),
                    greedy: true,
                    inside: continuationInside,
                },
            },
        },

        // A snippet definition `{$name}: value` (C2-B-236), as TextMate's
        // `snippet_definition`: column 0 and no lazy line of an open
        // paragraph. A marker part or glued block holds no id. The value is
        // inline content of this line only; its set is filled in below.
        'snippet-definition': {
            pattern: RegExp('(?<![^\\r\\n])' + notParagraphContinuation + '(?:(?<![\\s\\S])\\uFEFF)?' + snippetDefinitionHead
                + ' (?=[ \\t]*[^ \\t\\r\\n])[^\\r\\n]*', 'm'),
            greedy: true,
            // The marker alone, for the run check below the grammar.
            head: snippetDefinitionHead + ' (?=[ \\t]*[^ \\t\\r\\n])',
            inside: {
                'snippet-value': {
                    pattern: RegExp('(^\\uFEFF?' + snippetDefinitionHead + ' )[^]+'),
                    lookbehind: true,
                    inside: null,
                },
                // Before 'variable': the marker parts are found behind the name.
                'attributes': [
                    {
                        pattern: RegExp('(^\\uFEFF?\\{\\$' + snippetName + ')(?: +' + snippetDefinitionPart + ')+'),
                        lookbehind: true,
                        alias: 'attr-value',
                        inside: null,
                    },
                    {
                        pattern: RegExp('\\{ *' + snippetDefinitionPart + '(?: +' + snippetDefinitionPart + ')* *\\}'),
                        alias: 'attr-value',
                        inside: null,
                    },
                ],
                'variable': {
                    pattern: RegExp('(^\\uFEFF?\\{\\$)' + snippetName),
                    lookbehind: true,
                },
                'punctuation': /^\uFEFF?\{\$|[}:]/,
            },
        },

        // Reference link / abbreviation definitions
        // Anchored at end of line (grammar.ebnf `reference_definition`):
        // `[a]: /u zzz` is prose, not a definition (#533).
        'reference-definition': {
            // The indented lines below it continue it while they hold the rest of
            // its tail: a title, an attribute block, at most one of each, in that
            // order (C2-B-083).
            pattern: RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*\\[(?!@|\\^[^\\]])(?!\\^\\]:[ \\t]*$)[^\\]]+\\]:(?:'
                + refDestination + '[ \\t]*$(?![^\\r\\n])(?:' + refTail(refTitle) + refTail(refAttrs) + '?|' + refTail(refTitle + ' ' + refAttrs + '|' + refAttrs) + ')?'
                + '|' + refDestination + ' ' + refTitle + '[ \\t]*$(?![^\\r\\n])' + refTail(refAttrs) + '?'
                + '|' + refDestination + '(?: ' + refTitle + ')?(?: ' + refAttrs + ')?[ \\t]*$(?![^\\r\\n]))', 'm'),
            alias: 'url',
            inside: {
                'constant': /^(?<![^\r\n])\uFEFF?[ \t]*\[[^\]]+\]:/,
                // `link_title`, one space after the destination, scoped as an
                // inline link's title is rather than as part of the URL (#523).
                'string': {
                    pattern: /(^(?<![^\r\n]) [^\S\r\n]*(?:\S|\uFEFF)+ |[\r\n][ \t]+)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')(?=(?: \{[^\r\n]*\})?[ \t]*$(?![^\r\n]))/m,
                    lookbehind: true,
                },
            },
        },
        // `abbreviation_term = (letter | digit)+`, and `letter` is enumerated
        // ASCII - so the term is case-blind and may be digits. This required
        // the whole term to be uppercase, which is the reading carve-js also
        // had (carve-js#720) and dropped.
        'abbreviation-definition': {
            // Anchored `^[ \t]*` on purpose - no container model here, see the
            // indented-block-openers note in the module docblock (carve-grammars#138).
            // Every line below it indented past its `*` continues the expansion; a
            // block line or a comment-only line ends it (C2-B-084).
            pattern: RegExp(/^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?(?<abbrIndent>[ \t]*)\*\[[A-Za-z0-9]+\]: +(?![ \t]*$(?![^\r\n]))[^\r\n]*$(?![^\r\n])/.source
                + '(?:' + captionNl + '\\k<abbrIndent>[ \\t]+(?![ \\t]|' + labelEnd + '|$(?![^\\r\\n]))[^\\r\\n]*)*', 'm'),
            inside: {
                // BEFORE punctuation, and anchored to the brackets. Prism
                // applies these in order, so a punctuation rule that eats `*[`
                // first leaves nothing for a lookbehind to anchor on. Unanchored
                // it scoped runs of the EXPANSION instead - with the old
                // uppercase-only class that showed up as the `H` of `HyperText`
                // carrying `symbol`, which the goldens pinned.
                'symbol': {
                    pattern: /(^(?<![^\r\n])\uFEFF?[ \t]*\*\[)[A-Za-z0-9]+(?=\]:)/,
                    lookbehind: true,
                },
                // The expansion is the abbreviation's TITLE, not more markup.
                // TextMate has always scoped it (`string.unquoted.abbreviation`)
                // and this grammar left it to whatever the term rule spilled
                // onto it.
                'string': {
                    pattern: /(\]:[ \t]+|[\r\n][ \t]+)[^\r\n]+/,
                    lookbehind: true,
                },
                'punctuation': /^(?<![^\r\n])\uFEFF?[ \t]*\*|\[|\]|:/,
            },
        },

        // The same after an item marker's glued attribute block (`-{#x} *[HTML]: X`,
        // carve-grammars#850). The block stays for 'attributes'; `inside` is the
        // definition's own, set below.
        'glued-abbreviation-definition': {
            pattern: RegExp('(?<=(?<![^\\r\\n])' + notParagraphContinuation + '(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*'
                + '(?:[-*]|[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})[.)]))(\\{[^{}\\r\\n]*\\} +)'
                + '\\*\\[[A-Za-z0-9]+\\]: +(?![ \\t]*$(?![^\\r\\n]))[^\\r\\n]*$(?![^\\r\\n])', 'm'),
            lookbehind: true,
            greedy: true,
            alias: 'abbreviation-definition',
        },

        // Display + inline math: $$`...` and $`...`. Per grammar.ebnf PART 9
        // §18, math is a `$` / `$$` prefix on a verbatim span and has NO
        // closing sentinel - the backtick run alone delimits it. The prefix is
        // what disambiguates currency: `$5` has no following backtick run and
        // stays literal text.
        'math': [
            /*
             * The closing run is the WHOLE run, as in the `code` rule below
             * and for the same reason: a run longer than the opener's is
             * content, so pairing the opener with part of a wider run ended
             * the span early and coloured what followed (carve-grammars#312).
             * Guarded on BOTH sides here where the `code` rule needs only the
             * trailing guard: this body is a lazy any-character run, so it can
             * end ON a backtick and leave the closer as the second half of a
             * pair, where the `code` rule's body ends on a non-backtick by
             * construction.
             */
            {
                pattern: RegExp(notEscaped + '\\$\\$' + sigilSpan),
                greedy: true,
                alias: 'string',
            },
            {
                pattern: RegExp(notEscaped + '\\$' + sigilSpan),
                greedy: true,
                alias: 'string',
            },
        ],

        // Inline literal: !`...` - a `!` prefix on a verbatim backtick run,
        // rendered as prose (no <code>). Parallel to the `$`-prefixed math
        // token above; must precede `code` so the leading `!` claims the span.
        'literal': [
            {
                // The closing run is the WHOLE run - see the note on `math` above.
                pattern: RegExp(notEscaped + '!' + sigilSpan),
                greedy: true,
                alias: 'string',
            },
        ],

        // Raw inline passthrough: `code`{=format}
        'raw-inline': {
            pattern: rawInlineMatcher(),
            greedy: true,
            alias: 'string',
        },

        // Inline code spans
        // CriticMarkup: {+ins+} {-del-} {#comment#}
        //
        // WORSE THAN THE LINE-SCANNING FAMILY ABOVE, WHICH IS WHY THESE TWO WERE
        // THE SLOWEST ROWS IN THE SWEEP. `[^}]*` excludes neither the closer's
        // own character NOR the newline, so an unclosed `{+` scanned to the end
        // of the DOCUMENT rather than the end of the line (#300: 215 ms for `{+`
        // and 211 ms for `{-` on 24 KB against 42-145 ms for the seven
        // line-scanning rules). Unrolled the same way, tempered on `+`/`-`
        // instead of on `\n`, so the run still crosses lines the way `[^}]*`
        // did and a body may still hold a non-closing `+`.
        'inserted': {
            pattern: RegExp(notEscaped + '\\{\\+(?!\\+\\})' + forcedBody('\\+', []) + '\\+\\}'),
            alias: 'inserted',
        },
        // THE BODY IS NOT EMPTY. `{--}` is a braced EN DASH, not an empty
        // deletion - the engine renders `a {--} b` as `a \u2013 b` - and this rule
        // read it as `{-` plus nothing plus `-}` (carve-grammars#378). One
        // character is enough: `{- -}`, `{---}` and `{----}` are all deletions.
        'deleted': {
            pattern: RegExp(notEscaped + '\\{-(?!-\\})' + forcedBody('-', []) + '-\\}'),
            alias: 'deleted',
        },

        // A complete leaf extension line takes the inline extension scopes.
        'leaf-extension': {
            pattern: new RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*::' + extensionName
                + '\\[' + leafBody + '\\](?:' + leafAttrBlock + ')*[ \\t]*$(?![^\\r\\n])', 'm'),
            alias: 'function',
            inside: {
                'function': new RegExp('(?<=^[ \\t]*)::' + extensionName + '(?=\\[)'),
                'attributes': attributes,
                'punctuation': /\[|\]/,
            },
        },

        'code': [
            {
                /*
                 * THE CLOSING RUN IS THE WHOLE RUN, which the trailing
                 * not-a-backtick is what says. A code span closes on a run of
                 * the SAME length, so a longer run is content: the engine
                 * reads `` a `*``*b* `` as one span running to the end of the
                 * paragraph, and this rule paired the opener with the FIRST of
                 * the two backticks, ended the span early and coloured the
                 * `*b*` after it (carve-grammars#312). The leading guard is
                 * the same statement about the opener - a run is entered at
                 * its own start, never one character in.
                 */
                pattern: RegExp(attrValueFree + notEscaped + '(?<!`)(`{1,2})(?:[^`]|[^`](?:[^\\r\\n]|(?:\\r\\n|\\r(?!\\n)|\\n)(?![ \\t\\r]*(?:\\r\\n|\\r(?!\\n)|\\n))(?!' + quoteOpener + ')){0,4096}?[^`])\\1(?!`)'),
                greedy: true,
            },
            {
                // A run of three or more is a fence spelling, and a fence's
                // payload may hold a blank line. A narrow run may not: a code
                // span ends with its paragraph (carve#2074).
                // A quote line ends the paragraph for both widths
                // (carve-grammars#856).
                pattern: RegExp(attrValueFree + notEscaped + '(?<!`)(`{3,16})(?:[^`]|[^`](?:[^\\r\\n]|(?:\\r\\n|\\r(?!\\n)|\\n)(?!' + quoteOpener + ')){0,4096}?[^`])\\1(?!`)'),
                greedy: true,
            },
        ],

        /*
         * Reserved processor syntax: `{{ path #section @key:value }}` (PART 9
         * section 19, grammar.ebnf `include_directive`). The core leaves it
         * literal; a processor expands it only when a host supplies a
         * resolver.
         *
         * One owning token with semantic child tokens, because its selector is spelled with other
         * constructs: `#section` is 'tag' syntax and an option slot is
         * 'mention' syntax, so without this rule `{{ ch.crv #intro }}`
         * coloured `#intro` as a hashtag. Same defect class as the
         * cross-reference one 'cross-ref' exists for (#307).
         *
         * It sits AFTER 'code' so a directive inside a code span stays
         * verbatim, and BEFORE 'attributes', 'mention' and 'tag', which would
         * otherwise claim parts of it.
         */
        // A snippet use `{{ $name }}` (C2-I-128), as TextMate's `snippet_use`:
        // ahead of 'include-directive', which would read `$name` as a path. A
        // name of another shape, no space, a tab or an option makes no use and
        // stays with the include rule. Every inline set gets both rules below.
        'snippet-use': {
            pattern: RegExp(notEscaped + '\\{\\{ +\\$' + snippetName + ' +\\}\\}'),
            greedy: true,
            inside: {
                'punctuation': /^\{\{|\}\}$/,
                'variable': /\$[A-Za-z0-9_][A-Za-z0-9_-]*/,
            },
        },
        // A use carries no attributes: valid blocks glued after it are text,
        // taken here so 'attributes' does not claim them. A braced or critic
        // comment there is no valid block and keeps its comment token.
        'snippet-use-blocks': {
            pattern: RegExp('(?<=' + notEscaped + '\\{\\{ +\\$' + snippetName + ' +\\}\\})(?:\\{ *' + snippetUsePart + '(?: +' + snippetUsePart + ')* *\\})+'),
            greedy: true,
        },

        'include-directive': {
            pattern: RegExp(
                // A directive has its line to itself, behind container markers only (C2-B-201).
                '(?=\\{\\{)(?<=^(?<![^\\r\\n])\\uFEFF?[ \\t]*(?:(?:[>:] |(?:(?:[-*]|[0-9]{1,9}[.)]|(?:[a-z]|[ivxlcdm]{2,9})[.)]|(?:[A-Z]|[IVXLCDM]{2,9})\\)|\\.)(?:\\{ *(?:[.#][\\w-]+|:(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[A-Za-z][\\w-]*|[A-Za-z_][\\w-]*=(?:"(?:\\\\.|[^"\\\\\\r\\n])*"|\\x27(?:\\\\.|[^\\x27\\\\\\r\\n])*\\x27|[^ \\t\\r\\n"\\x27}|\\\\]+))(?: +(?:[.#][\\w-]+|:(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[A-Za-z][\\w-]*|[A-Za-z_][\\w-]*=(?:"(?:\\\\.|[^"\\\\\\r\\n])*"|\\x27(?:\\\\.|[^\\x27\\\\\\r\\n])*\\x27|[^ \\t\\r\\n"\\x27}|\\\\]+)))* *\\})*|(?:[A-Z]|[IVXLCDM]{2,9})\\.(?:\\{ *(?:[.#][\\w-]+|:(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[A-Za-z][\\w-]*|[A-Za-z_][\\w-]*=(?:"(?:\\\\.|[^"\\\\\\r\\n])*"|\\x27(?:\\\\.|[^\\x27\\\\\\r\\n])*\\x27|[^ \\t\\r\\n"\\x27}|\\\\]+))(?: +(?:[.#][\\w-]+|:(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[A-Za-z][\\w-]*|[A-Za-z_][\\w-]*=(?:"(?:\\\\.|[^"\\\\\\r\\n])*"|\\x27(?:\\\\.|[^\\x27\\\\\\r\\n])*\\x27|[^ \\t\\r\\n"\\x27}|\\\\]+)))* *\\})* ) (?:\\[[ !/>?Xx_-]\\] )?|\\[\\^[^\\]\\r\\n]+\\]: )[ \\t]*)*)'
                + '\\{\\{ +(?:"(?:\\\\.|[^"\\\\\\n])+"|“[^”\\r\\n]+”|[^#@} \\r\\n"“][^#@} \\r\\n"]*)'
                + '(?: *#[A-Za-z0-9_][\\w-]*)?'
                // EACH OPTION OPENS ON ITS `@` (C2-B-156, C2-B-204), glued or
                // after spaces, and an unquoted value holds no `@`, so the
                // runs split one way only. A word that is no option ends the
                // scan: on a line of unclosed `{{`, each opener reads one word
                // rather than the rest of the line (#988).
                + '(?: *@' + includePart + '+)*'
                + ' +\\}\\}(?=[ \\t]*\\r?$(?![^\\r\\n]))',
                'm',
            ),
            greedy: true,
            alias: 'important',
            // BY PART. The outer pattern is what keeps the tag and mention
            // rules out of the directive, so painting the whole run one colour
            // buys nothing a reader wants - and a path should look like a path.
            //
            // A QUOTED RUN STOPS AT THE NEWLINE. `quoted_include_path` is
            // `character - ('"' | newline)` and the same bound is normative for
            // `quoted_value` [CARVE-P4-006]. Prism scans the whole document, so
            // without it the opening quote paired with one lines away and
            // painted everything between as directive (carve-grammars#409).
            inside: {
                'include-section': {
                    pattern: /(^(?<![^\r\n])\{\{[ \t]+(?:"(?:\\.|[^"\\\n])*"|“[^”\n]+”|[^#@}\s"][^#@}\s]*)[ \t]*)#[A-Za-z0-9_][\w-]*/,
                    lookbehind: true,
                    alias: 'symbol',
                },
                // FIRST, and anchored on the opening braces through a
                // lookbehind: `inside` tokenizes what earlier rules left, so a
                // path rule running after `punctuation` no longer sees the
                // `{{` it needs to anchor on, and a rule loose enough to match
                // without it would claim any leftover run.
                'include-path': {
                    pattern: /(\{\{[ \t]+)(?:"(?:\\.|[^"\\\r\n])*"|“[^”\r\n]+”|[^#@}\s"][^#@}\s]*)/,
                    lookbehind: true,
                    alias: 'url',
                },
                'punctuation': /^(?<![^\r\n])\{\{|\}\}$(?![^\r\n])/,
                // The value is an `attribute_value`, so it may be quoted and
                // then carries spaces. An unterminated quote falls back to the
                // unquoted run rather than pairing with a later one.
                'include-option': {
                    // NO WHITESPACE REQUIRED before the `@`: the slot admits a
                    // glued option, and `inside` has already tokenized the
                    // path and the section, so what is left to scan starts at
                    // the `@` itself.
                    // AN UNQUOTED VALUE ENDS AT THE NEXT MARKER:
                    // `include_unquoted_value` is `unquoted_value` less the
                    // `@`, so `@shift:1@lines:1-8` is two options and never
                    // one whose value is `1@lines:1-8`. A value that needs an
                    // `@` takes the quoted form.
                    // THE VALUE IS OPTIONAL: a bare `@code` (I1c) is an
                    // option too. `@k:` with nothing after the colon is not.
                    pattern: /@[A-Za-z_][\w-]*(?::(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\s}@]+)|(?![\w:-]))/,
                    inside: {
                        'include-option-name': {
                            pattern: /^(?<![^\r\n])@[A-Za-z_][\w-]*/,
                            alias: 'keyword',
                        },
                        'punctuation': /^(?<![^\r\n]):/,
                        'include-option-value': {
                            pattern: /(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|[^\s}@]+)$(?![^\r\n])/,
                            alias: 'string',
                        },
                    },
                },
            },
        },

        // Images: ![alt](src "title"); the title may contain
        // backslash-escaped quotes like the link title.
        'image': {
            pattern: new RegExp(unescaped('!') + '\\[' + bracketText + linkTail),
            greedy: true,
            alias: 'url',
            inside: {
                'string': linkTitle,
                'punctuation': /^(?<![^\r\n])!\[|\]\((?=(?:[^\]]|\](?!\())*$(?![^\r\n]))|\)$(?![^\r\n])/,
            },
        },

        // Reference images: ![alt][ref] and the collapsed ![alt][].
        //
        // The spec gives an image the same three forms a link has
        // (grammar.ebnf `reference_image`, `collapsed_reference_image`) and
        // says only the leading `!` and the `<img src>` output differ. This
        // file had a rule for the inline form alone, so both reference forms
        // fell through to 'url' below, which matched from the `[` and scoped
        // them as a reference LINK with the `!` left as prose. That is worse
        // than leaving them unscoped: the output says the document holds a
        // link where it holds an image. It also read IMPLEMENTED on the
        // construct ledger, because the per-surface naming table asserted a
        // fold onto 'image' that this grammar did not make.
        //
        // BEFORE 'url' for that reason, and after 'image', which needs a `](`
        // and so cannot claim either of these.
        //
        // ONE RULE FOR BOTH FORMS: the reference label permits soft breaks and
        // its `{0,512}` bound accepts the EMPTY label - the same fold vim-carve and
        // sublime-carve make for the collapsed reference link
        // (carve-grammars#318), and the one 'url' already makes here. The alt
        // text may be empty too, so it uses `bracketText` rather than the
        // non-empty body: `![][r]` is an image, where `[][r]` is not a link.
        'reference-image': {
            pattern: new RegExp(unescaped('!') + '\\[' + bracketText + '\\]\\[(?![ \\t]+\\]|\\^|@)(?:[^\\] \\t\\r\\n]|[ \\t](?!%%)|(?:\\r\\n|\\r(?!\\n)|\\n)(?![ \\t\\r]*(?:(?:\\r\\n|\\r(?!\\n)|\\n)|$))(?![ \\t]*(?:`{3,}|:{3,}|%{3,}|%%|\\*{3,}[ \\t]*(?:\\r?\\n|$)|\\|[^\\r\\n]*\\|(?:\\{[^{}\\r\\n]*\\})?(?:[ \\t]+%%[^\\r\\n]*)?[ \\t]*(?:\\r?\\n|$)))){0,512}\\]'),
            greedy: true,
            alias: 'url',
            inside: {
                'constant': /(?<=\]\[)[^\]]+(?=\]$(?![^\r\n]))/,
                'punctuation': /!\[|\]\[|\]/,
            },
        },

        // Inline footnote: ^[content] (corpus 23-inline-footnotes). Distinct
        // from the reference `[^label]` below - the caret leads here - and
        // matched first so neither rule claims the other's brackets.
        'inline-footnote': {
            pattern: new RegExp(unescaped('\\^') + '\\[' + noteText + '\\]'),
            greedy: true,
            alias: 'symbol',
            // The body is ordinary inline content - `^[see *later*]` keeps its
            // bold - so the shared inline rules apply inside it.
            inside: Object.assign({
                'punctuation': /^(?<![^\r\n])\^\[|\]$(?![^\r\n])/,
            }, inline),
        },

        'footnote-body-attributes': bodyAttributes('\\[\\^[^\\]\\r\\n]+\\]:'),

        // Footnote references: [^label]
        'footnote': {
            pattern: new RegExp(unescaped('\\[') + /\^(?![ \t\r\n]+\])[^\[\]]{1,512}\]/.source),
            alias: 'symbol',
        },

        // Citations (Tier-2 §22): [@key], [+@key], [@key, p.10], [@a; @b; @c]
        // Distinguished from links/spans/refs by the absence of a trailing
        // `(url)`, `[ref]`, or `{attrs}` suffix. The bracket MUST contain at
        // least one `@key` item.
        'citation': {
            pattern: new RegExp(unescaped('\\[') + /\+?(?:[^\]@]{0,512}@[A-Za-z0-9_][A-Za-z0-9_.:#$%&+?<>~\/-]*(?:[^\]]{0,512})?)\](?!\(|\[|\{)/.source),
            greedy: true,
            alias: 'string',
            inside: {
                // Integral marker `+` and suppress-author `-`
                'operator': /(?<=^(?<![^\r\n])\[)\+|(?<=[@;]\s*)-(?=@)/,
                // The `@key` itself
                'function': /@[A-Za-z0-9_][A-Za-z0-9_.:#$%&+?<>~\/-]*/,
                // Separators and locator punctuation
                'punctuation': /\[|\]|;|,/,
            },
        },

        // Code callouts (Tier-2 §10): <n> markers trailing a code-fence line
        // or leading a callout-list item. Only pure-digit content.
        'code-callout': {
            pattern: /<\d+>/,
            alias: 'symbol',
        },

        // Cross-reference with auto text: </#id> (grammar.ebnf
        // `auto_text_link`).
        //
        // This grammar had no rule for it, and the run was not left alone: the
        // id begins with `#`, so 'tag' below claimed `#sec-intro` and coloured
        // the crossref as a hashtag - the same shape tree-sitter-carve#245
        // found, where a construct parsed as the wrong node made every editor
        // colour a crossref as a web address. So it sits before 'tag'.
        //
        // The id charset is the spec's `crossref_id` - anything that is not
        // `>`, whitespace or a newline - because an automatic heading id
        // PRESERVES Unicode and case, so `</#Cafe-Notes>` must scope.
        'cross-ref': {
            pattern: RegExp(notEscaped + /<\/#[^>\s]{1,512}>/.source),
            greedy: true,
            alias: 'url',
            inside: {
                'punctuation': /^(?<![^\r\n])<\/#|>$(?![^\r\n])/,
            },
        },

        // Inline links: [text](url "title") and reference [text][id]
        'url': [
            {
                // The link text may be empty ([](url), spec corpus 03-links-8)
                // and the title may contain backslash-escaped quotes:
                // [t](/url "ti\"tle") (spec corpus 03-links-4).
                pattern: new RegExp(unescaped('\\[') + bracketText + linkTail),
                greedy: true,
                inside: {
                    'string': linkTitle,
                    'punctuation': /^(?<![^\r\n])\[|\]\((?=(?:[^\]]|\](?!\())*$(?![^\r\n]))|\)$(?![^\r\n])/,
                },
            },
            {
                pattern: new RegExp(unescaped('\\[') + bracketTextNonEmpty + '\\]\\[(?![ \\t\\r\\n]+\\]|\\^|@)(?:[^\\] \\t\\r\\n]|[ \\t](?!%%)|(?:\\r\\n|\\r(?!\\n)|\\n)(?![ \\t\\r]*(?:(?:\\r\\n|\\r(?!\\n)|\\n)|$))(?![ \\t]*(?:`{3,}|:{3,}|%{3,}|%%|\\*{3,}[ \\t]*(?:\\r?\\n|$)|\\|[^\\r\\n]*\\|(?:\\{[^{}\\r\\n]*\\})?(?:[ \\t]+%%[^\\r\\n]*)?[ \\t]*(?:\\r?\\n|$)))){0,512}\\]'),
                greedy: true,
                inside: {
                    'punctuation': /\[|\]\[|\]/,
                },
            },
            {
                // autolink <https://...> and <mailto-ish>
                pattern: RegExp(notEscaped + /(?:<[a-zA-Z][a-zA-Z0-9+.-]*:[^\s\u0000-\u001f\u007f-\u009f"\\`{}|^<>]{1,2048}>|<[\w.+-]{1,2048}@[\w.+-]{1,2048}\.[A-Za-z]{1,64}>)/.source),
                greedy: true,
            },
        ],

        // An EMPTY attribute block, only where it is glued to a preceding `]`
        // (`[x]{}` -> <span>x</span>). A bare `{}` in prose is literal text
        // (corpus 123). Must precede 'span', which would otherwise consume the
        // `]` this rule anchors on.
        'escaped-bracket-literal': {
            pattern: new RegExp('(?=\\\\\\[)(?<!\\[(?:[^\\[\\]\\\\\\r\\n]|\\\\.){0,4096})(?<!(?<!\\\\)(?:\\\\\\\\){0,32}\\\\)\\\\\\[(?:[^\\[\\]\\\\\\r\\n]|\\\\.)*\\]\\{[ \\t]*(?:' + attrItem + '(?:[ \\t]+' + attrItem + ')*[ \\t]*)?\\}'),
            greedy: true,
            inside: { 'escape': /\\\[/, 'bold': inline.bold, 'italic': inline.italic, 'code': /(?<!`)(`{1,2})(?!`)[^`\r\n]+\1(?!`)/ },
        },

        // Extension calls precede the empty span rule, which otherwise takes
        // the bracket and empty braces of `:kbd[Ctrl]{}` as a span.
        'extension': {
            pattern: new RegExp('(?:(?<!:)|' + escapedColon + ')' + notEscaped + ':' + extensionName + '\\[' + bracketText + '\\]'),
            alias: 'function',
            inside: {
                'function': new RegExp(':' + extensionName + '(?=\\[)'),
                'attributes': attributes,
                'punctuation': /\[|\]/,
            },
        },

        'span-empty-attrs': spanEmptyAttrs,

        'span': {
            pattern: new RegExp(unescaped('\\[') + bracketTextSpan + '\\](?=\\{)'),
            alias: 'string',
        },


        'critic-comment': {
            // A `}` inside the payload is text; glued to a construct and closed
            // by `}`, the braces are an attribute block instead.
            pattern: RegExp(notEscaped + /\{#(?!#\})(?=(?:[^#\r\n]|#(?!\})|(?:\r\n|\r(?!\n)|\n)(?![ \t\r]*(?:\r\n|\r(?!\n)|\n))){0,4096}#\})(?:(?<![^\s\w"'][{]#)|(?![^}\r\n]{0,4096}(?<!#)[}]))(?:[^#\r\n]|#(?!\})|(?:\r\n|\r(?!\n)|\n)(?![ \t\r]*(?:\r\n|\r(?!\n)|\n))){0,4096}#\}/.source),
            greedy: true,
            alias: 'comment',
        },

        // Forced brace emphasis must beat the attribute rule (`{_path_}`).
        'forced-bold': inline['forced-bold'],
        'forced-italic': inline['forced-italic'],
        'forced-underline': inline['forced-underline'],
        'forced-strike': inline['forced-strike'],

        // Attribute blocks attached to the preceding element
        'attributes': [{
            pattern: new RegExp('(?=\\{)(?<=(?<!\\\\)(?:\\\\\\\\){0,32}\\[(?:[^\\]\\r\\n\\\\]|\\\\[^\\r\\n])+\\])(?<!\\!\\[[^\\]\\r\\n]+\\])(?<!\\]\\[[^\\]\\r\\n]+\\])\\{(?=(?:[ \t]*' + attrItem + '[ \t]+)*[ \t]*(?:kbd(?=[ \t}])|(?:abbr|time)=))[ \t]*' + attrItem + '(?:[ \t]+' + attrItem + ')*[ \t]*\\}'),
            greedy: true,
            alias: 'attr-value',
            inside: {
                'string': attributes.inside.string,
                'builtin': { pattern: /(^|[\s{])(?:kbd(?=[\s}])|(?:abbr|time)(?==))/, lookbehind: true },
                ...Object.fromEntries(Object.entries(attributes.inside).filter(([name]) => name !== 'string')),
            },
        }, attributes],
        // A valid block glued to no host is one literal atom (C2-I-035, C2-I-036).
        'attributes-unattached': {
            pattern: unattachedBlockMatcher(),
            greedy: true,
        },

        // Inline emphasis family (must come after code/links/attributes)
        'bold-italic': inline['bold-italic'],
        'bold': inline['bold'],
        'italic': inline['italic'],
        'underline': inline['underline'],
        'strike': inline['strike'],
        'highlight': inline['highlight'],
        'superscript': inline['superscript'],
        'subscript': inline['subscript'],

        // Mentions @name, tags #tag, symbols :name:
        'mention': {
            pattern: RegExp(/(^(?<![^\r\n])|[^\p{L}\p{N}])/.source + notEscaped + '@' + tagName, 'u'),
            lookbehind: true,
            alias: 'variable',
        },
        'tag': {
            pattern: RegExp(/(^(?<![^\r\n])|[^\p{L}\p{N}])/.source + notEscaped + '#' + tagName, 'u'),
            lookbehind: true,
            alias: 'variable',
        },
        'symbol': {
            // Symbol shortcode (e.g. emoji). Parser shape: name starts
            // alphanumeric, then word chars, `+` or `-` (`:+1:` stays literal).
            pattern: RegExp(/(^(?<![^\r\n])|[^\w])/.source + notEscaped + /:[A-Za-z0-9+-][\w+-]*:/.source),
            lookbehind: true,
            alias: 'constant',
        },

        // Escapes and smart typography
        'escaped-operator-text': {
            pattern: /\\[=<>](?:!=|<=|>=)(?![<>=!])/,
            inside: { escape: { pattern: /^\\./, alias: 'constant' } },
        },
        'escape': {
            pattern: /\\(?:[!-\/:-@[-`{-~]| (?![ \t]*(?:\r?\n|$)))/,
            alias: 'constant',
        },
        // Hard break: a backslash ending the line (highlight.js scopes this as
        // `meta`; Prism had no rule at all). The escape rule above cannot
        // claim it - there is no character after it to escape.
        //
        // Anchored on an explicit newline rather than `$`+`m`. Prism applies a
        // pattern to the REMAINING text chunk, so `$` matches at the chunk
        // boundary and a mid-line backslash left over by the escape rule was
        // scoped as a hard break (corpus 163-quote-flanking-after-an-escaped-
        // character, 137-inline-literal-3).
        'hard-break': {
            pattern: /\\(?=(?:\r\n|\r(?!\n)|\n))/,
            alias: 'constant',
        },
        // C2-I-115 and C2-I-117: take an entire operator run before a dash or
        // comparison can claim a substring. Only the closed arrow set is scoped.
        // Consume an invalid operator as one plain-text atom before any dash.
        // Stop at an independent sign after a single hyphen. Searching ahead
        // for that sign from every refused shaft would rescan the same suffix.
        'operator-text': { pattern: /(?:(?<![-<>=!{])|(?=<-{4,}))(?:(?:<?-{4,}>)+-(?=(?:!=|<=|>=)(?![<>=!}]))|(?!!(?=[-<>=])(?!-{4,}>))(?![=-]{4,}>[-<>=!]*-{2,})(?!<={4,}-{2,})(?=[-<>=!]*[<>=!])(?![-<>=!]*?(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<---|<--|<===>|<==>|<===|<==)(?!(?<=-)-)(?!(?<==)=)))(?![<>=!]{0,3}(?<!<)-{2,}(?![->])[<>=!]{0,3}(?![-<>=!]))(?!-{2,}=)(?!-{2,}=\})(?![>=!]-{2,}(?![-<>=!]))(?!(?![-<>=!]*?-{4,}>)(?:[-<>=!]*?(?:(?<![<>=!])|(?<=\{=))(?:!=|<=|>=)(?![<>=!])))(?!(?:<--->|<-->|<---|<--|--->|-->|<===>|<==>|<===|<==|===>|==>)(?!(?<=-)-)(?!(?<==)=)(?!=[}]))(?!-{2,}(?!-)(?!>))[-<>=!]{2,})/ },
        'typography': {
            pattern: /(?:(?:(?:(?<!-)|(?<=\{-))(?:--->|-->)(?!(?<=-)-(?!\}))|(?:(?<!=)|(?<=\{=))(?:===>|==>)(?!(?<==)=)|(?:<--->|<-->|<---|<--|<===>|<==>|<===|<==)(?!(?<=-)-(?!\}))(?!(?<==)=))(?!=[}])|(?:(?<![<>=!])|(?<=\{=))(?:!=|<=|>=)(?![<>=!])|(?<!<)(?<!<-)(?<!<--)(?<!<---)(?!-{2,}>)-{2,}(?!-{0,3}>)|\{--\}|\.\.\.|(?:(?<![+-])|(?<=\{\+))\+-(?:(?![+-])|(?=\+\}))|\(tm\))/,
            alias: 'constant',
        },
    };

    // A marker after a marker (`- 1. x`) starts the fragment the first one
    // left, which the greedy guarded rule cannot see as a line start.
    var listRule = Prism.languages.carve.list;
    Prism.languages.carve.list = [listRule, Object.assign({}, listRule, {
        pattern: RegExp(listRule.pattern.source.replace('^(?<![^\\r\\n])' + notParagraphContinuation, '(?<![\\s\\S])'), 'm'),
        greedy: false,
    })];

    // A div's body holds the full language, abbreviation definitions included
    // (markup-carve/carve#4874, carve-grammars#852). Composed here,
    // after the grammar object is fully built, rather than hand-duplicated:
    // `Object.assign` with a shallow copy keeps every entry a REFERENCE to
    // the same token object Prism already uses at the top level (including
    // 'div' itself), so this stays in sync with the rest of the grammar and
    // gives nested divs their own recursive scoping for free - a `:::` inside
    // this div's body is tokenized by the very same 'div' rule. The
    // delimiter-specific 'div-delimiter' entry already on 'div'.inside is
    // spread first, so it still wins over the body patterns for the
    // opener/closer lines themselves.
    var inlineContent = { 'comment': { pattern: bracedCommentPattern, greedy: true } };
    ['math', 'literal', 'raw-inline', 'code', 'image', 'reference-image', 'inline-footnote',
        'footnote', 'cross-ref', 'url', 'span', 'critic-comment', 'forced-bold', 'forced-italic',
        'forced-underline', 'forced-strike', 'bold-italic', 'bold', 'italic', 'underline', 'strike',
        'highlight', 'superscript', 'subscript', 'inserted', 'deleted', 'mention', 'tag', 'escaped-operator-text', 'escape', 'operator-text', 'typography',
    ].forEach(function (name) { inlineContent[name] = Prism.languages.carve[name]; });
    // A bare or braced run's content is inline content too. Its own rules are
    // left out, or the run would match itself again, and inside a braced span
    // its own bare delimiter is text. A braced span of its own kind nests
    // (carve#2904); the nested rule cannot start at offset 0, where the run's
    // own opener is.
    var nestedRules = {};
    function nestedBraced(name, delimiter) {
        nestedRules[name] = nestedRules[name] || {
            pattern: RegExp('(?<=[\\s\\S])' + notEscaped + '\\{' + delimiter + '(?!' + delimiter + '\\})' + forcedBody(delimiter) + delimiter + '\\}'),
            greedy: true,
            alias: inline[name].alias,
        };
        return nestedRules[name];
    }
    // At a braced content edge, a closer-like run belongs to the enclosing
    // span. It cannot extend an exact arrow immediately before it.
    var arrowBeforeBraceLike = '(?<!\\{)(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<---|<--|<===>|<==>))(?==\\})';
    [
        ['bold', ['bold'], 'forced-bold', '\\*'], ['italic', ['italic'], 'forced-italic', '/'],
        ['underline', ['underline'], 'forced-underline', '_'], ['strike', ['strike'], 'forced-strike', '~'],
        ['highlight', ['highlight'], 'highlight', '='], ['forced-bold', ['bold', 'forced-bold'], 'forced-bold', '\\*'],
        ['forced-italic', ['italic', 'forced-italic'], 'forced-italic', '/'],
        ['forced-underline', ['underline', 'forced-underline'], 'forced-underline', '_'],
        ['forced-strike', ['strike', 'forced-strike'], 'forced-strike', '~'], ['superscript', ['superscript'], 'superscript', '\\^'],
        // The deletion's own closing `-` must not become an arrow shaft.
        ['subscript', ['subscript'], 'subscript', ','], ['inserted', ['inserted']], ['deleted', ['deleted', 'operator-text', 'typography']],
    ].forEach(function (pair) {
        var base = inlineContent;
        var content = {};
        Object.keys(base).forEach(function (name) {
            if (name === pair[2]) {
                content[name] = nestedBraced(name, pair[3]);
            } else if (pair[1].indexOf(name) === -1) {
                content[name] = base[name];
            }
        });
        if (pair[0] === 'deleted') {
            // A refused < shaft reaches the deletion closer as one text run.
            // Consume it before the closer's dash rule can scope its tail.
            content['refused-shaft-text'] = { pattern: /<-{4,}(?=[!<>=]*-\})/ };
            content['edge-comparison'] = { pattern: /(?:(?<=\\-)(?:!=|<=|>=)|(?<=<-{4,})(?:!=|<=))(?=-\})/, inside: { typography: { pattern: /(?:!=|<=|>=)/, alias: 'constant' } } };
            // Scope an exact arrow and partition its following dash run before
            // the deletion closer can absorb either token.
            content['escaped-arrow-comparison'] = {
                greedy: true,
                pattern: new RegExp(notEscaped + /(?:(?<![-<{])(?:--->|-->)|(?<=(?<!\\)\\-)(?:--->|-->)|(?<=\{-)-->)(?:!=|<=|>=)(?![<>=!])/.source),
                inside: { typography: [
                    { pattern: /^(?:--->|-->)/, alias: 'constant' },
                    { pattern: /(?:!=|<=|>=)/, alias: 'constant' },
                ] },
            };
            const arrowDash = new RegExp('(?:' + notEscaped + /(?<!\{)(?<!-)(?:--->|-->)/.source
                + '|(?<=' + notEscaped + /\\-/.source + ')(?:--->|-->)'
                + '|' + notEscaped + /(?<!=)(?:===>|==>)/.source
                + '|' + /(?<=\\=)(?:===>|==>)/.source
                + '|' + notEscaped + /(?:<--->|<-->|<===|<==|<===>|<==>)/.source + ')').source;
            const arrowToken = { pattern: /^(?:<--->|<-->|<===>|<==>|<===|<==|--->|-->|===>|==>)/, alias: 'constant' };
            content['arrow-dash-run'] = [
                { greedy: true, pattern: new RegExp(arrowDash + '(?:---)+(?=-\})'),
                    inside: { typography: [arrowToken, { pattern: /---/, alias: 'constant' }] } },
                { greedy: true, pattern: new RegExp(arrowDash + '(?:--)+(?=-\})'),
                    inside: { typography: [arrowToken, { pattern: /--/, alias: 'constant' }] } },
                { greedy: true, pattern: new RegExp(arrowDash + '---(?:--)+(?=-\\})'),
                    inside: {
                        'odd-head': { pattern: /^(?:<--->|<-->|<===>|<==>|<===|<==|--->|-->|===>|==>)---/,
                            inside: { typography: [arrowToken, { pattern: /---/, alias: 'constant' }] } },
                        typography: { pattern: /--/, alias: 'constant' },
                    } },
            ];
            // The final hyphen is the closer; one preceding hyphen can be text.
            content.typography = {
                pattern: /(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<---|<--|<===>|<==>|<===|<==)(?!(?<=-)-(?!\}))(?!(?<==)=))(?=-\})|(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<===>|<==>|<===|<==))(?=--\})/,
                alias: 'constant',
            };
            // Match comparisons after arrows and dashes. Taking
            // the sign first would cut off the lookahead to the deletion closer.
            // A > after two or more hyphens belongs to the shaft, even if refused.
            var afterArrowComparison = '(?<=(?:(?<![-<])|(?<=\\\\<))' + notEscaped + '(?:--->|-->)|(?:(?<![=<])|(?<=\\\\[=<]))' + notEscaped
                + '(?:===>|==>)|' + notEscaped
                + '(?:<--->|<-->|<---(?!>)|<--(?!>)|<===>|<==>|<===(?!>)|<==(?!>)))(?:!=|<=|>=)(?=-\\})';
            content.typography.pattern = new RegExp(content.typography.pattern.source
                + '|(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<---|<--|<===>|<==>|<===|<==))(?!(?<==)=)(?!(?<=-)-)(?=-?[<>!=]{1,2}-\\})'
                + '|(?:(?<![-<])(?:--->|-->)|(?:<--->|<-->))(?=---\\})'
                + '|(?<!\\{)(?<!<)(?<!<-)(?<!<--)(?<!<---)(?!-{2,}>)-{2,}(?!-{0,3}>)(?=[-<>=!]*-\\})');
            // Check neighbors in the original span, even after an escape,
            // dash or refused shaft has split the token stream.
            content.typography = [content.typography, {
                pattern: new RegExp(afterArrowComparison + '|(?<![<>=!])(?:!=|<=|(?<!--)>=)(?=-\\})'), greedy: true, alias: 'constant',
            }];
        } else if (pair[0] !== 'highlight') {
            content.typography = { ...content.typography,
                pattern: new RegExp(arrowBeforeBraceLike + '|' + content.typography.pattern.source) };
        }
        if (pair[0] === 'forced-bold') {
            var invalid = content['operator-text'];
            content['operator-text'] = { ...invalid, pattern: new RegExp('(?!(?:-{4,}|={4,})>-{2,}(?=\\}))' + invalid.pattern.source) };
        }
        if (pair[0] === 'deleted') {
            const arrowDash = content['arrow-dash-run'];
            delete content['arrow-dash-run'];
            const escapedComparison = content['escaped-arrow-comparison'];
            delete content['escaped-arrow-comparison'];
            content = { 'arrow-dash-run': arrowDash, 'escaped-arrow-comparison': escapedComparison, 'edge-comparison': content['edge-comparison'], ...content };
        }
        (inline[pair[0]] || Prism.languages.carve[pair[0]]).inside = content;
    });
    // A nested span's content is the content of a braced span of its kind.
    Object.keys(nestedRules).forEach(function (name) {
        nestedRules[name].inside = inline[name].inside;
    });
    var divDelimiterOnly = Prism.languages.carve.div.inside;
    var figureGroupDelimiterOnly = Prism.languages.carve['figure-group'].inside;
    var divBody = Object.assign({}, Prism.languages.carve);
    Prism.languages.carve.div.inside = Object.assign(
        {},
        divDelimiterOnly,
        divBody
    );

    // A composite figure's body is the div body MINUS 'figure-group' (PART 9
    // §4c: GROUPS DO NOT NEST - a bare `::: figure` inside an open group is a
    // generic container at any depth, corpus 318-composite-figures-9). Removing
    // the entry is what makes the inner opener fall to 'div', which is exactly
    // the generic reading the clause asks for.
    //
    // 'div' inside a group is its OWN token object, so the exclusion survives a
    // level of nesting: the top-level 'div' still offers 'figure-group' (a bare
    // opener inside a `::: note` IS a group - only a group suppresses one), and
    // this copy does not, so `::: figure` > `::: note` > `::: figure` reads
    // generic too.
    //
    // RESIDUAL, written down rather than left to be rediscovered: a bare opener
    // reached through a LIST ITEM or a BLOCKQUOTE inside a group is tokenized by
    // the top-level rules again, so it over-colours as a group there. That is
    // the same block-context limit every rule in this file has (see the
    // indented-block-openers note in the module docblock); tree-sitter-carve is
    // where a real container model lives.
    var figureGroupBody = Object.assign({}, divBody);
    delete figureGroupBody['figure-group'];
    var divInGroup = Object.assign({}, Prism.languages.carve.div);
    figureGroupBody.div = divInGroup;
    divInGroup.inside = Object.assign({}, divDelimiterOnly, figureGroupBody);
    Prism.languages.carve['figure-group'].inside = Object.assign(
        {},
        figureGroupDelimiterOnly,
        figureGroupBody
    );

    /*
     * A HEADING OR CAPTION HOLDS A VERBATIM SPAN (carve-grammars#601,
     * markup-carve/carve#2682). Neither inside set had a `code` rule, so the
     * span painted as title text once the comment guard stopped claiming it.
     * Added here rather than at the object literal, because
     * `Prism.languages.carve.code` does not exist yet while that is built.
     */
    /*
     * A VERBATIM RULE IN A ONE-LINE BLOCK: ESCAPE-GUARDED, AND BOUND TO THE LINE
     * (carve-grammars#602).
     *
     * #600 put `escape` AHEAD of these rules so a backslashed backtick could not
     * open a span. That reading is right and the ordering was not: `escape`
     * tokenizes every \\ on the line, which splits it into hundreds of
     * fragments, and the greedy verbatim rules then retry from each one. A
     * heading carrying 800 units took 733 ms against 11 ms for the same text as a
     * paragraph, and `npm run perf:sweep` stopped finishing.
     *
     * The document level has no such problem because its `code` runs long before
     * its `escape`. So these entries carry the guard themselves - `notEscaped` is
     * the odd-backslash test the sigil entries already use - and the set
     * goes back to the document's order, with `escape` after it.
     */
    function blockVerbatim(token) {
        const bind = (entry) => {
            if (!(entry.pattern instanceof RegExp)) return entry;
            let source = entry.pattern.source;
            if (!source.includes(notEscaped)) source = notEscaped + source;
            if (source === entry.pattern.source) return entry;

            return Object.assign({}, entry, {
                pattern: RegExp(source, entry.pattern.flags),
            });
        };

        return Array.isArray(token) ? token.map(bind) : bind(token);
    }

    // The inline constructs beyond emphasis that a title or caption holds too.
    var linkFamily = ['image', 'reference-image', 'inline-footnote', 'footnote', 'citation', 'cross-ref', 'url',
        'span-empty-attrs', 'extension', 'span', 'critic-comment', 'inserted', 'deleted'];
    for (const block of ['title', 'caption']) {
        const own = Prism.languages.carve[block].inside;
        /*
         * ORDER CARRIES THREE DECISIONS. `comment` leads, so a comment body is
         * never read as emphasis and its `^`-anchored walk starts at the marker -
         * a rule consuming the `#` first costs `# %% h` the scope it earned in
         * carve-grammars#578. The sigil forms precede `code`, which would
         * otherwise take the run and leave the `$` or `!` behind. `escape` comes
         * AFTER them, as at document level, and the reason is on `blockVerbatim`.
         * All of it precedes the shared `inline` set, which would reach the `*`
         * in a verbatim payload.
         */
        Prism.languages.carve[block].inside = Object.assign(
            own['comment'] ? { 'comment': own['comment'] } : {},
            { 'punctuation': own['punctuation'] },
            lineVerbatim(),
            { 'escape': Prism.languages.carve['escape'] },
            pick(linkFamily),
            // A block glued to an inline host is its attributes (`# *a b*{.q}`).
            pick(['attributes']),
            own,
            pick(['mention', 'symbol', 'operator-text', 'typography'])
        );
    }

    /*
     * A link's text, a span's text, an extension's content, a definition term
     * and a container's title or label are inline runs as well: the engine
     * renders `[a *b* `c`](u)` and `::: note "a *b*"` with the markup inside.
     * Each sits on one line, so the verbatim tails are line-bound here too.
     */
    function lineVerbatim() {
        return ['math', 'literal', 'raw-inline', 'code'].reduce(function (set, name) {
            set[name] = blockVerbatim(Prism.languages.carve[name]);

            return set;
        }, {});
    }
    function pick(names) {
        return names.reduce(function (set, name) {
            set[name] = Prism.languages.carve[name];

            return set;
        }, {});
    }
    var inlineRun = Object.assign(lineVerbatim(), { 'escaped-operator-text': Prism.languages.carve['escaped-operator-text'], 'escape': Prism.languages.carve['escape'] },
        pick(linkFamily), inline, pick(['mention', 'tag', 'symbol', 'operator-text', 'typography']));
    var runBetween = function (open, close) {
        return { pattern: RegExp('(' + open + ')[\\s\\S]+?(?=' + close + ')'), lookbehind: true, inside: inlineRun };
    };
    var url = Prism.languages.carve['url'];
    url[0].inside = Object.assign({ 'link-text': runBetween('^\\[', '\\]\\(') }, url[0].inside);
    url[1].inside = Object.assign({ 'link-text': runBetween('^\\[', '\\]\\[') }, url[1].inside);
    Prism.languages.carve['span'].inside = { 'span-text': runBetween('^\\[', '\\]$'), 'punctuation': /\[|\]/ };
    Prism.languages.carve['extension'].inside = Object.assign(
        { 'extension-content': runBetween('\\[', '\\]$') },
        Prism.languages.carve['extension'].inside
    );
    Prism.languages.carve['leaf-extension'].inside = Object.assign(
        { 'extension-content': runBetween('\\[', '\\](?:' + leafAttrBlock + ')*[ \\t]*$') },
        Prism.languages.carve['leaf-extension'].inside
    );
    definitionTerm.inside = Object.assign({
        // A comment-only line among the term's lines.
        'comment': { pattern: /([\r\n][ \t]*)%%(?!%)[^\r\n]*/, lookbehind: true, greedy: true },
        'punctuation': definitionTerm.inside['punctuation'],
    }, inlineRun);
    // A note's content recognizes no note of either kind.
    Prism.languages.carve['inline-footnote'].inside = Object.assign(
        { 'punctuation': Prism.languages.carve['inline-footnote'].inside['punctuation'] },
        inlineRun
    );
    delete Prism.languages.carve['inline-footnote'].inside['inline-footnote'];
    delete Prism.languages.carve['inline-footnote'].inside['footnote'];
    var delimiterInside = Prism.languages.carve['div'].inside['div-delimiter'][0].inside;
    // An opener's class and id may start with a hyphen (C2-I-030), unlike the general attribute item.
    var openerAttributesInside = Object.assign({}, attributes.inside, {
        'id': { pattern: /(^(?<![^\r\n])|[\s{])#[\w-]+/, lookbehind: true },
        'class-name': { pattern: /(^(?<![^\r\n])|[\s{])\.[\w-]+/, lookbehind: true },
    });
    delimiterInside['attributes'].inside = openerAttributesInside;
    Prism.languages.carve['figure-group'].inside['figure-group-delimiter'].inside['attributes'].inside = openerAttributesInside;
    delimiterInside['string'] = { pattern: delimiterInside['string'].pattern, lookbehind: true, inside: { 'title-text': runBetween('^"', '"$'), 'punctuation': /"/ } };
    delimiterInside['symbol'] = { pattern: delimiterInside['symbol'].pattern, lookbehind: true, inside: { 'label-text': runBetween('^\\[', '\\]$'), 'punctuation': /\[|\]/ } };
    Prism.languages.carve['div'].inside['div-delimiter'][2].inside['string'] = delimiterInside['string'];
    // No name, sigil, title or label: an anonymous div, and the rest is further words (C2-B-119, C2-B-122).
    Prism.languages.carve['div'].inside['div-delimiter'].push({
        pattern: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*:{3,} +\S[^\r\n]*$(?![^\r\n])/m,
        inside: {
            'invalid-metadata': { pattern: /(^[^:]*:{3,} +)\S[^\r\n]*/, lookbehind: true, alias: 'error' },
            'punctuation': /:{3,}/,
        },
    });

    // A quoted line's code, math and literal spans stay verbatim
    // (carve-grammars#858), ahead of the inline rules.
    // A glued attribute block attaches on a quoted line too (carve-grammars#865),
    // after the forced spans as at the top level.
    var quotedInline = Object.assign({ 'escape': Prism.languages.carve['escape'] }, inline);
    quotedInline = Object.fromEntries(Object.entries(quotedInline).flatMap(function (entry) {
        return entry[0] === 'bold-italic' ? [['attributes', Prism.languages.carve['attributes']], entry] : [entry];
    }));
    var quotedRun = Object.assign(lineVerbatim(), quotedInline);
    // The same spans in a token that holds only paragraph lines: they cross
    // its lines, and the quote prefixes inside them are punctuation.
    function quotedSpans() {
        const prefix = { 'punctuation': { pattern: /((?:\r\n|\r(?!\n)|\n))[ \t]*>(?: >)*/, lookbehind: true } };
        return ['math', 'literal', 'raw-inline', 'code'].reduce(function (set, name) {
            set[name] = [].concat(Prism.languages.carve[name]).map(function (entry) {
                const source = entry.pattern.source.split('(?!' + quoteOpener + ')').join('');
                return Object.assign({}, entry, { pattern: RegExp(source, entry.pattern.flags), greedy: false, inside: prefix });
            });

            return set;
        }, {});
    }
    // A quoted line's heading and list markers scope as they do outside a quote
    // (carve-grammars#683), matching what follows the `> ` prefix once
    // 'punctuation' has taken it, nested prefixes included. They go ahead of
    // the inline rules, as at the top level.
    {
        const quoteLine = Prism.languages.carve.blockquote[Prism.languages.carve.blockquote.length - 1];
        const rest = Object.assign({}, quotedRun, quoteLine.inside);
        delete rest.punctuation;
        quoteLine.inside = Object.assign({
            // A `>` glued to a `+` is text (`> >+`, markup-carve/carve#3421).
            'punctuation': /^(?<![^\r\n])\uFEFF?[ \t]*>(?= |$)(?: >(?= |$))*(?!\+)/m,
            // A heading opens only right after the prefix (`>  # h` is prose),
            // while a list marker may stand further in, as at the top level.
            'title': {
                pattern: /(^ )(?:#{1,6}|={1,6}) [ \t]*(?![ \t]*$(?![^\r\n]))[^\r\n]+$(?![^\r\n])/m,
                lookbehind: true,
                alias: 'important',
                inside: Prism.languages.carve.title.inside,
            },
            // A quote line is tokenized after its prefix, so the paragraph
            // guard (which needs the lines above) is dropped here.
            'list': Object.assign({}, listRule, {
                pattern: RegExp(listRule.pattern.source.replace(notParagraphContinuation, ''), 'm'),
                greedy: false,
            }),
            // Only right after a marker 'list' took: a bare `> +` is decided
            // at the top level, where the next line is in view.
            'continuation-marker': [
                {
                    pattern: /^(?<![^\r\n])\+[ \t]*$(?![^\r\n])/m,
                    inside: continuationInside,
                },
                {
                    pattern: RegExp('(^(?<![\\s\\S])' + gluedAttrRun + ' +)\\+[ \\t]*$(?![^\\r\\n])', 'm'),
                    lookbehind: true,
                    inside: continuationInside,
                },
            ],
        }, rest);
        // Block markers and verbatim spans take their text before a quoted
        // line comment. The short local rule can then start at `%%` even when
        // an earlier inline token has split the quote's prefix.
        var quotedEntries = Object.entries(quoteLine.inside);
        quotedEntries.splice(quotedEntries.findIndex(function (entry) { return entry[0] === 'bold-italic'; }), 0,
            ['comment', [
                { pattern: bracedCommentPattern, greedy: true },
                { pattern: /(^|[ \t])%%(?!%)[^\r\n]*/, lookbehind: true },
            ]]);
        quoteLine.inside = Object.fromEntries(quotedEntries);
    }

    // Reuse the full code and escape rules before looking for cell pipes.
    for (const table of ['table', 'table-continuation']) {
        Prism.languages.carve[table].inside.code = Prism.languages.carve.code;
        Prism.languages.carve[table].inside.escape = Prism.languages.carve.escape;
    }
    // 'table' is greedy so its closing-pipe test reads the whole line; the
    // comments it then covers are restored first.
    Prism.languages.carve.table.inside = Object.assign({
        'comment': Prism.languages.carve.comment.filter(function (entry) {
            return entry.pattern.source === bracedCommentPattern.source;
        }).concat([{
            // IN A TABLE ROW THE RUN ENDS AT THE CELL. A cell is an inline run
            // of its own (`CARVE-P9-041`), so `| a %% h | b |` keeps two cells
            // (corpus 518-...-6, carve-grammars#576). Any run width: `%%%`
            // cannot open a fence here. Only the row's own text reaches this
            // rule, so it needs no line-prefix test; internal whitespace runs
            // are consumed together so the closing lookahead stays linear.
            pattern: /([ \t])%{2,}(?:\\.|[^\\|\r\n \t]|[ \t]+(?![ \t]|\||$(?![^\r\n])))*(?=[ \t]*(?:\||$(?![^\r\n])))/m,
            lookbehind: true,
            greedy: true,
        }]),
    }, Prism.languages.carve.table.inside);

    // Tables, colon containers and definition lists inside a quote, read after
    // the `> ` prefix at any quote depth. A container needs its closer at the
    // same prefix, and a `: d` line counts only below a quoted `:: term`.
    {
        const quoteLine = Prism.languages.carve.blockquote[Prism.languages.carve.blockquote.length - 1];
        const own = { ...quoteLine.inside };
        // A quoted line collects an abbreviation definition as the document does,
        // behind the prefix and any item markers (carve-grammars#845).
        // A glued attribute block after a quoted marker stays text for the
        // attribute rules (carve-grammars#850).
        const quotedAbbreviation = {
            pattern: /(^(?<![^\r\n])(?:\{[^{}\r\n]*\} +)?[ \t]*)\*\[[A-Za-z0-9]+\]: +(?![ \t]*$(?![^\r\n]))[^\r\n]*$(?![^\r\n])/m,
            lookbehind: true,
            inside: Prism.languages.carve['abbreviation-definition'].inside,
        };
        // What a quoted item's marker leaves: a quote opened on it, a term.
        const head = {
            'punctuation': own.punctuation, 'title': own.title, 'list': own.list, 'continuation-marker': own['continuation-marker'],
            'leaf-extension': Prism.languages.carve['leaf-extension'],
            'definition-term': {
                pattern: /^(?<![^\r\n])::(?= +[^ \t\r\n])[^\r\n]*/m,
                alias: 'title',
                inside: Object.assign({ 'punctuation': /^::/ }, quotedRun),
            },
            'nested-quote': {
                pattern: /^(?<![^\r\n])>(?: >)*(?= +\*\[[A-Za-z0-9]+\]: +[^ \t\r\n])/m,
                alias: 'punctuation',
            },
            'abbreviation-definition': quotedAbbreviation,
        };
        quoteLine.inside = Object.assign(head, {
            'table': {
                pattern: new RegExp('(^ )\\|[^\\\\\\r\\n]*(?:\\\\.[^\\\\\\r\\n]*)*\\|(?:(?:\\{[^{}\\r\\n]*\\}|' + rowAttributes + ')[ \\t]*|' + rowAttributes + rowComment + ')$(?![^\\r\\n])', 'm'),
                lookbehind: true,
                inside: Prism.languages.carve.table.inside,
            },
        }, own);
        const fenceLine = '(?: +(?:\\||\\\\|>)[^\\r\\n]*|(?: *[-0-9A-Za-z_]+(?: +"(?:\\\\.|[^"\\\\\\r\\n])*")?(?: +\\[[^\\]\\r\\n]*\\])?| +"(?:\\\\.|[^"\\\\\\r\\n])*"(?: +\\[[^\\]\\r\\n]*\\])?| +\\[[^\\]\\r\\n]*\\])(?: *' + openerAttrRun + ')?| +' + openerAttrRun + ')?[ \\t]*';
        // Further words after a name or a title (C2-B-122), as the top-level div reads them.
        const fenceWords = [' *[-0-9A-Za-z_]+[^\\r\\n]*', ' +"(?:\\\\.|[^"\\\\\\r\\n])*"[^\\r\\n]*', ' +\\S[^\\r\\n]*'];
        const fenceOpener = '(?:' + fenceLine + '|' + fenceWords.join('|') + ')';
        Prism.languages.carve.blockquote.splice(1, 0, {
            pattern: RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?([ \\t]*(?:> )*>) (:{3,})' + fenceOpener + '$(?![^\\r\\n])'
                // An unclosed run ends with the quote.
                + '(?:(?:\\r\\n|\\r(?!\\n)|\\n)\\1(?: [^\\r\\n]*)?)*?(?:(?:\\r\\n|\\r(?!\\n)|\\n)\\1 \\2[ \\t]*$(?![^\\r\\n])|$(?![^\\r\\n])(?!(?:\\r\\n|\\r(?!\\n)|\\n)\\1(?: |$)))', 'm'),
            greedy: true,
            inside: Object.assign({
                'punctuation': own.punctuation,
                'div-delimiter': [delimiterInside].concat(Prism.languages.carve['div'].inside['div-delimiter'].slice(1).map((rule) => rule.inside))
                    .map((inside, i) => ({
                        pattern: RegExp('(^ ):{3,}' + [fenceLine].concat(fenceWords)[i] + '$(?![^\\r\\n])', 'm'),
                        lookbehind: true,
                        inside,
                    })),
            }, quoteLine.inside),
        });
        // A quoted term or description marker line, as definitionListLines reads it.
        Prism.languages.carve.blockquote.splice(1, 0, {
            pattern: definitionListLineMatcher(true),
            greedy: true,
            inside: Object.assign({
                // An entry opened on a quoted item's marker line (carve-grammars#850).
                'item-marker': {
                    pattern: /(^\uFEFF?[ \t]*(?:>(?: ?>)*)? *)(?:(?:[-*]|[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})[.)]) +)+(?=::)/m,
                    lookbehind: true,
                    alias: 'list',
                    inside: { 'punctuation': /[^ ]+/ },
                },
                'definition-term': {
                    pattern: /(?=::)(?<=(?<![^\r\n])\uFEFF?[ \t]*(?:>(?: ?>)*)?[ \t]*)::[^\r\n]*/,
                    alias: 'title',
                    inside: Object.assign({ 'punctuation': /^::/ }, quotedRun),
                },
                'punctuation': [
                    { pattern: entryMarkerMatcher('(?:\\uFEFF?[ \\t]*>(?: ?>)*)?[ \\t]*', true), greedy: true },
                    { pattern: /^\uFEFF?[ \t]*>(?: ?>)*/m, greedy: true },
                ],
                'list': head.list,
                'abbreviation-definition': quotedAbbreviation,
            }, quotedRun),
        });
    }

    // [content width, lookbehind source for the marker before it], filled below.
    var quoteMarkerWidths = [];

    // A quoted line block's body is inline text behind its prefix
    // (carve-grammars#853), ahead of the quoted colon container. An unclosed
    // one ends with the quote.
    {
        const quote = Prism.languages.carve.blockquote;
        Prism.languages.carve.blockquote.splice(1, 0, {
            pattern: RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*((?:> )*>) (:{3,}) +\\|[^\\r\\n]*$(?![^\\r\\n])'
                + '(?:(?:\\r\\n|\\r(?!\\n)|\\n)[ \\t]*\\1(?! \\2[ \\t]*$(?![^\\r\\n]))(?: [^\\r\\n]*)?(?![^\\r\\n]))*'
                + '(?:(?:\\r\\n|\\r(?!\\n)|\\n)[ \\t]*\\1 \\2[ \\t]*$(?![^\\r\\n]))?', 'm'),
            greedy: true,
            inside: Object.assign({
                // The opener and the token's last line only: a colon line of
                // another width inside is text.
                'div-delimiter': [
                    {
                        pattern: /(^\uFEFF?[ \t]*(?:> )*> ):{3,} +\|[ \t]*(?=[\r\n]|$)/,
                        lookbehind: true,
                        inside: { 'punctuation': /:{3,}/, 'class-name': /\|/ },
                    },
                    {
                        pattern: /((?:\r\n|\r(?!\n)|\n)[ \t]*(?:> )*> ):{3,}[ \t]*$/,
                        lookbehind: true,
                        inside: { 'punctuation': /:{3,}/ },
                    },
                ],
            }, quotedSpans(), {
                'punctuation': /^(?<![^\r\n])\uFEFF?[ \t]*>(?: >(?= |$))*/m,
                'comment': Prism.languages.carve.comment,
            }, quotedInline),
        });
        // A quote opened on a list item's marker line (carve-grammars#849):
        // 'list' has taken the marker, which the lookbehind reads (group 1 is
        // the item's indent). Its lines stand at the item's content column; a
        // line left of it ends the item (carve-grammars#859).
        // A description's `: ` marker holds them too; a term above it is no
        // paragraph (carve-grammars#859).
        const widths = quoteMarkerWidths;
        widths.push([2, '(?<=(?<![^\\r\\n])::? [^\\r\\n]*(?:\\r\\n|\\r(?!\\n)|\\n))(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?([ \\t]*): ']);
        const byWidth = {};
        for (const form of markerCodeForms) (byWidth[form[1]] = byWidth[form[1]] || []).push(form[0]);
        for (const width of Object.keys(byWidth)) {
            widths.push([width, notParagraphContinuation + '(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?([ \\t]*)(?:' + byWidth[width].join('|') + ')']);
        }
        const head = '^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*';
        const behindMarker = (rule) => widths.map(([width, marker]) => {
            const source = rule.pattern.source.replace(/(?<!\\)\\([1-9])/g, (m, n) => '\\' + (Number(n) + 1));
            if (!source.startsWith(head)) throw new Error('quote fence rule changed shape');
            return {
                pattern: RegExp('(?<=' + marker + ')'
                    + source.slice(head.length).split('(?:\\r\\n|\\r(?!\\n)|\\n)[ \\t]*\\2').join('(?:\\r\\n|\\r(?!\\n)|\\n)\\1 {' + width + '}[ \\t]*\\2'), 'm'),
                greedy: true,
                inside: rule.inside,
            };
        });
        quote.splice(1, 0, ...behindMarker(quote[0]), ...behindMarker(quote[1]));
        // An unclosed code fence ends with the quote (carve-grammars#859). It
        // comes after the blocks whose payload may hold a fence line.
        const closer = '(?:\\r\\n|\\r(?!\\n)|\\n)[ \\t]*\\1 \\2\\3*[ \\t]*$(?![^\\r\\n])';
        if (!quote[0].pattern.source.endsWith(closer)) throw new Error('quote fence rule changed shape');
        // At column 0 only: an indented quote line's host is not in view.
        const unclosed = {
            pattern: RegExp(quote[0].pattern.source.slice(0, -closer.length).replace(/\*\?$/, '*') + '(?![^\\r\\n])(?!(?:\\r\\n|\\r(?!\\n)|\\n)[ \\t]*\\1(?: [^\\r\\n]*|\\r(?!\\n))?(?![^\\r\\n]))', 'm'),
            greedy: true,
            inside: quote[0].inside,
        };
        quote.splice(quote.length - 1, 0, Object.assign({}, unclosed, {
            pattern: RegExp(unclosed.pattern.source.replace(head, head.slice(0, -'[ \\t]*'.length)), 'm'),
        }), ...behindMarker(unclosed));
    }

    // A quoted paragraph holds the quoted list-marker lines below it as text:
    // a list item does not interrupt a paragraph inside a quote either
    // (carve-grammars#851). It runs over the quoted lines that continue it, at
    // its depth or shallower, and matches only where one of them is a marker
    // line; the quote-line rule reads every other paragraph.
    {
        const marker = '(?:[-*](?:[ \\t]|\\{|$)|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})))(?:[ \\t]|\\{|$)|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. )(?:[ \\t]|\\{|$))';
        const breaks = '(?:#{1,6}(?: |$)|`{3,}|~{3,}|:{3,}|%{3,}|(?:-{3,}|\\*{3,}|_{3,})[ \\t]*$|\\||\\{[^{}\\r\\n]*\\}[ \\t]*$|%%|\\[\\^?[^\\]\\r\\n]+\\]:(?: |$)|\\*\\[[A-Za-z0-9]+\\]:|:: |\\+[ \\t]*$)';
        const opener = '(?:' + marker + '|\\^(?:[ \\t]|$)|' + breaks.slice(3, -1) + '|: |!\\[|\\$\\$`)';
        // Quoted lines only: an unquoted line after a quote may be a lazy line
        // or a sibling item of a `+`-attached quote, which no pattern can tell.
        const lead = '[ \\t]*>(?!\\2 >)(?: >)* [ \\t]*';
        const line = '(?:\\r\\n|\\r(?!\\n)|\\n)' + lead + '(?!' + breaks + ')[^ \\t\\r\\n>][^\\r\\n]*';
        carveBlocks.quotedLines = '(?:' + line + ')*';
        const markerLine = '(?:\\r\\n|\\r(?!\\n)|\\n)' + lead + '(?=' + marker + '|\\^(?:[ \\t]|$))[^\\r\\n]*';
        const quote = Prism.languages.carve.blockquote;
        quote.splice(quote.length - 1, 0, {
            pattern: RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?([ \\t]*)>((?: >)*) [ \\t]*(?!' + opener + ')[^ \\t\\r\\n>][^\\r\\n]*'
                + '(?:' + line + '){0,64}?' + markerLine + '(?:' + line + ')*', 'm'),
            greedy: true,
            inside: Object.assign(quotedSpans(), {
                'punctuation': /^(?<![^\r\n])\uFEFF?[ \t]*>(?: >)*/m,
                'comment': Prism.languages.carve.comment,
            }, quotedInline),
        });
        // A code, math or literal span left open on a quoted paragraph line
        // runs over the lines that continue the paragraph, to its closer or
        // to the paragraph's end (carve-grammars#858). Group 3 steps over the
        // spans the line closes itself, group 4 is the open run.
        const notCloser = '(?:[^`\\r\\n]|(?!(?<!`)\\4(?!`))`)';
        const quoteLine = quote[quote.length - 1];
        const spanInside = Object.assign(quotedSpans(), { 'punctuation': quoteLine.inside.punctuation, 'comment': Prism.languages.carve.comment });
        for (const name of Object.keys(quoteLine.inside)) if (!(name in spanInside)) spanInside[name] = quoteLine.inside[name];
        // A `$$` line opens a math block, which this token reads as math too.
        const spanOpener = opener.replace('|\\$\\$`', '');
        // At the line start (group 1 the indent), or behind an item marker,
        // whose lines stand at its content column.
        // An item's own paragraph ends at a sibling marker line.
        const openSpan = (start, indent, item) => ({
            pattern: RegExp((start + '>((?: >)*) [ \\t]*' + (item ? '(?=' + marker + ')(?![^ \\t\\r\\n]+(?: +\\[.\\])? +(?:`{3,}|~{3,}))' : '(?!' + spanOpener + ')') + '(?=[^ \\t\\r\\n>])(?=[^\\r\\n`]*`)'
                + '(?:(?!(?<=[ \\t])%%)[^\\r\\n`\\\\]|\\\\[^\\r\\n]|(?<!`)(`{1,16})(?!`)(?:[^\\r\\n`]|(?!(?<!`)\\3(?!`))`)*(?<!`)\\3(?!`))*?'
                + '(?<!`)(`{1,16})(?!`)' + notCloser + '*CONT(?:' + notCloser + '|CONT)*?'
                + '(?:(?<!`)\\4(?!`)[^\\r\\n]*|$(?![^\\r\\n])(?!CONT))').split('CONT').join(
                '(?:\\r\\n|\\r(?!\\n)|\\n)' + indent + '[ \\t]*>(?!\\2 >)(?: >)* [ \\t]*(?!' + breaks + (item ? '|' + marker : '') + ')(?=[^ \\t\\r\\n>])'), 'm'),
            // An item line's span stays in its own string: greedy, every match
            // here re-runs the earlier rules over the rest of the document.
            greedy: !item || start[0] !== '^',
            inside: spanInside,
        });
        for (const item of [true, false]) {
            quote.splice(quote.length - 1, 0, openSpan('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?([ \\t]*)', '\\1', item),
                ...quoteMarkerWidths.map(([width, host]) => openSpan('(?<=' + host + ')', '\\1 {' + width + '}', item)));
        }
    }

    // A term's lazy lines and a description's body are inline runs, read with
    // the document-level inline rules, as a paragraph is.
    {
        const keys = Object.keys(Prism.languages.carve);
        Prism.languages.carve['definition-list'].inside = Object.assign(
            {},
            Prism.languages.carve['definition-list'].inside,
            pick(['abbreviation-definition', 'comment'].concat(keys.slice(keys.indexOf('math'))))
        );
    }

    // A `+` behind a quote prefix reads the quoted lines above it at the same
    // prefix (group 1): a lone `+` as at the top level, a `+ ... |` line only
    // directly under a quoted row. Ahead of the quote-line rule, which tokenizes
    // each line alone.
    {
        const quotePrefix = /^(?<![^\r\n])\uFEFF?[ \t]*>(?: ?>)*/m;
        Prism.languages.carve.blockquote.unshift({
            pattern: RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?(?:> )+ *(?=' + relativePlusSource(1) + ')\\+[ \\t]*', 'm'),
            greedy: true,
            inside: {
                'punctuation': quotePrefix,
                'continuation-marker': { pattern: /\+/, inside: continuationInside },
            },
        }, {
            pattern: RegExp('^(?<![^\\r\\n])(?=[ \\t]*(?:>[ \\t]?)+[ \\t]*\\+[^\\r\\n]*\\|[ \\t]*$(?![^\\r\\n]))'
                + '(?<=(?<![^\\r\\n])[^\\r\\n>]*((?:>[ \\t]?)+)(?:' + plusListMarker + ' +)*(?!' + plusRowSeparator + ')' + plusRowLine + ')'
                + '[ \\t]*\\1[ \\t]*' + plusRowTail + '(?:(?:\\r\\n|\\r(?!\\n)|\\n)[ \\t]*\\1[ \\t]*' + plusRowTail + ')*', 'm'),
            greedy: true,
            inside: {
                'punctuation': quotePrefix,
                'table-continuation': {
                    pattern: /\+[^\r\n]*\|[ \t]*$(?![^\r\n])/m,
                    inside: Prism.languages.carve['table-continuation'].inside,
                },
            },
        });
    }

    Prism.languages.carve['glued-abbreviation-definition'].inside = Prism.languages.carve['abbreviation-definition'].inside;
    // A line block's lines are an inline run, multi-line spans included.
    {
        const keys = Object.keys(Prism.languages.carve);
        const lineBlock = Prism.languages.carve['line-block'];
        lineBlock.inside = Object.assign({ 'div-delimiter': lineBlock.inside['div-delimiter'] }, pick(['comment'].concat(keys.slice(keys.indexOf('math')))));
    }

    for (var markerFence of Prism.languages.carve['code-block-on-marker-line']) {
        markerFence.inside = Prism.languages.carve['code-block'].inside;
    }
    codeOpenerAttributes.inside = openerAttributesInside;
    quotedCodeOpenerAttributes.inside = openerAttributesInside;
    itemCodeOpenerAttributes.inside = openerAttributesInside;
    Prism.languages.carve['code-block-unclosed-indented'].inside = Prism.languages.carve['code-block-unclosed'].inside;
    Prism.languages.carve['code-block-in-container'].inside = {
        'attributes': codeOpenerAttributes,
        'language': { pattern: /(^[ \t]*(?:`{3,}|~{3,}) ?)[A-Za-z0-9_+#.\/=-]+/, lookbehind: true, alias: 'class-name' },
        'punctuation': { pattern: /(^[ \t]*)(?:`{3,}|~{3,})/, lookbehind: true },
    };
    // A quoted code fence the rules above missed, read from the container
    // model (carve-grammars#871, #872).
    {
        const quote = Prism.languages.carve.blockquote;
        // The quote and list markers in front of the opener.
        const openerPrefix = {
            pattern: /^(?<![\s\S])[^`\r\n]*[^`\r\n \t>][^`\r\n]*(?=`{3})/,
            inside: {
                'punctuation': /(?:>|:)(?= |$)/,
                'attributes': attributes,
                'list': { pattern: /(?:[-*]|[0-9A-Za-z]*[.)])(?=[ {]|$)|\[[ xX\-_>\/!?]\]/, alias: 'punctuation', inside: { 'constant': /^\[[^\]]\]/ } },
            },
        };
        quote.splice(quote.length - 1, 0, {
            pattern: containerFenceMatcher(function (run) { return run.ch !== '%' && run.quoted; }),
            greedy: true,
            inside: {
                'opener-prefix': openerPrefix,
                'opener': {
                    pattern: /^(?<![\s\S])`{3,}[^`\r\n]*/,
                    alias: 'code-block',
                    inside: { 'punctuation': /^`+/ },
                },
                ...quote.find(function (rule) { return rule.inside && rule.inside['code-block'] && !rule.inside.list; }).inside,
            },
        });
    }

    // Code over several lines of a text, whose lines the block scan knows: a `>` line may be one.
    carveBlocks.codeLines = Prism.languages.carve.code.map(function (rule) {
        return { pattern: RegExp(rule.pattern.source.split('(?!' + quoteOpener + ')').join('')), greedy: true, alias: 'code' };
    });

    // Allow Carve to be embedded and to embed itself (e.g. inside ```carve).
    Prism.languages.carvemd = Prism.languages.carve;

    // The canonical file extension is a fence word too, and every surface this
    // package ships answers it (tests/lib/aliases.js). Lowercase because
    // `Prism.util.getLanguage` lowercases the `language-xxx` class, so an
    // uppercase key would be assignable and unreachable.
    Prism.languages.crv = Prism.languages.carve;
})(
    (typeof globalThis !== 'undefined' && globalThis.Prism)
        ? globalThis.Prism
        : (typeof window !== 'undefined' && window.Prism)
            ? window.Prism
            : (typeof global !== 'undefined' && global.Prism)
                ? global.Prism
                : undefined
);


/** Carve 0.2 Prism grammar. Load Prism before this module. */

const Prism = globalThis.Prism;
if (Prism?.languages.carve) {
    const { ATTRIBUTE_BLOCKS, INCLUDE_LINE, strip, firstAtOrAfter, blockScan } = carveBlocks;
    let paragraphCacheSource;
    const paragraphCache = new Map();
    // The CR is looked up in the line only: a search through an LF document runs to its start.
    function lineStartAt(source, end) {
        const start = source.lastIndexOf('\n', end - 1) + 1;
        return start + source.slice(start, end).lastIndexOf('\r') + 1;
    }
    function inParagraph(source, offset) {
        if (source !== paragraphCacheSource) {
            paragraphCacheSource = source;
            paragraphCache.clear();
        }
        let end = offset;
        const visited = [];
        let result = false;
        while (end > 0) {
            if (paragraphCache.has(end)) {
                result = paragraphCache.get(end);
                break;
            }
            visited.push(end);
            if (source[end - 1] === '\n') {
                end--;
                if (source[end - 1] === '\r') end--;
            } else if (source[end - 1] === '\r') end--;
            const start = lineStartAt(source, end);
            const line = source.slice(start, end).trim();
            if (!line) break;
            if (/^%%(?!%)(?![ \t]*#(?:region|endregion)\b)/.test(line)
                || /^(?:#{1,6}|={1,6}) +\S/.test(line)) {
                end = start;
                continue;
            }
            result = !/^\*{3,}$|^`{3,}|^\|.*\||^%%[ \t]*#(?:region|endregion)\b|^%{3,}/.test(line);
            break;
        }
        for (const position of visited) paragraphCache.set(position, result);
        return result;
    }
    const grammar = Prism.util.clone(Prism.languages.carve);
    const visited = new WeakSet();
    const removed = new Set(['underline', 'strike', 'table-separator', 'table-alignment', 'continuation-marker']);
    function visit(node) {
        if (!node || typeof node !== 'object' || visited.has(node)) return;
        visited.add(node);
        if (Array.isArray(node)) {
            node.forEach(visit);
            return;
        }
        for (const key of Object.keys(node)) {
            // 0.2 drops the glued `|=<` alignment; braced `{<}` keeps its own scope.
            if (removed.has(key) && !(key === 'table-alignment' && !Array.isArray(node[key]))) delete node[key];
            else if (node[key] instanceof RegExp) {
                const old = node[key];
                const source = old.source.replaceAll('~{3,}', '(?!)')
                    .replaceAll('(`|~)', '(`)')
                    .replaceAll('(?<=~)~', '(?!)');
                if (source !== old.source) node[key] = new RegExp(source, old.flags);
            }
            else if (key === 'highlight' && node[key]?.pattern) {
                node[key].pattern = /(?<!\\)\{=(?!=\})(?:[^\r\n]|\r?\n(?![ \t\r]*\r?\n)){1,4096}?=\}/;
                if (node[key].inside) delete node[key].inside.highlight;
                visit(node[key]);
            }
            else visit(node[key]);
        }
    }
    visit(grammar);
    // A closed code fence: the native search scans to the end of the text for
    // a closer at every opener it tries, so an opener with no closer line of
    // its character after it is skipped (carve-grammars#1179).
    function closedFenceMatcher(rule) {
        var opener = /^(?<![^\r\n])(?:(?<![\s\S])﻿)?[ \t]*(`|~)\1{2,}[^\r\n]*/gm;
        var closer = /^(?<![^\r\n])[ \t]*(`|~)\1{2,}[ \t]*$(?![^\r\n])/gm;
        var lastText = null;
        var lastCloser = null;
        var sticky = RegExp(rule.source, rule.flags.replace('g', '') + 'y');
        var matcher = RegExp(rule.source, rule.flags.replace('g', '') + 'g');
        matcher.exec = function (text) {
            if (text !== lastText) {
                lastText = text;
                lastCloser = {};
                closer.lastIndex = 0;
                for (var c; (c = closer.exec(text));) lastCloser[c[1]] = c.index;
            }
            opener.lastIndex = this.lastIndex;
            for (var m; (m = opener.exec(text));) {
                if (lastCloser[m[1]] > m.index + m[0].length) {
                    sticky.lastIndex = m.index;
                    var found = sticky.exec(text);
                    if (found) {
                        this.lastIndex = sticky.lastIndex;
                        return found;
                    }
                }
                opener.lastIndex = m.index + 1;
            }
            this.lastIndex = 0;
            return null;
        };
        return matcher;
    }
    // After the rewrite above, which builds new RegExps without the matcher's `exec`.
    grammar['code-block'].pattern = closedFenceMatcher(grammar['code-block'].pattern);
    function withoutTildeFence(pattern) {
        // Prism's clone keeps RegExp instances shared with the 0.1 grammar.
        const independent = new RegExp(pattern.source, pattern.flags);
        const originalExec = pattern.exec;
        independent.exec = function (source) {
            let match;
            while ((match = originalExec.call(this, source))) {
                const opener = match[0].split(/\r\n|\r|\n/, 1)[0];
                if (!/^[ \t]*(?:> ?)*~{3,}/.test(opener)) return match;
            }
            return null;
        };
        return independent;
    }
    for (const name of ['code-block-in-container', 'code-block-unclosed-indented']) {
        grammar[name].pattern = withoutTildeFence(grammar[name].pattern);
    }
    for (const rule of grammar.blockquote) {
        if (rule?.pattern?.source === '(?:)' && Object.hasOwn(rule.pattern, 'exec')) {
            rule.pattern = withoutTildeFence(rule.pattern);
        }
    }

    // C2-B-100: a block attribute run is one line in 0.2.
    const attributePattern = grammar.attributes[1].pattern;
    const singleLineAttributes = new RegExp(attributePattern.source, attributePattern.flags);
    const originalExec = attributePattern.exec;
    singleLineAttributes.exec = function (source) {
        let match;
        while ((match = originalExec.call(this, source))) {
            if (!/[\r\n]/.test(match[0])) return match;
            this.lastIndex = match.index + 1;
        }
        return null;
    };
    grammar.attributes[1].pattern = singleLineAttributes;
    for (const commentFence of grammar.comment.slice(1, 4)) {
        // C2-B-109, C2-B-110: the closer is a bare run of at least the opener's width.
        commentFence.pattern = new RegExp(commentFence.pattern.source.replace('[^\\r\\n]*$', '[ \\t]*$').replace('(?!%)[ \\t]*$', '%*[ \\t]*$'), commentFence.pattern.flags);
    }
    // A line comment in a line block is text (C2-B-135).
    for (const rule of [].concat(grammar['line-block'])) {
        rule.inside = { ...rule.inside, comment: rule.inside.comment.filter((entry) => !/%%\(\?!%\)/.test((entry.pattern || entry).source)) };
    }
    // C2-B-111: an unclosed comment block at column 0 runs to the end of the
    // document; a bare colon fence stands in for the end of an enclosing div.
    {
        const unterminated = grammar.comment.find((rule) => rule.pattern.source === '^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*%{3,}[^\\r\\n]*$(?![^\\r\\n])');
        // A run under a marker line that opened one closes that comment instead.
        unterminated.pattern = RegExp('^(?<![^\\r\\n])(?=\\uFEFF?%%%)(?<!^(?<![^\\r\\n])[ \\t]*(?:[-*+]|[0-9]+[.)]|:|\\[\\^[^\\]\\r\\n]+\\]:|(?:> ?)+)[ \\t]+%{3,}[ \\t]*(?:\\r\\n|\\r(?!\\n)|\\n))(?:(?<![\\s\\S])\\uFEFF)?(%{3,})(?!%)[^\\r\\n]*'
            + '(?![\\s\\S]*?(?:\\r\\n|\\r(?!\\n)|\\n)[ \\t]*\\1%*[ \\t]*$(?![^\\r\\n]))(?:(?:\\r\\n|\\n|\\r(?!\\n))(?![ \\t]*:{3,}[ \\t]*$)[^\\r\\n]*)*'
            + '|' + unterminated.pattern.source, 'm');
    }

    // C2-B-152, C2-B-108, C2-B-171, C2-I-046.
    const lineStart = '^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*';
    // C2-B-040: an uppercase marker with a dot needs two spaces, a lowercase one needs one.
    const letterMarker = '(?:(?:[a-z]|[ivxlcdm]{2,9})\\.(?= \\S)|(?:[A-Z]|[IVXLCDM]{2,9})\\.(?= {2}\\S))';
    const TASK_BOX = '(?<=[^ ] |(?<![A-Za-z])(?:[A-Z]|[IVXLCDM]{2,9})\\.(?:\\{[^{}\\r\\n]*\\})? {2})\\[[ xX\\-_>\\/!?]\\]';
    grammar['thematic-break'] = { pattern: new RegExp(lineStart + '\\*{3,}[ \\t]*$', 'm'), alias: 'punctuation' };
    grammar.table.inside['table-header'].pattern = /\|=(?=[ \t\{|<>?~]|$)/;
    const titlePattern = /(?:)/g;
    const titleLine = /[^\r\n]*/y;
    // A heading is a label: it holds every line below it indented past its
    // marker by column, up to a blank line or an interrupter (C2-B-154, C2-B-234).
    const labelLine = /(\r\n|\r(?!\n)|\n)[^\r\n]*/y;
    titlePattern.exec = function (source) {
        const { headings, textLines } = blockScan(source);
        for (let n = firstAtOrAfter(headings, this.lastIndex); n < headings.length; n++) {
            let start = headings[n];
            const lineAt = lineStartAt(source, start);
            const lead = source.slice(lineAt, start);
            if (lead.includes('>')) continue;
            if (/^\uFEFF?[ \t]*$/.test(lead) && lineAt >= this.lastIndex) start = lineAt;
            titleLine.lastIndex = start;
            const match = titleLine.exec(source);
            let end = titleLine.lastIndex;
            labelLine.lastIndex = end;
            for (let line; (line = labelLine.exec(source)) && textLines.has(line.index + line[1].length);) end = labelLine.lastIndex;
            match[0] = source.slice(start, end);
            this.lastIndex = end;
            return match;
        }
        this.lastIndex = 0;
        return null;
    };
    grammar.title = {
        ...grammar.title,
        greedy: true,
        pattern: titlePattern,
        inside: {
            // A comment-only line inside the heading's lines.
            'comment-line': { pattern: /((?:\r\n|\r(?!\n)|\n)[ \t]*)%%(?!%)[^\r\n]*/, lookbehind: true, alias: 'comment' },
            ...grammar.title.inside,
            punctuation: /^(?<![^\r\n])\uFEFF?(?:#{1,6}|={1,6})/,
        },
    };
    const region = {
        pattern: new RegExp(lineStart + '%%[ \\t]*#(?:region[ \\t]+[A-Za-z_][A-Za-z_0-9-]*|endregion(?:[ \\t]+[A-Za-z_][A-Za-z_0-9-]*)?)[ \\t]*$', 'm'),
        greedy: true,
        alias: 'comment',
    };
    // C2-B-081, C2-B-236: a definition stands at column 0 outside every container and
    // is text below a paragraph line.
    const nested = new WeakSet();
    function dropNestedDefinitions(node) {
        if (!node || typeof node !== 'object' || nested.has(node) || node instanceof RegExp) return;
        nested.add(node);
        for (const [key, value] of Object.entries(node)) {
            if (key === 'inside' && value && typeof value === 'object') {
                delete value['reference-definition'];
                delete value['abbreviation-definition'];
                delete value['glued-abbreviation-definition'];
                delete value['snippet-definition'];
            }
            dropNestedDefinitions(value);
        }
    }
    dropNestedDefinitions(grammar);
    delete grammar['glued-abbreviation-definition'];
    // The lines a definition may stand under without continuing a paragraph:
    // other definitions and, above a snippet, an attribute line (C2-B-095).
    // A snippet run takes only valid markers and attribute lines with no id;
    // an attribute line with an id makes the line below a paragraph (#6865).
    const definitionLines = /^\uFEFF?(?:\[[^\]\r\n]+\]:|\*\[[A-Za-z0-9]+\]:)/;
    const snippetDefinitionLines = RegExp('^\\uFEFF?(?:\\[[^\\]\\r\\n]+\\]:|\\*\\[[A-Za-z0-9]+\\]:|' + grammar['snippet-definition'].head
        + '|\\{(?:"[^"\\r\\n]*"|\'[^\'\\r\\n]*\'|[^{}#"\'\\r\\n])*\\}[ \\t]*$)');
    const attributeLine = /^\uFEFF?\{[^\r\n]*\}[ \t]*$/;
    // The line a definition run is read under (C2-B-081). Comment-only and
    // attribute lines are passed over; a term line, with the description and
    // indented lines of its entry, is no paragraph text, so the paragraph check
    // reads above the entry: `:: t` then `[a]: /u` holds a definition, as do
    // `> :: t` and `- :: t`.
    const DEFINITION_SKIP = /^\uFEFF?(?:[ \t]*%%(?!%)(?![ \t]*#(?:region|endregion)\b)|\{[^\r\n]*\}[ \t]*$)/;
    const DEFINITION_MARKER = '(?:[-*+]|\\d{1,9}[.)]|(?:[a-z]|[ivxlcdm]{2,})[.)]|(?:[A-Z]|[IVXLCDM]{2,})\\)|(?:[A-Z]|[IVXLCDM]{2,})\\.(?= {2}))';
    const DEFINITION_TASK = '(?:[ \\t]+\\[[ xX\\-_>\\/!?]\\])?';
    const DEFINITION_TERM_LINE = RegExp('^\\uFEFF?[ \\t]*(?:(?:>|' + DEFINITION_MARKER + DEFINITION_TASK + ')[ \\t]+)*:: +\\S');
    const DEFINITION_DESCRIPTION_LINE = /^\uFEFF?[ \t]*(?:>[ \t]*)*: +\S/;
    const DEFINITION_HEADING_START = /^\uFEFF?(?:#{1,6}|={1,6}) +\S/;
    const DEFINITION_HEADING_LINE = /^\uFEFF?(?:[ \t]*>)*[ \t]+(?:#{1,6}|={1,6}) +\S/;
    // A list marker line: group 1 its prefix up to the marker, groups 2-4 an ordinal.
    const DEFINITION_ITEM = '^(\\uFEFF?(?:[ \\t]*>)*[ \\t]*)(?:[-*+]|(\\d{1,9}|[a-z]|[ivxlcdm]{2,})[.)]|([A-Z]|[IVXLCDM]{2,})\\)|([A-Z]|[IVXLCDM]{2,})\\.(?= {2}))';
    const DEFINITION_MARKER_LINE = RegExp(DEFINITION_ITEM + '[ \\t]+\\S');
    // A marker line whose item opens with a term (group 5), a heading or a
    // comment-only line: no paragraph text.
    const DEFINITION_MARKER_BLOCK_LINE = RegExp(DEFINITION_ITEM + DEFINITION_TASK + '[ \\t]+(?:' + DEFINITION_MARKER + DEFINITION_TASK
        + '[ \\t]+)*(?:(::) +\\S|(?:#{1,6}|={1,6}) +\\S|%%(?!%)(?![ \\t]*#(?:region|endregion)\\b))');
    // The column of `line[index]`, a tab advancing to the next multiple of four.
    const definitionColumn = (line, index) => {
        let column = 0;
        for (let i = 0; i < index; i++) column = line[i] === '\t' ? column + 4 - column % 4 : column + 1;
        return column;
    };
    let definitionItemSource = null;
    const definitionItemVerdicts = new Map();
    function definitionReadAbove(source, start) {
        const lineBefore = (at) => {
            const end = source[at - 1] === '\n' && source[at - 2] === '\r' ? at - 2 : at - 1;
            let previous = end;
            while (previous > 0 && source[previous - 1] !== '\n' && source[previous - 1] !== '\r') previous--;
            return [previous, source.slice(previous, end)];
        };
        // The marker line holding the marker line read as `item` at `at` as a
        // sibling or child: the nearest unindented line above, at the same
        // quote depth. A nested ordered marker must be a first one, the only
        // kind that interrupts a paragraph.
        function parentItem(at, item) {
            // Columns count from the last quote marker.
            const column = item[1].replace(/^.*>/, '').length;
            const ordinal = item[2] ?? item[3] ?? item[4];
            let indent = Infinity;
            for (let above = at; above > 0;) {
                const [previous, text] = lineBefore(above);
                const marker = DEFINITION_MARKER_LINE.exec(text);
                // Lines short of the marker's content column left its item.
                if (marker && indent < definitionColumn(text, marker[0].length - 1)) return null;
                if (marker) {
                    if (marker[1].split('>').length !== item[1].split('>').length) return null;
                    const markerColumn = marker[1].replace(/^.*>/, '').length;
                    if (column >= markerColumn) {
                        return column === markerColumn || ordinal === undefined || /^(?:0*1|[aAiI])$/.test(ordinal) ? [previous, marker] : null;
                    }
                    // A deeper marker in an item further up is that item's
                    // content; one in no item is a sibling.
                    if (!parentItem(previous, marker)) return [previous, marker];
                } else if (!/^[ \t]+\S/.test(text)) return null;
                else indent = Math.min(indent, definitionColumn(text, text.search(/\S/)));
                above = previous;
            }
            return null;
        }
        // Whether that marker line opens an item: its list holds it, and the
        // list's first item is no lazy text of a paragraph above (`p` over
        // `- a` over `  - :: t`). Verdicts are kept per input, so a long
        // list is read once.
        const opensItemUnder = (at, item) => {
            if (definitionItemSource !== source) {
                definitionItemSource = source;
                definitionItemVerdicts.clear();
            }
            const chain = [];
            let verdict = false;
            for (let parent = parentItem(at, item); parent; parent = parentItem(...parent)) {
                const [start] = parent;
                if (definitionItemVerdicts.has(start)) {
                    verdict = definitionItemVerdicts.get(start);
                    break;
                }
                chain.push(start);
                if (!inParagraph(source, start)) {
                    verdict = true;
                    break;
                }
            }
            for (const start of chain) definitionItemVerdicts.set(start, verdict);
            return verdict;
        };
        read: for (;;) {
            let top = start;
            while (top > 0) {
                const [previous, line] = lineBefore(top);
                if (!DEFINITION_SKIP.test(line)) break;
                top = previous;
            }
            let entry = top;
            let term = false;
            // The least indent of the lines between the run and its nearest
            // term, and whether one of them opens a list item.
            let indent = Infinity;
            let nested = false;
            // The topmost term line, and whether a description sits above it:
            // a description no term holds is paragraph text.
            let termStart = -1;
            let orphan = false;
            // The least indent of the lines between that term and the next
            // one up, which holds them only when they reach past its `::`.
            let between = Infinity;
            let description = Infinity;
            while (entry > 0) {
                const [previous, line] = lineBefore(entry);
                const item = DEFINITION_MARKER_BLOCK_LINE.exec(line);
                // A heading or comment-only line opening an item right above: the
                // run stands under an item.
                if (!term && item && item[5] === undefined && indent === Infinity) {
                    if (opensItemUnder(previous, item)) return 0;
                    // Otherwise the line holds the run as the lines above would.
                    start = previous;
                    continue read;
                }
                if (!term && indent === Infinity && !item && DEFINITION_HEADING_LINE.test(line)) {
                    // An indented heading, a block of the item above, reads the same.
                    start = previous;
                    continue read;
                }
                if (DEFINITION_TERM_LINE.test(line)) {
                    // A term holds only the lines indented past its `::`; a line
                    // short of it, a description too, is no part of it (#990).
                    // Under a term on a marker line, an indented marker that
                    // can interrupt it opens a nested list instead. An indented
                    // term that holds neither may sit in an enclosing one.
                    if (!term && (indent <= definitionColumn(line, line.indexOf('::')) || (nested && item?.[5]))) {
                        if (!/^[ \t]+\S/.test(line)) return top;
                        indent = Math.min(indent, definitionColumn(line, line.search(/\S/)));
                        entry = previous;
                        continue;
                    }
                    const colons = definitionColumn(line, line.indexOf('::'));
                    if (term && (between <= colons || description < colons)) return termStart;
                    term = true;
                    termStart = previous;
                    orphan = false;
                    between = Infinity;
                    description = Infinity;
                    // A term on a marker line opens an item: under item content
                    // the item stands, so nothing above holds the run (#990).
                    if (item?.[5] && opensItemUnder(previous, item)) return 0;
                    // A marker line right under a description is its lazy text.
                    if (item?.[5] && previous > 0 && DEFINITION_DESCRIPTION_LINE.test(lineBefore(previous)[1])) return previous;
                } else if (term && DEFINITION_DESCRIPTION_LINE.test(line)) {
                    orphan = true;
                    description = Math.min(description, definitionColumn(line, line.search(/\S/)));
                } else if (term && (DEFINITION_HEADING_LINE.test(line) || DEFINITION_SKIP.test(line))) {
                    // A heading or comment between two terms is a block: the
                    // run reads as it would right under it.
                    start = previous;
                    continue read;
                } else if (!/^[ \t]+\S/.test(line)) {
                    // Indented lines no term holds are paragraph text, unless
                    // they continue a heading.
                    if (DEFINITION_HEADING_START.test(line)) orphan = false;
                    else if (term && between !== Infinity) return termStart;
                    break;
                } else if (term && !item && !/^[ \t]*>/.test(line)) between = Math.min(between, definitionColumn(line, line.search(/\S/)));
                else {
                    indent = Math.min(indent, definitionColumn(line, line.search(/\S/)));
                    const marker = DEFINITION_MARKER_LINE.exec(line);
                    const ordinal = marker && (marker[2] ?? marker[3] ?? marker[4]);
                    if (marker && (ordinal === undefined || /^(?:0*1|[aAiI])$/.test(ordinal))) nested = true;
                }
                entry = previous;
            }
            if (term && between !== Infinity && entry === 0) return termStart;
            return orphan ? termStart : term ? entry : top;
        }
    }
    // Every line of a run of definitions shares the run's verdict, kept per
    // source so a long run is read once rather than once per line.
    let allowedSource = null;
    let allowedRuns = null;
    function definitionAllowed(source, offset, above = definitionLines) {
        if (source !== allowedSource) {
            allowedSource = source;
            allowedRuns = new Map();
        }
        if (!allowedRuns.has(above)) allowedRuns.set(above, new Map());
        const known = allowedRuns.get(above);
        const run = [];
        let start = offset;
        let allowed;
        for (;;) {
            if (known.has(start)) {
                allowed = known.get(start);
                break;
            }
            run.push(start);
            if (start === 0) break;
            const end = source[start - 1] === '\n' && source[start - 2] === '\r' ? start - 2 : start - 1;
            const previous = lineStartAt(source, end);
            const line = source.slice(previous, end);
            if (!above.test(line)) {
                if (above === snippetDefinitionLines && attributeLine.test(line)) allowed = false;
                break;
            }
            start = previous;
        }
        if (allowed === undefined) allowed = !inParagraph(source, above === definitionLines ? definitionReadAbove(source, start) : start);
        for (const line of run) known.set(line, allowed);
        return allowed;
    }
    for (const name of ['reference-definition', 'abbreviation-definition', 'snippet-definition']) {
        const pattern = grammar[name].pattern;
        const flags = pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g';
        const scan = new RegExp(pattern.source, flags);
        const atColumnZero = new RegExp(pattern.source, flags);
        const above = name === 'snippet-definition' ? snippetDefinitionLines : definitionLines;
        // An adjacent definition remains in the same accepted run.
        let acceptedSource = null;
        let acceptedEnd = -1;
        // Greedy, so Prism scans the whole text and a marker before the
        // definition stays visible.
        atColumnZero.exec = function (source) {
            scan.lastIndex = this.lastIndex;
            let match;
            while ((match = scan.exec(source))) {
                const breakLength = match.index - acceptedEnd;
                const followsAccepted = source === acceptedSource && (
                    (breakLength === 1 && (source[acceptedEnd] === '\n' || source[acceptedEnd] === '\r'))
                    || (breakLength === 2 && source[acceptedEnd] === '\r' && source[acceptedEnd + 1] === '\n')
                );
                const first = source.charCodeAt(match.index);
                if (first !== 32 && first !== 9 && (followsAccepted || definitionAllowed(source, match.index, above))) {
                    acceptedSource = source;
                    acceptedEnd = scan.lastIndex;
                    this.lastIndex = scan.lastIndex;
                    return match;
                }
            }
            this.lastIndex = 0;
            return null;
        };
        grammar[name] = { ...grammar[name], pattern: atColumnZero, greedy: true };
    }
    // A heading on a list marker line (`- # T`, `1. ## T`, carve-grammars#945):
    // after 'list', the rest of the line is a fragment that starts at the hashes.
    // Markers 'list' leaves (0.2 letter markers, C2-B-040) go first, so
    // `1. a. # T` and `> a. # T` reach it too (carve-grammars#947).
    {
        const glued = grammar.list[0].inside.attributes;
        const nestedMarkers = '(?:(?:[-*]|[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})\\)|(?:[a-z]|[ivxlcdm]{2,9})\\.'
            + '|(?:[A-Z]|[IVXLCDM]{2,9})\\.(?=(?:' + glued.pattern.source + ')? {2}))(?:' + glued.pattern.source + ')? +)+(?:' + TASK_BOX + ' +)?(?=\\S)';
        // The markers and task boxes that the rules above leave, read from the block scan.
        const itemMarkerMatcher = (inQuote) => {
            const matcher = /(?:)/g;
            const mark = new RegExp('(?:[-*]|[0-9A-Za-z]*[.)])(?:' + glued.pattern.source + ')?|\\[[ xX_/!>?-]\\]', 'y');
            matcher.exec = function (source) {
                const scan = blockScan(source);
                scan.markList ??= [...scan.marks].sort((a, b) => a - b);
                for (let n = firstAtOrAfter(scan.markList, this.lastIndex); n < scan.markList.length; n++) {
                    mark.lastIndex = scan.markList[n];
                    const match = mark.exec(source);
                    // The quote rules read their own lines.
                    if (!match || !inQuote && source.slice(lineStartAt(source, match.index), match.index).includes('>')) continue;
                    this.lastIndex = mark.lastIndex;
                    return match;
                }
                this.lastIndex = 0;
                return null;
            };
            return matcher;
        };
        const titleOnMarkerLine = {
            pattern: /^(?<![\s\S])(?:#{1,6}|={1,6}) [ \t]*\S[^\r\n]*$/m,
            alias: ['title', 'important'],
            inside: grammar.title.inside,
        };
        const entries = Object.entries(grammar);
        entries.splice(entries.findIndex(([key]) => key === 'list') + 1, 0,
            ['nested-list', { pattern: RegExp('^(?<![\\s\\S])' + nestedMarkers, 'm'), alias: 'punctuation', inside: { attributes: glued, constant: grammar.list[0].inside.constant } }],
            ['item-marker', { pattern: itemMarkerMatcher(), greedy: true, alias: ['list', 'punctuation'], inside: { attributes: glued, constant: grammar.list[0].inside.constant } }],
            ['title-on-marker-line', titleOnMarkerLine]);
        for (const key of Object.keys(grammar)) delete grammar[key];
        Object.assign(grammar, Object.fromEntries(entries));
        // The same inside a quote (`> - # T`, `> - > x`): after the quoted
        // line's 'list', the fragment starts at the content.
        for (const rule of grammar.blockquote) {
            const inside = rule.inside;
            if (!inside?.list || !inside.title) continue;
            inside.title = { ...inside.title, inside: grammar.title.inside };
            const keys = Object.entries(inside);
            keys.splice(keys.findIndex(([key]) => key === 'list') + 1, 0,
                ['nested-list', { pattern: RegExp('^(?<![\\s\\S])[ \\t]*' + nestedMarkers, 'm'), alias: 'punctuation', inside: { attributes: glued, constant: grammar.list[0].inside.constant } }],
                ['title-on-marker-line', titleOnMarkerLine],
                ['quote-on-marker-line', { pattern: /^(?<![\s\S])>(?: >)*(?= |$(?![^\r\n]))/m, alias: 'punctuation' }],
                // The markers behind a second quote on the line.
                ['item-marker', { ...grammar['item-marker'], pattern: itemMarkerMatcher(true) }]);
            for (const key of Object.keys(inside)) delete inside[key];
            Object.assign(inside, Object.fromEntries(keys));
        }
    }
    // A `+` that attaches the next block to a list item or quote (C2-B-059,
    // markup-carve/carve#7679): alone at column 0 directly under the host's
    // lines, or as the whole content of an item's marker line. Whether it takes
    // effect also turns on the next line, so it is scoped regardless of it.
    // Keep these sources identical in prism/carve.js and highlightjs/carve.js.
    const PLUS_ITEM_MARKER = '(?:[-*]|[0-9]{1,9}[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})[.)]|\\.)(?:\\{[^}\\r\\n]{0,4096}\\})?';
    const PLUS_HOST_LINE = '(?:\\uFEFF)?(?:[ \\t]*> [ \\t\\r>]*[^ \\t\\r\\n>][^\\n]*|[ \\t]*' + PLUS_ITEM_MARKER + ' [ \\t]*[^ \\t\\r\\n][^\\n]*)';
    // A line that keeps the host open: an indented or quoted line, or a lazy
    // text line. Blank and `>`-only lines, a lone `+` and a column-0 block
    // opener end the run. (The break alternation is not spelled `-{3,}|...`
    // first: the highlight.js 0.2 wrapper finds its break rule by that text.)
    // `(?<![^\\n])` is read first in the lookbehind below, so the lookaheads run once a line.
    const PLUS_HOST_KEEP = '(?![ \\t]*(?:>[ \\t]*)*\\r?$)(?!\\+[ \\t]*\\r?$)(?![`~#|:%{]|(?:\\*{3,}|-{3,}|_{3,})[ \\t]*\\r?$)(?<![^\\n])[^\\n]*';
    // Lines before the host are read only back to the previous `+` or block end,
    // so every line is read a bounded number of times.
    const PLUS_ATTACH_LINE_SOURCE = '(?=\\+[ \\t]*\\r?$)(?<=(?<![^\\n])' + PLUS_HOST_LINE + '\\n(?:' + PLUS_HOST_KEEP + '\\n)*)(?<![^\\n])\\+';
    // A marker under a paragraph line is that paragraph's text, not an item.
    const PLUS_NOT_UNDER_TEXT = '(?<!(?<![^\\n])(?![ \\t]*' + PLUS_ITEM_MARKER + '[ \\t])[^ \\t\\r\\n>|`~#:{%][^\\n]*\\n)';
    const PLUS_MARKER_LINE_SOURCE = '(?=\\+[ \\t]*\\r?$)(?<=(?<![^\\n])' + PLUS_NOT_UNDER_TEXT + '(?:\\uFEFF)?[ \\t]*(?:> ?)*(?:' + PLUS_ITEM_MARKER + ' +)+(?:\\[[ xX\\-_>/!?]\\] +)?)\\+';
    const plusAttach = [
        { pattern: RegExp(PLUS_ATTACH_LINE_SOURCE, 'm'), alias: 'punctuation' },
        { pattern: RegExp(PLUS_MARKER_LINE_SOURCE, 'm'), alias: 'punctuation' },
    ];
    // Inside a braced highlight, the `=` of `=}` is a structural closer.
    // It does not extend an arrow's operator run (C2-I-115).
    {
        const content = grammar.highlight.inside;
        const arrow = '(?:<--->|<-->|<---|<--|--->|-->|<===>|<==>|<===|<==|===>|==>)';
        const invalid = content['operator-text'];
        content['operator-text'] = { ...invalid, pattern: new RegExp(invalid.pattern.source.replace('(?=[-<>=!]*[<>=!])', `(?!${arrow}(?==\\}|=\\}))(?![-<>=!]*?(?:<===|<==)(?==\\}|=\\}))(?![-<>=!]*?(?<![<>=!])(?:!=|<=|>=)(?==\\}))(?=[-<>=!]*[<>=!])`)) };
        const smart = content.typography;
        content.typography = { ...smart, pattern: new RegExp(smart.pattern.source
            .replace('(?<!-)', '(?<!^\\{)(?<!-)')
            // An inner opener also owns its equals sign. Leave code and
            // comments to the opaque rules that precede typography.
            .replace('(?<!=)', '(?<!\\{)(?<!=)')
            .replace('(?!(?<==)=))(?!=[}])', '(?:(?!(?<==)=)|(?==\\})))(?!=[}])')
            .replace('(?!=[}])', '(?:(?!=[}])|(?==\\}))(?!(?<==)\\})')
            .replace('(?![<>=!])', '(?:(?![<>=!])|(?==\\}))')
            .replace('(?:!=|<=|>=)(?:(?![<>=!])|(?==\\}))', '(?:!=|<=|>=)(?:(?![<>=!])|(?==\\}))(?!\\})')) };
        grammar.highlight.inside = {
            'long-operator-text': { pattern: /(?<![\\-])-{4,}>(?=={1,2}\})/ },
            // Choose the partition from the entire run. An even run that
            // starts as pairs keeps pairs through a six-hyphen remainder.
            'closer-dash-run': [
                { pattern: /(?<![<-])(?:---)+(?=[<!]=\})/, inside: {
                    typography: { pattern: /---/, alias: 'constant' },
                } },
                { pattern: /(?<![<-])(?:--)+(?=[<!]=\})/, inside: {
                    typography: { pattern: /--/, alias: 'constant' },
                } },
                { pattern: /(?<![<-])---(?:--)+(?=[<!]=\})/, inside: {
                    typography: [
                        { pattern: /^(?<![\s\S])---/, greedy: true, alias: 'constant' },
                        { pattern: /--/, alias: 'constant' },
                    ],
                } },
            ],
            ...content,
        };
    }
    const letterTask = '(?: +' + TASK_BOX + '(?= +\\S))?';
    Prism.languages.carve = {
        'plus-attach': plusAttach,
        'region-marker': region,
        // Ahead of the greedy comment rule, so a heading spans a comment-only
        // line (C2-B-154); its own inside scopes the comment.
        'title': grammar.title,
        // The rule of a comment behind text reads its line from the start.
        'comment': grammar.comment,
        'letter-list-marker': [
            { pattern: new RegExp(lineStart + letterMarker + letterTask, 'gm'), greedy: true, alias: 'bullet', inside: { constant: grammar.list[0].inside.constant } },
            // Behind another one on its line.
            { pattern: new RegExp('^(?<![\\s\\S]) +' + letterMarker + letterTask), alias: 'bullet', inside: { constant: grammar.list[0].inside.constant } },
        ],
        ...grammar,
    };
    // A typed opener after line 1 opens a top-level metadata block when a blank
    // line, or attribute lines that follow one or start on line 1, stand
    // directly above it (C2-B-232, C2-B-233). Bare `---` stays line-1 only
    // (C2-B-161). Ordered after the fence rules, whose greedy tokens keep an
    // opener inside a fence or a div body as their own content.
    {
        const carve = Prism.languages.carve;
        const attributes = String.raw`(?:\{[^{}\r\n]*\}[ \t]*)+(?:\r\n|\r(?!\n)|\n)`;
        const later = String.raw`(?<![^\r\n])(?=---)(?<=(?:^|\r\n|\r(?!\n)|\n)[ \t]*(?:\r\n|\r(?!\n)|\n)(?:${attributes})*|^\uFEFF?(?:${attributes})+)`;
        const lineOne = String.raw`^(?<![^\r\n])\uFEFF?`;
        const metadata = carve['front-matter'].map((rule) => {
            const source = rule.pattern.source;
            if (!source.startsWith(lineOne)) throw new Error('front-matter opener anchor moved');
            const format = source.slice(lineOne.length).replace(/^---\(\?: \?\(\?:yaml\|yml\)\)\?/, '--- ?(?:yaml|yml)');
            return Object.assign({}, rule, { pattern: RegExp(later + format, rule.pattern.flags) });
        });
        const keys = Object.keys(carve);
        const rest = keys.slice(keys.indexOf('code-block-in-container') + 1).map((key) => [key, carve[key]]);
        for (const [key] of rest) delete carve[key];
        carve['metadata-block'] = metadata;
        for (const [key, value] of rest) carve[key] = value;
    }
    /*
     * A bare run's opener is tried only when a possible closer follows it in
     * its paragraph. `closerAhead` asks the same, but from every opener: a
     * paragraph of openers with no closer, such as a run of `[a]: /u`
     * definitions, paid a scan of up to 8192 characters per `/` (#989). Here
     * one pass per input lists the candidates: the delimiter after a
     * non-space character and before no letter or digit. No atom of a run crosses a blank
     * line, so a candidate past one cannot close it.
     */
    function withCloserInParagraph(pattern, delimiter) {
        var probe = RegExp(pattern.source, pattern.flags.replace('g', '') + 'y');
        var gated = RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
        var memo = { source: null, next: null };
        // next[i]: the first candidate closer at or after i in i's paragraph, or -1.
        var candidates = function (source) {
            if (memo.source === source) return memo.next;
            var next = new Int32Array(source.length + 1).fill(-1);
            var lineEnd = source.length;
            var pending = -1;
            for (var i = source.length - 1; i >= 0; i--) {
                var c = source.charAt(i);
                if (c === '\n' || c === '\r') {
                    // The `\r` of a CRLF ends the line its `\n` already read.
                    if (!(c === '\r' && source.charAt(i + 1) === '\n') && /^[ \t]*$/.test(source.slice(i + 1, lineEnd))) pending = -1;
                    lineEnd = i;
                } else if (c === delimiter && /\S/.test(source.charAt(i - 1)) && !/^[\p{L}\p{N}]/u.test(source.slice(i + 1, i + 3))) {
                    pending = i;
                }
                next[i] = pending;
            }
            memo = { source: source, next: next };
            return next;
        };
        gated.exec = function (source) {
            var next = candidates(source);
            var from = this.lastIndex;
            for (var at = source.indexOf(delimiter, from); at !== -1; at = source.indexOf(delimiter, at + 1)) {
                if (next[at + 1] === -1) continue;
                // A match starts at its first delimiter or one character before it.
                for (var start = Math.max(from, at - 1); start <= at; start++) {
                    probe.lastIndex = start;
                    var match = probe.exec(source);
                    if (match) {
                        this.lastIndex = match.index + match[0].length;
                        return match;
                    }
                }
            }
            this.lastIndex = 0;
            return null;
        };
        return gated;
    }
    // Retries a rule's match one character on while `reject` refuses it, or from the offset that it returns.
    const gateRule = (rule, reject) => {
        const pattern = rule.pattern;
        const plain = !Object.hasOwn(pattern, 'exec');
        const gated = RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
        gated.exec = function (source) {
            const runner = plain ? this : pattern;
            if (!plain) pattern.lastIndex = this.lastIndex;
            let match;
            while ((match = (plain ? RegExp.prototype.exec : pattern.exec).call(runner, source))) {
                const start = match.index + (rule.lookbehind && match[1] ? match[1].length : 0);
                const refused = reject(source, start, match.index + match[0].length);
                if (!refused) break;
                runner.lastIndex = typeof refused === 'number' ? refused : match.index + 1;
            }
            if (!plain) this.lastIndex = pattern.lastIndex;
            return match;
        };
        rule.pattern = gated;
    };
    const visitRules = (grammar, names, apply) => {
        const seen = new Set();
        const visit = (set) => {
            if (!set || typeof set !== 'object' || seen.has(set)) return;
            seen.add(set);
            for (const [name, entry] of Object.entries(set)) {
                // The rules of an embedded language may have the same names.
                if (carveBlocks.METADATA_RULES.has(name)) continue;
                for (const rule of [].concat(entry)) {
                    if (!rule || typeof rule !== 'object') continue;
                    if (names.has(name) && rule.pattern instanceof RegExp && !seen.has(rule)) {
                        seen.add(rule);
                        apply(rule, name);
                    }
                    visit(rule.inside);
                }
            }
        };
        visit(grammar);
    };
    // A list marker counts where the block scan reads an item.
    // The rules inside quotes and descriptions share these objects, but not the document's lines.
    const gateDocumentRules = (name, reject) => {
        const carve = Prism.languages.carve;
        carve[name] = [].concat(carve[name]).map((rule) => ({ ...rule }));
        carve[name].filter(({ greedy }) => greedy).forEach((rule) => gateRule(rule, reject));
    };
    const opensNoItem = (source, start) => {
        const { marks } = blockScan(source);
        return !marks.has(start + /^\uFEFF?[ \t]*/.exec(source.slice(start, start + 256))[0].length);
    };
    for (const name of ['list', 'letter-list-marker']) {
        gateDocumentRules(name, opensNoItem);
    }
    // The rules in a div read its text alone. Where that starts at a closer it shows no host of a caret line,
    // so they ask with its place in the document.
    const notePlace = (rule) => gateRule(rule, (source, start, end) => {
        const text = source.slice(start, end);
        // Prism may pass the rest of a text alone: a closer in it has lost its opener and reads as one.
        const isRest = /^[ \t>]*:{3,}[ \t]*[\r\n]/.test(text) && !blockScan(source).divEnds.has(start);
        carveBlocks.place = isRest ? null : { source, start, text };
        return false;
    });
    const placeOf = carveBlocks.placeOf = (text) => (carveBlocks.place?.text === text ? carveBlocks.place : null);
    for (const rule of [].concat(Prism.languages.carve.div)) {
        notePlace(rule);
        rule.inside.list = [].concat(rule.inside.list).map((list) => ({ ...list }));
        rule.inside.list.forEach((list) => gateRule(list, (text, start) => {
            const place = placeOf(text);
            return place && opensNoItem(place.source, place.start + start);
        }));
    }
    // No code, math or literal span reaches past the lines of its text.
    const leavesText = (source, start, end) => {
        const { textLines, comments } = blockScan(source);
        const span = source.slice(start, end);
        for (let at = span.indexOf('\n'); at !== -1 && at + 1 < span.length; at = span.indexOf('\n', at + 1)) {
            if (!textLines.has(start + at + 1) || comments.has(start + at + 1)) return true;
        }
        return false;
    };
    for (const name of ['math', 'literal', 'raw-inline', 'code']) gateDocumentRules(name, leavesText);
    for (const name of ['comment', 'critic-comment']) gateDocumentRules(name, (source, start, end) => source[start] === '{' && leavesText(source, start, end));
    // Whether a line below the first starts with a `>` that is text, or with one behind its quote markers.
    const passesTextQuote = (source, start, end, nested) => {
        const { marks } = blockScan(source);
        const leads = nested ? /\n[ \t]*>(?:[ \t]*>)*/g : /\n[ \t]*>/g;
        return [...source.slice(start, end).matchAll(leads)].some((lead) => {
            const from = start + lead.index;
            return [...lead[0]].some((char, at) => char === '>' && !marks.has(from + at));
        });
    };
    for (const rule of carveBlocks.codeLines) {
        // The closer of a span that another rule reads opens none.
        gateRule(rule, (source, start, end) => leavesText(source, start, end) || ((source.startsWith('{=', end) || !passesTextQuote(source, start, end, true)) && end));
        // Most texts hold no such `>`: they are left at once, not span by span.
        const { exec } = rule.pattern;
        rule.pattern.exec = function (source) {
            const scan = blockScan(source);
            if (scan.textQuotes ??= passesTextQuote(source, 0, source.length, true)) return exec.call(this, source);
            this.lastIndex = 0;
            return null;
        };
    }
    const fenceEnd = (source, at) => {
        const scan = blockScan(source);
        scan.fenceEnds ??= new Map(scan.fences.map((run) => [run.at, run.end]));
        return scan.fenceEnds.get(at);
    };
    // A rule takes a code fence only as far as the block scan reads it.
    {
        for (const name of ['code-block-on-marker-line', 'code-block']) {
            gateDocumentRules(name, (source, start, end) => {
                const fence = fenceEnd(source, start + source.slice(start, end).search(/`{3}/));
                return fence === undefined || /\S/.test(source.slice(Math.min(fence, end), Math.max(fence, end)));
            });
        }
    }
    // Only the last fence can be open to the end of the text, so no other opener is tried.
    Prism.languages.carve['code-block-unclosed'] = [].concat(Prism.languages.carve['code-block-unclosed']).map((rule) => ({ ...rule }));
    for (const rule of Prism.languages.carve['code-block-unclosed']) {
        const sticky = RegExp(rule.pattern.source, rule.pattern.flags.replace('g', '') + 'y');
        const pattern = RegExp(rule.pattern.source, rule.pattern.flags.replace('g', '') + 'g');
        pattern.exec = function (source) {
            const last = blockScan(source).fences.at(-1);
            const start = last?.ch === '`' && !/\S/.test(source.slice(last.end)) ? source.lastIndexOf('\n', last.at) + 1 : -1;
            sticky.lastIndex = Math.max(start, 0);
            const match = start >= this.lastIndex ? sticky.exec(source) : null;
            this.lastIndex = match ? start + match[0].length : 0;
            return match;
        };
        rule.pattern = pattern;
    }
    // The quote rules read their fences line by line, so the scan has to know the first one.
    for (const rule of Prism.languages.carve.blockquote) {
        if (!/`\)\\\d\{2,\}/.test(rule.pattern.source) || Object.hasOwn(rule.pattern, 'exec')) continue;
        gateRule(rule, (source, start, end) => {
            const opener = source.slice(start, end).search(/`{3}|~{3}/);
            if (opener === -1 || /[\r\n]/.test(source.slice(start, start + opener))) return false;
            const fence = fenceEnd(source, start + opener);
            return fence === undefined || /[^\s>]/.test(source.slice(Math.min(fence, end), Math.max(fence, end)));
        });
    }
    // C2-I-024: a line comment takes every closer on its line, so a form whose
    // closing line holds a comment ahead of the closer stays open there.
    {
        const span = '(?<!`)(`{1,16})(?!`)(?:[^\\r\\n`]|(?!(?<!`)\\1(?!`))`)*(?<!`)\\1(?!`)';
        const lone = '(?<!`)(`{1,16})(?!`)(?![^\\r\\n]*?(?<!`)\\2(?!`))';
        const commentOnLine = RegExp('^(?:[ \\t>]*%%|(?:[^\\r\\n`\\\\]|\\\\[^\\r\\n]|' + span + '|' + lone + ')*?[ \\t]%%)');
        const bracketEnd = (text, from) => {
            let depth = 0;
            for (let i = from; i < text.length; i++) {
                if (text[i] === '\\') i++;
                else if (text[i] === '[') depth++;
                else if (text[i] === ']' && --depth === 0) return i;
            }
            return text.length;
        };
        const takenOnLastLine = (text) => commentOnLine.test(text.slice(Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r')) + 1));
        // The label of a link or span is inline content; an image's alt text and a link's destination are not.
        const labelled = { url: true, span: true, extension: true, image: false, 'reference-image': false };
        const taken = (text, name) => {
            if (!(name in labelled)) return takenOnLastLine(text);
            const first = bracketEnd(text, text.indexOf('['));
            if (labelled[name] && takenOnLastLine(text.slice(0, first))) return true;
            return text[first + 1] === '[' && takenOnLastLine(text.slice(first + 1, bracketEnd(text, first + 1)));
        };
        const names = new Set([...Object.keys(labelled), 'bold', 'italic', 'bold-italic', 'forced-bold', 'forced-italic',
            'forced-underline', 'forced-strike', 'underline', 'strike', 'highlight', 'superscript', 'subscript', 'inline-footnote',
            'inserted', 'deleted']);
        // A comment on an earlier line of a form that closes later stays inside it.
        const lineComment = { pattern: /((?:\r\n|\r(?!\n)|\n)[ \t>]*|[ \t])%%[^\r\n]*/, lookbehind: true, alias: 'comment' };
        const withLineComment = (set) => {
            if ('line-comment' in set) return;
            const entries = Object.entries(set);
            const at = entries.findIndex(([key]) => key === 'code');
            entries.splice(at === -1 ? entries.length : at + 1, 0, ['line-comment', lineComment]);
            for (const key of Object.keys(set)) delete set[key];
            Object.assign(set, Object.fromEntries(entries));
        };
        // After the 0.2 pass above, which rebuilds these patterns.
        const bareDelimiters = { bold: '*', italic: '/' };
        visitRules(Prism.languages.carve, new Set(Object.keys(bareDelimiters)), (rule, name) => {
            if (!Object.hasOwn(rule.pattern, 'exec')) rule.pattern = withCloserInParagraph(rule.pattern, bareDelimiters[name]);
        });
        visitRules(Prism.languages.carve, names, (rule, name) => {
            gateRule(rule, (source, start, end) => taken(source.slice(start, end), name));
            if (rule.inside && name !== 'image' && name !== 'reference-image') withLineComment(rule.inside);
        });
    }
    // C2-B-024: a quote marker, a term, an attribute line or an include directive
    // directly under paragraph text is a lazy line of that paragraph.
    {
        const lineStart = (source, at) => {
            while (at > 0 && source[at - 1] !== '\n' && source[at - 1] !== '\r') at--;
            return at;
        };
        const previousLine = (source, at) => (at === 0 ? -1 : lineStart(source, at - (source[at - 1] === '\n' && source[at - 2] === '\r' ? 2 : 1)));
        const lineText = (source, at) => {
            const end = /\r|\n|$/g;
            end.lastIndex = at;
            return source.slice(at, end.exec(source).index);
        };
        const commentOnly = /^\uFEFF?[ \t]*%%(?!%)(?![ \t]*#(?:region|endregion)\b)/;
        gateRule(Prism.languages.carve.caption, (source, start) => {
            let at = previousLine(source, start);
            while (at > 0 && commentOnly.test(lineText(source, at))) at = previousLine(source, at);
            const line = at === -1 ? '' : strip(lineText(source, at));
            const host = line.replace(/^(?:[-*]|[0-9]{1,9}[.)]) +/, '');
            if (!host.startsWith('{{ ')) return false;
            // A caption of an item's include is indented.
            if (host !== line && !/^[ \t]/.test(source.slice(start, start + 1))) return true;
            const options = host.replace(/^\{\{ +(?:"(?:\\.|[^"\\])*"|“[^”]*”|[^ @#]*)/, '').replace(/(@[A-Za-z_][\w-]*:)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g, '$1');
            return !INCLUDE_LINE.test(host) || !/@code(?![\w-])/.test(options) || blockScan(source).textLines.has(at);
        });
        // The quote markers of a quoted text line that goes on like a block.
        const quoteLead = /^\uFEFF?[ \t]*>(?: *>)*/gm;
        const blockLead = / *(?:>(?: |$)|(?:[-*]|[0-9A-Za-z]*[.)])[ {]|(?:#{1,6}|={1,6}|\^) )/y;
        // The end of the text line in which a link, span or braced mark that opens in the line from `start` to `end` closes.
        const SPAN_LINES = 32;
        const spanEnd = (source, start, end, textLines) => {
            const part = /\\.|[[\]{}]/g;
            let open = 0;
            for (let at = start, stop = end, left = SPAN_LINES; left > 0; left--) {
                const line = source.slice(at, stop);
                part.lastIndex = 0;
                for (let found; (found = part.exec(line));) {
                    if (found[0] === '[' || found[0] === '{') open++;
                    else if (found[0] === ']' || found[0] === '}') open = Math.max(0, open - 1);
                }
                if (open === 0) return stop;
                at = stop + (source.startsWith('\r\n', stop) ? 2 : 1);
                if (!textLines.has(at)) return end;
                stop = lineEndAfter(source, at);
            }
            return end;
        };
        // The one whose markers `lead` matches, or null.
        const readQuotedText = (source, lead) => {
            const { marks, textLines, carets } = blockScan(source);
            const { index } = lead;
            if (!textLines.has(index) && carets[firstAtOrAfter(carets, index)] !== index) return null;
            let end = index;
            for (let at = index; at < index + lead[0].length; at++) {
                if (source[at] !== '>') continue;
                if (!marks.has(at)) break;
                end = at + 1;
            }
            blockLead.lastIndex = end;
            if (end === index || !blockLead.test(source)) return null;
            lead[0] = lineText(source, index);
            // As in lazyPattern, code over several lines stays whole.
            const [from, to] = codeAt(source, index + lead[0].length);
            if (from < index) return null;
            const last = to === -1 ? spanEnd(source, index, index + lead[0].length, textLines) : lineEndAfter(source, to);
            lead[0] = source.slice(index, last);
            carveBlocks.quoted = { text: lead[0], length: end - index };
            return lead;
        };
        const quotedTextPattern = () => {
            const pattern = /(?:)/g;
            pattern.exec = function (source) {
                quoteLead.lastIndex = this.lastIndex;
                for (let lead; (lead = quoteLead.exec(source));) {
                    const next = quoteLead.lastIndex;
                    const match = readQuotedText(source, lead);
                    if (match) {
                        this.lastIndex = match.index + match[0].length;
                        return match;
                    }
                    quoteLead.lastIndex = next;
                }
                this.lastIndex = 0;
                return null;
            };
            return pattern;
        };
        // The same in the text of a quoted div.
        const textInQuotedDiv = () => {
            const pattern = /(?:)/g;
            pattern.readsContext = true;
            pattern.exec = function (text) {
                const place = carveBlocks.placeOf(text);
                quoteLead.lastIndex = this.lastIndex;
                for (let lead; place && (lead = quoteLead.exec(text));) {
                    const { index } = lead;
                    const next = quoteLead.lastIndex;
                    const match = readQuotedText(place.source, Object.assign([lead[0]], { index: place.start + index }));
                    if (match && index + match[0].length <= text.length) {
                        this.lastIndex = index + match[0].length;
                        return Object.assign(match, { index, input: text });
                    }
                    quoteLead.lastIndex = next;
                }
                this.lastIndex = 0;
                return null;
            };
            return pattern;
        };
        // Prism tokenizes a match right after its rule finds it.
        carveBlocks.quoted = { text: '', length: 0 };
        const quotedMark = /(?:)/g;
        quotedMark.readsContext = true;
        quotedMark.exec = function (source) {
            if (this.lastIndex > 0 || source !== carveBlocks.quoted.text) return null;
            this.lastIndex = carveBlocks.quoted.length;
            return Object.assign([source.slice(0, carveBlocks.quoted.length)], { index: 0, input: source });
        };
        // The code over several lines that starts last before `at`, if it ends behind it.
        const codeAt = (source, at) => {
            const scan = blockScan(source);
            scan.codeSpans ??= carveBlocks.codeLines.flatMap(({ pattern }) => {
                const spans = [];
                pattern.lastIndex = 0;
                for (let match; (match = pattern.exec(source));) spans.push([match.index, match.index + match[0].length]);
                return spans;
            }).sort(([a], [b]) => a - b);
            scan.codeStarts ??= scan.codeSpans.map(([start]) => start);
            const span = scan.codeSpans[firstAtOrAfter(scan.codeStarts, at) - 1];
            return span && span[1] > at ? span : [Infinity, -1];
        };
        // Whether a description line stands below a term, whose text it then is and keeps plain.
        const describesTerm = (source, at, text) => {
            if (!/^\uFEFF?: /.test(text)) return false;
            for (let line = previousLine(source, at), n = 0; line !== -1 && n < 64; line = previousLine(source, line), n++) {
                const above = lineText(source, line);
                if (/^[ \t]*$/.test(above)) return true;
                if (/^\uFEFF?:: /.test(above)) return !blockScan(source).textLines.has(line);
            }
            return true;
        };
        carveBlocks.codeAt = codeAt;
        const lineEndAfter = (source, at) => at + /[^\r\n]*/y.exec(source.slice(at))[0].length;
        const lazyPattern = (candidate) => {
            const pattern = /(?:)/g;
            pattern.exec = function (source) {
                candidate.lastIndex = this.lastIndex;
                for (let match; (match = candidate.exec(source));) {
                    const { marks, textLines } = blockScan(source);
                    const [from, to] = codeAt(source, candidate.lastIndex);
                    if (from < match.index) continue;
                    const quote = /^\uFEFF?[ \t]*(?=>)/.exec(match[0]);
                    if (quote ? !marks.has(match.index + quote[0].length) : textLines.has(match.index) && !describesTerm(source, match.index, match[0])) {
                        if (to > candidate.lastIndex) match[0] = source.slice(match.index, lineEndAfter(source, to));
                        this.lastIndex = match.index + match[0].length;
                        return match;
                    }
                }
                this.lastIndex = 0;
                return null;
            };
            return pattern;
        };
        const carve = Prism.languages.carve;
        // All the lines of a heading are its text.
        carve.title = { ...carve.title, inside: { ...carve.title.inside, code: carveBlocks.codeLines.map((rule) => ({ pattern: RegExp(rule.pattern.source), greedy: true })) } };
        const inline = {
            'line-comment': { pattern: /(^|[ \t])%%[^\r\n]*/, lookbehind: true, alias: 'comment' },
            ...Object.fromEntries(Object.entries(carve.title.inside).filter(([key]) => key !== 'punctuation' && key !== 'comment-line')),
        };
        const entries = Object.entries(carve);
        entries.splice(entries.findIndex(([key]) => key === 'blockquote'), 0, ['code-lines', carveBlocks.codeLines], ['lazy-line', [
            // An attribute line stays plain text: no block or span takes it.
            { pattern: lazyPattern(/^\uFEFF?[ \t]*\{(?=[ \t]*[.#:A-Za-z])[^{}\r\n]*\}[ \t]*$/gm), greedy: true },
            { pattern: quotedTextPattern(), greedy: true, alias: 'blockquote', inside: { 'punctuation': { pattern: quotedMark, greedy: true }, ...inline } },
            { pattern: lazyPattern(/^\uFEFF?[ \t]*(?:>(?= |$)|:: ?(?=\S)|: (?=\S)|\{\{ )[^\r\n]*/gm), greedy: true, inside: inline },
        ]]);
        for (const key of Object.keys(carve)) delete carve[key];
        Object.assign(carve, Object.fromEntries(entries));
        for (const rule of carve.blockquote.filter(({ inside }) => 'div-delimiter' in inside && 'list' in inside)) {
            notePlace(rule);
            rule.inside = { 'lazy-line': { ...carve['lazy-line'][1], alias: undefined, pattern: textInQuotedDiv() }, ...rule.inside };
        }
        // The fences of the block scan go before the spans that reach over quote lines.
        const quote = carve.blockquote;
        const [fences] = quote.splice(quote.findIndex(({ inside }) => inside?.['opener-prefix']), 1);
        const isSpan = ({ inside }) => Object.keys(inside)[0] === 'math';
        quote.splice(quote.findIndex((rule) => isSpan(rule) || 'definition-term' in rule.inside), 0, fences);
        carveBlocks.leavesQuotedText = (source, start, end) => leavesText(source, start, end) || passesTextQuote(source, start, end);
        quote.filter(isSpan).forEach((rule) => gateRule(rule, carveBlocks.leavesQuotedText));
        // A fence behind a nested marker cuts the text that the list rule reads.
        for (const { inside } of [].concat(carve.div, carve['definition-list'])) {
            if ('title' in inside) inside.title = carve.title;
            const rules = Object.entries(inside);
            rules.splice(rules.findIndex(([key]) => key === 'list') + 1, 0, ['item-marker', carve['item-marker']]);
            if ('blockquote' in inside) rules.splice(rules.findIndex(([key]) => key === 'blockquote'), 0, ['code-lines', carveBlocks.codeLines]);
            for (const key of Object.keys(inside)) delete inside[key];
            Object.assign(inside, Object.fromEntries(rules));
        }
    }
    // A quoted line and a table row hold the whole inline set a heading does (C2-B-147, C2-B-169).
    {
        const carve = Prism.languages.carve;
        const canon = Object.keys(carve.title.inside);
        const added = ['math', 'literal', 'raw-inline', 'image', 'reference-image', 'inline-footnote', 'footnote', 'citation',
            'cross-ref', 'url', 'span-empty-attrs', 'extension', 'span', 'critic-comment', 'inserted', 'deleted', 'tag',
            'mention', 'symbol', 'operator-text', 'typography'];
        const complete = (set) => {
            if (!set || !('bold' in set)) return;
            const keys = Object.keys(set);
            for (const name of added) {
                if (keys.includes(name)) continue;
                const next = canon.slice(canon.indexOf(name) + 1).find((key) => keys.includes(key));
                keys.splice(next === undefined ? keys.length : keys.indexOf(next), 0, name);
            }
            const entries = keys.map((key) => [key, key in set ? set[key] : carve.title.inside[key]]);
            for (const key of Object.keys(set)) delete set[key];
            Object.assign(set, Object.fromEntries(entries));
        };
        for (const rule of carve.blockquote) complete(rule.inside);
        for (const { inside } of [].concat(carve.table, carve['table-continuation'])) {
            complete(inside);
            // An image in a link keeps its own colors.
            // Its text keeps the comments and attributes that the cell reads.
            inside.url = carve.title.inside.url.map((rule) => {
                if (!rule.inside) return rule;
                const text = rule.inside['link-text'];
                const held = { ...text, inside: { comment: inside.comment, ...text.inside } };
                const at = Object.keys(held.inside).indexOf('bold-italic');
                const rules = Object.entries(held.inside);
                rules.splice(at, 0, ['attributes', inside.attributes]);
                held.inside = Object.fromEntries(rules);
                return { ...rule, inside: { image: carve.title.inside.image, ...rule.inside, 'link-text': held } };
            });
        }
    }
    // A pipe outside code ends the cell, so no inline form reaches over it.
    {
        const carve = Prism.languages.carve;
        const own = /^(?:table-|row-|attributes|code$|escape$)/;
        const crossesCell = (text) => [...text.matchAll(/\\[^]|(`+)(?!`)(?:[^`]|(?<!`)(?!\1(?!`))`+)*?(?<!`)\1(?!`)|`+|\|/g)].some(([part]) => part === '|');
        // A `#` and a name up to the closing brace are an attribute block (C2-I-043).
        const COMMENTS = [['%}', /\{%/], ['#}', /\{#(?![\w-][^{}]*\})/]];
        const ENDS = { '%}': /%\}/g, '#}': /#\}/g, cell: /(?<!\\)[|\r\n]/g };
        // The first end at or behind `from`, kept so that many links of one line search once.
        const found = {};
        const nextFrom = (source, name, from) => {
            const last = found[name];
            if (last?.source === source && last.from <= from && from <= last.at) return last.at;
            ENDS[name].lastIndex = from;
            const at = ENDS[name].exec(source)?.index ?? Infinity;
            found[name] = { source, from, at };
            return at;
        };
        // The offset behind the label of a link and the bracket that opens its target.
        const labelEnd = (text) => {
            let depth = 0;
            for (let at = 0; at < text.length; at++) {
                if (text[at] === '\\') at++;
                else if (text[at] === '[') depth++;
                else if (text[at] === ']' && --depth === 0) return at + 2;
            }
            return text.length;
        };
        // Whether a footnote opener or a second opener keeps the text from being a link that the rule reads,
        // or a code span or a comment starts in it and ends behind it.
        const leavesLink = (source, start, end) => {
            const text = source.slice(start, end);
            // The destination holds all of these as text.
            const label = text.slice(0, labelEnd(text));
            if (/\[\^\]|\]\((?=[ \t])[^)]*\]\(/.test(label)) return true;
            for (const [close, opener] of COMMENTS) {
                const tail = label.slice(label.lastIndexOf(close) + 1);
                if (opener.test(tail) && nextFrom(source, close, end) < nextFrom(source, 'cell', end)) return true;
            }
            const runs = text.match(/`+/g) ?? [];
            for (let n = 0; n < runs.length; n++) {
                const pair = runs.indexOf(runs[n], n + 1);
                if (pair !== -1) n = pair;
                else if (RegExp('(?<!`)' + runs[n] + '(?!`)').test(source.slice(end))) return true;
            }
            return false;
        };
        for (const table of [].concat(carve.table, carve['table-continuation'])) {
            for (const [name, entry] of Object.entries(table.inside)) {
                if (own.test(name)) continue;
                const rules = [].concat(entry).map((rule) => {
                    const copy = rule instanceof RegExp ? { pattern: rule } : { ...rule };
                    gateRule(copy, (source, start, end) => crossesCell(source.slice(start, end)) || (name === 'url' && (source.startsWith('[^', start) || leavesLink(source, start, end))));
                    return copy;
                });
                table.inside[name] = Array.isArray(entry) ? rules : rules[0];
            }
        }
    }
    // C2-B-166: a line whose last pipe ends no row is a paragraph.
    visitRules(Prism.languages.carve, new Set(['table']), (rule) => gateRule(rule, (source, start) => {
        let line = start;
        while (line > 0 && !/[\r\n]/.test(source[line - 1])) line--;
        return !blockScan(source).rows.has(line);
    }));
    // The rules inside a heading, a term or a note see their own text only. A `>` there is text (C2-B-024).
    const passesComment = (source, start, end) => /\n[ \t]*%%(?!%)/.test(source.slice(start, end));
    visitRules(Object.entries(Prism.languages.carve).filter(([name]) => !carveBlocks.METADATA_RULES.has(name)).flatMap(([, rules]) => rules).map(({ inside }) => ({ inside })), new Set(['math', 'literal', 'raw-inline', 'code']),
        (rule) => gateRule(rule, passesComment));
    // Every inline set that reads a tag or emphasis reads an unattached block as one atom first.
    {
        const unattached = Prism.languages.carve['attributes-unattached'];
        const ahead = ['bold-italic', 'bold', 'italic', 'underline', 'strike', 'highlight', 'superscript', 'subscript', 'mention', 'tag'];
        const seen = new Set();
        const visit = (set) => {
            if (!set || typeof set !== 'object' || seen.has(set)) return;
            seen.add(set);
            for (const entry of Object.values(set)) {
                for (const rule of [].concat(entry)) if (rule && typeof rule === 'object' && rule.inside) visit(rule.inside);
            }
            const keys = Object.keys(set);
            const at = keys.findIndex((key) => ahead.includes(key));
            if (at === -1 || 'attributes-unattached' in set) return;
            const rest = keys.slice(at).map((key) => [key, set[key]]);
            for (const [key] of rest) delete set[key];
            set['attributes-unattached'] = unattached;
            for (const [key, value] of rest) set[key] = value;
        };
        visit(Prism.languages.carve);
    }
}

// C2-I-026: a braced comment counts as nothing for its neighbors. A bare
// delimiter glued through one to word characters on both sides, or a sigil
// glued to a word before it, forms nothing. The comment rule splits the text
// before the non-greedy emphasis rules run, so this greedy rule takes the
// delimiter first.
if (Prism?.languages.carve) {
    const comment = '\\{%(?:[^%]|%(?!\\})){0,4096}?%\\}';
    const word = '[\\p{L}\\p{N}]';
    const glued = {
        // Each branch starts on the delimiter: a greedy match cannot start in the comment token.
        pattern: RegExp('(?<=' + word + '(?:' + comment + ')+)(?:[*/_~=](?:' + comment + ')*(?=[\\p{L}\\p{N}])|[#@])'
            + '|(?<=' + word + ')[*/_~=](?:' + comment + ')+(?=[\\p{L}\\p{N}])', 'u'),
        greedy: true,
        inside: {},
    };
    // A quoted line holds its braced comments, also one running over a line break, so the comment does not end the quote.
    const quote = Prism.languages.carve.blockquote;
    const line = quote[quote.length - 1];
    quote.splice(quote.length - 1, 0, {
        pattern: RegExp(line.pattern.source.replace('>(?: [^\\r\\n]*)?$', '>(?= [^\\r\\n]*\\{%)(?: (?:' + comment + '|[^\\r\\n])*)?$'), 'm'),
        greedy: true,
        inside: Object.assign({ 'punctuation': line.inside.punctuation, 'comment': Prism.languages.carve.comment }, line.inside),
    });
    const seen = new WeakSet();
    const visit = (grammar) => {
        if (!grammar || typeof grammar !== 'object' || seen.has(grammar)) return;
        seen.add(grammar);
        const entries = Object.entries(grammar);
        for (const [, rules] of entries) {
            for (const rule of [].concat(rules)) {
                if (rule && rule.inside) visit(rule.inside);
            }
        }
        const braced = [].concat(grammar.comment ?? []).find((rule) => rule?.pattern?.source.includes('\\{%'));
        if (!braced || 'glued-delimiter' in grammar) return;
        glued.inside.comment = braced;
        const inline = entries.findIndex(([key]) => ['bold-italic', 'bold', 'italic', 'underline', 'strike', 'highlight', 'mention', 'tag'].includes(key));
        entries.splice(inline === -1 ? entries.findIndex(([key]) => key === 'comment') : inline, 0, ['glued-delimiter', glued]);
        for (const key of Object.keys(grammar)) delete grammar[key];
        Object.assign(grammar, Object.fromEntries(entries));
    };
    visit(Prism.languages.carve);
}

// Snippets (C2-B-236, C2-I-128): a definition's value is paragraph inline
// content, and every inline set reads a use ahead of the include directive or,
// without one, right after its verbatim and comment rules.
if (Prism?.languages.carve) {
    const carve = Prism.languages.carve;
    const definition = carve['snippet-definition'].inside;
    const paragraph = [].concat(carve['lazy-line']).find((rule) => rule.inside && 'bold' in rule.inside).inside;
    definition['snippet-value'].inside = paragraph;
    const blocks = [].concat(carve.attributes);
    for (const rule of definition.attributes) rule.inside = blocks[blocks.length - 1].inside;
    const verbatim = ['comment-line', 'line-comment', 'comment', 'math', 'literal', 'raw-inline', 'code'];
    const claimers = ['image', 'reference-image', 'inline-footnote', 'footnote', 'citation', 'cross-ref', 'url', 'span-empty-attrs',
        'extension', 'span', 'critic-comment', 'inserted', 'deleted', 'attributes', 'attributes-unattached', 'glued-delimiter', 'tag',
        'bold-italic', 'forced-bold', 'forced-italic', 'forced-underline', 'forced-strike', 'bold', 'italic', 'underline', 'strike',
        'highlight', 'superscript', 'subscript', 'mention', 'symbol', 'operator-text', 'typography'];
    const rules = [['snippet-use', carve['snippet-use']], ['snippet-use-blocks', carve['snippet-use-blocks']]];
    const seen = new Set();
    const visit = (set) => {
        if (!set || typeof set !== 'object' || seen.has(set)) return;
        seen.add(set);
        for (const entry of Object.values(set)) {
            for (const rule of [].concat(entry)) if (rule && typeof rule === 'object' && rule.inside) visit(rule.inside);
        }
        if ('snippet-use' in set || !['include-directive', 'bold', 'code', 'url'].some((key) => key in set)) return;
        const keys = Object.keys(set);
        let at = keys.indexOf('include-directive');
        if (at === -1) {
            const first = keys.findIndex((key) => claimers.includes(key));
            const last = keys.reduce((found, key, i) => (verbatim.includes(key) ? i : found), -1);
            at = Math.max(first === -1 ? keys.length : first, last + 1);
        }
        const entries = keys.map((key) => [key, set[key]]);
        entries.splice(at, 0, ...rules);
        for (const key of keys) delete set[key];
        Object.assign(set, Object.fromEntries(entries));
    };
    visit(carve);
}

// Prism reads the whole text again for each token that a later rule takes back. So the
// rules here leave alone what a later rule of their set is known to match.
if (Prism?.languages.carve) {
    const { blockScan, firstAtOrAfter } = carveBlocks;
    // The ranges that the rules match in a text, in order.
    const claimsOf = (rules) => {
        const scans = new WeakMap();
        const patterns = rules.map(({ pattern }) => (Object.hasOwn(pattern, 'exec') ? pattern : RegExp(pattern.source, pattern.flags.replace('g', '') + 'g')));
        return (source) => {
            const scan = blockScan(source);
            if (!scans.has(scan)) {
                const { lastEntry, quoted, place } = carveBlocks;
                const ranges = [];
                for (const pattern of patterns) {
                    pattern.lastIndex = 0;
                    for (let match; (match = pattern.exec(source));) {
                        ranges.push([match.index, match.index + match[0].length]);
                        if (match[0] === '') pattern.lastIndex++;
                    }
                }
                Object.assign(carveBlocks, { lastEntry, quoted, place });
                ranges.sort(([a], [b]) => a - b);
                scans.set(scan, { starts: ranges.map(([start]) => start), ends: ranges.map(([, end]) => end) });
            }
            return scans.get(scan);
        };
    };
    const leaving = (rule, claims) => {
        const inner = Object.hasOwn(rule.pattern, 'exec') ? rule.pattern : RegExp(rule.pattern.source, rule.pattern.flags.replace('g', '') + 'g');
        const pattern = RegExp(inner.source, inner.flags);
        pattern.exec = function (source) {
            inner.lastIndex = this.lastIndex;
            let match;
            while ((match = inner.exec(source))) {
                const { starts, ends } = claims(source);
                const end = ends[firstAtOrAfter(starts, match.index + 1) - 1];
                if (!(end > match.index)) break;
                inner.lastIndex = end;
            }
            this.lastIndex = inner.lastIndex;
            return match;
        };
        return { ...rule, pattern };
    };
    const { carve } = Prism.languages;
    const rulesOf = (entry) => [].concat(entry);
    const entries = claimsOf(rulesOf(carve['definition-list']).slice(0, 1));
    const lines = claimsOf(carve['lazy-line']);
    const left = {
        title: rulesOf(carve.title).map((rule) => leaving(rule, entries)),
        'item-marker': rulesOf(carve['item-marker']).map((rule) => leaving(rule, entries)),
        'code-lines': carve['code-lines'].map((rule) => leaving(rule, lines)),
    };
    // An entry that starts at a lazy line or in code is none; any other takes the lazy lines below its first.
    const code = claimsOf(left['code-lines']);
    const entriesBelow = (source) => {
        const { starts, ends } = entries(source);
        const lazy = new Set(lines(source).starts);
        const spans = code(source);
        const own = starts.map((start, n) => n).filter((n) => !lazy.has(starts[n]) && !(spans.ends[firstAtOrAfter(spans.starts, starts[n] + 1) - 1] > starts[n]));
        return { starts: own.map((n) => starts[n] + 1), ends: own.map((n) => ends[n]) };
    };
    const belowEntry = (source) => (blockScan(source).belowEntry ??= entriesBelow(source));
    const seen = new Set();
    const visit = (set) => {
        if (!set || typeof set !== 'object' || seen.has(set)) return;
        seen.add(set);
        for (const entry of Object.values(set)) {
            for (const rule of rulesOf(entry)) if (rule && typeof rule === 'object' && rule.inside) visit(rule.inside);
        }
        if (!('definition-list' in set)) return;
        for (const name of ['title', 'item-marker']) if (set[name] === carve[name] && set !== carve) set[name] = left[name];
    };
    visit(carve);
    Object.assign(carve, left);
    // One quote rule reads a text line of `quotedText` with the lines above it, unless the first of
    // them is such a line too. What it then does not take is read right behind it.
    const at = carve.blockquote.findIndex(({ pattern }) => pattern.source.includes('{0,64}?(?:\\r\\n|\\r(?!\\n)|\\n)[ \\t]*>(?!\\2 >)'));
    const quotedText = carve['lazy-line'][1];
    // It may run to the end of the quote, so it is judged first without the lines below its marker line.
    const { pattern: whole } = carve.blockquote[at];
    const textLines = claimsOf([quotedText]);
    // Code over several lines stays whole: the match ends above the text line in which it starts.
    const beforeCode = (source, match) => {
        const [from, to] = carveBlocks.codeAt(source, match.index + match[0].length);
        if (to === -1) return match;
        const { starts } = textLines(source);
        const line = starts[firstAtOrAfter(starts, from + 1) - 1];
        if (!(line > match.index) || /[\r\n]/.test(source.slice(line, from))) return match;
        match[0] = source.slice(match.index, line).replace(/(?:\r\n|\r|\n)$/, '');
        return match;
    };
    const start = leaving({ pattern: RegExp(whole.source.slice(0, -carveBlocks.quotedLines.length), whole.flags) }, textLines).pattern;
    const reader = Object.hasOwn(whole, 'exec') ? whole : RegExp(whole.source, start.flags);
    const pattern = RegExp(whole.source, start.flags);
    pattern.exec = function (source) {
        start.lastIndex = this.lastIndex;
        for (let found; (found = start.exec(source));) {
            if (carveBlocks.leavesQuotedText(source, found.index, start.lastIndex)) {
                start.lastIndex = found.index + 1;
                continue;
            }
            reader.lastIndex = found.index;
            const match = reader.exec(source);
            if (!match || match.index === found.index) {
                if (match) beforeCode(source, match);
                this.lastIndex = match ? match.index + match[0].length : 0;
                return match;
            }
            start.lastIndex = match.index;
        }
        this.lastIndex = 0;
        return null;
    };
    carve.blockquote[at] = { ...carve.blockquote[at], pattern };
    carve['lazy-line'] = carve['lazy-line'].map((rule) => leaving(rule, rule === quotedText ? claimsOf([{ pattern }]) : belowEntry));
    carve.blockquote.splice(at + 1, 0, { ...quotedText, alias: 'lazy-line' });
}

if (Prism?.languages.carve) {
    Prism.languages.crv = Prism.languages.carve;
    Prism.languages.carvemd = Prism.languages.carve;
}

/*
 * C2-B-172 to C2-B-174: a `^` cell joins the cell above it in the same table head, body
 * or foot, unless a `<` joined that one to its neighbor. The reader returns the
 * row of the line at `start`, or null. Its `joined` holds the offsets of the marks
 * that join and its `pipes` those that start or end a cell. `blockScan` gives the rows
 * of a text and their tables by the line starts. Keep this function identical in prism/carve.js and highlightjs/carve.js.
 */
function spanRowReader(blockScan) {
    const block = '\\{(?:"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|[^{}"\'])*\\}';
    // An unquoted value may hold an opening brace, and it ends at a blank, a quote, a pipe or the closing brace.
    const rowBlock = '\\{(?:"(?:\\\\[^]|[^"\\\\])*"|\'(?:\\\\[^]|[^\'\\\\])*\'|=[^ \\t"\'}|\\\\]*(?=[ \\t"\'}])|[^{}"\'=|])*\\}';
    const marker = '(?:[-*]|\\d+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})[.)]|\\.)(?:' + block + '|(?!' + block + ')\\{[^{}]*\\})?(?= )(?: +\\[[ xX\\-_>\\/!?]\\](?= ))?';
    // A description and a footnote hold rows as an item does.
    const opener = '(?:' + marker + '|\\[\\^(?:[^\\[\\]\\\\]|\\\\.)+\\]:(?= )|:(?= ))';
    const rowPrefix = RegExp('^\\uFEFF?[ \\t]*(?:(?:>|' + opener + ')[ \\t]*)*(?=[|+])');
    const markers = RegExp(opener, 'g');
    const comment = /^\uFEFF?[ \t]*(?:>[ \t]*)*%%(?!%)(?![ \t]*#(?:region|endregion)\b)/;
    const cellHead = RegExp('^(=(?=[ \\t{|<>?~]|$))?(?:' + rowBlock + ')*');
    const rowEnd = RegExp('^[ \\t]*(?:' + rowBlock + '[ \\t]*)*(?:%%[^|]*)?$');
    const attribute = '(?:[.#][\\w-]+|:[\\w-]*|[A-Za-z_][\\w-]*(?:=(?:"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|[^\\s"\'{}|\\\\]+))?)';
    const attributes = RegExp('^(\\uFEFF?[ \\t]*(?:>[ \\t]*)*)((?:(?:' + marker + '|:) +)*)(?:\\{ *' + attribute + '(?:[ \\t]+' + attribute + ')* *\\})+[ \\t]*$');
    // Text above the attribute lines takes them into its paragraph, also behind lines that interrupt none.
    const opensBlock = /^\uFEFF?[ \t]*(?:>[ \t]*)*(?:$|:::|`{3,}|~{3,}|%{3,}|\*{3,}[ \t]*$|%%[ \t]*#(?:region|endregion)\b|\+[ \t]*$|\|.*\|[ \t]*(?:\{[^{}]*\}[ \t]*)*$)/;
    const interruptsNone = /^\uFEFF?[ \t]*(?:>[ \t]*)*(?:(?:#{1,6}|={1,6}|::) +\S|\*\[[^\]]+\]: +\S|\[(?!\^)[^\]]+\]: +\S|\{\$[^}]*\}: +\S|\{\{ .*\}\}[ \t]*$)/;
    const readRow = (line, start) => {
        const prefix = rowPrefix.exec(line);
        if (!prefix) return null;
        const first = prefix[0].length;
        const items = [...prefix[0].matchAll(markers)];
        const cells = [];
        const pipes = new Set([start + first]);
        let from = first + 1;
        for (const { 0: part, index: offset } of line.slice(first).matchAll(/\\[^]|(`+)(?!`)(?:[^]*?[^`])?\1(?!`)|`+|\|/g)) {
            const index = first + offset;
            if (part !== '|' || !offset) continue;
            const text = line.slice(from, index);
            const [head, header] = cellHead.exec(text);
            const content = text.slice(head.length).trim();
            cells.push({ header, content, at: start + from + text.indexOf(content, head.length) });
            pipes.add(start + index);
            from = index + 1;
            // A pipe in a value of the row's attributes ends no cell.
            if (/[ \t{%]/.test(line[from] ?? ' ') && rowEnd.test(line.slice(from))) break;
        }
        if (!cells.length || !rowEnd.test(line.slice(from))) return null;
        return {
            cells, pipes, first, quotes: prefix[0].replace(markers, '').split('>').length, continues: line[first] === '+',
            item: items.at(-1)?.index ?? -1, opensItem: items.length > 0, joined: new Set(), open: [],
        };
    };
    // The attributes on the lines above the table.
    const attributesAbove = (text, start, quotes) => {
        const runs = [];
        let passed = false;
        for (let end = start; end > 0;) {
            end -= text[end - 1] === '\n' && text[end - 2] === '\r' ? 2 : 1;
            let at = end;
            while (at > 0 && text[at - 1] !== '\n' && text[at - 1] !== '\r') at--;
            const line = text.slice(at, end);
            end = at;
            if (comment.test(line)) continue;
            if (interruptsNone.test(line)) {
                if (!runs.length) return [];
                passed = true;
                continue;
            }
            const attrs = attributes.exec(line);
            if (passed && attrs) continue;
            if (!attrs || attrs[1].split('>').length !== quotes) {
                if (!opensBlock.test(line)) return [];
                break;
            }
            runs.unshift(line.slice(attrs[1].length + attrs[2].length));
            if (attrs[2]) break;
        }
        return runs.join('').match(/(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s{}"'])+/g) ?? [];
    };
    const valueOf = (items, key) => items.filter((item) => item === key || item.startsWith(key + '=')).at(-1)?.slice(key.length + 1).replace(/^(["'])(.*)\1$/, '$2');
    // An empty count is 1 (C2-B-210).
    const countOf = (value) => (/^\d*$/.test(value ?? 'none') ? Number(value || 1) : undefined);
    // The rows of each body (C2-B-230), or undefined where a value is invalid.
    const bodiesOf = (items) => {
        const [rows, headers, columns] = ['body-rows', 'body-header-rows', 'body-header-cols'].map((key) => valueOf(items, key)?.split(',').map((entry) => entry.trim()));
        if (!rows || (rows.length === 1 && rows[0] === '')) return rows && !headers?.join('') && !columns?.join('') ? [] : undefined;
        if (![...rows, ...(headers ?? [])].every((entry) => /^\d+$/.test(entry)) || !(columns ?? []).every((entry) => /^\d*$/.test(entry))) return undefined;
        if ([headers, columns].some((list) => list && list.length !== rows.length)) return undefined;
        return rows.map((count, i) => Number(count) + Number(headers?.[i] ?? 0));
    };
    const tableAt = (text, start, items) => {
        const { rows, tables } = blockScan(text);
        const size = tables.get(start)?.filter((line) => text[rows.get(line)] !== '+').length ?? 0;
        const footRows = countOf(valueOf(items, 'footer-rows')) ?? 0;
        return { headRows: countOf(valueOf(items, 'header-rows')), footRows, foot: size - footRows, bodies: bodiesOf(items), ends: null, passed: 0 };
    };
    // The group of a row below the head: the foot, or the number of its body.
    const groupBelowHead = (table, index) => {
        if (!table.ends) {
            // This row is the first below the head. Bodies that do not fill the rows up to the foot count as one.
            let end = index;
            const ends = (table.bodies ?? []).map((count) => (end += count));
            table.ends = end === Math.max(index, table.foot) ? ends : [];
        }
        if (index >= table.foot) return 'foot';
        // The rows come in order, so each body is passed once.
        while (table.ends[table.passed] <= index) table.passed++;
        return table.passed;
    };
    const join = (row, above, text, start) => {
        if (above && (above.text || row.opensItem || row.quotes !== above.quotes || row.first <= above.item)) above = null;
        if (above) row.item = above.item;
        if (row.continues) {
            // Without a row above it the line is paragraph text.
            row.text ||= !above;
            row.group = above?.group;
            row.index = above?.index ?? 0;
            row.table = above?.table;
            // Shared with the row above, as a copy per line would grow with the square of the table.
            row.open = above?.open ?? [];
            row.cells.forEach((cell, i) => { row.open[i] ??= true; });
            return;
        }
        row.index = above ? above.index + 1 : 0;
        row.table = above ? above.table : tableAt(text, start, row.opensItem ? [] : attributesAbove(text, start, row.quotes));
        // A mark that joins adds no cell to the row (C2-B-174).
        const joins = ({ content }, i) => (content === '^' && above?.open[i]) || (content === '<' && i > 0);
        const { headRows, foot, footRows, bodies } = row.table;
        const inHead = headRows === undefined
            ? (!above || above.group === 'head') && row.cells.some((cell) => cell.header) && row.cells.every((cell, i) => cell.header || joins(cell, i))
                // C2-B-187: without a body the head ends above the foot.
                && !(bodies?.length === 0 && footRows > 0 && foot >= 0 && row.index >= foot)
            : row.index < headRows;
        row.group = inHead ? 'head' : groupBelowHead(row.table, row.index);
        row.cells.forEach(({ content, at }, i) => {
            row.open[i] = true;
            if (content === '^' && above?.open[i] && above.group === row.group) row.joined.add(at);
            else if (content === '<' && i > 0 && !(row.cells[i - 1].content === '^' && row.joined.has(row.cells[i - 1].at))) {
                row.joined.add(at);
                row.open[i - 1] = row.open[i] = false;
            }
        });
    };
    let source;
    const rows = new Map();
    return (text, start) => {
        if (text !== source) {
            source = text;
            rows.clear();
        }
        const pending = [];
        let row = null;
        for (let at = start; ;) {
            if (rows.has(at)) {
                row = rows.get(at);
                break;
            }
            let end = at;
            while (end < text.length && text[end] !== '\n' && text[end] !== '\r') end++;
            const line = text.slice(at, end);
            const read = readRow(line, at);
            if (read) {
                read.text = !blockScan(text).rows.has(at);
                pending.push([at, read]);
            }
            if (at === 0 || read?.opensItem || (!read && !(pending.length && comment.test(line)))) break;
            at -= text[at - 1] === '\n' && text[at - 2] === '\r' ? 2 : 1;
            while (at > 0 && text[at - 1] !== '\n' && text[at - 1] !== '\r') at--;
        }
        for (const [at, next] of pending.reverse()) {
            join(next, row, text, at);
            rows.set(at, next);
            row = next;
        }
        return row;
    };
}

if (Prism?.languages.carve) {
    const carve = Prism.languages.carve;
    const readSpanRow = spanRowReader(carveBlocks.blockScan);
    // The rules see one row at a time, so the marks that join nothing are read with the whole document.
    Prism.hooks.add('after-tokenize', (env) => {
        if (env.grammar !== carve || !/[<^][ \t]*\|/.test(env.code)) return;
        let offset = 0;
        let start = 0;
        const visit = (tokens) => tokens.forEach((token, i) => {
            const text = typeof token === 'string' ? token : token.content;
            if (Array.isArray(text)) {
                visit(text);
                return;
            }
            if (typeof text !== 'string') {
                visit([text]);
                return;
            }
            if (token.type === 'table-span' && !(readSpanRow(env.code, start)?.joined.has(offset + text.length - 1))) tokens[i] = text;
            const lineEnd = Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r'));
            offset += text.length;
            if (lineEnd !== -1) start = offset - text.length + lineEnd + 1;
        });
        visit(env.tokens);
    });
}

// A row on the line of a list, description or quote marker (C2-B-166), read from its first pipe as one at the start of a line is.
if (Prism?.languages.carve) {
    const { carve } = Prism.languages;
    const { table } = carve;
    const { blockScan, firstAtOrAfter } = carveBlocks;
    const row = RegExp(table.pattern.source.replace(/^.*?(?=\\\|)/, ''), 'my');
    // The offsets of the first pipes behind a prefix that `prefix` accepts.
    const rowsBehind = (prefix, inEntry) => {
        const memo = { source: null, entry: null, pipes: [] };
        return (source) => {
            // The token of an entry is read with the text around it.
            const entry = inEntry && carveBlocks.lastEntry?.text === source ? carveBlocks.lastEntry : null;
            if (memo.source === source && memo.entry === entry) return memo.pipes;
            const whole = entry ? entry.source : source;
            const base = entry ? entry.base : 0;
            const scan = source.includes('|') ? blockScan(whole) : { rows: new Map() };
            const { marks } = scan;
            // Shared by the entries of a document, in order.
            const { starts, firsts } = (scan.rowOffsets ??= { starts: [...scan.rows.keys()], firsts: [...scan.rows.values()] });
            // A `>` in a task box or an attribute value is no quote marker.
            const prefixOf = (start, pipe) => whole.slice(start, pipe).replace(/>/g, (mark, at) => (marks.has(start + at) ? mark : '_'));
            const pipes = [];
            for (let n = firstAtOrAfter(firsts, base); firsts[n] < base + source.length; n++) {
                if (prefix.test(prefixOf(starts[n], firsts[n]))) pipes.push(firsts[n] - base);
            }
            return Object.assign(memo, { source, entry, pipes }).pipes;
        };
    };
    const rowRule = (prefix, inEntry = false) => {
        const pipesOf = rowsBehind(prefix, inEntry);
        const pattern = /(?:)/g;
        pattern.readsEntry = inEntry;
        pattern.exec = function (source) {
            const pipes = pipesOf(source);
            for (let n = firstAtOrAfter(pipes, this.lastIndex); n < pipes.length; n++) {
                row.lastIndex = pipes[n];
                const match = row.exec(source);
                if (match) {
                    this.lastIndex = row.lastIndex;
                    return match;
                }
            }
            this.lastIndex = 0;
            return null;
        };
        return { ...table, pattern };
    };
    const rules = [table, rowRule(/^[^>]*(?:[^\uFEFF \t|+>:][ \t]+|\]:[ \t]+)$/)];
    const behindQuote = rowRule(/>/);
    const inDescription = rowRule(/:[ \t]+(?:[^>]*[ \t])?$/, true);
    const seen = new Set();
    const visit = (set) => {
        if (!set || typeof set !== 'object' || seen.has(set)) return;
        seen.add(set);
        for (const [name, entry] of Object.entries(set)) {
            if (!carveBlocks.METADATA_RULES.has(name)) [].concat(entry).forEach((rule) => visit(rule?.inside));
        }
        if (set.table === table) set.table = rules;
        else if (set.table?.lookbehind) set.table = [set.table, behindQuote];
        else if ('definition-term' in set && !('table' in set)) {
            const entries = Object.entries(set);
            entries.splice(entries.findIndex(([key]) => key === 'definition-term') + 1, 0, ['table', inDescription]);
            for (const key of Object.keys(set)) delete set[key];
            Object.assign(set, Object.fromEntries(entries));
        }
    };
    visit(carve);
}

// The span that starts first is the code span, whatever the length of its run. As two rules,
// spans of one and of three backticks would take each other's tokens back.
if (Prism?.languages.carve) {
    const { carve } = Prism.languages;
    for (const name of ['code-lines', 'code']) {
        const rules = [].concat(carve[name]);
        const patterns = rules.map(({ pattern }) => (Object.hasOwn(pattern, 'exec') ? pattern : RegExp(pattern.source, pattern.flags.replace('g', '') + 'g')));
        const first = /(?:)/g;
        const memo = { source: null, next: [] };
        first.exec = function (source) {
            const from = this.lastIndex;
            if (memo.source !== source) memo.next = [];
            memo.source = source;
            let best = null;
            patterns.forEach((pattern, n) => {
                const kept = memo.next[n];
                // The match found from an earlier offset is still ahead.
                if (!kept || from < kept.from || (kept.match && kept.match.index < from)) {
                    pattern.lastIndex = from;
                    memo.next[n] = { from, match: pattern.exec(source) };
                }
                const { match } = memo.next[n];
                if (match && (!best || match.index < best.index)) best = match;
            });
            this.lastIndex = best ? best.index + best[0].length : 0;
            return best && Object.assign([...best], { index: best.index, input: source });
        };
        carve[name] = [{ ...rules[0], pattern: first }];
        Prism.hooks.add('after-tokenize', (env) => {
            if (env.grammar === carve) Object.assign(memo, { source: null, next: [] });
        });
    }
}

// When a rule takes back a token of an earlier rule, Prism runs every rule before it again from there,
// and each that matches nothing near reads the text to its end. So a greedy rule keeps what it found:
// the first match from an offset is also the first from any offset between the two. The last rules
// built must be in the grammar by now. `Prism.highlight` lets the matches go at its end; after a bare
// `Prism.tokenize`, each rule holds those of the last texts.
if (Prism?.languages.carve) {
    const KEPT_TEXTS = 4;
    const SHORT = 512;
    const lists = [];
    const keepsMatches = (pattern) => {
        const flags = pattern.global ? pattern.flags : pattern.flags + 'g';
        const inner = Object.hasOwn(pattern, 'exec') ? pattern : RegExp(pattern.source, flags);
        const texts = [];
        lists.push(texts);
        const foundIn = (source) => {
            // Two entries of one text may stand in different containers.
            const entry = pattern.readsEntry ? carveBlocks.lastEntry : null;
            const at = texts.findIndex((text) => text.entry === entry && text.source === source);
            const text = at === -1 ? { source, entry, from: [], at: [], matches: [], none: Infinity } : texts[at];
            if (at !== 0) {
                if (at !== -1) texts.splice(at, 1);
                texts.unshift(text);
                texts.length = Math.min(texts.length, KEPT_TEXTS);
            }
            // An equal string of its own would be compared to its end on every call.
            text.source = source;
            return text;
        };
        const kept = RegExp(pattern.source, flags);
        kept.exec = function (source) {
            const from = this.lastIndex;
            if (source.length < SHORT) {
                inner.lastIndex = from;
                const match = inner.exec(source);
                this.lastIndex = inner.lastIndex;
                return match;
            }
            const text = foundIn(source);
            if (from >= text.none) {
                this.lastIndex = 0;
                return null;
            }
            let n = carveBlocks.firstAtOrAfter(text.at, from);
            if (!(text.from[n] <= from)) {
                const { lastEntry, quoted, place } = carveBlocks;
                inner.lastIndex = from;
                const match = inner.exec(source);
                if (!match) {
                    text.none = from;
                    this.lastIndex = 0;
                    return null;
                }
                n = carveBlocks.firstAtOrAfter(text.at, match.index);
                // Only what the rule itself set, not what another entry left there.
                const read = {
                    ...(carveBlocks.lastEntry !== lastEntry && { lastEntry: carveBlocks.lastEntry }),
                    ...(carveBlocks.quoted !== quoted && { quoted: carveBlocks.quoted }),
                    ...(carveBlocks.place !== place && { place: carveBlocks.place }),
                };
                text.from.splice(n, text.at[n] === match.index ? 1 : 0, from);
                text.matches.splice(n, text.at[n] === match.index ? 1 : 0, { match, end: inner.lastIndex, read });
                if (text.at[n] !== match.index) text.at.splice(n, 0, match.index);
            }
            const { match, end, read } = text.matches[n];
            // What the rules inside the match read, and a copy, because Prism writes to it.
            Object.assign(carveBlocks, read);
            this.lastIndex = end;
            return Object.assign([...match], { index: match.index, input: source });
        };
        return kept;
    };
    const kept = new Map();
    const seen = new Set();
    const visit = (set) => {
        if (!set || typeof set !== 'object' || seen.has(set)) return;
        seen.add(set);
        for (const rule of Object.values(set).flat()) {
            if (!rule || typeof rule !== 'object' || rule instanceof RegExp || seen.has(rule)) continue;
            seen.add(rule);
            if (rule.greedy && !rule.pattern.readsContext) {
                if (!kept.has(rule.pattern)) kept.set(rule.pattern, keepsMatches(rule.pattern));
                rule.pattern = kept.get(rule.pattern);
            }
            visit(rule.inside);
        }
    };
    const { carve } = Prism.languages;
    visit(carve);
    Prism.hooks.add('after-tokenize', (env) => {
        if (env.grammar === carve) lists.forEach((texts) => texts.splice(0));
    });
}

// A lone CR is not a line end (C2-B-010), but `^`, `$` and `.` of a JS regex
// read it as one. The rules see the text with each lone CR replaced by a control
// character that the text does not hold; the tokens get the CR back.
if (Prism?.languages.carve) {
    const carve = Prism.languages.carve;
    const texts = new WeakMap();
    Prism.hooks.add('before-tokenize', (env) => {
        if (env.grammar !== carve || !/\r(?!\n)/.test(env.code)) return;
        const mark = '\x01\x02\x03\x04\x05\x06\x07\x0E\x0F\x10\x11\x12\x13\x14\x15\x16\x17'.split('').find((char) => !env.code.includes(char));
        if (!mark) return;
        texts.set(env, { raw: env.code, mark });
        env.code = env.code.replace(/\r(?!\n)/g, mark);
    });
    // Last of the grammar's hooks: the ones above read the masked text.
    Prism.hooks.add('after-tokenize', (env) => {
        const text = texts.get(env);
        if (!text) return;
        texts.delete(env);
        env.code = text.raw;
        let offset = 0;
        const restore = (token) => {
            if (typeof token === 'string') {
                offset += token.length;
                return token.replaceAll(text.mark, '\r');
            }
            if (Array.isArray(token)) return token.map(restore);
            if (token.type === 'front-matter' || token.type === 'metadata-block') {
                // YAML, TOML and JSON have line ends of their own.
                const source = env.code.slice(offset, offset += token.length);
                const rule = carve['front-matter'].find(({ pattern }) => RegExp(pattern.source, pattern.flags).test(source.replace(/\r(?!\n)/g, text.mark)));
                token.content = Prism.tokenize(source, rule.inside);
            } else token.content = restore(token.content);
            return token;
        };
        env.tokens = env.tokens.map(restore);
    });
}
