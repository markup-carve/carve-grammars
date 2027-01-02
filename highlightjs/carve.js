/** Carve 0.2 highlight.js grammar. */

const ATTRIBUTE_PART = '(?:[.#][\\w-]+|:(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[A-Za-z][\\w-]*|[A-Za-z_][\\w-]*=(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'|[^ \\t\\r\\n"\'}|\\\\]+))';
const ATTRIBUTE_BLOCKS = '(?:\\{ *' + ATTRIBUTE_PART + '(?: +' + ATTRIBUTE_PART + ')* *\\})';

function adaptGrammar(grammar, hljs, shared) {
    const INCLUDE_OPTIONS = '(?: *@[A-Za-z_][\\w-]*(?::(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'|[^ \\t}@"\'][^ \\t}@]*))?)*';
    const INCLUDE_LINE = RegExp('^\\{\\{ +(?:"(?:[^"\\\\]|\\\\.)+"|“[^”]+”|[^#@} "“][^#@} "“]*)' + INCLUDE_OPTIONS + '(?: *#[A-Za-z0-9_][\\w-]*' + INCLUDE_OPTIONS + ')? +\\}\\}$');
    // Not `trim`: other white space is content. A regular expression for the end would be quadratic.
    const strip = (line) => {
        let end = line.length;
        while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end--;
        return line.slice(0, end).replace(/^\uFEFF?[ \t]*/, '');
    };
    shared.isInclude = (line) => INCLUDE_LINE.test(strip(line));
    // An include of its own, not paragraph text.
    shared.standaloneInclude = (source, start, line) => shared.isInclude(line) && !shared.inParagraph(source, start);
    shared.inParagraph = (source, start) => shared.blockScan(source).textLines.has(start);
    shared.definitionAllowed = (source, start) => shared.blockScan(source).definitions.has(start);
    const visited = new WeakSet();
    const excluded = (mode) => {
        const source = mode?.begin?.source || '';
        return mode?.className === 'table-alignment'
            || (mode?.className === 'punctuation' && source.includes('(?=\\+)'))
            || mode?.bareSpanOf01 === true
            || source.includes('(?=[-:| ]+\\|');
    };
    function adapt(node) {
        if (!node || typeof node !== 'object' || visited.has(node)) return;
        visited.add(node);
        if (node instanceof RegExp) return;
        if (Array.isArray(node)) {
            for (let i = node.length - 1; i >= 0; i--) {
                if (excluded(node[i])) node.splice(i, 1);
                else adapt(node[i]);
            }
            return;
        }
        if (Array.isArray(node.begin) && node.beginScope) {
            for (let i = 0; i < node.begin.length; i++) {
                if (node.beginScope[String(i + 1)] === 'table-alignment' && i > 0 && (node.begin[i - 1]?.source || node.begin[i - 1]) === '=') {
                    node.begin[i] = /(?= |\t|\{|\||$|[<>?~])/;
                    delete node.beginScope[String(i + 1)];
                }
            }
        }
        if (node.className === 'attr' && node.begin instanceof RegExp && node.begin.source.includes('\\r?\\n')) {
            const originalBegin = node['on:begin'];
            node['on:begin'] = (match, response) => {
                if (/[\r\n]/.test(match[0])) {
                    match.rule.scope = undefined;
                    return;
                }
                originalBegin?.(match, response);
            };
        }
        if (node.className === 'comment' && node.end instanceof RegExp && node.end.source.includes('%{3,}')) {
            node.end = new RegExp(node.end.source.replace('[^\\n]*$', '[ \\t]*$'), node.end.flags);
        }
        for (const [key, value] of Object.entries(node)) {
            if (value instanceof RegExp) {
                let source = value.source;
                if (source.includes('~{3,}') || source.includes('[`~]') || source.includes('(`|~)')) {
                    source = source.replaceAll('`{3,}|~{3,}', '`{3,}')
                        .replaceAll('~{3,}', '(?!)')
                        .replaceAll('[`~]', '`')
                        .replaceAll('(`|~)', '(`)');
                    node[key] = new RegExp(source, value.flags);
                }
            } else adapt(value);
        }
    }
    adapt(grammar);
    const hashHeading = grammar.contains.find(mode => mode?.className === 'section' && mode.begin?.source.includes('#{1,6}'));
    const horizontalRule = grammar.contains.find(mode => mode?.begin?.source?.includes('-{3,}|\\*{3,}|_{3,}'));
    grammar.contains = grammar.contains.filter(mode => mode !== horizontalRule);
    const lineStart = '^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*';
    // A div body shares the mode: a thematic break is stars only (C2-B-159).
    if (horizontalRule) horizontalRule.begin = new RegExp(lineStart + '\\*{3,}[ \\t]*$(?![^\\r\\n])');
    // Definition modes carry `definition: true` where they are declared.
    const isDefinition = mode => mode?.definition === true;
    const seen = new WeakSet();
    function dropNestedDefinitions(mode) {
        if (!mode || typeof mode !== 'object' || seen.has(mode) || mode instanceof RegExp) return;
        seen.add(mode);
        for (const value of Object.values(mode)) {
            if (Array.isArray(value)) {
                for (let i = value.length - 1; i >= 0; i--) {
                    if (isDefinition(value[i])) value.splice(i, 1);
                    else dropNestedDefinitions(value[i]);
                }
            } else dropNestedDefinitions(value);
        }
    }
    grammar.contains = grammar.contains.filter((mode) => {
        if (!isDefinition(mode)) return true;
        if (!mode.begin.source.startsWith('^(?<![^\\r\\n])')) return false;
        const originalBegin = mode['on:begin'];
        mode['on:begin'] = (match, response) => {
            if (/^\uFEFF?[ \t]/.test(match.input.slice(match.index)) || !shared.definitionAllowed(match.input, match.index)) {
                response.ignoreMatch();
                return;
            }
            originalBegin?.(match, response);
        };
        return true;
    });
    for (const mode of grammar.contains) {
        if (!isDefinition(mode)) dropNestedDefinitions(mode);
    }
    // C2-B-040: an uppercase marker with a dot needs two spaces, a lowercase one needs one.
    const letterMarker = '(?:(?:[a-z]|[ivxlcdm]{2,9})\\.(?=' + ATTRIBUTE_BLOCKS + '? \\S)|(?:[A-Z]|[IVXLCDM]{2,9})\\.(?=' + ATTRIBUTE_BLOCKS + '? {2}\\S))';
    const listMarker = grammar.contains.find((mode) => mode?.className === 'bullet' && mode['on:begin']);
    const letterBullet = { className: 'bullet', begin: new RegExp(lineStart + letterMarker), 'on:begin': listMarker['on:begin'] };
    const equalsHeading = { ...hashHeading, begin: new RegExp(lineStart + '={1,6} +(?=\\S)') };
    // Divs and definition entries hold a block list of their own.
    const headed = new Set([grammar.contains]);
    (function addBlockOpeners(mode) {
        if (!mode || typeof mode !== 'object' || headed.has(mode)) return;
        headed.add(mode);
        const list = mode.contains;
        if (Array.isArray(list) && !headed.has(list)) {
            headed.add(list);
            if (list.includes(hashHeading)) list.unshift(letterBullet, equalsHeading);
        }
        for (const child of [].concat(list ?? [], mode.variants ?? [], mode.starts ?? [])) addBlockOpeners(child);
    })({ contains: [...grammar.contains] });
    grammar.contains.unshift(
        { className: 'comment', begin: new RegExp(lineStart + '%%[ \\t]*#(?:region[ \\t]+[A-Za-z_][A-Za-z_0-9-]*|endregion(?:[ \\t]+[A-Za-z_][A-Za-z_0-9-]*)?)[ \\t]*$') },
        letterBullet,
        equalsHeading,
        { className: 'meta', begin: new RegExp(lineStart + '\\*{3,}[ \\t]*$') },
    );
    guardLeadingLookbehinds(grammar);
    crlfLineEnds(grammar);
    (grammar.compilerExtensions ??= []).push(isolateResumeMatchers);
    return grammar;
}

/*
 * A mode's matcher joins every begin into one alternation, far past the size
 * V8 still optimizes, so each alternative is tried at every position. A begin
 * that opens on a lookbehind (often over the Unicode word class) pays for that
 * lookbehind everywhere before its first character can fail. A lookahead on
 * that character, which the begin consumes next anyway, fails first.
 */
function leadingLiteral(source) {
    let at = 0;
    while (source.startsWith('(?<!', at) || source.startsWith('(?<=', at)) {
        let depth = 0;
        let inClass = false;
        for (; at < source.length; at++) {
            const c = source[at];
            if (c === '\\') at++;
            else if (inClass) inClass = c !== ']';
            else if (c === '[') inClass = true;
            else if (c === '(') depth++;
            else if (c === ')' && --depth === 0) break;
        }
        if (depth !== 0) return null;
        at++;
    }
    if (at === 0) return null;
    const c = source[at];
    if (c === '\\') return /[^\w\s]/.test(source[at + 1] ?? '') && !/[*+?{]/.test(source[at + 2] ?? '') ? source.slice(at, at + 2) : null;
    if (c === undefined || /[\w\s^$.|?*+()[\]{}]/.test(c) || /[*+?{]/.test(source[at + 1] ?? '')) return null;
    return c;
}
function guardLeadingLookbehinds(grammar) {
    const seen = new WeakSet();
    (function walk(node) {
        if (!node || typeof node !== 'object' || seen.has(node) || node instanceof RegExp) return;
        seen.add(node);
        if (node.begin instanceof RegExp) {
            const literal = leadingLiteral(node.begin.source);
            if (literal) node.begin = new RegExp('(?=' + literal + ')' + node.begin.source, node.begin.flags);
        }
        for (const value of Object.values(node)) walk(value);
    })(grammar);
}

/*
 * A CR before an LF is part of the line ending (C2-B-010), so a CRLF document
 * reads like its LF copy (carve-grammars#995). The rules are written for LF:
 * `\n` matched the LF alone and `$` held between the CR and the LF, which left
 * the CR inside a scope or read one CRLF as two line ends. Each mode regex gets
 * a line break that takes the CR with it and a `$` that does not stop inside a
 * CRLF. Input without a CR matches exactly as before; a lone CR reads as it did.
 */
// `\r?\n` costs V8 far more to compile and run than this alternation. The LF
// alone never follows a CR: a class that takes the CR would otherwise split
// each CRLF two ways, and a bounded run that fails backtracked through every
// split (carve-grammars#1002). In a lookbehind it would leave the CR to the atom before.
const LINE_BREAK = '(?:\\r\\n|(?<!\\r)\\n)';
function crlfSource(source) {
    let out = '';
    let afterCR = false;
    for (let at = 0; at < source.length; at++) {
        const c = source[at];
        const wasAfterCR = afterCR;
        afterCR = false;
        if (c === '[') {
            const start = at;
            if (source[at + 1] === '^') at++;
            for (at++; at < source.length && source[at] !== ']'; at++) if (source[at] === '\\') at++;
            out += source.slice(start, at + 1);
        } else if (c !== '\\') {
            afterCR = wasAfterCR && c === '?';
            out += c === '$' ? '$(?!(?<=\\r)\\n)' : c;
        } else if ((source.startsWith('\\r?\\n', at) && !/[*+?{]/.test(source[at + 5] ?? '')) || (source[at + 1] === 'n' && !wasAfterCR)) {
            // A `\n` after a bare `\r` (`\r\n?`) and a quantified `\r?\n` stay as written.
            const end = source[at + 1] === 'n' ? at + 2 : at + 5;
            out += LINE_BREAK;
            at = end - 1;
        } else {
            out += source.slice(at, at + 2);
            afterCR = source[at + 1] === 'r';
            at++;
        }
    }
    return out;
}
function crlfLineEnds(grammar) {
    const seen = new WeakSet();
    (function walk(node) {
        if (!node || typeof node !== 'object' || seen.has(node) || node instanceof RegExp) return;
        seen.add(node);
        for (const [key, value] of Object.entries(node)) {
            if (!(value instanceof RegExp)) walk(value);
            else if (crlfSource(value.source) !== value.source) node[key] = new RegExp(crlfSource(value.source), value.flags);
        }
    })(grammar);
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

/*
 * The places a regex can start a match, or null when the source cannot be
 * read: patterns of which one holds wherever a match starts. A pattern is a
 * one-character class or escape, `$`, `^` alone or `^` before a pattern (a line
 * start where that pattern holds), or `(?:...)`, the leading lookarounds of a
 * rule whose first character could be almost anything. A lookahead on the first
 * character counts as that character; other assertions are skipped.
 */
const startsBySource = new Map();
function matchStarts(source) {
    if (!startsBySource.has(source)) startsBySource.set(source, readStarts(source));
    return startsBySource.get(source);
}
function readStarts(source) {
    let at = 0;
    const fail = () => { throw new Error('unreadable'); };
    function alternation() {
        let starts = [];
        let empty = false;
        do {
            const branch = sequence();
            if (!branch) starts = null;
            else if (starts) starts.push(...branch.starts);
            empty ||= branch?.empty;
        } while (source[at] === '|' && ++at);
        return starts && { starts, empty };
    }
    function sequence() {
        const starts = [];
        let open = true;
        let known = true;
        // The zero-width groups the sequence opens with, while they last.
        let chain = '';
        let behind = false;
        let leading = true;
        // A leading `^` holds only where the rest can start too.
        let anchored = false;
        while (at < source.length && source[at] !== '|' && source[at] !== ')') {
            const from = at;
            const item = atom();
            const end = at;
            const optional = quantifier();
            if (optional && item.assert) item.assert = null;
            const zeroWidth = (item.skip || item.assert) && source[from] === '(' && at === end;
            if (leading && zeroWidth) {
                chain += source.slice(from, end);
                behind ||= item.behind === true;
            }
            if (item.assert && source[from] === '^' && leading && at === end) {
                anchored = true;
                continue;
            }
            if (leading && !zeroWidth) leading = false;
            if (!open || item.skip || item.assert === null) continue;
            if (item.assert) {
                starts.push(...item.assert);
                open = false;
            } else if (!item.first) {
                known = open = false;
            } else {
                starts.push(...item.first.starts);
                open = item.first.empty || optional;
            }
        }
        if (anchored) return { starts: known && !open && starts.length ? starts.map((start) => '^' + start) : ['^'], empty: false };
        if (known && behind && starts.length && starts.every((start) => start === '.' || /^\[\^|^\\[SWDw]$|^\[.*(?:a-z|A-Z|\\d|\\w)/.test(start)) && !/\\[1-9k]|\(\?<[A-Za-z_$]/.test(chain)) {
            return { starts: ['(?:' + chain + '(?=' + starts.join('|') + '))'], empty: open };
        }
        return known ? { starts, empty: open } : null;
    }
    function quantifier() {
        const quantified = /^(?:[*?]|\+|\{(\d+)(?:,\d*)?\})\??/.exec(source.slice(at, at + 24));
        if (!quantified) return false;
        at += quantified[0].length;
        return quantified[0][0] === '*' || quantified[0][0] === '?' || quantified[1] === '0';
    }
    function atom() {
        const c = source[at];
        if (c === '(') {
            const head = /^\((\?(?::|=|!|<=|<!|<[A-Za-z_$][\w$]*>))?/.exec(source.slice(at, at + 40))[1] ?? '';
            if (head.startsWith('?') && !/^\?(?::|=|!|<=|<!|<[A-Za-z_$])/.test(head)) fail();
            at += 1 + head.length;
            const inner = alternation();
            if (source[at++] !== ')') fail();
            if (head === '?<=' || head === '?<!') return { skip: true, behind: true };
            if (head === '?!') return { skip: true };
            if (head === '?=') return inner && !inner.empty ? { assert: inner.starts } : { skip: true };
            return { first: inner };
        }
        if (c === '^' || c === '$') {
            at++;
            return { assert: [c] };
        }
        if (c === '[') {
            const set = /^\[\^?\]?(?:\\[\s\S]|[^\]\\])*\]/.exec(source.slice(at)) ?? fail();
            at += set[0].length;
            return { first: { starts: [set[0]], empty: false } };
        }
        if (c === '\\') {
            const escape = /^\\(?:[bB]|[1-9]\d*|k<[^>]+>|u\{[0-9A-Fa-f]+\}|u[0-9A-Fa-f]{4}|x[0-9A-Fa-f]{2}|[pP]\{[^}]+\}|[^cu0-9xpPk])/.exec(source.slice(at, at + 40));
            if (!escape) fail();
            at += escape[0].length;
            if (/^\\[bB]$/.test(escape[0])) return { skip: true };
            if (/^\\(?:\d|k)/.test(escape[0])) return {};
            return { first: { starts: [escape[0]], empty: false } };
        }
        if (c === undefined || '*+?'.includes(c)) fail();
        at++;
        return { first: { starts: [c === '.' ? '.' : /[\w\s]/.test(c) ? c : '\\' + c], empty: false } };
    }
    try {
        const result = alternation();
        return result && at === source.length && !result.empty ? result.starts : null;
    } catch {
        return null;
    }
}

/*
 * One regex that finds every place where one of the given regexes can start a
 * match, or null when some rule's starts cannot be read.
 */
function startFinder(sources, flags) {
    const classes = new Set();
    const others = new Set();
    for (const source of sources) {
        const starts = matchStarts(source);
        if (!starts) return null;
        for (const start of starts.map((one) => (one[0] === '^' ? '^' : one))) {
            if (start === '^' || start === '$' || start === '.' || start.startsWith('[^') || start.startsWith('(?:')) others.add(start);
            else classes.add(start.startsWith('[') ? start.slice(1, -1) : start);
        }
    }
    const parts = [...others];
    if (classes.size) parts.push('[' + [...classes].map((part) => part.replace(/^[-^]/, '\\$&').replace(/(?<!\\)-$/, '\\-')).join('') + ']');
    try {
        return new RegExp(parts.join('|') || '(?!)', flags.replace(/[gy]/g, '') + 'g');
    } catch {
        return null;
    }
}

/*
 * highlight.js 11 resumes a refused begin (`ignoreMatch()`) with a matcher
 * built from the rules after it, and every such matcher numbers the SAME rule
 * objects (`opts.position`), so the last one built renumbers the rules for all
 * the others. The matchers live on the compiled mode, so which rules a resumed
 * scan skips depended on what earlier highlight() calls had refused
 * (carve-grammars#992). Each resume matcher gets its own copies of the rules,
 * and a resume after a full-matcher fallback counts from that matcher's rule.
 * Any other matcher shape is left alone.
 */
const NEVER = /(?!)/;
/*
 * A matcher joins every rule into one alternation of up to 290,000 characters,
 * which V8 takes seconds to compile, once per mode (carve-grammars#1247), and
 * tries each alternative at each position it scans (carve-grammars#1002). A
 * scan now stops only where some rule can start, and tries there just the rules
 * that can, in order, each with its own regex. Modes share those regexes.
 */
const ruleRegexes = new Map();
function ruleRegex(source, flags) {
    const key = flags + '/' + source;
    let regex = ruleRegexes.get(key);
    if (!regex) ruleRegexes.set(key, regex = new RegExp(source, flags));
    return regex;
}
function matchByStarts(built, rules, index) {
    const own = rules.slice(index);
    const sources = own.map(([rule]) => (rule === NEVER ? null : typeof rule === 'string' ? rule : rule.source));
    const starts = sources.map((source) => (source === null ? [] : matchStarts(source)));
    if (starts.includes(null)) return false;
    const flags = built.matcherRe.flags.replace(/[gy]/g, '');
    const finder = index === 0 ? startFinder(sources.filter((source) => source !== null), flags) : null;
    if (index === 0 && !finder) return false;
    const unicode = flags.includes('u');
    const contexts = [...new Set(starts.flat().map((start) => start.replace(/^\^+/, '')).filter((start) => start.startsWith('(?:')))];
    if (contexts.length > 16) return false;
    const contextTests = contexts.map((start) => new RegExp(start, flags + 'y'));
    const tests = new Map();
    // `state` holds the line start, the line end and one bit per context.
    const fits = (start, char, state) => {
        if (start[0] === '^') return (state & 1) !== 0 && (start.length === 1 || fits(start.slice(1), char, state));
        if (start === '$') return (state & 2) !== 0;
        if (start.startsWith('(?:')) return (state & (4 << contexts.indexOf(start))) !== 0;
        if (!char) return false;
        if (!tests.has(start)) tests.set(start, new RegExp('^(?:' + start + ')$', flags.replace('m', '')));
        return tests.get(start).test(char);
    };
    const offsets = Object.keys(built.matchIndexes).map(Number).sort((x, y) => x - y);
    if (offsets.length !== own.length) return false;
    const isLineEnd = (code) => code === 10 || code === 13 || code === 0x2028 || code === 0x2029;
    const candidates = new Map();
    // The rules that can start at a position, each with its own sticky regex.
    function candidatesAt(text, at) {
        const code = at >= text.length ? -1 : unicode ? text.codePointAt(at) : text.charCodeAt(at);
        let state = (at === 0 || isLineEnd(text.charCodeAt(at - 1)) ? 1 : 0) | (code === -1 || isLineEnd(code) ? 2 : 0);
        for (let n = 0; n < contextTests.length; n++) {
            contextTests[n].lastIndex = at;
            if (contextTests[n].test(text)) state |= 4 << n;
        }
        const key = (code + 1) * 2 ** (2 + contexts.length) + state;
        let list = candidates.get(key);
        if (list === undefined) {
            const char = code === -1 ? '' : String.fromCodePoint(code);
            list = [];
            starts.forEach((rule, i) => {
                if (rule.some((start) => fits(start, char, state))) list.push([ruleRegex(sources[i], flags + 'y'), built.matchIndexes[offsets[i]]]);
            });
            candidates.set(key, list);
        }
        return list;
    }
    // Returns what MultiRegex.exec returns: the match from the rule's own group on.
    built.exec = function (text) {
        let from = this.lastIndex;
        for (; ; from++) {
            if (finder) {
                finder.lastIndex = from;
                const found = finder.exec(text);
                if (!found) return null;
                from = found.index;
            }
            for (const [re, data] of candidatesAt(text, from)) {
                re.lastIndex = from;
                const match = re.exec(text);
                if (match) return Object.assign(match, data);
            }
            if (!finder || from >= text.length) return null;
        }
    };
    return true;
}
/*
 * A lone CR is not a line end (C2-B-010), but `^`, `$` and `.` of a JS regex
 * read it as one. The rules and their callbacks see the text with each lone CR
 * replaced by a control character that the text does not hold; what is emitted
 * and what an embedded language reads keeps the CR. Texts without one are not copied.
 */
const loneCRTexts = [];
let loneCRText = null;
function readLoneCRs(raw) {
    if (loneCRText?.raw === raw) return loneCRText;
    // Several texts at once: a fence that holds Carve is read in the middle of its document,
    // and highlight.js nests such fences no deeper than this holds.
    const known = loneCRTexts.findIndex((text) => text.raw === raw);
    loneCRText = known === -1 ? { raw, masked: raw, mark: '' } : loneCRTexts.splice(known, 1)[0];
    if (known === -1 && /\r(?!\n)/.test(raw)) {
        loneCRText.mark = '\x01\x02\x03\x04\x05\x06\x07\x0E\x0F\x10\x11\x12\x13\x14\x15\x16\x17'.split('').find((mark) => !raw.includes(mark)) ?? '';
        if (loneCRText.mark) loneCRText.masked = raw.replace(/\r(?!\n)/g, loneCRText.mark);
    }
    loneCRTexts.unshift(loneCRText);
    loneCRTexts.length = Math.min(loneCRTexts.length, 8);
    return loneCRText;
}
function maskLoneCRs(mode, matcher) {
    const exec = matcher.exec;
    matcher.exec = function (source) {
        const text = readLoneCRs(source);
        const found = exec.call(this, text.masked);
        if (!found || !text.mark || !found.some((group) => group?.includes(text.mark))) return found;
        const match = Object.assign([], found, { input: source, masked: found });
        for (let i = 0; i < match.length; i++) match[i] = match[i]?.replaceAll(text.mark, '\r');
        return match;
    };
    // highlight.js hands an end regex the rest of the text the matcher just read.
    const end = mode.endRe;
    if (end instanceof RegExp && !Object.hasOwn(end, 'exec')) {
        end.exec = function (rest) {
            const masked = loneCRText?.mark ? loneCRText.masked.slice(loneCRText.masked.length - rest.length) : rest;
            return RegExp.prototype.exec.call(this, masked);
        };
    }
    for (const key of ['on:begin', 'on:end']) {
        const callback = mode[key];
        if (callback) mode[key] = (match, response) => callback(match.masked ?? match, response);
    }
}
function isolateResumeMatchers(mode) {
    let matcher;
    Object.defineProperty(mode, 'matcher', {
        configurable: true,
        enumerable: true,
        get: () => matcher,
        set(value) {
            matcher = value;
            const build = value?.getMatcher;
            if (typeof build !== 'function' || !Array.isArray(value.rules) || !Array.isArray(value.multiRegexes)) return;
            value.getMatcher = function (index) {
                if (this.multiRegexes[index]) return this.multiRegexes[index];
                const rules = this.rules;
                // The line-break stop only bounds resumed scans (see CONTAINS).
                this.rules = rules.map(([re, opts]) => [index === 0 && opts.rule?.resumeStop ? NEVER : re, { ...opts }]);
                try {
                    const built = build.call(this, index);
                    // exec keeps a resumed match only at the resumed position, so a
                    // resumed scan stops there instead of reading on (carve-grammars#1002).
                    if (built.matcherRe && !matchByStarts(built, this.rules, index) && index !== 0) built.matcherRe = new RegExp(built.matcherRe.source, built.matcherRe.flags + 'y');
                    return built;
                } finally {
                    this.rules = rules;
                }
            };
            // When nothing matches at the resumed position, exec falls back to
            // the full matcher one character on, then adds that match's number
            // (counted from rule 0) to the old resume index. A refusal of that
            // match then resumed past rules never tried there (carve-grammars#994).
            const exec = value.exec;
            if (typeof exec !== 'function' || typeof value.count !== 'number') return;
            value.exec = function (source) {
                const resumedAt = this.regexIndex !== 0 ? this.lastIndex : -1;
                const result = exec.call(this, source);
                if (resumedAt !== -1 && result && result.index !== resumedAt) {
                    this.regexIndex = result.position + 1 === this.count ? 0 : result.position + 1;
                }
                return result;
            };
            maskLoneCRs(mode, value);
        },
    });
}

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
            return { marks: this.marks, fences: this.fences, textLines: this.textLines, comments: this.comments, divEnds: this.divEnds, definitions: this.definitions, headings: this.headings, rows: this.rows, tables: this.tables };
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

/**
 * Carve language definition for highlight.js
 *
 * Carve is a Djot-derived markup language with distinct inline delimiters:
 * emphasis is /text/ (not _text_), underline is _text_, strikethrough is
 * ~text~ (Djot uses ~ for subscript), subscript is ,text, and highlight is
 * =text= (Djot uses {=text=}). Strong (*text*), superscript (^text^),
 * insert ({+text+}) and delete ({-text-}) match Djot.
 *
 * This file is a UMD module so it works in every documented integration:
 *
 * - ESM: `import carve from '@markup-carve/carve-grammars/highlightjs/carve.js'` (resolved to
 *   the carve.mjs shim via the package `exports` map), then
 *   `hljs.registerLanguage('carve', carve)`.
 * - Classic `<script src=".../highlightjs/carve.js">` after highlight.js: it
 *   self-registers against the global `hljs` (and exposes `globalThis.carveHljs`).
 * - CommonJS contexts that load this file as CommonJS get the factory on
 *   `module.exports`.
 *
 * A top-level `export default` is intentionally NOT used: that would be a
 * syntax error when the file is loaded as a classic browser script.
 *
 * INDENTED BLOCK OPENERS, and why this file differs from the TextMate grammar
 * in the same package (carve-grammars#138, #89, #71):
 *
 * Carve opens a block at column 0, or at an enclosing container's content
 * column - nowhere in between. ` # H`, ` > q`, ` *[A]: x` and an indented fence
 * are all paragraphs at document level, while the same four openers at a list
 * item's content column are real blocks. Telling those apart needs block
 * context, and highlight.js modes here are line-based: this grammar has no
 * container model, so it cannot ask the question.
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
 * marker and defeated every `begin` below that opens a block: a BOM-led heading
 * went unscoped, and a BOM-led fence was claimed by the inline code rule.
 *
 * The allowance is `(?:(?<![\s\S])\uFEFF)?`, and the assertion is the point.
 * highlight.js compiles these with the `m` flag, so a plain `^\uFEFF?` would admit
 * the mark at EVERY line start - and a mark that is not at offset 0 is an
 * ordinary zero-width character that opens nothing. Measured:
 * `# T\n\n\uFEFF- item\n` is a paragraph holding literal text in carve-rs and in
 * carve-php. Only carve-js reads it as a list, because JavaScript's own `\s`
 * class is Unicode White_Space plus U+FEFF (markup-carve/carve#806), and that is
 * the outlier. `(?<![\s\S])` is true only where nothing precedes.
 *
 * Only OPENERS carry it. A closer (the code, div and block-comment
 * `end`s) and a definition body line cannot be line 1, so they are untouched.
 * `LINE_COMMENT` needs nothing either, but for a reason worth naming: its
 * `(?<=\s)` already admits the mark, because JavaScript's `\s` holds U+FEFF.
 * That is the same quirk as above, working in this one rule's favour.
 *
 * The codepoint is always written as the escape `\uFEFF`. No file in this repo
 * holds a literal byte order mark: it is invisible, and an editor or a
 * normalizing filter can drop the one character a rule is about.
 *
 * @see https://github.com/markup-carve/carve for the Carve specification
 */
(function (root, factory) {
    var carve = function (hljs) {
        // One object per registration: its lookups cache by document.
        var shared = {};
        return adaptGrammar(factory(shared)(hljs), hljs, shared);
    };
    if (typeof module === 'object' && module.exports) {
        module.exports = carve;
    }
    if (root) {
        // Exposed for the ESM shim (carve.mjs) and for classic <script> use.
        root.carveHljs = carve;
        if (root.hljs && typeof root.hljs.registerLanguage === 'function') {
            root.hljs.registerLanguage('carve', carve);
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (shared) {
    'use strict';
    /**
     * @param {object} [hljs] - the highlight.js instance, whose csv and
     *   tsv languages are told the header row count of a table fence.
     * @returns {object} a highlight.js language definition.
     */
    return function carve(hljs) {
    // Block attributes: {.class #id key=value} or boolean {reversed}
    // Excludes special inline syntax like {= {+ {- {%
    // The payload is STRICT (spec PART 9 S14): a class/id/key is the grammar's
    // `identifier` production, a letter or `_` then letters, digits, `_` and `-`.
    // So `{2=v}`, `{-a}` and `{a:b}` stay literal text rather than scoping as an
    // attribute block, and one invalid name is enough to leave the whole run
    // literal. A colon belongs to the VALUE grammar, not the key: an unquoted
    // value may contain dots and colons, so `{k=a:b}` is a real attribute block.
    const ATTR_ITEM = /(?::(?:[A-Za-z0-9]{1,8}(?:-[A-Za-z0-9]{1,8})*)?|[.#][A-Za-z0-9_][\w-]*|[A-Za-z_][\w-]*(?:=(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[^\s"'{}|\\]+))?)/.source;
    // The parts of C2-I-029 to C2-I-032: an unquoted value holds no pipe or backslash.
    const STRICT_ATTR_ITEM = /(?::(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[.#][\w-]+|[A-Za-z_][\w-]*=(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[^\s"'\\|}]+)|[A-Za-z][\w-]*)/.source;
    // The glued attribute blocks that may end a code or div opener (C2-B-254).
    const STRICT_ATTR_BLOCK = '(?:\\{[ \\t]*' + STRICT_ATTR_ITEM + '(?:[ \\t]+' + STRICT_ATTR_ITEM + ')*[ \\t]*\\})';
    const OPENER_ATTR_RUN = STRICT_ATTR_BLOCK + '+';
    const OPENER_ATTR_TAIL = '(?= *' + OPENER_ATTR_RUN + '[ \\t]*$(?![^\\r\\n]))';
    // A valid block glued to no host is one literal atom (C2-I-035, C2-I-036).
    const ATTRIBUTE_UNATTACHED = {
        begin: new RegExp('(?<!(?<!\\\\)(?:\\\\\\\\){0,32}\\\\)\\{[ \\t]*' + STRICT_ATTR_ITEM + '(?:[ \\t]+' + STRICT_ATTR_ITEM + ')*[ \\t]*\\}'),
        relevance: 0,
    };
    const isBrokenBlock = brokenBlockReader(STRICT_ATTR_ITEM);
    // `{_` and `{#` may open an underline or a comment, but only with a closer in the paragraph.
    // One search answers for every opener up to what it found.
    const closers = { '_': { find: /\n[ \t]*\r?\n|_\}/g }, '#': { find: /\n[ \t]*\r?\n|#\}/g } };
    const mayBeSpan = (source, at) => {
        const closer = closers[source[at + 1]];
        if (!closer) return false;
        if (source !== closer.source || at < closer.from || at >= closer.to) {
            closer.find.lastIndex = at;
            const found = closer.find.exec(source);
            Object.assign(closer, { source, from: at, to: found ? found.index : source.length, closes: Boolean(found?.[0].endsWith('}')) });
        }
        return closer.closes;
    };
    const BROKEN_BLOCK = {
        begin: /\{(?=[ \t]*[A-Za-z:._#])/,
        'on:begin': (m, resp) => {
            if (m.input[m.index - 1] === '\\' || mayBeSpan(m.input, m.index) || !isBrokenBlock(m.input, m.index)) resp.ignoreMatch();
        },
        relevance: 0,
    };
    // A LIST MARKER MAY BE GLUED TO AN ATTRIBUTE BLOCK (`-{#x} item`), so the
    // marker rules have to look past a whole block to decide there is a marker
    // at all. That lookahead spelled the item alternation out again, and the
    // copies went stale: when the language attribute (`{:fr}`) joined
    // `ATTR_ITEM`, `-{:fr} item` stopped colouring its `-` as a bullet while
    // `-{.c} item` still did. Built from `ATTR_ITEM` now, so one spelling of
    // what an attribute item is serves the attribute rule and both marker
    // rules, and they cannot drift apart again.
    const GLUED_ATTR_BLOCK =
        '(?=\\{\\s*(?:' + ATTR_ITEM + '(?:\\s+' + ATTR_ITEM + ')*\\s*)?\\}[ \\t]+[^ \\t\\n])';
    // A list marker glued to an attribute block, the block consumed.
    const GLUED_MARKER =
        '(?:[-*] +)*(?:[-*]|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. )(?<=\\.))'
        + '\\{\\s*(?:' + ATTR_ITEM + '(?:\\s+' + ATTR_ITEM + ')*\\s*)?\\} +';
    // The markers a block on a marker line may follow: any chain of bullet,
    // ordered and task markers, each optionally glued to an attribute block
    // (`- # T`, `1. - # T`, `-{.c} > x`, carve-grammars#947). An uppercase dot
    // marker needs two spaces (C2-B-040). Read through lookbehinds only.
    // A lookbehind reads right to left, so a lookahead behind a dot scans the blanks
    // before the dot is checked: `(?<=\.)` fails first, or a run of spaces is quadratic.
    const GLUED_ATTR_RUN = '\\{\\s*(?:' + ATTR_ITEM + '(?:\\s+' + ATTR_ITEM + ')*\\s*)?\\}';
    const LINE_MARKER = '(?:[-*]|[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})\\)|(?:[a-z]|[ivxlcdm]{2,9})\\.'
        + '|(?:[A-Z]|[IVXLCDM]{2,9})\\.(?=(?:' + GLUED_ATTR_RUN + ')? {2})|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. )(?<=\\.))';
    const TASK_BOX = '\\[[ xX\\-_>\\/!?]\\]';
    // One blank stands before a task box, two behind an uppercase marker with a dot.
    const BOX_BLANK = '(?<=[^ ] |(?<![A-Za-z])(?:[A-Z]|[IVXLCDM]{2,9})\\.(?:' + GLUED_ATTR_RUN + ')? {2})';
    const MARKER_LINE_PREFIX = '(?:' + LINE_MARKER + '(?:' + GLUED_ATTR_RUN + ')? +(?:' + BOX_BLANK + TASK_BOX + ' +)?)+';
    // What follows the first marker of a line whose prefix is `line`: further markers, their attributes and a task box.
    const markersBehindMarker = (line, isText) => {
        // A cap, since each marker reads the whole chain in front of it.
        const chain = MARKER_LINE_PREFIX.slice(0, -1) + '{1,16}';
        const mode = (scope, begin) => ({ begin: RegExp(begin), 'on:begin': (m) => { m.rule.scope = isText(m) ? undefined : scope; }, relevance: 0 });
        return [
            mode('bullet', '(?=[-*.\\dA-Za-z])(?<= )(?<=' + line + chain + ')' + LINE_MARKER + '(?:(?= )|' + GLUED_ATTR_BLOCK + ')(?![ \\t]*$(?![^\\r\\n]))'),
            mode('bullet', '(?=\\[)' + BOX_BLANK + '(?<!' + TASK_BOX + ' +)(?<=' + line + chain + ')' + TASK_BOX + '(?= +[^ \\t\\r\\n])'),
            mode('attr', '(?=\\{)(?<=' + line + '(?:' + chain + ')?' + LINE_MARKER + ')' + GLUED_ATTR_RUN + '(?= +[^ \\t\\r\\n])'),
        ];
    };
    // BALANCED BRACKET TEXT - the body of a link label, an image alt text and a
    // bracketed span. See the long note on Prism's `bracketText`, which this
    // mirrors; the short version is that the spec closes a label at the
    // MATCHING `]` and the scan is escape-aware, while a `[^\]]*` body closes
    // at the FIRST `]`. That left `![t[z]](/i.png)` - an image - entirely
    // unscoped, and scoped the unbalanced `[t[z](/u)` from the outer `[` where
    // the engine reads `[t` as prose (carve-grammars#226).
    //
    // The nesting is unrolled to FOUR levels because a regex cannot count;
    // deeper stays unscoped, which is what every depth did before.
    //
    // Every quantifier here is BOUNDED, for the reason Prism's copy gives: an
    // unbounded body is a scan to the end of the document at every `[` the
    // tokenizer tries, and it tries each position.
    const BRACKET_CHAR = /(?:[^\[\]\\]|\\[\s\S])/.source;
    const BRACKET_SCAN = '{0,512}';
    let BRACKET_TEXT = BRACKET_CHAR + BRACKET_SCAN;
    for (let depth = 0; depth < 3; depth++) {
        BRACKET_TEXT = '(?:' + BRACKET_CHAR + '|\\[' + BRACKET_TEXT + '\\])' + BRACKET_SCAN;
    }
    // The same body, required to be non-empty, for the rules that reject `[]`.
    const BRACKET_TEXT_NONEMPTY = '(?!\\])' + BRACKET_TEXT;

    const BRACED_KINDS = ['\\*', '/', '_', '\\^', ',', '~', '=', '\\+', '-', '#', '%'];
    const bracedSource = (kinds) => '\\{(?:'
        + kinds.map((kind) => kind + '(?:[^' + kind + '\\n]|' + kind + '(?!\\})){1,4096}' + kind).join('|')
        + ')\\}';
    const OPAQUE_BRACED_SOURCE = bracedSource(BRACED_KINDS);
    // A braced emphasis span nests its own kind (carve#2904), and `{**}` is
    // literal text that never closes the run around it. The body never reads
    // `{` before its own delimiter as text, so the scan stays unambiguous.
    const sameKindBraced = (kind, depth) => '\\{' + kind + '(?!' + kind + '\\})(?:'
        + '\\\\[^\\n]|[^' + kind + '\\n{\\\\]|' + kind + '(?!\\})|\\n(?![ \\t\\r]*\\n)'
        + '|\\{' + kind + kind + '\\}|\\{(?!' + kind + ')'
        + (depth > 0 ? '|' + sameKindBraced(kind, depth - 1) : '')
        + '){1,4096}' + kind + '\\}';
    const sameKindAtoms = (kind) => '\\{' + kind + kind + '\\}|' + sameKindBraced(kind, 3);
    // Link destinations and autolinks are opaque too (PART 9 section 9 E2a), so
    // `/see [x](http://a.b/c/) now/` does not close at the `/` before `)`.
    // Each part accepts only what its production does: a complete label before
    // `](` (`link_text`, four levels deep), the destination and title escapes,
    // one space before a title, and the `url_char` and `email_autolink`
    // alphabets. Parentheses nest two levels inside a destination.
    const LABEL_LINE_END = String.raw`\n(?![ \t]*\n)`;
    const LABEL_COMMENT = String.raw`#(?:[^#\n]|#(?!\})|` + LABEL_LINE_END + String.raw`){1,512}#\}`;
    const LABEL_CODE = [3, 2, 1].map((n) => {
        const run = '```'.slice(0, n);
        return run + '(?:[^`\\n]|' + (n > 1 ? '`(?!' + run.slice(1) + ')|' : '') + LABEL_LINE_END + '){1,512}' + run + '(?!`)';
    }).join('|');
    const LABEL_CHAR = String.raw`\\(?:[^\n]|(?=\n))|` + LABEL_CODE + String.raw`|\{` + LABEL_COMMENT
        + String.raw`|\{(?!` + LABEL_COMMENT + ')|[^\\[\\]\\\\`{\\n]|' + LABEL_LINE_END;
    let OPAQUE_LABEL = '(?:' + LABEL_CHAR + '){0,512}';
    for (let depth = 0; depth < 3; depth++) {
        OPAQUE_LABEL = '(?:' + LABEL_CHAR + String.raw`|\[` + OPAQUE_LABEL + String.raw`\]){0,512}`;
    }
    // `email_autolink` letters are Unicode letters. Without the `u` flag any
    // non-ASCII character that is not whitespace stands in for one.
    const emailClass = (chars) => String.raw`(?:[A-Za-z` + chars + String.raw`]|[^\x00-\x7F\s])`;
    const DEST_CHAR = String.raw`\\[()\\]|\\(?![()\\])|[^ \t\r\n()\\]`;
    const DESTINATION = '(?:' + DEST_CHAR + String.raw`|\((?:` + DEST_CHAR + String.raw`|\((?:` + DEST_CHAR + String.raw`){0,256}\)){0,256}\)){0,2048}`;
    const titled = (quote) => quote + String.raw`(?:\\` + quote + String.raw`|\\(?!` + quote + ')|[^' + quote + String.raw`\\\r\n]){0,512}` + quote;
    // A destination is never empty (carve#2070): `[x]()` and `[x]( "t")` are text.
    const LINK_TAIL = String.raw`\]\((?:` + String.raw`(?![ \t\r\n)])` + DESTINATION
        + '(?: (?:' + titled('"') + '|' + titled("'") + '))?'
        + '|[ \\t]*(?=\\))| (?:' + titled('"') + '|' + titled("'") + ')[ \\t]*)\\)';
    // `url_char` outside ASCII excludes C1 controls, White_Space and format
    // characters; a format character above the BMP is caught at its surrogates.
    const URL_CHAR = String.raw`(?:[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]`
        + String.raw`|(?!\uD804[\uDCBD\uDCCD]|\uD80D[\uDC30-\uDC3F]|\uD82F[\uDCA0-\uDCA3]|\uD834[\uDD73-\uDD7A]|\uDB40[\uDC01\uDC20-\uDC7F])`
        + String.raw`[^\x00-\xA0\xAD\u0600-\u0605\u061C\u06DD\u070F\u0890\u0891\u08E2\u1680\u180E\u2000-\u200F\u2028-\u202F\u205F-\u2064\u2066-\u206F\u3000\uFEFF\uFFF9-\uFFFB])`;
    const OPAQUE_INLINE_SOURCE = '(?:' + OPAQUE_BRACED_SOURCE
        + String.raw`|\[` + OPAQUE_LABEL + LINK_TAIL
        + String.raw`|<[a-zA-Z][a-zA-Z0-9+.\-]{0,2047}:` + URL_CHAR + '{1,2048}>'
        + '|<' + emailClass(String.raw`0-9\-_.+`) + String.raw`{1,512}@(?:` + emailClass(String.raw`0-9\-_`) + String.raw`{1,512}\.){1,64}` + emailClass('') + '{1,512}>'
        + ')';
    // A bare run as markup-carve/vscode-carve#258 reads it: a closed code span
    // and a braced span of another kind are atoms, a delimiter of its own kind
    // is body text where it cannot close, and the closer needs no letter or
    // digit after it. Without the `u` flag, any non-ASCII character counts as
    // a letter.
    // C2-I-127: a Unicode letter or number, written without the `u` flag; scripts/word-character-class.mjs generates it.
    const WORD_CHARACTER = '(?:[0-9A-Za-z\\u00AA\\u00B2\\u00B3\\u00B5\\u00B9\\u00BA\\u00BC-\\u00BE\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02C1\\u02C6-\\u02D1\\u02E0-\\u02E4\\u02EC\\u02EE\\u0370-\\u0374\\u0376\\u0377\\u037A-\\u037D\\u037F\\u0386\\u0388-\\u038A\\u038C\\u038E-\\u03A1\\u03A3-\\u03F5\\u03F7-\\u0481\\u048A-\\u052F\\u0531-\\u0556\\u0558\\u0559\\u0560-\\u0588\\u058B\\u058C\\u05D0-\\u05EA\\u05EF-\\u05F2\\u0620-\\u064A\\u0660-\\u0669\\u066E\\u066F\\u0671-\\u06D3\\u06D5\\u06E5\\u06E6\\u06EE-\\u06FC\\u06FF\\u0710\\u0712-\\u072F\\u074D-\\u07A5\\u07B1\\u07C0-\\u07EA\\u07F4\\u07F5\\u07FA\\u0800-\\u0815\\u081A\\u0824\\u0828\\u0840-\\u0858\\u0860-\\u086A\\u0870-\\u0887\\u0889-\\u088F\\u08A0-\\u08C9\\u0904-\\u0939\\u093D\\u0950\\u0958-\\u0961\\u0966-\\u096F\\u0971-\\u0980\\u0985-\\u098C\\u098F\\u0990\\u0993-\\u09A8\\u09AA-\\u09B0\\u09B2\\u09B6-\\u09B9\\u09BD\\u09CE\\u09DC\\u09DD\\u09DF-\\u09E1\\u09E6-\\u09F1\\u09F4-\\u09F9\\u09FC\\u0A05-\\u0A0A\\u0A0F\\u0A10\\u0A13-\\u0A28\\u0A2A-\\u0A30\\u0A32\\u0A33\\u0A35\\u0A36\\u0A38\\u0A39\\u0A59-\\u0A5C\\u0A5E\\u0A66-\\u0A6F\\u0A72-\\u0A74\\u0A85-\\u0A8D\\u0A8F-\\u0A91\\u0A93-\\u0AA8\\u0AAA-\\u0AB0\\u0AB2\\u0AB3\\u0AB5-\\u0AB9\\u0ABD\\u0AD0\\u0AE0\\u0AE1\\u0AE6-\\u0AEF\\u0AF9\\u0B05-\\u0B0C\\u0B0F\\u0B10\\u0B13-\\u0B28\\u0B2A-\\u0B30\\u0B32\\u0B33\\u0B35-\\u0B39\\u0B3D\\u0B5C\\u0B5D\\u0B5F-\\u0B61\\u0B66-\\u0B6F\\u0B71-\\u0B77\\u0B83\\u0B85-\\u0B8A\\u0B8E-\\u0B90\\u0B92-\\u0B95\\u0B99\\u0B9A\\u0B9C\\u0B9E\\u0B9F\\u0BA3\\u0BA4\\u0BA8-\\u0BAA\\u0BAE-\\u0BB9\\u0BD0\\u0BE6-\\u0BF2\\u0C05-\\u0C0C\\u0C0E-\\u0C10\\u0C12-\\u0C28\\u0C2A-\\u0C39\\u0C3D\\u0C58-\\u0C5A\\u0C5C\\u0C5D\\u0C60\\u0C61\\u0C66-\\u0C6F\\u0C78-\\u0C7E\\u0C80\\u0C85-\\u0C8C\\u0C8E-\\u0C90\\u0C92-\\u0CA8\\u0CAA-\\u0CB3\\u0CB5-\\u0CB9\\u0CBD\\u0CDC-\\u0CDE\\u0CE0\\u0CE1\\u0CE6-\\u0CEF\\u0CF1\\u0CF2\\u0D04-\\u0D0C\\u0D0E-\\u0D10\\u0D12-\\u0D3A\\u0D3D\\u0D4E\\u0D54-\\u0D56\\u0D58-\\u0D61\\u0D66-\\u0D78\\u0D7A-\\u0D7F\\u0D85-\\u0D96\\u0D9A-\\u0DB1\\u0DB3-\\u0DBB\\u0DBD\\u0DC0-\\u0DC6\\u0DE6-\\u0DEF\\u0E01-\\u0E30\\u0E32\\u0E33\\u0E40-\\u0E46\\u0E50-\\u0E59\\u0E81\\u0E82\\u0E84\\u0E86-\\u0E8A\\u0E8C-\\u0EA3\\u0EA5\\u0EA7-\\u0EB0\\u0EB2\\u0EB3\\u0EBD\\u0EC0-\\u0EC4\\u0EC6\\u0ED0-\\u0ED9\\u0EDC-\\u0EDF\\u0F00\\u0F20-\\u0F33\\u0F40-\\u0F47\\u0F49-\\u0F6C\\u0F88-\\u0F8C\\u1000-\\u102A\\u103F-\\u1049\\u1050-\\u1055\\u105A-\\u105D\\u1061\\u1065\\u1066\\u106E-\\u1070\\u1075-\\u1081\\u108E\\u1090-\\u1099\\u10A0-\\u10C5\\u10C7\\u10CD\\u10D0-\\u10FA\\u10FC-\\u1248\\u124A-\\u124D\\u1250-\\u1256\\u1258\\u125A-\\u125D\\u1260-\\u1288\\u128A-\\u128D\\u1290-\\u12B0\\u12B2-\\u12B5\\u12B8-\\u12BE\\u12C0\\u12C2-\\u12C5\\u12C8-\\u12D6\\u12D8-\\u1310\\u1312-\\u1315\\u1318-\\u135A\\u1369-\\u137C\\u1380-\\u138F\\u13A0-\\u13F5\\u13F8-\\u13FD\\u1401-\\u166C\\u166F-\\u167F\\u1681-\\u169A\\u16A0-\\u16EA\\u16EE-\\u16F8\\u1700-\\u1711\\u171F-\\u1731\\u1740-\\u1751\\u1760-\\u176C\\u176E-\\u1770\\u1780-\\u17B3\\u17D7\\u17DC\\u17E0-\\u17E9\\u17F0-\\u17F9\\u1810-\\u1819\\u1820-\\u1878\\u1880-\\u1884\\u1887-\\u18A8\\u18AA\\u18B0-\\u18F5\\u1900-\\u191E\\u1946-\\u196D\\u1970-\\u1974\\u1980-\\u19AB\\u19B0-\\u19C9\\u19D0-\\u19DA\\u1A00-\\u1A16\\u1A20-\\u1A54\\u1A80-\\u1A89\\u1A90-\\u1A99\\u1AA7\\u1B05-\\u1B33\\u1B45-\\u1B4C\\u1B50-\\u1B59\\u1B83-\\u1BA0\\u1BAE-\\u1BE5\\u1C00-\\u1C23\\u1C40-\\u1C49\\u1C4D-\\u1C7D\\u1C80-\\u1C8A\\u1C90-\\u1CBA\\u1CBD-\\u1CBF\\u1CE9-\\u1CEC\\u1CEE-\\u1CF3\\u1CF5\\u1CF6\\u1CFA\\u1D00-\\u1DBF\\u1E00-\\u1F15\\u1F18-\\u1F1D\\u1F20-\\u1F45\\u1F48-\\u1F4D\\u1F50-\\u1F57\\u1F59\\u1F5B\\u1F5D\\u1F5F-\\u1F7D\\u1F80-\\u1FB4\\u1FB6-\\u1FBC\\u1FBE\\u1FC2-\\u1FC4\\u1FC6-\\u1FCC\\u1FD0-\\u1FD3\\u1FD6-\\u1FDB\\u1FE0-\\u1FEC\\u1FF2-\\u1FF4\\u1FF6-\\u1FFC\\u2070\\u2071\\u2074-\\u2079\\u207F-\\u2089\\u208F-\\u209F\\u2102\\u2107\\u210A-\\u2113\\u2115\\u2119-\\u211D\\u2124\\u2126\\u2128\\u212A-\\u212D\\u212F-\\u2139\\u213C-\\u213F\\u2145-\\u2149\\u214E\\u2150-\\u2189\\u2460-\\u249B\\u24EA-\\u24FF\\u2776-\\u2793\\u2C00-\\u2CE4\\u2CEB-\\u2CEE\\u2CF2\\u2CF3\\u2CFD\\u2D00-\\u2D25\\u2D27\\u2D2D\\u2D30-\\u2D67\\u2D6F\\u2D80-\\u2D96\\u2DA0-\\u2DA6\\u2DA8-\\u2DAE\\u2DB0-\\u2DB6\\u2DB8-\\u2DBE\\u2DC0-\\u2DC6\\u2DC8-\\u2DCE\\u2DD0-\\u2DD6\\u2DD8-\\u2DDE\\u2E2F\\u3005-\\u3007\\u3021-\\u3029\\u3031-\\u3035\\u3038-\\u303C\\u3041-\\u3096\\u309D-\\u309F\\u30A1-\\u30FA\\u30FC-\\u30FF\\u3105-\\u312F\\u3131-\\u318E\\u3192-\\u3195\\u31A0-\\u31BF\\u31F0-\\u31FF\\u3220-\\u3229\\u3248-\\u324F\\u3251-\\u325F\\u3280-\\u3289\\u32B1-\\u32BF\\u3400-\\u4DBF\\u4E00-\\uA48C\\uA4D0-\\uA4FD\\uA500-\\uA60C\\uA610-\\uA62B\\uA640-\\uA66E\\uA67F-\\uA69D\\uA6A0-\\uA6EF\\uA717-\\uA71F\\uA722-\\uA788\\uA78B-\\uA7DD\\uA7E2\\uA7F1-\\uA801\\uA803-\\uA805\\uA807-\\uA80A\\uA80C-\\uA822\\uA830-\\uA835\\uA840-\\uA873\\uA882-\\uA8B3\\uA8D0-\\uA8D9\\uA8F2-\\uA8F7\\uA8FB\\uA8FD\\uA8FE\\uA900-\\uA925\\uA930-\\uA946\\uA960-\\uA97C\\uA984-\\uA9B2\\uA9CF-\\uA9D9\\uA9E0-\\uA9E4\\uA9E6-\\uA9FE\\uAA00-\\uAA28\\uAA40-\\uAA42\\uAA44-\\uAA4B\\uAA50-\\uAA59\\uAA60-\\uAA76\\uAA7A\\uAA7E-\\uAAAF\\uAAB1\\uAAB5\\uAAB6\\uAAB9-\\uAABD\\uAAC0\\uAAC2\\uAADB-\\uAADD\\uAAE0-\\uAAEA\\uAAF2-\\uAAF4\\uAB01-\\uAB06\\uAB09-\\uAB0E\\uAB11-\\uAB16\\uAB20-\\uAB26\\uAB28-\\uAB2E\\uAB30-\\uAB5A\\uAB5C-\\uAB69\\uAB6C\\uAB6D\\uAB70-\\uABE2\\uABF0-\\uABF9\\uAC00-\\uD7A3\\uD7B0-\\uD7C6\\uD7CB-\\uD7FB\\uF900-\\uFA6D\\uFA70-\\uFAD9\\uFB00-\\uFB06\\uFB13-\\uFB17\\uFB1D\\uFB1F-\\uFB28\\uFB2A-\\uFB36\\uFB38-\\uFB3C\\uFB3E\\uFB40\\uFB41\\uFB43\\uFB44\\uFB46-\\uFBB1\\uFBD3-\\uFD3D\\uFD50-\\uFD8F\\uFD92-\\uFDC7\\uFDF0-\\uFDFB\\uFE70-\\uFE74\\uFE76-\\uFEFC\\uFF10-\\uFF19\\uFF21-\\uFF3A\\uFF41-\\uFF5A\\uFF66-\\uFFBE\\uFFC2-\\uFFC7\\uFFCA-\\uFFCF\\uFFD2-\\uFFD7\\uFFDA-\\uFFDC]|[\\uD800][\\uDC00-\\uDC0B\\uDC0D-\\uDC26\\uDC28-\\uDC3A\\uDC3C\\uDC3D\\uDC3F-\\uDC4D\\uDC50-\\uDC5D\\uDC80-\\uDCFA\\uDD07-\\uDD33\\uDD40-\\uDD78\\uDD8A\\uDD8B\\uDE80-\\uDE9C\\uDEA0-\\uDED0\\uDEE1-\\uDEFB\\uDF00-\\uDF23\\uDF2D-\\uDF4A\\uDF50-\\uDF75\\uDF80-\\uDF9D\\uDFA0-\\uDFC3\\uDFC8-\\uDFCF\\uDFD1-\\uDFD5]|[\\uD801][\\uDC00-\\uDC9D\\uDCA0-\\uDCA9\\uDCB0-\\uDCD3\\uDCD8-\\uDCFB\\uDD00-\\uDD27\\uDD30-\\uDD63\\uDD70-\\uDD7A\\uDD7C-\\uDD8A\\uDD8C-\\uDD92\\uDD94\\uDD95\\uDD97-\\uDDA1\\uDDA3-\\uDDB1\\uDDB3-\\uDDB9\\uDDBB\\uDDBC\\uDDC0-\\uDDF3\\uDE00-\\uDF36\\uDF40-\\uDF55\\uDF60-\\uDF67\\uDF80-\\uDF85\\uDF87-\\uDFB0\\uDFB2-\\uDFBF]|[\\uD802][\\uDC00-\\uDC05\\uDC08\\uDC0A-\\uDC35\\uDC37\\uDC38\\uDC3C\\uDC3F-\\uDC55\\uDC58-\\uDC76\\uDC79-\\uDC9E\\uDCA7-\\uDCAF\\uDCE0-\\uDCF2\\uDCF4\\uDCF5\\uDCFB-\\uDD1B\\uDD20-\\uDD39\\uDD40-\\uDD59\\uDD80-\\uDDB7\\uDDBC-\\uDDCF\\uDDD2-\\uDE00\\uDE10-\\uDE13\\uDE15-\\uDE17\\uDE19-\\uDE35\\uDE40-\\uDE48\\uDE60-\\uDE7E\\uDE80-\\uDE9F\\uDEC0-\\uDEC7\\uDEC9-\\uDEE4\\uDEEB-\\uDEEF\\uDF00-\\uDF35\\uDF40-\\uDF55\\uDF58-\\uDF72\\uDF78-\\uDF91\\uDFA9-\\uDFAF]|[\\uD803][\\uDC00-\\uDC48\\uDC80-\\uDCB2\\uDCC0-\\uDCF2\\uDCFA-\\uDD23\\uDD30-\\uDD39\\uDD40-\\uDD65\\uDD6F-\\uDD85\\uDE60-\\uDE7E\\uDE80-\\uDEA9\\uDEB0\\uDEB1\\uDEC2-\\uDEC7\\uDED9-\\uDEEE\\uDF00-\\uDF27\\uDF30-\\uDF45\\uDF51-\\uDF54\\uDF70-\\uDF81\\uDFB0-\\uDFCB\\uDFE0-\\uDFF6]|[\\uD804][\\uDC03-\\uDC37\\uDC52-\\uDC6F\\uDC71\\uDC72\\uDC75\\uDC83-\\uDCAF\\uDCD0-\\uDCE8\\uDCF0-\\uDCF9\\uDD03-\\uDD26\\uDD36-\\uDD3F\\uDD44\\uDD47\\uDD50-\\uDD72\\uDD76\\uDD83-\\uDDB2\\uDDC1-\\uDDC4\\uDDD0-\\uDDDA\\uDDDC\\uDDE1-\\uDDF4\\uDE00-\\uDE11\\uDE13-\\uDE2B\\uDE3F\\uDE40\\uDE80-\\uDE86\\uDE88\\uDE8A-\\uDE8D\\uDE8F-\\uDE9D\\uDE9F-\\uDEA8\\uDEB0-\\uDEDE\\uDEF0-\\uDEF9\\uDF05-\\uDF0C\\uDF0F\\uDF10\\uDF13-\\uDF28\\uDF2A-\\uDF30\\uDF32\\uDF33\\uDF35-\\uDF39\\uDF3D\\uDF50\\uDF5D-\\uDF61\\uDF80-\\uDF89\\uDF8B\\uDF8E\\uDF90-\\uDFB5\\uDFB7\\uDFD1\\uDFD3]|[\\uD805][\\uDC00-\\uDC34\\uDC47-\\uDC4A\\uDC50-\\uDC59\\uDC5F-\\uDC61\\uDC80-\\uDCAF\\uDCC4\\uDCC5\\uDCC7\\uDCD0-\\uDCD9\\uDD80-\\uDDAE\\uDDD8-\\uDDDB\\uDE00-\\uDE2F\\uDE44\\uDE50-\\uDE59\\uDE80-\\uDEAA\\uDEB8\\uDEC0-\\uDEC9\\uDED0-\\uDEE3\\uDF00-\\uDF1A\\uDF30-\\uDF3B\\uDF40-\\uDF46]|[\\uD806][\\uDC00-\\uDC2B\\uDCA0-\\uDCF2\\uDCFF-\\uDD06\\uDD09\\uDD0C-\\uDD13\\uDD15\\uDD16\\uDD18-\\uDD2F\\uDD3F\\uDD41\\uDD50-\\uDD59\\uDDA0-\\uDDA7\\uDDAA-\\uDDD0\\uDDE1\\uDDE3\\uDE00\\uDE0B-\\uDE32\\uDE3A\\uDE50\\uDE5C-\\uDE89\\uDE9D\\uDEB0-\\uDEF8\\uDF0A\\uDFC0-\\uDFE0\\uDFF0-\\uDFF9]|[\\uD807][\\uDC00-\\uDC08\\uDC0A-\\uDC2E\\uDC40\\uDC50-\\uDC6C\\uDC72-\\uDC8F\\uDD00-\\uDD06\\uDD08\\uDD09\\uDD0B-\\uDD30\\uDD46\\uDD50-\\uDD59\\uDD60-\\uDD65\\uDD67\\uDD68\\uDD6A-\\uDD89\\uDD98\\uDDA0-\\uDDA9\\uDDB0-\\uDDDB\\uDDE0-\\uDDE9\\uDDF1\\uDEE0-\\uDEF2\\uDF02\\uDF04-\\uDF10\\uDF12-\\uDF33\\uDF50-\\uDF59\\uDFB0\\uDFC0-\\uDFD4]|[\\uD808][\\uDC00-\\uDF99]|[\\uD809][\\uDC00-\\uDC6F\\uDC75-\\uDD43\\uDD50-\\uDE86]|[\\uD80B][\\uDF90-\\uDFF0]|[\\uD80C\\uD80E\\uD80F\\uD81C-\\uD822\\uD840-\\uD868\\uD86A-\\uD86D\\uD86F-\\uD872\\uD874-\\uD879\\uD880-\\uD883\\uD885-\\uD88C\\uD8B4-\\uD8BE][\\uDC00-\\uDFFF]|[\\uD80D][\\uDC00-\\uDC2F\\uDC41-\\uDC46\\uDC60-\\uDFFF]|[\\uD810][\\uDC00-\\uDFFA]|[\\uD811][\\uDC00-\\uDE46]|[\\uD818][\\uDD00-\\uDD1D\\uDD30-\\uDD39]|[\\uD81A][\\uDC00-\\uDE38\\uDE40-\\uDE5E\\uDE60-\\uDE69\\uDE70-\\uDEBE\\uDEC0-\\uDEC9\\uDED0-\\uDEED\\uDF00-\\uDF2F\\uDF40-\\uDF43\\uDF50-\\uDF59\\uDF5B-\\uDF61\\uDF63-\\uDF77\\uDF7D-\\uDF8F]|[\\uD81B][\\uDD40-\\uDD6C\\uDD70-\\uDD79\\uDE40-\\uDE96\\uDEA0-\\uDEB8\\uDEBB-\\uDED3\\uDF00-\\uDF4A\\uDF50\\uDF93-\\uDF9F\\uDFE0\\uDFE1\\uDFE3\\uDFF2-\\uDFF6]|[\\uD823][\\uDC00-\\uDCDA\\uDCFF-\\uDD20\\uDD80-\\uDDF2\\uDE00-\\uDFFF]|[\\uD824][\\uDC00-\\uDD91\\uDDA0-\\uDDD2]|[\\uD82B][\\uDFF0-\\uDFF3\\uDFF5-\\uDFFB\\uDFFD\\uDFFE]|[\\uD82C][\\uDC00-\\uDD28\\uDD32\\uDD50-\\uDD52\\uDD55\\uDD64-\\uDD68\\uDD70-\\uDEFB]|[\\uD82F][\\uDC00-\\uDC6A\\uDC70-\\uDC7C\\uDC80-\\uDC88\\uDC90-\\uDC99]|[\\uD833][\\uDCF0-\\uDCF9]|[\\uD834][\\uDEC0-\\uDED3\\uDEE0-\\uDEF3\\uDF60-\\uDF78]|[\\uD835][\\uDC00-\\uDC54\\uDC56-\\uDC9C\\uDC9E\\uDC9F\\uDCA2\\uDCA5\\uDCA6\\uDCA9-\\uDCAC\\uDCAE-\\uDCB9\\uDCBB\\uDCBD-\\uDCC3\\uDCC5-\\uDD05\\uDD07-\\uDD0A\\uDD0D-\\uDD14\\uDD16-\\uDD1C\\uDD1E-\\uDD39\\uDD3B-\\uDD3E\\uDD40-\\uDD44\\uDD46\\uDD4A-\\uDD50\\uDD52-\\uDEA6\\uDEA8-\\uDEC0\\uDEC2-\\uDEDA\\uDEDC-\\uDEFA\\uDEFC-\\uDF14\\uDF16-\\uDF34\\uDF36-\\uDF4E\\uDF50-\\uDF6E\\uDF70-\\uDF88\\uDF8A-\\uDFA8\\uDFAA-\\uDFC2\\uDFC4-\\uDFCB\\uDFCE-\\uDFFF]|[\\uD837][\\uDF00-\\uDF81\\uDF90-\\uDF96\\uDFCD-\\uDFFF]|[\\uD838][\\uDC30-\\uDC6D\\uDD00-\\uDD2C\\uDD37-\\uDD3D\\uDD40-\\uDD49\\uDD4E\\uDE90-\\uDEAD\\uDEC0-\\uDEEB\\uDEF0-\\uDEF9]|[\\uD839][\\uDCD0-\\uDCEB\\uDCF0-\\uDCF9\\uDDD0-\\uDDED\\uDDF0-\\uDDFA\\uDEC0-\\uDEDE\\uDEE0-\\uDEE2\\uDEE4\\uDEE5\\uDEE7-\\uDEED\\uDEF0-\\uDEF4\\uDEFE\\uDEFF\\uDFE0-\\uDFE6\\uDFE8-\\uDFEB\\uDFED\\uDFEE\\uDFF0-\\uDFFE]|[\\uD83A][\\uDC00-\\uDCC4\\uDCC7-\\uDCCF\\uDD00-\\uDD43\\uDD4B\\uDD50-\\uDD59]|[\\uD83B][\\uDC71-\\uDCAB\\uDCAD-\\uDCAF\\uDCB1-\\uDCB4\\uDD01-\\uDD2D\\uDD2F-\\uDD3D\\uDE00-\\uDE03\\uDE05-\\uDE1F\\uDE21\\uDE22\\uDE24\\uDE27\\uDE29-\\uDE32\\uDE34-\\uDE37\\uDE39\\uDE3B\\uDE42\\uDE47\\uDE49\\uDE4B\\uDE4D-\\uDE4F\\uDE51\\uDE52\\uDE54\\uDE57\\uDE59\\uDE5B\\uDE5D\\uDE5F\\uDE61\\uDE62\\uDE64\\uDE67-\\uDE6A\\uDE6C-\\uDE72\\uDE74-\\uDE77\\uDE79-\\uDE7C\\uDE7E\\uDE80-\\uDE89\\uDE8B-\\uDE9B\\uDEA1-\\uDEA3\\uDEA5-\\uDEA9\\uDEAB-\\uDEBB]|[\\uD83C][\\uDD00-\\uDD0C]|[\\uD83E][\\uDFF0-\\uDFF9]|[\\uD869][\\uDC00-\\uDEDF\\uDF00-\\uDFFF]|[\\uD86E][\\uDC00-\\uDC1E\\uDC20-\\uDFFF]|[\\uD873][\\uDC00-\\uDEAD\\uDEB0-\\uDFFF]|[\\uD87A][\\uDC00-\\uDFE0\\uDFF0-\\uDFFF]|[\\uD87B][\\uDC00-\\uDE5D]|[\\uD87E][\\uDC00-\\uDE1D]|[\\uD884][\\uDC00-\\uDF4A\\uDF50-\\uDFFF]|[\\uD88D][\\uDC00-\\uDC79]|[\\uD8BF][\\uDC00-\\uDC3F])';
    const LETTER_OR_DIGIT = WORD_CHARACTER;
    // A delimiter before one of these is part of a larger character, not a delimiter.
    const GRAPHEME_EXTENDER = '[\\u0300-\\u036F\\u1AB0-\\u1AFF\\u1DC0-\\u1DFF\\u200D\\u20D0-\\u20FF\\uFE00-\\uFE0F\\uFE20-\\uFE2F]';
    // C2-I-026: the characters on the two sides of braced comments are tested as if glued.
    const BRACED_COMMENTS = '(?:\\{%(?:[^%]|%(?!\\})){0,4096}?%\\})*';
    const BARE_CODE = '```(?:[^`\\n]|`(?!``)){1,4096}```(?!`)|``(?:[^`\\n]|`(?!`)){1,4096}``(?!`)|`[^`\\n]{1,4096}`(?!`)';
    // The `=` of a comparison neither opens nor closes (PART 9 §9).
    const bareCloser = (d) => `(?<=\\S)(?<!\\s(?=\\{%)${BRACED_COMMENTS})${d === '=' ? '(?<!(?<!\\\\)(?:\\\\\\\\){0,32}[>!])(?:(?<!(?<!\\\\)(?:\\\\\\\\){0,32}<)=|=(?=[=>]))' : d}(?!${BRACED_COMMENTS}${LETTER_OR_DIGIT})`;
    // A braced span's body: a braced span of another kind, a closed code span
    // and a link destination or autolink are atoms, so the closer is the first
    // one outside all three. An insertion or deletion (`atoms` false) closes at
    // its first closer.
    const DESTINATION_SOURCE = OPAQUE_INLINE_SOURCE.replace(OPAQUE_BRACED_SOURCE + '|', '');
    const braced = (d, opener, atoms = true) => {
        const atom = '(?:' + (atoms ? sameKindAtoms(d) + '|' + bracedSource(BRACED_KINDS.filter((kind) => kind !== d)) + '|' : '')
            + `${BARE_CODE}|${DESTINATION_SOURCE})`;
        // The cheap scan, tempered on the delimiter, fails fast where no closer
        // exists at all.
        const run = `(?:[^${d}\\n]|\\n(?![ \\t]*\\n)){0,4096}`;
        const cheap = `${run}(?:${d}(?!\\})${run}){0,32}${d}\\}`;
        const body = `(?:${atom}|\\\\(?:[^\\n]|\\n(?![ \\t]*\\n))|(?!${atom})[^\\n\\\\]|\\n(?![ \\t]*\\n)){0,4096}?`;
        return {
            begin: new RegExp(`${opener.source}(?=${cheap})(?=${body}${d}\\})`),
            end: new RegExp(`${d}\\}`),
        };
    };
    // A whole bare run per delimiter, for a block glued to its closer (carve-grammars#867).
    const BARE_RUNS = [];
    const SPACE_BEFORE_COMMENTS = /\s(?:\{%(?:[^%]|%(?!\}))*%\})+$/;
    const bare = (d, opener) => {
        const opaque = OPAQUE_INLINE_SOURCE.replace(OPAQUE_BRACED_SOURCE, sameKindAtoms(d) + '|' + bracedSource(BRACED_KINDS.filter((kind) => kind !== d)));
        // Keep the whitespace and letter cases disjoint for repeated `*a`.
        // An own delimiter between two word characters ends the run (PART 9 §9 R2).
        const atom = `(?:\\\\(?:[^\\n]|\\n(?![ \\t]*\\n))|${BARE_CODE}|${opaque}|(?<=\\s${BRACED_COMMENTS})${d}(?!${BRACED_COMMENTS}${LETTER_OR_DIGIT})|(?<!${LETTER_OR_DIGIT}${BRACED_COMMENTS})${d}(?=${BRACED_COMMENTS}${LETTER_OR_DIGIT})|(?<=${LETTER_OR_DIGIT})${d}(?=${GRAPHEME_EXTENDER})`
            + `${d === '=' ? '|[>!]=|<=(?![=>])' : ''}|(?!${opaque})[^${d}\\\\\\n\`]|\\n(?![ \\t]*\\n))`;
        // A plain scan for any closer runs first: the atom scan re-reads every
        // braced span from each opener, so openers with no closer went cubic.
        // Tempered on disjoint non-closer cases, so a failure costs one pass.
        const precheck = `(?:[^${d}\\n]|${d === '=' ? '[>!]=|<=(?![=>])|' : ''}\\n(?![ \\t]*\\n)|(?<=\\s)${d}|(?<!\\s)${d}(?=${LETTER_OR_DIGIT})|(?<=%\\})${d}|${d}(?=\\{%)){0,4096}${bareCloser(d)}`;
        // A word before the opener, or a space after it, counts through braced comments.
        opener = new RegExp(`(?<!(?:${LETTER_OR_DIGIT}|${d})(?=\\{%)${BRACED_COMMENTS})${opener.source}(?!(?=\\{%)${BRACED_COMMENTS}\\s)`);
        BARE_RUNS.push([d.replace('\\', ''), new RegExp(`${opener.source}(?=${precheck})${atom}{1,4096}?${bareCloser(d)}`, 'g')]);
        return {
            // 0.2 has no bare underline, strike or highlight; the 0.2 wrapper drops these.
            ...(['_', '~', '='].includes(d) ? { bareSpanOf01: true } : {}),
            // The closer lookaheads run in 'on:begin', behind a per-document
            // closer index: in the begin they scanned up to 4096 characters
            // from every opener with no closer (carve-grammars#1002). Kept on
            // the mode so the grammar-wide regex rewrites reach them.
            begin: opener,
            bareDelimiter: d.replace('\\', ''),
            bareCloser: new RegExp(bareCloser(d), 'y'),
            bareRunAhead: new RegExp(`(?=${precheck})(?=${atom}{1,4096}?${bareCloser(d)})`, 'y'),
            'on:begin': (m, resp) => {
                if (!bareRunCloses(m.rule, m.input, m.index + m[0].length)) resp.ignoreMatch();
            },
            // A lookbehind in `end` never matches in highlight.js, so a delimiter
            // after whitespace is consumed by a content mode instead.
            end: new RegExp(`${d}(?!${BRACED_COMMENTS}${LETTER_OR_DIGIT})`),
            // A space before braced comments makes the delimiter no closer; an end cannot look behind.
            'on:end': (m, resp) => {
                if (m.input[m.index - 1] === '}' && SPACE_BEFORE_COMMENTS.test(m.input.slice(Math.max(0, m.index - 4096), m.index))) resp.ignoreMatch();
            },
        };
    };
    /**
     * A begin/end mode opens its span the moment `begin` matches, whether or
     * not the closer ever arrives - so an unpartnered delimiter colors every
     * remaining character of the document. `:_[x]` is an inline extension, not
     * an underline, and it used to highlight the rest of the file.
     *
     * The lookahead requires the closer to exist before the paragraph ends.
     * The scan admits a non-newline OR a newline that is not followed by a
     * blank line, so a mark may still span lines the way the engine does
     * (`/multi<newline>line/` is one <em>) but cannot reach into the next
     * block. The two branches start on disjoint characters, so the run is
     * effectively deterministic rather than a backtracking hazard.
     *
     * @param {RegExp} opener - the delimiter that starts the span.
     * @param {RegExp} closer - the delimiter that ends it.
     * @returns {object} the mode's `begin`/`end` pair, so the closer used by
     *   the guard and the closer used by the mode cannot drift apart.
     */
    const paired = (opener, closer) => {
        // The guard used to be written `(?:[^\n]|\n(?!\s*\n))*?` - unbounded,
        // lazy, and free to cross newlines. Proving there is NO closer therefore
        // cost a whole paragraph from every position, and a document made of
        // openers went quadratic in its own length: 400-750 ms on 24 KB across
        // all eight braced modes, x3.3-6.9 per doubling (carve-grammars#300),
        // in a file the package ships. THIRTEEN modes pay it, so this is one
        // site rather than thirteen fixes.
        //
        // Unrolled the way `prism/carve.js` unrolls its brace rules: a run that
        // stops at the closer's own first character, then a bounded repetition
        // of that character NOT starting a closer, plus another such run. Both
        // pieces are DERIVED from the `closer` argument - `lead` is its first
        // (possibly escaped) character, `rest` is everything after it - for the
        // same reason the guard is generated from the closer at all: the
        // tempering and the mode's `end` cannot drift apart.
        //
        // `lead` followed by a negative lookahead on `rest` reads "this
        // delimiter is not the closer". Where `rest` is itself negative
        // (`/=(?![=\w])/`) the double negation means "followed by a word
        // character", which is right - and at end of input it correctly refuses,
        // because there the closer WOULD match.
        //
        // Same language as before within the bounds. Past them the guard fails
        // and the mode does not open, which is the safe direction: an unopened
        // span colors nothing, where an unclosed one used to color the rest of
        // the document.
        const [, lead, rest] = /^(?<![^\r\n])(\\[\s\S]|[\s\S])([\s\S]*)$(?![^\r\n])/.exec(closer.source);
        const literal = lead.length === 2 ? lead[1] : lead;
        const inClass = /[\\\]^-]/.test(literal) ? '\\' + literal : literal;
        const plainAtom = `[^${inClass}\\n]`;
        const run = `(?:${plainAtom}|\\n(?!\\s*\\n)){0,4096}`;
        const guard = `${run}(?:${lead}(?!${rest})${run}){0,32}${closer.source}`;
        return {
            begin: new RegExp(`${opener.source}(?=${guard})`),
            end: closer,
            contains: [],
        };
    };

    // Escaped characters: \* \[ etc
    //
    // DEFINED HERE, above the modes rather than beside HARD_BREAK where it used
    // to sit, because HIGHLIGHT now `contains` it (carve-grammars#390) and a
    // `const` cannot be read before its own declaration.
    const ESCAPE = {
        className: 'symbol',
        begin: /\\(?:[!"#$%&'()*+,.\/:;<=>?@\[\\\]^_`{|}~-]| (?![ \t]*$))/,
        relevance: 0,
    };

    // Forced intraword family (PART 9 S22). Content may contain the delimiter
    // (`{/a/b/}` is <em>a/b</em>), so the run ends at the closing `X}`. These
    // must precede ATTRIBUTE, or `{_path_}` reads as a boolean attribute.
    const FORCED_STRONG = { className: 'strong', ...braced('\\*', /\{\*(?!\*\})/), relevance: 5 };
    const FORCED_EMPHASIS = { className: 'emphasis', ...braced('/', /\{\/(?!\/\})/), relevance: 5 };
    const FORCED_UNDERLINE = { className: 'emphasis', ...braced('_', /\{_(?!_\})/), relevance: 5 };
    const FORCED_STRIKE = {
        className: 'deletion',
        // Forced content may be whitespace, but the empty `{~~}` is literal.
        ...braced('~', /\{~(?!~\})/),
        relevance: 5,
    };

    /*
     * The FIFTH braced spelling, `{=x=}` (grammar.ebnf `forced_highlight`).
     *
     * Its four siblings above each have a mode; this one did not, and the row
     * read UNMEASURED because a name cannot tell `{=x=}` from `=x=` and the
     * only name in the vocabulary was HIGHLIGHT's. Reading the opener answers
     * it: HIGHLIGHT is `(?<![=\w])=(?=\S)`, the BARE rule, with no braced
     * alternative - it claims the inner `=` of `{=x=}` as a side effect and
     * leaves the braces unscoped, which is not the construct being recognized.
     *
     * `paired()` is what keeps this off a raw-inline format marker: `{=html}`
     * has no `=}` ahead of it, so the guard fails and the mode does not open,
     * leaving RAW_FORMAT the `{=[a-zA-Z]+\}` it already matches.
     *
     * Forced content may consist only of whitespace, but the empty `{==}` is
     * literal, like every other empty pair in the family.
     */
    const FORCED_HIGHLIGHT = { className: 'addition', ...braced('=', /\{=(?!=\})/), relevance: 5 };

    const ATTRIBUTE_EMPTY = {
        className: 'attr',
        // Valid only glued to a preceding `]` (`[x]{}`); a bare `{}` is literal.
        begin: /(?<=\])\{\s*\}/,
        'on:begin': (m) => {
            // An empty run adds no attributes to an extension (C2-I-040).
            const open = bracketOpener(m.input, m.index);
            const before = open < 0 ? '' : m.input.slice(lineStartBefore(m.input, open), open);
            const extension = new RegExp('(?:(?<!:)|(?<=\\\\:)):'
                + '(?:[A-Za-z]|[A-Za-z_][A-Za-z0-9_-]*[A-Za-z0-9])$');
            const leafName = /::(?:[A-Za-z]|[A-Za-z_][A-Za-z0-9_-]*[A-Za-z0-9])$/.test(before);
            const lineEnd = m.input.indexOf('\n', m.index);
            const line = m.input.slice(lineStartBefore(m.input, m.index), lineEnd < 0 ? undefined : lineEnd);
            const leaf = leafName && (LEAF_EXTENSION.begin.test(line) || LEAF_EXTENSION_ON_MARKER_LINE.begin.test(line))
                && LEAF_LABEL_LINE.test(m.input.slice(open + 1, lineEnd < 0 ? undefined : lineEnd));
            m.rule.scope = extension.test(before) || leaf ? undefined : 'attr';
        },
        relevance: 5,
    };
    // A delimited comment joins no attribute run (carve#2932), so a glued block
    // fails when its run starts right after a comment's `%}`; the opener is
    // required because `{k=a%}` ends an attribute block the same way. Checked
    // only after a block matched; bounded, so a run past 64 blocks scopes its tail.
    // The closer a block glues to is not an escaped character: `x\]{.c}` is text.
    const afterEscape = '(?<!(?<!\\\\)(?:\\\\\\\\){0,32}\\\\[^\\n])';
    const noCommentRun = '(?<!\\{%(?:[^%\\n]|%(?!\\})|\\n(?![ \\t\\r]*\\n)){0,4096}%\\}(?:[ \\t]{0,64}\\{[^{}\\n]{0,512}\\}){1,64})';
    const linkDestinationBeforeAttr = '(?:(?=\\{)(?<=(?<!\\\\)(?:\\\\\\\\){0,32}\\[(?:[^\\[\\]\\\\\\n]|\\\\.){0,4096}\\]\\((?:[^()\\n]|\\([^()\\n]{0,256}\\)|\\([^()\\n]{0,256}\\([^()\\n]{0,256}\\)[^()\\n]{0,256}\\)){0,2048}\\))|(?=\\{)(?<=(?:^(?<![^\\r\\n])|\\n)[^\\[\\]\\n]{0,4096}(?<!(?<!\\\\)(?:\\\\\\\\){0,32}\\\\)\\]\\((?:[^()\\n]|\\([^()\\n]{0,256}\\)|\\([^()\\n]{0,256}\\([^()\\n]{0,256}\\)[^()\\n]{0,256}\\)){0,2048}\\)))';
    const SPAN_ATTRIBUTE = {
        className: 'attr',
        begin: new RegExp('(?=\\{)(?<=(?<!\\\\)(?:\\\\\\\\){0,32}\\[(?:[^\\]\\n\\\\]|\\\\[^\\n])+\\])(?<!\\!\\[[^\\]\\n]+\\])(?<!\\]\\[[^\\]\\n]+\\])\\{(?=[ \t]*(?:' + ATTR_ITEM + '[ \t]+)*(?:kbd(?=[ \t}])|(?:abbr|time)=))(?=[ \t]*' + ATTR_ITEM + '(?:[ \t]+' + ATTR_ITEM + ')*[ \t]*\\})'),
        end: /\}/,
        contains: [
            { className: 'string', begin: /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/ },
            { className: 'built_in', begin: /(?<=[\s{])(?:kbd(?=[\s}])|(?:abbr|time)(?==))/ },
        ],
        relevance: 5,
    };
    // `08-attributes.ebnf` `continuation`: an attribute line wraps only onto a
    // line indented past its `{` column, tabs expanded to stops of 4 (PART 7).
    // One branch per opener column counts both lines exactly. A `{` past
    // ATTR_LINE_COLUMNS takes any continuation past that column and `on:begin`
    // checks the rest: it cannot veto (`ignoreMatch()` is banned here), and the
    // scope it drops leaves that text unhighlighted, so the regex refuses first.
    const ATTR_LINE_COLUMNS = 16;
    const tabStops = (count) => count ? '(?: {4}| {0,3}\\t){' + count + '}' : '';
    const atColumn = (column) => tabStops(column >> 2) + (column & 3 ? ' {' + (column & 3) + '}' : '');
    const pastColumn = (column) => {
        const reach = column + 1;
        return tabStops(reach >> 2) + (reach & 3 ? '(?: {' + (reach & 3) + '}| {0,' + ((reach & 3) - 1) + '}\\t)' : '') + '[ \\t]*';
    };
    const indentColumn = (text, from) => {
        let column = 0;
        for (let at = from; at < text.length; at++) {
            if (text[at] === ' ') column++;
            else if (text[at] === '\t') column += 4 - column % 4;
            else break;
        }
        return column;
    };
    const attrLineBlock = (opener, indent) => '(?=\\{)(?<=(?:^(?<![^\\r\\n])|\\n)' + opener + ')\\{(?!__\\})'
        + '[ \\t]*(?:\\r?\\n' + indent + ')?' + ATTR_ITEM
        + '(?:(?:[ \\t]*\\r?\\n' + indent + '|[ \\t]+)' + ATTR_ITEM + ')*'
        + '[ \\t]*(?:\\r?\\n' + indent + ')?\\}';
    const attrLineBlocks = Array.from({ length: ATTR_LINE_COLUMNS }, (_, column) => attrLineBlock(atColumn(column), pastColumn(column)))
        .concat(attrLineBlock('(' + tabStops(ATTR_LINE_COLUMNS >> 2) + '[ \\t]*)', pastColumn(ATTR_LINE_COLUMNS)))
        .join('|');
    const ATTRIBUTE = {
        className: 'attr',
        // TWO ROLES, ONE TOKEN - see the note on Prism's `attributes`. A standalone
        // attribute LINE may span lines; an inline block glued to a construct may
        // not, so `*x*{.a` + newline + `.b}` used to colour as a block where every
        // engine renders prose (#164). The line-anchored branch is a lookbehind so
        // the match still starts at the `{`.
        begin: new RegExp(
            '(?:' + attrLineBlocks + ')' + '(?=(?:[ \\t]*\\{(?:"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|[^{}"\'\\n])*\\})*[ \\t]*(?:\\n|$(?![^\\r\\n])))'
            + '|(?=\\{)(?:(?<=[*/_~=`>}:\\]$<|])|' + linkDestinationBeforeAttr + ')' + afterEscape + '\\{(?!__\\})[ \\t]*' + ATTR_ITEM + '(?:[ \\t]+' + ATTR_ITEM + ')*[ \\t]*\\}' + noCommentRun
            // Inside a lookbehind the engine reads right to left, so the `(?<=\.)` after
            // each marker lookahead tests the `.` before its 4096-character scan (#988).
            + '|(?=\\{)(?<=(?:^(?<![^\\r\\n])|\\n)[ \\t]*(?:[-+*]|\\d{1,9}[.)]|[A-Za-z]{1,8}(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})(?<=\\.))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. )(?<=\\.)))' + '\\{(?!__\\})[ \\t]*' + ATTR_ITEM + '(?:[ \\t]+' + ATTR_ITEM + ')*[ \\t]*\\}'
            + '|(?=\\{)(?<=(?:^(?<![^\\r\\n])|\\n)[ \\t]*(?:[-+*]|\\d{1,9}[.)]|[A-Za-z]{1,8}(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})(?<=\\.))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. )(?<=\\.))(?:\\{[^{}\\n]*\\})?(?:[ \\t]+\\[[ xX]\\])?[ \\t]+)' + '\\{(?!__\\})[ \\t]*' + ATTR_ITEM + '(?:[ \\t]+' + ATTR_ITEM + ')*[ \\t]*\\}' + '(?=[ \\t]*(?:\\n|$(?![^\\r\\n])))',
        ),
        // Group 1 is set only on a `{` past ATTR_LINE_COLUMNS. A refused block
        // keeps its match and drops the scope, as `scopeUnless` does.
        'on:begin': (m) => {
            m.rule.scope = attachedAttribute(m.input, m) ? 'attr' : undefined;
        },
        relevance: 5,
    };
    // A block glued to a `}` that closes no forced emphasis needs that `}` to
    // close an attached block: `a}{.b}`, `x {.a}{.b}` and a refused `{.a` + `}`
    // run are text (carve-grammars#847). An empty `{}` joins only a bracketed
    // span's run (`[a]{}{.b}`; `*x*{}{.b}` is text).
    const ATTRIBUTE_PROBE = new RegExp(crlfSource(ATTRIBUTE.begin.source), 'y');
    // The `{` that opens the block a `}` at `close` ends: quoted values are skipped, -1 when none.
    const blockOpener = (source, close) => {
        let open = source.lastIndexOf('{', close - 1);
        if (open === -1 || !/["']/.test(source.slice(open, close))) return open;
        open = -1;
        for (let i = Math.max(0, close - 4096); i < close; i++) {
            const c = source.charAt(i);
            if (c === '\\') { i++; continue; }
            if (c === '{') { open = i; continue; }
            if (c === '}') { open = -1; continue; }
            if (open !== -1 && (c === '"' || c === "'")) {
                let j = i + 1;
                for (; j < close && source.charAt(j) !== c && source.charAt(j) !== '\n'; j++) {
                    if (source.charAt(j) === '\\') j++;
                }
                if (source.charAt(j) === c) i = j;
            }
        }
        return open;
    };
    // The `[` that opens the bracket closed by the `]` before `at`, -1 when none.
    const bracketOpener = (source, at) => {
        let depth = 0;
        for (let i = at - 1, stop = Math.max(0, at - 4096); i >= stop && source.charAt(i) !== '\n'; i--) {
            const c = source.charAt(i);
            if (source.charAt(i - 1) === '\\' && source.charAt(i - 2) !== '\\') { i--; continue; }
            if (c === '`') {
                let run = 1;
                while (source.charAt(i - run) === '`') run++;
                const tick = source.lastIndexOf('`'.repeat(run), i - run);
                const line = source.lastIndexOf('\n', i);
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
    const closesSpan = (source, at) => {
        const open = bracketOpener(source, at);
        return open !== -1 && source.charAt(open + 1) !== '^' && !(source.charAt(open - 1) === ']' && bracketOpener(source, open) !== -1);
    };
    let hostMemo = { source: null, hosts: null };
    // 'span', 'other', or null when the `}` before `at` closes nothing attached.
    const attributeHost = (source, at) => {
        if (hostMemo.source !== source) hostMemo = { source, hosts: new Map() };
        if (!hostMemo.hosts.has(at)) hostMemo.hosts.set(at, findAttributeHost(source, at));
        return hostMemo.hosts.get(at);
    };
    // A block glued to a bare delimiter needs a run of that kind to close there:
    // `a*{.q}` and `x _a_ b_{.q}` are text (carve-grammars#867). A run crosses
    // soft breaks, so the scan covers the paragraph.
    // The line start before `at`, looked up from the last one asked for.
    let lastLine = { source: null, at: 0, start: 0 };
    const lineStartOf = (source, at) => {
        const from = lastLine.source === source && lastLine.at <= at ? lastLine.at : 0;
        const lineBreakAt = source.slice(from, at).lastIndexOf('\n');
        const start = lineBreakAt === -1 ? (from ? lastLine.start : 0) : from + lineBreakAt + 1;
        lastLine = { source, at, start };
        return start;
    };
    const paragraphStart = (source, at) => {
        let start = lineStartOf(source, at);
        while (start > 0 && at - start < 8192) {
            const previous = source.lastIndexOf('\n', start - 2) + 1;
            if (/^[ \t\r]*$/.test(source.slice(previous, start - 1))) break;
            start = previous;
        }
        return start;
    };
    // The run scan cannot pass a line break into a blank line, and covers at
    // most 4096 steps of up to two characters, so a closer past either needs
    // no regex (carve-grammars#1002).
    let bareClosers = { source: null, stops: null, closers: null };
    const firstFrom = (list, at) => {
        let low = 0;
        let high = list.length;
        while (low < high) {
            const mid = (low + high) >> 1;
            if (list[mid] < at) low = mid + 1;
            else high = mid;
        }
        return low < list.length ? list[low] : Infinity;
    };
    const bareRunCloses = (rule, source, at) => {
        if (bareClosers.source !== source) bareClosers = { source, stops: null, closers: new Map() };
        if (!bareClosers.stops) {
            bareClosers.stops = [];
            for (const stop of source.matchAll(/\n(?=[ \t]*\r?\n)/g)) bareClosers.stops.push(stop.index);
        }
        const key = rule.bareCloser.source;
        let closers = bareClosers.closers.get(key);
        if (!closers) {
            closers = [];
            for (let i = source.indexOf(rule.bareDelimiter); i !== -1; i = source.indexOf(rule.bareDelimiter, i + 1)) {
                rule.bareCloser.lastIndex = i;
                if (rule.bareCloser.test(source)) closers.push(i);
            }
            bareClosers.closers.set(key, closers);
        }
        const closer = firstFrom(closers, at);
        if (closer - at > 8192 || firstFrom(bareClosers.stops, at) < closer) return false;
        rule.bareRunAhead.lastIndex = at;
        return rule.bareRunAhead.test(source);
    };
    let runEnds = { source: null, paragraphs: null };
    const closesBareRun = (source, at) => {
        if (runEnds.source !== source) runEnds = { source, paragraphs: new Map() };
        const from = paragraphStart(source, at);
        if (!runEnds.paragraphs.has(from)) {
            runEnds.paragraphs.set(from, { ends: new Set(), scans: [...BARE_RUNS].map(([d, rule]) => ({ d, rule, next: from, reached: -1 })) });
        }
        const { ends, scans } = runEnds.paragraphs.get(from);
        // Each scan goes on from the last run it read, up to the first one that starts at `at` or later.
        for (const scan of scans) while (scan.reached < at) {
            scan.rule.lastIndex = scan.next;
            const run = scan.rule.exec(source);
            if (!run) {
                scan.reached = Infinity;
                break;
            }
            // An escaped opener opens nothing: `x \*a*{.q}` is text.
            let slashes = 0;
            while (source[run.index - 1 - slashes] === '\\') slashes++;
            if (slashes % 2) scan.rule.lastIndex = run.index + 1;
            else ends.add(scan.d + (run.index + run[0].length));
            scan.reached = run.index;
            scan.next = scan.rule.lastIndex;
        }
        return ends.has(source[at - 1] + at);
    };
    const findAttributeHost = (source, at) => {
        // The `=` of a header cell marker (`|={.c}`) is no delimiter.
        if (/[*/_~=]/.test(source[at - 1] ?? '') && source.slice(at - 2, at) !== '|=') return closesBareRun(source, at) ? 'other' : null;
        if (source[at - 1] !== '}') return source[at - 1] === ']' && closesSpan(source, at) ? 'span' : 'other';
        const brace = blockOpener(source, at - 1);
        if (brace !== -1) {
            if (/^\{[ \t]*\}$/.test(source.slice(brace, at))) return attributeHost(source, brace) === 'span' ? 'span' : null;
            ATTRIBUTE_PROBE.lastIndex = brace;
            const host = ATTRIBUTE_PROBE.exec(source);
            if (host && brace + host[0].length === at) return attachedAttribute(source, host) ? attributeHost(source, brace) : null;
        }
        return /[*/_~=^,+-]/.test(source[at - 2] ?? '') ? 'other' : null;
    };
    // A block snippet use takes no attribute line (C2-B-096, carve#6896): a run
    // of attribute lines right above one stays a paragraph of text.
    const ATTRIBUTE_ONLY_LINE = RegExp('^\\uFEFF?[ \\t]*(?:\\{[ \\t]*' + ATTR_ITEM + '(?:[ \\t]+' + ATTR_ITEM + ')*[ \\t]*\\}[ \\t]*)+$');
    let useRunInput = null;
    let useRunVerdicts = null;
    let plainLines = null;
    // The last plain line, so a long line of blocks is scanned once.
    let plainFrom = 0;
    let plainTo = 0;
    const aboveBlockUse = (source, at) => {
        if (source !== useRunInput) {
            useRunInput = source;
            useRunVerdicts = new Map();
            plainLines = new Set();
            plainFrom = plainTo = 0;
        }
        if (at >= plainFrom && at < plainTo) return false;
        const run = [];
        let start = lineStartBefore(source, at);
        let refused = false;
        for (;;) {
            if (useRunVerdicts.has(start)) {
                refused = useRunVerdicts.get(start);
                break;
            }
            if (plainLines.has(start) || !ATTRIBUTE_ONLY_LINE.test(lineAt(source, start))) {
                plainLines.add(start);
                if (run.length === 0) {
                    plainFrom = start;
                    plainTo = lineEndFrom(source, start);
                }
                refused = run.length > 0 && BLOCK_USE_LINE.test(lineAt(source, start));
                break;
            }
            run.push(start);
            const end = lineEndFrom(source, start);
            if (end >= source.length) break;
            start = nextLineStart(source, end);
        }
        for (const line of run) useRunVerdicts.set(line, refused);
        return refused;
    };
    const attachedAttribute = (source, m) => {
        if (aboveBlockUse(source, m.index)) return false;
        if (m[1] === undefined) return attributeHost(source, m.index) !== null;
        const opener = indentColumn(m[1], 0);
        for (let at = m[0].indexOf('\n'); at !== -1; at = m[0].indexOf('\n', at + 1)) {
            if (indentColumn(m[0], at + 1) <= opener) return false;
        }
        return true;
    };

    // Front matter is valid only at byte offset zero. Unlike the historical
    // `^---$` rule, the negative lookbehind below cannot match a thematic break
    // on a later line even though highlight.js compiles modes with `m`.
    // An opener with no closing dash line runs to the end of the document
    // (carve#5016), so no closer lookahead.
    const FRONT_MATTER_CLOSER = /^(?<![^\r\n])---[ \t]*$(?![^\r\n])/;
    // A typed opener after line 1 also opens a top-level metadata block when a
    // blank line, or attribute lines that follow one or start on line 1, stand
    // directly above it (C2-B-232, C2-B-233); bare `---` stays line-1 only.
    const LINE_ONE = '(?<![\\s\\S])\\uFEFF?';
    const ATTRIBUTE_LINES = '(?:\\{[^{}\\r\\n]*\\}[ \\t]*)+(?:\\r\\n?|\\n)';
    const LATER = '(?=---)(?<=(?:(?<![\\s\\S])|\\r\\n?|\\n)[ \\t]*(?:\\r\\n?|\\n)(?:' + ATTRIBUTE_LINES + ')*|(?<![\\s\\S])\\uFEFF?(?:' + ATTRIBUTE_LINES + ')+)';
    const frontMatterOpener = (format, anchor = LINE_ONE) => new RegExp('^(?<![^\\r\\n])' + anchor + '---' + format + '[ \\t]*$(?![^\\r\\n])');
    const frontMatter = (format, anchor) => ({
        className: 'meta',
        begin: frontMatterOpener(format, anchor),
        end: FRONT_MATTER_CLOSER,
        relevance: 10,
    });
    // The `subLanguage` of a body that starts afresh. highlight.js keeps the open
    // modes of a language named by a string for the whole run, so a comment left open
    // in one body would color the next one. A list is asked for its results instead,
    // and each of its runs has no open modes yet. Such a run stops at a character its
    // language calls illegal; that body is read again through a host language that only
    // passes the text on. The host costs more, and is registered for that call alone.
    const BODY_HOST = 'carve-embedded-body';
    // `owner` gives the state of the document the body stands in (see `docState`).
    const startsAfresh = (name, owner) => {
        if (!hljs?.registerLanguage || !hljs.unregisterLanguage || !hljs.listLanguages) return name;
        const host = { name: 'Carve embedded body', disableAutodetect: true, contains: [], subLanguage: name };
        const inHost = (highlight, find) => {
            // A name nobody holds: a consumer's own, or an outer body's that is still running.
            let hostName = BODY_HOST;
            const taken = hljs.listLanguages();
            while (taken.includes(hostName)) hostName += '-';
            hljs.registerLanguage(hostName, () => host);
            try {
                // Built with another instance: plain text.
                if (find(hostName) !== host) return [];
                // Unnamed, so the host adds no element of its own.
                return [Object.assign(highlight(hostName), { language: undefined })];
            } finally {
                hljs.unregisterLanguage(hostName);
            }
        };
        const list = [name];
        // The first filter gets the language lookup of the instance that highlights.
        let find;
        list.filter = (getLanguage) => {
            find = getLanguage;
            return { filter: () => list };
        };
        list.map = (highlight) => {
            const waiting = owner?.();
            let results = [];
            try {
                if (find(name)) {
                    const result = highlight(name);
                    results = result.illegal ? inHost(highlight, find) : [result];
                }
            } catch (error) {
                // Highlight.js in debug mode: the closer that ends the wait is never reached.
                if (waiting) endWait(waiting, '');
                throw error;
            }
            // highlight.js puts the plain text first and takes the first after sorting.
            results.sort = () => results.reverse();
            return results;
        };
        return list;
    };
    const delegatedFrontMatter = (format, subLanguage, anchor) => ({
        className: 'meta',
        begin: frontMatterOpener(format, anchor),
        end: /$(?![^\r\n])/,
        relevance: 10,
        starts: {
            end: FRONT_MATTER_CLOSER,
            // The closing dash line is the envelope's, not the payload's.
            endScope: 'meta',
            subLanguage: startsAfresh(subLanguage),
        },
    });
    const FRONT_MATTER = [
        delegatedFrontMatter(' ?json', 'json'),
        // highlight.js registers TOML through the canonical `ini` grammar;
        // `toml` is an alias, but subLanguage resolution requires the key.
        delegatedFrontMatter(' ?toml', 'ini'),
        delegatedFrontMatter('(?: ?(?:yaml|yml))?', 'yaml'),
        frontMatter(' ?[A-Za-z0-9]+'),
    ];
    // Top level only: a div body leaves the opener as text (C2-B-232).
    const LATER_METADATA = [
        delegatedFrontMatter(' ?json', 'json', LATER),
        delegatedFrontMatter(' ?toml', 'ini', LATER),
        delegatedFrontMatter(' ?(?:yaml|yml)', 'yaml', LATER),
        frontMatter(' ?[A-Za-z0-9]+', LATER),
    ];

    // Headings: # to ######
    let headingLabel;
    const HEADING = {
        className: 'section',
        // Anchored `^[ \t]*` on purpose - no container model here, see the
        // indented-block-openers note in the module docblock (carve-grammars#138).
        // Or right after a list marker the list rules took (`- # T`, `1. = T`,
        // carve-grammars#945); an uppercase dot marker needs two spaces (C2-B-040).
        begin: RegExp('(?:^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*#{1,6}'
            + '|(?=[#=])(?<=^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*' + MARKER_LINE_PREFIX + ')(?:#{1,6}|={1,6}))'
            + ' (?![ \\t]*$(?![^\\r\\n]))'),
        // A marker that continues a paragraph opens no heading.
        'on:begin': (m, resp) => {
            const start = lineStartBefore(m.input, m.index);
            m.rule.scope = markerIsParagraphText({ input: m.input, index: start }) ? undefined : 'section';
            headingLabel = resp.data.label = { column: columnOf(m.input.slice(start, m.index + m[0].search(/[#=]/))), until: -1 };
        },
        // A heading is a label: it holds every line below it indented past its
        // marker, comment-only lines unseen (C2-B-154, C2-B-234). The end takes
        // the line break, so an ignored end still advances.
        end: /\r\n?|\n/,
        returnEnd: true,
        'on:end': (m, resp) => {
            // A comment-only line below is the heading's own (C2-B-138).
            const next = m.index + m[0].length;
            if (COMMENT_ONLY_LINE.test(lineAt(m.input, next)) || labelContinues(m.input, next, resp.data.label, true)) resp.ignoreMatch();
        },
        relevance: 10,
    };

    // Emphasis (Carve): /text/ - the begin guard avoids URLs and paths (a/b, ://).
    const EMPHASIS = {
        className: 'emphasis',
        ...bare('/', new RegExp(`(?<!${LETTER_OR_DIGIT}|[:/])\\/(?=\\S)(?!\\/)`)),
        relevance: 0,
    };

    // Underline (Carve): _text_ - not in the middle of words
    const UNDERLINE = {
        className: 'emphasis',
        ...bare('_', /(?<![\w/])_(?![\s_])/),
        relevance: 0,
    };

    /*
     * The COMBINED two-character opener `/` + `*` (grammar.ebnf
     * `bold_italic`): the boundary guards apply to the outer slash, and the
     * inner star is part of the token rather than separately guarded.
     *
     * EMPHASIS below already matched the run - its opener is `/` followed by a
     * non-space, and a star is a non-space - so a bold-italic run was scoped
     * `emphasis` - italic and not bold - by the rule for the other construct.
     * That is the shape the ledger calls a row seen wrong rather than a row
     * not covered, and it is why this mode is listed BEFORE both EMPHASIS and
     * STRONG: the two openers begin at the SAME offset, so mode order is what
     * decides.
     *
     * ONE className, because highlight.js has a fixed palette of about twenty
     * theme words and no combined bold-italic among them. `strong` is the half
     * chosen, and it is the half that was missing: the accidental reading was
     * already italic. Prism spells the same compromise `alias: 'important'` and
     * the TextMate family spells it `markup.bold.italic.carve`, one scope each.
     */
    const BOLD_ITALIC = {
        className: 'strong',
        // The body is non-space at BOTH ends. It was guarded only at the
        // opener, so `a /*b */ c` came back one combined run where the engine
        // renders `<em>*b *</em>` - an italic run holding literal asterisks
        // (carve-grammars#375). A fixed-width lookbehind, so the bounded
        // repetition that keeps this rule linear is untouched.
        begin: /\/\*(?=\S)(?:[^*\n]|\*(?!\/)|\n(?!\s*\n)){1,4096}(?<=\S)\*\//,
        relevance: 5,
    };

    // Strong: *text* - not in the middle of words, can contain emphasis.
    // Excludes *[ which is abbreviation-definition syntax.
    const STRONG_PAIR = bare('\\*', new RegExp(`(?<!${LETTER_OR_DIGIT}|\\*)\\*(?![\\s\\[*])`));
    const STRONG = {
        className: 'strong',
        ...STRONG_PAIR,
        relevance: 0,
        // Content modes are assigned once every mode exists.
    };

    /*
     * Highlight (Carve): =text= (single-char; intraword as {=text=})
     *
     * A BARE `=` THAT BEGINS OR ENDS A SMART-TYPOGRAPHY PATTERN IS NOT AN
     * OPENER (grammar.ebnf, Inline parsing precedence: "a delimiter that
     * begins a multi-char smart-typography pattern: `=>` is the arrow, never a
     * highlight opener - the pattern is consumed first"). Corpus 386's third
     * paragraph is the shape it cost - `key => value stays literal, and p <= q
     * is a comparison` renders with no mark, and the `=` of `=>` reached the
     * `=` of `<=` and scoped the sentence (carve-grammars#325). The guard is
     * a LOOKAHEAD ONLY: not BEFORE `>`, which is `=>` and the tail of `==>`.
     *
     * NOTHING IS ADDED TO THE LOOKBEHIND, and that was measured rather than
     * assumed. `<`, `>` and `!` were each put there and reverted: highlight.js
     * resolves its compiled alternation by POSITION, and TYPOGRAPHY carries
     * `<=`, `>=` and `!=`, so on `a !=b c= d` the comparison starts one column
     * before this rule's `=` and takes it. No context reached from this
     * grammar changed its answer, in a container or out of one, so those three
     * characters would be guard nobody can see working. The Prism grammar does
     * need them: Prism applies TOKENS IN ORDER rather than by position, and
     * 'highlight' is declared before 'typography' there.
     *
     * `=` IS IN THE OPENER'S OWN LOOKAHEAD: a doubled run opens nothing, so
     * `x == y` stays literal.
     *
     * THE `=` OF A COMPARISON NEITHER OPENS NOR CLOSES (PART 9 §9): `x =y z<= w`
     * marks nothing and `x =!== y` marks the `≠`. An arrow is no such guard:
     * `x =y z=> w` marks `y z`.
     *
     * AN ESCAPED `=` IS NOT A DELIMITER (carve-grammars#385): `x =\= y`
     * renders `x == y` with no mark. The guard consumes an escape as a pair,
     * and ESCAPE runs first among the content modes.
     *
     * ONE SHAPE IT COSTS: `<https://e.example>=hi=`, where the `>` closes an
     * autolink rather than opening a comparison. A fixed-width lookbehind
     * cannot tell the two apart, and this takes the under-colouring side of
     * that trade - the ticket's own reasoning, since a false highlight claims
     * the document holds a construct it does not.
     */
    const HIGHLIGHT_PAIR = bare('=', /(?<![=\w])=(?=\S)(?![>=])/);
    const HIGHLIGHT = {
        className: 'addition',
        ...HIGHLIGHT_PAIR,
        // Its content modes, ESCAPE first, are assigned once every mode exists:
        // ESCAPE begins at the backslash, so an escaped `=` never reaches `end`.
        relevance: 3,
    };

    // Insert: {+text+}
    const INSERT = {
        className: 'addition',
        ...braced('\\+', /\{\+(?!\+\})/, false),
        relevance: 5,
    };

    // Delete: {-text-}
    //
    // THE BODY IS NOT EMPTY. `{--}` is a braced EN DASH, not an empty deletion -
    // the engine renders `a {--} b` as `a \u2013 b` - and this mode read it as
    // `{-` plus nothing plus `-}` (carve-grammars#378). One character is enough:
    // `{- -}`, `{---}` and `{----}` are all deletions.
    const DELETE = {
        className: 'deletion',
        ...braced('-', /\{-(?!-\})/, false),
        relevance: 5,
    };

    // Strikethrough (Carve): ~text~ (Djot uses ~ for subscript instead)
    const STRIKETHROUGH = {
        className: 'deletion',
        ...bare('~', /(?<![\w~])~(?![\s~])/),
        relevance: 2,
    };

    // Subscript (Carve): braced-only `{,text,}` - a bare `,` is literal text.
    const SUBSCRIPT = {
        className: 'built_in',
        ...braced(',', /\{,(?!,\})/),
        relevance: 3,
    };

    // Superscript (Carve): braced-only `{^text^}` - a bare `^` is literal text.
    const SUPERSCRIPT = {
        className: 'built_in',
        ...braced('\\^', /\{\^(?!\^\})/),
        relevance: 3,
    };

    /**
     * A verbatim span whose fence WIDTH IS DYNAMIC: an optional sigil plus a
     * run of N backticks opens it, and a run of EXACTLY N backticks closes it.
     *
     * highlight.js has no begin->end backreference, which is why these families
     * used to declare the two common widths explicitly (double first, then
     * single). A fence of three or more backticks then opened on the first two
     * and closed at the first shorter run inside it, leaking the rest of the
     * span as prose - and widened fences are the whole point of the widening
     * rule, since content holding a backtick run needs a longer fence (#52).
     *
     * The width is instead captured at `begin`, carried in `resp.data`, and
     * enforced at `end` by rejecting a wrong-width candidate with
     * `ignoreMatch()`. That is the idiom highlight.js's own bundled markdown
     * grammar uses for fenced code.
     *
     * Both patterns match a MAXIMAL run, so a longer run never closes a shorter
     * fence by matching a prefix of itself: with a 2-wide fence, a 4-backtick
     * run inside the span is content, not a closer.
     */
    let lastCode = { source: null, end: -1 };
    function verbatimFence({ className, sigil = '', relevance = 0 }) {
        const RUN = '(?<!`)`+(?!`)';
        return {
            className,
            begin: new RegExp(sigil + RUN),
            'on:begin': runOpener(endsText),
            end: new RegExp(RUN),
            'on:end': (m, resp) => {
                if (widthOf(m[0]) !== resp.data._fenceWidth) resp.ignoreMatch();
                else if (!sigil) lastCode = { source: m.input, end: m.index + m[0].length };
            },
            relevance,
        };
    }

    /*
     * A run with no closing run of its width later in the same content opens
     * nothing, and a `!`, `$` or `$$` glued before it is text too (C2-I-017).
     * highlight.js has no begin-to-end backreference, so the closer is looked for
     * here. The walk visits each later run once and stops at `stop`, so it costs
     * the distance to the closer or to the end of the content.
     */
    // The width is read off match[0], NOT a capture group: highlight.js
    // concatenates every sibling mode's `begin` into one alternation, so
    // group NUMBERS shift with unrelated modes.
    const widthOf = (text) => /`*$(?![^\r\n])/.exec(text)[0].length;
    // The line break at `at` ends the text, unless the next line goes on with it and is no comment.
    const endsText = (input, at) => {
        const { textLines, comments } = blockScan(input);
        return !textLines.has(at + 1) || comments.has(at + 1);
    };
    // Whether the text ends between the two offsets.
    const leavesText = (input, from, to) => {
        for (let at = input.indexOf('\n', from); at !== -1 && at < to; at = input.indexOf('\n', at + 1)) {
            if (endsText(input, at)) return true;
        }
        return false;
    };
    const endsLine = () => true;
    // A table cell's content ends at its row, unless a continuation row follows.
    const TABLE_ROW_END = /\n(?![ \t]*\+(?:\\.|[^\\\n])*\|[ \t]*$(?![^\r\n]))/my;
    const endsRow = (input, at) => {
        TABLE_ROW_END.lastIndex = at;
        return TABLE_ROW_END.test(input);
    };
    function runOpener(stopsAt) {
        return (m, resp) => {
            const width = widthOf(m[0]);
            if (!closerAhead(m.input, m.index + m[0].length, width, stopsAt)) {
                resp.ignoreMatch();

                return;
            }
            resp.data._fenceWidth = width;
        };
    }
    function closerAhead(input, from, width, stopsAt) {
        const scan = /`+|\n/g;
        scan.lastIndex = from;
        let m;
        while ((m = scan.exec(input))) {
            if (m[0] === '\n') {
                if (stopsAt(input, m.index)) return false;
                continue;
            }
            if (m[0].length === width) return true;
        }

        return false;
    }

    // Math: $$`...` (display) and $`...` (inline). Per grammar.ebnf PART 9 SS18
    // the `$` / `$$` prefix opens a verbatim span with NO closing sentinel, so
    // the backtick run alone ends it. Must precede the inline code modes - the
    // leading $ keeps them from matching, but order is clearer.
    const MATH_DISPLAY = verbatimFence({ className: 'string', sigil: '\\$\\$', relevance: 5 });
    const MATH_INLINE = verbatimFence({ className: 'string', sigil: '\\$', relevance: 5 });

    // Inline literal: !`...` - a `!` prefix on a verbatim backtick run,
    // rendered as prose (no <code>). Parallel to the math modes above and,
    // like them, must precede the inline-code modes so the leading `!` claims
    // the span rather than leaving a stray `!` before a code span. The `!` +
    // backtick never collides with an image (`![`), whose next char is `[`.
    const LITERAL_INLINE = verbatimFence({ className: 'string', sigil: '!', relevance: 0 });

    // Inline code: `code`, ``code``, or any wider fence.
    const INLINE_CODE = verbatimFence({ className: 'code', relevance: 0 });
    // A table cell can carry an open run onto a continuation row, but not
    // onto an unrelated line. Keep the dynamic-width closer from INLINE_CODE.
    const TABLE_INLINE_CODE = {
        ...INLINE_CODE,
        end: /(?<!`)`+(?!`)|(?=\n(?![ \t]*\+(?:\\.|[^\\\n])*\|[ \t]*$(?![^\r\n])))/,
        'on:begin': runOpener(endsRow),
        'on:end': (match, response) => {
            if (match[0] === '') return;
            INLINE_CODE['on:end'](match, response);
        },
    };

    // Inline links: [text](url) with optional trailing attributes
    // The label is an inline run: the mode opens on the `[` once the whole
    // link is ahead, and its content modes are given below.
    const LINK = {
        className: 'link',
        begin: new RegExp('\\[(?=' + BRACKET_TEXT + LINK_TAIL + ')'),
        end: new RegExp(LINK_TAIL + STRICT_ATTR_BLOCK + '?'),
        relevance: 5,
    };

    // Autolinks: <https://...> or <mailto:...>
    const AUTOLINK = {
        className: 'link',
        // Any scheme (C2-I-073): a letter, then letters, digits, `+`, `-` and `.`.
        begin: RegExp(String.raw`<[a-zA-Z][a-zA-Z0-9+.\-]{0,2047}:` + URL_CHAR + '{1,2048}>'),
        relevance: 5,
    };

    // Email autolinks: <user@example.com>
    const EMAIL_AUTOLINK = {
        className: 'link',
        begin: /<[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}>/,
        relevance: 5,
    };

    // Images: ![alt](url) with optional trailing attributes
    const IMAGE = {
        className: 'link',
        begin: new RegExp('!\\[' + BRACKET_TEXT + LINK_TAIL + STRICT_ATTR_BLOCK + '?'),
        relevance: 5,
    };

    /*
     * Reference and COLLAPSED reference images: `![alt][ref]` and `![alt][]`.
     *
     * IMAGE above closes on `](`, so neither spelling matched it, and the row
     * they read against was REFERENCE_LINK - whose bracket pair DOES match
     * `[alt][ref]`, leaving the leading `!` unscoped and calling an image a
     * link. Prism carried the same defect on both image rows until
     * carve-grammars#307, under the same cause: a fold was recorded onto a rule
     * that cannot fire for the construct.
     *
     * ONE MODE FOR BOTH FORMS. The reference label permits soft breaks, and
     * the `{0,512}` bound accepts the EMPTY label, so the collapsed spelling is this
     * rule with nothing between its second pair of brackets - the fold
     * carve-grammars#318 recorded for vim-carve and sublime-carve, and the one
     * REFERENCE_LINK below already makes for the collapsed reference LINK. The
     * alt text may be empty as well (`![][r]` is an image, where `[][r]` is not
     * a link), so it takes BRACKET_TEXT rather than the non-empty body.
     */
    const REFERENCE_LABEL = '(?:[^\\] \\t\\r\\n]|[ \\t](?!%%)|(?:\\r\\n?|\\n)(?![ \\t]*(?:(?:\\r\\n?|\\n)|$|`{3,}|:{3,}|%{3,}|%%|\\*{3,}[ \\t]*(?:(?:\\r\\n?|\\n)|$)|\\|[^\\r\\n]*\\|(?:\\{[^{}\\r\\n]*\\})?(?:[ \\t]+%%[^\\r\\n]*)?[ \\t]*(?:(?:\\r\\n?|\\n)|$)))){0,512}';
    const REFERENCE_IMAGE = {
        className: 'link',
        begin: new RegExp('!\\[' + BRACKET_TEXT + '\\]\\[(?![ \\t]+\\]|\\^|@)' + REFERENCE_LABEL + '\\]' + STRICT_ATTR_BLOCK + '?'),
        relevance: 5,
    };

    // Reference links: [text][ref] with optional trailing attributes
    const REFERENCE_LINK = {
        className: 'link',
        begin: new RegExp('\\[(?=' + BRACKET_TEXT_NONEMPTY + '\\]\\[(?![ \\t\\n]+\\]|\\^|@)' + REFERENCE_LABEL + '\\])'),
        end: new RegExp('\\]\\[(?![ \\t\\n]+\\]|\\^|@)' + REFERENCE_LABEL + '\\]' + STRICT_ATTR_BLOCK + '?'),
        relevance: 5,
    };

    // Spans with attributes: [text]{.class} or [text]{#id}
    const SPAN = {
        className: 'string',
        // Only the bracket run; the trailing `{...}` is left to ATTRIBUTE so it
        // scopes as an attribute block rather than vanishing into the span.
        begin: new RegExp('\\[(?=' + BRACKET_TEXT_NONEMPTY + '\\]\\{)'),
        end: /\](?=\{)/,
        relevance: 5,
    };

    // A label or definition ends at its line break unless `on:end` hands it the
    // next line; `returnEnd` leaves the break for the parent when it ends.
    const LINE_BREAK_END = /\r\n|\r(?!\n)|\n|$(?![\s\S])/;

    // Reference definitions: [ref]: url "title". The destination and the
    // `link_title` are scoped apart, as TextMate does (#523).
    const REFERENCE_DEF = {
        className: 'symbol',
        definition: true,
        // Anchored at end of line, so `[a]: /u zzz` stays prose (#533).
        begin: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*\[(?!@|\^[^\]])(?!\^\]:[ \t]*$)[^\]]+\]:(?=(?: [^\S\n]*(?:\S|\uFEFF)+(?: (?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))?(?: \{[^{}\n]*\})?)[ \t]*$(?![^\r\n]))/,
        // The indented lines below it continue it while they hold the rest of
        // its tail: a title, an attribute block, at most one of each, in that
        // order (C2-B-083). `data.tail` holds the parts still open.
        end: LINE_BREAK_END,
        returnEnd: true,
        'on:begin': (m, resp) => {
            const line = lineAt(m.input, m.index);
            const parts = /\]: [^\S\n]*(?:\S|\uFEFF)+( (?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))?( \{[^{}\n]*\})?[ \t]*$/.exec(line);
            resp.data.tail = !parts ? '' : parts[2] ? '' : parts[1] ? 'a' : 'ta';
        },
        'on:end': (m, resp) => {
            const tail = resp.data.tail;
            const next = m[0] ? lineAt(m.input, m.index + m[0].length) : '';
            const shape = /^[ \t]+(?:("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')( \{[^{}\n]*\})?|\{[^{}\n]*\})[ \t]*$/.exec(next);
            if (!shape || (shape[1] ? tail !== 'ta' : !tail)) return;
            resp.data.tail = shape[1] && !shape[2] ? 'a' : '';
            resp.ignoreMatch();
        },
        relevance: 10,
        contains: [
            {
                className: 'string',
                begin: /(?<=^(?<![^\r\n])[ \t]+)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')(?=(?: \{[^\n]*\})?[ \t]*$(?![^\r\n]))/,
            },
            // Only on a line that completes a definition; `[a]: /u zzz` is
            // prose (grammar.ebnf `reference_definition`, anchored at end of line).
            {
                className: 'link',
                begin: /(?=\S|\uFEFF)(?<=\]: [^\S\n]*)(?:\S|\uFEFF)+(?=(?: (?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))?(?: \{[^\n]*\})?[ \t]*$(?![^\r\n]))/,
            },
            {
                className: 'string',
                begin: /(?=["'])(?<=\]: [^\S\n]*(?:\S|\uFEFF)+ )(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')(?=(?: \{[^\n]*\})?[ \t]*$(?![^\r\n]))/,
            },
        ],
    };

    // Footnote references: [^note]
    const FOOTNOTE_REF = {
        className: 'symbol',
        begin: /\[\^(?!(?:[ \t\n]|\r\n)+\])[^\[\]]{1,512}\]/,
        relevance: 5,
    };

    // Inline footnote: ^[content] (corpus 23-inline-footnotes). The caret
    // leads, which is what separates it from the reference above.
    const INLINE_FOOTNOTE = {
        className: 'symbol',
        // Brackets in the body pair up, three deep, as Prism's `noteText` does.
        begin: RegExp('\\^\\[(?=' + (() => {
            let body = '(?:\\\\.|[^\\[\\]\\\\\\n]){0,512}';
            for (let depth = 0; depth < 3; depth++) body = '(?:\\\\.|[^\\[\\]\\\\\\n]|\\[' + body + '\\]){0,512}';
            return body;
        })() + '\\])'),
        end: /\]/,
        relevance: 5,
    };

    // Definition-list term: `:: term` (grammar.ebnf `definition_term`).
    // Reused as a nested mode inside DEFINITION_LIST_ENTRY below - not
    // registered as a top-level mode, so it only ever colors a term that
    // DEFINITION_LIST_ENTRY has already decided is inside a real entry.
    // `:::` opens a div and DIV_BLOCK_START runs first, so the two do not
    // compete.
    const DEFINITION_TERM = {
        className: 'title',
        begin: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*:: (?![ \t]*$(?![^\r\n]))/,
        // The lines definitionListLines gave the term continue it (C2-B-069).
        end: LINE_BREAK_END,
        returnEnd: true,
        'on:end': (m, resp) => {
            if (m[0] && definitionListLines(m.input).termLines.has(m.index + m[0].length)) resp.ignoreMatch();
        },
        relevance: 5,
    };

    // An OTHER block opener ends a definition-list entry: a heading, a
    // list/task marker, a blockquote, a fence (code/div), a horizontal rule,
    // a caption or a table row. Blank lines and lazy-continuation prose are
    // NOT block openers and fold into the entry instead - that is what keeps
    // a folded term line (`term_continuation_line`, corpus
    // 25-definition-lists-6) and a definition separated from its term by one
    // blank line (corpus 25-definition-lists-7) scoped correctly.
    const OTHER_BLOCK_OPENER_SOURCE =
        '[ \\t]*(?:(?:#{1,6}|={1,6}) |-{3,}[ \\t]*$(?![^\\r\\n])|\\*{3,}[ \\t]*$(?![^\\r\\n])|_{3,}[ \\t]*$(?![^\\r\\n])|`{3,}|~{3,}|:{3,}|>(?: |$(?![^\\r\\n]))'
        + '|\\^ |\\||[-*][ \\t]|[-*]\\{|\\d+[.)][ \\t]|[A-Za-z]+(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2}))[ \\t]|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. )[ \\t]|(?:[0-9]+|[a-z]|[ivxlcdm]{2,9})[.)][ \\t{]|[A-Z]+[.)]\\{)';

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
        var notUnderProse = '(?<!(?<![^\\n])[^ \\t\\r\\n>|#:`~*\\-+\\d[{%][^\\n]*\\n)';
        var listOpener = notUnderProse + item + '(?:[ \\t]|\\{)';
        var holderOpener = '(?:>|:[ \\t]|\\[\\^[^\\]\\r\\n]+\\]:[ \\t])';
        var opener = '(?:' + listOpener + '|' + holderOpener + ')';
        var comment = '[ \\t]*%%[^\\n]*';
        // `(?=[^\\r\\n])` is each inner lookbehind's sentinel: these lines are never empty.
        var underText = '(?=[^\\r\\n])(?<=(?<![^\\n])[ \\t>]*[^ \\t\\r\\n>][^\\n]*\\n)';
        var lazyText = '(?!#{1,6}(?:[ \\t]|\\r?$)|[>|:{]|%%|\\^[ \\t]|[`~]{3}|\\$\\$|\\[\\^|[-*+](?:[ \\t]|\\r?$)|(?:[-*_][ \\t]*){3,}\\r?$)[^ \\t\\r\\n][^\\n]*';
        var lineAt = '(?<![^\\n])(?:(?<![\\s\\S])\\uFEFF)?((?:> )*)( *)';
        var lone = '\\+[ \\t]*(?=\\r?\\n';
        // The lines between the opener and the `+` that keep the container
        // open, for quote prefix `q` and column `s`. The classes are disjoint,
        // so a run that reaches no opener fails once rather than once per way
        // of splitting it. A list item stays open across a blank line and a
        // comment; the other containers take neither. Bounded twice: 512 lines
        // between two `+` and 8 earlier `+` lines, so a document of `+` lines
        // costs a constant per line.
        var run = function (q, s, list) {
            var deeper = q + s + '[ \\t]+[^ \\t\\r\\n][^\\n]*';
            var sibling = q + s + opener + '[^\\n]*';
            var lazy = underText + q + '(?!' + s + opener + ')' + lazyText;
            var plus = q + s + '\\+[ \\t]*\\r?';
            // The lines of the block an earlier `+` attached, up to a blank line.
            var attached = '(?=[^\\r\\n])(?<=(?<![^\\n])' + plus + '\\n(?:[ \\t>]*[^ \\t\\r\\n>][^\\n]*\\n){0,64})'
                + '(?!' + deeper + '|' + sibling + '|' + plus + '\\n|' + comment + '|' + lazy + ')[ \\t>]*[^ \\t\\r\\n>][^\\n]*';
            var kept = '(?<![^\\n])(?:' + deeper + '|' + sibling + '|' + lazy + '|' + attached
                + (list ? '|[ \\t]*\\r?|[ \\t]*(?:>[ \\t]*)+\\r?|' + underText + q + '(?!' + s + opener + ')' + comment : '') + ')\\n';
            return '(?:(?:' + kept + '){0,512}(?<![^\\n])' + plus + '\\n){0,8}(?:' + kept + '){0,512}';
        };
        var at = function (n) { return { q: '\\' + n, s: '\\' + (n + 1) }; };
        // Under a list item, a list item below is a sibling, not the attached block.
        var a = at(g);
        var listed = '(?=\\+)(?<=(?<![^\\n])' + a.q + a.s + listOpener + '[^\\n]*\\n' + run(a.q, a.s, true) + lineAt + ')'
            + lone + a.q + a.s + '(?![ \\t])' + notItem + '[^\\r\\n])';
        var b = at(g + 2);
        var held = '(?=\\+)(?<=(?<![^\\n])' + b.q + b.s + holderOpener + '[^\\n]*\\n' + run(b.q, b.s, false) + lineAt + ')'
            + lone + b.q + b.s + '(?![ \\t])[^\\r\\n])';
        // A quote's own first line (`> +`, `  > > +`), one branch per depth k:
        // the line above is no quote line of depth exactly k, and then the `+`
        // is the marker whatever follows. Every `>` needs its space
        // (markup-carve/carve#3421): `>+`, `>>+`, `>> +` are text.
        var opened = [];
        for (var k = 1; k <= 8; k++) {
            opened.push('(?=\\+)(?<=(?:(?<![\\s\\S])\\uFEFF?|(?<![^\\n])(?!(?:[ \\t]*(?:' + item + ') +)*(?:[ \\t]*>){' + k + '}(?![ \\t]*>)[ \\t\\r\\n])[^\\n]*\\n)(?:[ \\t]*>(?= )){' + k + '} )'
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
            return '(`{3,}(?!`)|~{3,}(?!~))(?=[\\s\\S]{0,32768}?(?:$(?![\\s\\S])|\\n(?!' + P + ')))(?![^\\n]*\\r?\\n[\\s\\S]{0,32768}?(?<![^\\n])' + P + '[ \\t]*\\' + f + '(?:(?<=`)`|(?<=~)~)*[ \\t]*\\r?(?:\\n|$(?![\\s\\S])))[^\\r\\n]*';
        };
        // `base` is the number of the first group this branch captures: the
        // prefix of a quote holding the host (often empty). The `+` line's own
        // prefixes are captured too, so a follower with fewer of them is one
        // check rather than one branch per depth.
        var hostedAt = function (base) {
            var next = base;
            var P = '\\' + next++;
            // The host sits in a quote: the captured prefix is not empty.
            var held = '(?!' + P + '(?<![^\\n]))';
            var pf = '\\' + next++;
            var f = next++;
            var hosted = [];
            var follow = [];
            // An indented quote with fewer `> ` than the `+` line attaches too.
            var q = next++;
            var quoteFollow = held + '(?= )(?<=(?<![^\\n])' + P + ' +((?:> ){2,})\\+[ \\t]*\\r?\\n' + P + ') +(?!\\' + q + ')(?:> )+(?![ \\t>])' + notItem + '[^\\r\\n]|';
            for (var n = 1; n <= 12; n++) {
                var host = '(?=[^\\n]{0,' + n + '}(?=[^ \\t\\r\\n])(?<=(?<![^\\n])' + P + '[ \\t]*(?:' + item + '|(?=:)(?<=(?<![^\\n])' + P + '[ \\t]*::?[ \\t][^\\n]*\\n' + P + '[ \\t]*):)[ \\t]+)[^ \\t\\r\\n])';
                hosted.push('(?=\\+)(?<=(?<![^\\n])' + P + host + '[^\\n]*\\n(?:' + P + '(?:[ \\t]*\\r?|[ \\t]+[^ \\t\\r\\n][^\\n]*)\\n){0,64}' + P + ' {' + n + '}(?:> )+)'
                    + '(?=\\+)(?<=(?<![^\\n])' + P + '(?![ \\t]*(?:' + item + '[ \\t]+)*>)[^\\n]*\\n' + P + ' {' + n + '}(?:> )+)');
                var k = next++;
                follow.push('(?= {' + n + '})(?<=(?<![^\\n])' + P + ' {' + n + '}((?:> )+)\\+[ \\t]*\\r?\\n' + P + ') {' + n + '}(?!\\' + k + ')(?:> )*');
            }
            // Under an outer quote, lazy text and an unclosed fence may drop
            // prefixes, and any non-list block indented past the prefix attaches.
            return '(?=\\+)(?<=[ ]> )(?=\\+)(?<=(?<![^\\n])((?:> )*) +(?:> )+)(?:' + hosted.join('|') + ')' + lone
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

    // Table/list continuation: a lone `+` (grammar.ebnf `continuation_marker`)
    // or a continuation ROW carrying cells (`continuation_row`, corpus
    // 63-table-multi-line-cell-continuation). The row form has to end in `|`,
    // so `one + two` in prose stays literal.
    const TABLE_CONTINUATION = {
        className: 'punctuation',
        begin: RegExp(relativePlusSource(1)),
        relevance: 5,
    };
    const TABLE_CONTINUATION_ROW = {
        begin: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*(?=\+(?:\\.|[^\\\n])*\|[ \t]*$(?![^\r\n]))/,
        end: /\|[ \t]*$(?![^\r\n])|(?=\n(?![ \t]*\+(?:\\.|[^\\\n])*\|[ \t]*$(?![^\r\n])))/,
        endScope: 'table-boundary',
        contains: [
            { className: 'table-continuation', begin: /\+(?=(?:\\.|[^\\\n])*\|[ \t]*$(?![^\r\n]))/ },
            TABLE_INLINE_CODE,
            ESCAPE,
            { className: 'table-boundary', begin: /\|(?=[^\n]*\|)/ },
        ],
        relevance: 5,
    };

    // C2-I-115 and C2-I-117: exact arrow and comparison runs only. The
    // boundary guards keep longer operators as text, including their equals.
    // Stop at an independent sign after a single hyphen. Searching ahead
    // for that sign from every refused shaft would rescan the same suffix.
    const OPERATOR_TEXT = { begin: /(?:(?<![-<>=!{])|(?=<-{4,}))(?:(?:<?-{4,}>)+-(?=(?:!=|<=|>=)(?![<>=!}]))|(?!!(?=[-<>=])(?!-{4,}>))(?!(?<=\\)<-{2,})(?!<={4,}-{2,})(?=[-<>=!]*[<>=!])(?![-<>=!]*?(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<---|<--|<===>|<==>|<===|<==)(?!(?<=-)-)(?!(?<==)=)))(?![<>=!]{0,3}(?<!<)-{2,}(?![->])[<>=!]{0,3}(?![-<>=!]))(?!-{2,}=)(?!-{2,}=\})(?![>=!]-{2,}(?![-<>=!]))(?!(?![-<>=!]*?-{4,}>)(?:[-<>=!]*?(?:(?<![<>=!])|(?<=\{=))(?:!=|<=|>=)(?![<>=!])))(?!(?:<--->|<-->|<---|<--|--->|-->|<===>|<==>|<===|<==|===>|==>)(?!(?<=-)-)(?!(?<==)=)(?!=\}))(?!-{2,}(?!-)(?!>))[-<>=!]{2,})/, relevance: 0 };
    const OPERATOR_TEXT_STRONG = { ...OPERATOR_TEXT, begin: new RegExp('(?!(?:-{4,}|={4,})>-{2,}(?=\\}))' + OPERATOR_TEXT.begin.source) };
    const DELETE_ARROW_EDGE = '(?:(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<===>|<==>))(?=(?:[<>!=]{0,2}|-)-\\})|(?:<---|<--)(?=[<>!=]{0,2}-\\})|(?:<===|<==)(?!(?<==)=)(?=(?:[<>!=]{0,2}|-)-\\}))';
    const DELETE_OPERATOR_PREFIX = { begin: new RegExp('(?<![-<>=!])(?!<--->|<-->|<---|<--|<===>|<==>|<===|<==|--->|-->|===>|==>)[<>=!]{1,2}?(?=' + DELETE_ARROW_EDGE + ')'), relevance: 0 };
    const DELETE_INVALID_OPERATOR = /(?<![-<>=!])(?![-<>=!]*?(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<---|<--|<===>|<==>|<===|<==)(?!(?<=-)-(?!\}))(?!(?<==)=))(?=-\}))(?!(?:[-<>=!]*?(?:!=|<=|>=)(?![<>=!])[-<>=!]*-\}))(?!--)[-<>=!]{2,}(?=-\})/;
    const DELETE_INVALID_AT_EDGE = { begin: new RegExp('(?![-<>=!]*?' + DELETE_ARROW_EDGE + ')' + DELETE_INVALID_OPERATOR.source), relevance: 0 };
    const OPERATOR_TEXT_DELETE = { ...OPERATOR_TEXT, begin: new RegExp(OPERATOR_TEXT.begin.source
        .replace('(?=[-<>=!]*[<>=!])', `(?![-<>=!]*?${DELETE_ARROW_EDGE})(?=[-<>=!]*[<>=!])`)) };
    const TYPOGRAPHY = {
        className: 'literal',
        begin: /(?:(?:(?:(?<!-)|(?<=\{-)|(?<=(?<!\\)(?:\\\\){0,32}\\-))(?:--->|-->)(?!(?<=-)-(?!\}))|(?:(?<!=)|(?<=\{=)|(?<=\\=))(?:===>|==>)(?!(?<==)=)|(?:<--->|<-->|<---|<--|<===>|<==>|<===|<==)(?!(?<=-)-(?!\}))(?!(?<==)=))(?!=[}])|(?:(?<![<>=!])|(?<=\{=))(?:!=|<=|>=)(?![<>=!])|(?:(?<!<)(?<!<-)(?<!<--)(?<!<---)|(?<=\\<))(?!-{2,}>)-{2,}(?!-{0,3}>)|\{--\}|\.\.\.|(?:(?<![+-])|(?<=\{\+))\+-(?:(?![+-])|(?=\+\}))|\(tm\))/,
        relevance: 0,
    };
    // A refused shaft is text up to its `>`; the dash run behind it still counts (C2-I-111, C2-I-116).
    const REFUSED_SHAFT = { begin: /(?:(?<![-<>=!])|(?<=\{[-=])|(?<=(?<!\\)(?:\\\\){0,32}\\[-=]))(?:-{4,}|={4,})>[<>=!]*(?=-{2,}(?![-<>=!]))/, relevance: 0 };
    // An exact arrow is a valid left boundary for the next exact comparison (C2-I-117).
    const unescapedArrow = '(?<!(?<!\\\\)(?:\\\\\\\\){0,32}\\\\)';
    const comparisonAfterArrow = {
        className: 'literal',
        begin: new RegExp('(?<=(?:(?<![-<])|(?<=' + unescapedArrow + '\\\\-))' + unescapedArrow + '(?:--->|-->)|(?:(?<![=<])|(?<=\\\\[=<]))' + unescapedArrow
            + '(?:===>|==>)|' + unescapedArrow
            + '(?:<--->|<-->|<---(?!>)|<--(?!>)|<===>|<==>|<===(?!>)|<==(?!>)))(?:!=|<=|>=)(?![<>=!])|(?<=\\\\<)(?:--->|-->)(?:!=|<=|>=)(?![<>=!])'),
        relevance: 0,
    };
    // Inside a braced span, =} can be literal text or the active closer.
    // Either way it cannot extend an exact arrow to its left.
    const ARROW_BEFORE_BRACE_LIKE = {
        className: 'literal',
        begin: /(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<---|<--|<===>|<==>))(?==\})/,
        relevance: 0,
    };

    // Citations (Tier-2 §22): [@key], [+@key], [@key, p.10], [@a; @b]
    // A bracket whose content holds at least one `@key` with no trailing
    // `(url)`, `[ref]`, or `{attrs}` suffix. The negative lookahead is handled
    // by position in the contains array (SPAN and REFERENCE_LINK are checked
    // first to claim those suffixed forms).
    const CITATION = {
        className: 'symbol',
        begin: /\[\+?(?:[^\]@]{0,512}@[A-Za-z0-9_][A-Za-z0-9_.:#$%&+?<>~\/-]*[^\]]{0,512})\](?!\(|\[|\{)/,
        relevance: 8,
    };

    // Code callouts (Tier-2 §10): <n> markers trailing a code-fence line or
    // leading a callout-list item.
    const CODE_CALLOUT = {
        className: 'symbol',
        begin: /<\d+>/,
        relevance: 5,
    };

    // A block-attribute line as a whole body, such as the `{empty}` sentinel.
    const bodyAttribute = (marker) => ({
        className: 'attr',
        begin: new RegExp('(?=\\{)(?<=^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*' + marker + '[ \\t]+)'
            + '\\{(?!__\\})[ \\t]*' + ATTR_ITEM + '(?:[ \\t]+' + ATTR_ITEM + ')*[ \\t]*\\}(?=[ \\t]*(?:\\r?\\n|$(?![^\\r\\n])))'),
        relevance: 0,
    });

    // Footnote definitions: [^note]: content. The label is scoped; the body is
    // inline content, appended once CONTAINS exists.
    const FOOTNOTE_DEF = {
        definition: true,
        begin: /^(?<![^\r\n])(?=(?:(?<![\s\S])\uFEFF)?[ \t]*\[\^(?!(?:[ \t\n]|\r\n)+\])[^\]]+\]: [ \t]*\S)/,
        end: /$(?![^\r\n])/,
        contains: [
            {
                className: 'symbol',
                begin: /(?<=^(?<![^\r\n]))(?:(?<![\s\S])\uFEFF)?[ \t]*\[\^(?!(?:[ \t\n]|\r\n)+\])[^\]]+\]:/,
            },
            // A `+` as the whole first line is the continuation marker when a
            // non-blank flush-left line follows (markup-carve/carve#3105) that
            // opens no list item: a column-0 list stays outside (carve#3482).
            {
                className: 'punctuation',
                begin: /(?=\+)(?<=^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?\[\^[^\]\r\n]+\]: +)\+[ \t]*(?=\r?\n(?!(?:[-*]|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\)|\.(?= {2}|\{[^}\r\n]{0,4096}\} {2})))|\.(?! [ \t]*\. |\{[^}\r\n]{0,4096}\}[ \t]+\. ))(?:[ \t]|\r?$|\{))[^ \t\r\n])/,
            },
            bodyAttribute('\\[\\^[^\\]\\r\\n]+\\]:'),
        ],
        relevance: 10,
    };

    // Abbreviation definitions: *[ABBR]: text
    //
    // The term is `(letter | digit)+` with `letter` enumerated ASCII, so
    // `*[e.g.]:` and `*[HTTP API]:` are NOT definitions - they stay paragraph
    // text in every engine. This matched anything without a bracket, which is
    // the reading carve-rs had for non-ASCII terms (carve-rs#660).
    const ABBREVIATION_DEF = {
        className: 'symbol',
        definition: true,
        // Anchored `^[ \t]*` on purpose - no container model here, see the
        // indented-block-openers note in the module docblock (carve-grammars#138).
        begin: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*\*\[[A-Za-z0-9]+\]:(?= [ \t]*[^ \t\r\n])/,
        // Every line below it indented past its `*` continues the expansion; a
        // block line or a comment-only line ends it (C2-B-084).
        end: LINE_BREAK_END,
        returnEnd: true,
        'on:begin': (m, resp) => {
            resp.data.column = markerColumn(m.input, m.index);
            resp.data.until = -1;
        },
        'on:end': (m, resp) => {
            if (m[0] && labelContinues(m.input, m.index + m[0].length, resp.data, false)) resp.ignoreMatch();
        },
        relevance: 10,
    };

    // A list item's MARKER, as it may appear before a block opener on the same
    // line. Matched in a LOOKBEHIND everywhere it is used rather than consumed,
    // so `TASK_LIST`/`LIST_BULLET`/`LIST_NUMBER` still scope it - which is
    // tree-sitter-carve's split too, with the block INSIDE `list_item_content`
    // beside the `list_marker_*` rather than over it.
    //
    // Used by the marker-line comment fence AND by the quote rules below: a
    // quote may open on an item's own marker line (`- > x`), where carve-js
    // nests the quote and everything after the marker inside the item.
    // EVERY SEPARATOR IS A LITERAL SPACE, never a tab: `-<TAB>a`, `1.<TAB>a` and
    // `- [x]<TAB>a` are paragraphs in the engine, which the shared block battery
    // already pins per marker. Written `[ \t]+` this admitted `-<TAB>%%%` as a
    // marker-line fence, and with the quote rules sharing the prefix it coloured
    // `-<TAB>> q` as a quote on a line the language renders as prose
    // (carve-grammars#259).
    const LIST_MARKER_BEFORE_BLOCK = '^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*' + MARKER_LINE_PREFIX;

    // What may stand in front of a block on its line.
    const BLOCK_PREFIX = '(?<![^\\r\\n])\\uFEFF?(?:[ \\t>]|' + LINE_MARKER + '(?:' + GLUED_ATTR_RUN + ')?(?= )|' + TASK_BOX
        + '(?= )|:(?= )|\\[\\^[^\\]\\r\\n]{1,512}\\]:(?= ))+';
    // The lookbehinds built from this prefix are variable length. The modes
    // below check their sentinel before reading the prefix, so irrelevant
    // positions do not make a long indentation run quadratic (#440).

    // A comment fence may open on a BLOCK-QUOTE marker line (`> %%%`), and then
    // its body is hidden exactly as it is anywhere else - \u00A724 S2 and \u00A728 make a
    // comment's body verbatim and invisible WHEREVER the fence sits. Corpus 70
    // pins this spelling: `> q` / `> %%%` / `> x` / `> %%%` / `> body` renders
    // the quote with `q` and `body` only.
    //
    // `BLOCK_COMMENT` cannot reach it - its begin allows only whitespace before
    // the run - so all three lines scoped as plain quote and nothing was marked
    // hidden. It lives in BLOCKQUOTE's `contains` rather than in the top-level
    // list because BLOCKQUOTE ends at `$`: a mode that begins at column 0 would
    // out-rank it and take the marker, and a mode outside it never gets to run
    // on a quote line at all. Reached from here the marker stays a quote, which
    // is tree-sitter-carve's split too - the `fenced_comment_block` sits inside
    // the quote's `content`, beside the `block_quote_marker`.
    // The marker run may itself follow a LIST ITEM'S marker (`- > %%%`), so the
    // list prefix is an alternative to the plain line start rather than a rule of
    // its own. carve-grammars#246 left that shape out because two of the three
    // grammars here could not reach it; a lookbehind reaches it here.
    const QUOTE_MARKER_BEFORE_FENCE =
        '(?:' + LIST_MARKER_BEFORE_BLOCK + '|^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*)(?:> )+';
    // A line carrying a quote marker of its own. Every line from opener to
    // closer must be one: an UNMARKED line is where the quote can end, and the
    // engine degrades an unclosed opener to a line comment rather than hiding
    // anything (`> %%%` / `> c` / blank leaves `c` VISIBLE). The engine does
    // absorb an unmarked LAZY continuation into a fence that closes later;
    // refusing it costs a mis-scope there and buys never hiding a visible block.
    const QUOTE_MARKED_LINE = '(?:\\n[ \\t]*>[^\\n]*)';
    const BLOCK_COMMENT_ON_QUOTE_MARKER_LINE = {
        className: 'comment',
        // The closer is REQUIRED up front, as in BLOCK_COMMENT_ON_MARKER_LINE
        // below: highlight.js has no begin->end backreference, so without the
        // guard an opener with no closer runs to end of file, and on this shape
        // an unclosed opener is the common case.
        begin: RegExp(
            '(?=%)(?<=' + QUOTE_MARKER_BEFORE_FENCE + ')(%{3,})(?!%)[^\\n]*$(?![^\\r\\n])'
            + '(?=' + QUOTE_MARKED_LINE + '*?\\n[ \\t]*(?:> )+\\1(?!%)[^\\n]*$(?![^\\r\\n]))',
        ),
        'on:begin': (m, resp) => {
            resp.data._quoteFenceWidth = m[1].length;
        },
        end: /^(?<![^\r\n])[ \t]*(?:> )+(%{3,})[^\n]*$(?![^\r\n])/,
        'on:end': (m, resp) => {
            if (m[1].length !== resp.data._quoteFenceWidth) resp.ignoreMatch();
        },
        relevance: 10,
    };

    // The other half of the rule above: an UNTERMINATED `%{3,}` run opens
    // nothing and degrades to a LINE comment (PART 9 S28), so it must still
    // scope as one. Placed after `BLOCK_COMMENT` in `contains`, which consumes
    // every fence that does have a closer - the same pair Prism carries, where
    // the unterminated pattern sits after the block form for the same reason.
    //
    // The marker prefixes are here as well, so `- %%%` and `> %%%` with no
    // closer grey their opener out too rather than losing the run entirely.
    // Reached inside a quote through `BLOCKQUOTE.contains`, since a mode that
    // begins at column 0 never runs on a quote line.
    const UNTERMINATED_BLOCK_COMMENT = {
        className: 'comment',
        begin: RegExp(
            '(?:^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*'
            + '|(?=%)(?<=' + LIST_MARKER_BEFORE_BLOCK + ')'
            + '|(?=%)(?<=' + QUOTE_MARKER_BEFORE_FENCE + '))%{3,}',
        ),
        end: /$(?![^\r\n])/,
        relevance: 5,
    };
    // Blockquotes: a `>` marker followed by a SPACE, or alone on its line.
    //
    // Verified against carve-rs: `>no space`, `>>x`, `>> x` and `>\tx` are all
    // paragraphs - the separator must be a space, and nesting is written
    // `> > x` with a space per marker. A bare `^>` colored `>=3 items` as a
    // quote when the language calls it prose (markup-carve/carve#525).
    const BLOCKQUOTE = {
        className: 'quote',
        // Anchored `^[ \t]*` on purpose - no container model here, see the
        // indented-block-openers note in the module docblock (carve-grammars#138).
        // A LIST ITEM'S MARKER may stand before the `>` on the same line
        // (`- > x`, `1. > x`, `- - > x`, `- [ ] > x`). Reached through a
        // lookbehind so the marker is not consumed and the list rules still
        // scope it. Without this branch the marker scoped as a bullet and the
        // rest of the line carried no scope at all, where carve-js nests it
        // (carve-grammars#259).
        begin: RegExp(
            // Not behind another `>`: a quote holds the whole line, and so does text.
            '(?:^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*|(?=>)(?<=' + BLOCK_PREFIX.replace('[ \\t>]', '[ \\t]') + '))'
            + '>(?= |$(?![^\\r\\n]))',
        ),
        end: /$(?![^\r\n])/,
        // The ONE construct a quote line contains: a comment fence opened on
        // the marker line, which outlives the `$` that ends every other quote.
        // The two constructs a quote line contains: a comment fence opened on
        // the marker line, which outlives the `$` that ends every other quote,
        // and the unterminated form of the same run, which does not (it is a
        // line comment, so it ends where the quote line does).
        contains: [BLOCK_COMMENT_ON_QUOTE_MARKER_LINE, UNTERMINATED_BLOCK_COMMENT],
        relevance: 0,
    };
    // A quoted line block (`> ::: |`) holds text lines, so no quoted block
    // marker scopes in it (carve-grammars#853). It ends at its closer, at the
    // same prefix, or with the quote.
    const QUOTED_LINE_BLOCK = {
        className: 'quote',
        begin: RegExp(
            '(?:^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*|(?=>)(?<=' + LIST_MARKER_BEFORE_BLOCK + '))'
            + '>((?: >)*) (:{3,}) +\\|[^\\r\\n]*$(?![^\\r\\n])',
        ),
        // A marker line that continues a paragraph opens nothing: the mode
        // then ends with its line, unscoped.
        'on:begin': (m, resp) => {
            resp.data.prefix = m[1];
            resp.data.width = m[2].length;
            resp.data.refused = quotedMarkerIsParagraphText(m);
            m.rule.scope = resp.data.refused ? undefined : 'quote';
        },
        end: /\n|^(?<![^\r\n])[ \t]*>((?: >)*) (:{3,})[ \t]*$(?![^\r\n])/,
        'on:end': (m, resp) => {
            if (m[2] === undefined) {
                if (!resp.data.refused && /^[ \t]*>/.test(m.input.slice(m.index + m[0].length))) resp.ignoreMatch();
            } else if (m[1] !== resp.data.prefix || m[2].length !== resp.data.width) resp.ignoreMatch();
        },
        contains: [BLOCK_COMMENT_ON_QUOTE_MARKER_LINE, UNTERMINATED_BLOCK_COMMENT],
        relevance: 0,
    };
    /*
     * The block markers of a quoted line scope as they do outside a quote
     * (carve-grammars#683): a heading run, a task box, a bullet or an ordered
     * marker right after the `> ` prefix, nested prefixes included. Each rule
     * checks a one-character sentinel before its prefix lookbehind (#440). The
     * heading takes only its `#` run, so the quoted-heading comment rules
     * below still see the text. Inline formatting stays out: those modes may
     * span lines and would carry the next line's `>` into their run.
     */
    const QUOTED = '(?<=(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*>(?: >)* )';
    const NO_EMPTY = '(?![ \\t]*$(?![^\\r\\n]))';
    // Behind the last quote mark, which itself stands behind an item marker. The block scan decides what is a marker.
    const BEHIND_QUOTE = '(?<!^(?<![^\\r\\n])\\uFEFF?[ \\t>]*)>[ \\t]+';
    BLOCKQUOTE.contains.push(
        ...markersBehindMarker(QUOTED.slice(4, -1) + '[ \\t]*', (m) => !blockScan(m.input).marks.has(m.index)),
        // The markers of a quote behind other markers, also of a further quote on the line.
        {
            begin: RegExp('(?=[-*.\\dA-Za-z])(?<= )(?<=' + BEHIND_QUOTE + ')' + LINE_MARKER + '(?:(?= )|' + GLUED_ATTR_BLOCK + ')' + NO_EMPTY),
            'on:begin': (m, resp) => {
                m.rule.scope = 'bullet';
                if (!blockScan(m.input).marks.has(m.index)) resp.ignoreMatch();
            },
            relevance: 0,
        },
        // What is no marker may open a span.
        ...markersBehindMarker(BEHIND_QUOTE, () => false).map((mode) => ({
            ...mode,
            'on:begin': (m, resp) => {
                mode['on:begin'](m);
                if (!blockScan(m.input).marks.has(m.index)) resp.ignoreMatch();
            },
        })),
        {
            className: 'section',
            begin: RegExp('(?=[#=])' + QUOTED.slice(0, -1) + '[ \\t]*(?:' + MARKER_LINE_PREFIX + ')?)(?:#{1,6}|={1,6})(?= )' + NO_EMPTY),
            'on:begin': (m) => { m.rule.scope = blockScan(m.input).textLines.has(lineStartBefore(m.input, m.index)) ? undefined : 'section'; },
        },
        { className: 'bullet', begin: RegExp('(?=[-*])' + QUOTED + '[-*] \\[[ xX\\-_>\\/!?]\\](?= )' + NO_EMPTY), 'on:begin': (m) => { m.rule.scope = quotedMarkerIsParagraphText(m) ? undefined : 'bullet'; } },
        { className: 'bullet', begin: RegExp('(?=[-*])' + QUOTED + '(?:[-*] +)*[-*](?:(?= )|' + GLUED_ATTR_BLOCK + ')' + NO_EMPTY), 'on:begin': (m) => { m.rule.scope = quotedMarkerIsParagraphText(m) ? undefined : 'bullet'; } },
        { className: 'bullet', begin: RegExp('(?=[\\dA-Za-z.])' + QUOTED + '(?:\\d+[.)]|(?:[a-zA-Z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2}))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. ))(?:(?= )|' + GLUED_ATTR_BLOCK + ')' + NO_EMPTY), 'on:begin': (m) => { m.rule.scope = quotedMarkerIsParagraphText(m) ? undefined : 'bullet'; } },
        // The `+` continuation marker: after a quoted list marker always, and
        // a lone `+` in a quote where the lines around it prove it.
        {
            className: 'punctuation',
            begin: RegExp('(?=\\+)' + QUOTED.slice(0, -1)
                + '(?:[-*] \\[[ xX\\-_>\\/!?]\\] +|(?:[-*] +)+|(?:\\d+[.)]|(?:[a-zA-Z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2}))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. )) +|'
                + GLUED_MARKER + '))\\+[ \\t]*$(?![^\\r\\n])'),
        },
        { className: 'punctuation', begin: RegExp(relativePlusSource(1)) },
        // A quoted definition list: the `::` of a term at any indent, and a `:`
        // that definitionListLines reads as a marker.
        {
            className: 'punctuation',
            begin: RegExp('(?=:)(?<=(?:' + LIST_MARKER_BEFORE_BLOCK + '|^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*)>(?: >)* [ \\t]*'
                + '(?:(?:[-*]|[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})[.)]) +)*)::(?= +[^ \\t\\r\\n])'),
            'on:begin': (m) => { m.rule.scope = quotedMarkerIsParagraphText(m) ? undefined : 'punctuation'; },
        },
        {
            className: 'punctuation',
            begin: /(?=:)(?<=(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*>(?: >)* [ \t]*):(?= +[^ \t\r\n])/,
            'on:begin': (m) => {
                m.rule.scope = definitionListLines(m.input).markers.has(m.index) ? 'punctuation' : undefined;
            },
        },
        // An abbreviation definition, behind the prefix and any item markers or
        // a real description marker, as the document collects it (carve-grammars#845).
        {
            className: 'symbol',
            definition: true,
            begin: RegExp('(?=\\*\\[)(?<=(?:' + LIST_MARKER_BEFORE_BLOCK + '|^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*)>(?: >(?= ))*'
                + '(?: [ \\t]*(?:(?:[-*] +)*[-*] +(?:\\[[ xX\\-_>\\/!?]\\] +)?|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}))) +|(?:[-*]|[0-9]+[.)])\\{[^{}\\r\\n]*\\} +|> )*(:(?= ) +)?)? *)'
                + '\\*\\[[A-Za-z0-9]+\\]: +(?=[^\\r\\n]*[^ \\t\\r\\n])[^\\r\\n]*'),
            end: /$(?![^\r\n])/,
            'on:begin': (m) => {
                const before = m.input.slice(0, m.index).trimEnd();
                const marker = before.endsWith(':') && before.length - 1;
                const lines = definitionListLines(m.input);
                const fenced = lines.fenced.has(before.lastIndexOf('\n') + 1);
                // A quote opened on a marker line that continues a paragraph opens nothing (carve-grammars#856).
                const start = lineStartBefore(m.input, m.index);
                const above = previousLineStart(m.input, start);
                const lazy = !/^﻿?[ \t]*>/.test(m.input.slice(start, m.index))
                    && above !== -1 && !/^﻿?[ \t]*(?:>[ \t]*)*$/.test(lineAt(m.input, above))
                    && markerIsParagraphText({ input: m.input, index: start });
                m.rule.scope = !fenced && !lazy && (marker === false || lines.markers.has(marker)) && !quotedMarkerIsParagraphText(m) ? 'symbol' : undefined;
            },
            relevance: 0,
        },
    );

    // Horizontal rules: --- or *** or ___
    const HORIZONTAL_RULE = {
        className: 'meta',
        begin: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*(-{3,}|\*{3,}|_{3,})$(?![^\r\n])/,
        relevance: 10,
    };

    /*
     * WHAT THE LINE ABOVE LEAVES OPEN. A list marker does not interrupt a
     * paragraph, and a caption attaches only to a few hosts, so both ask about
     * the lines above. These are JavaScript, not lookbehinds: the answer is
     * memoized per line, so a long paragraph is walked once rather than once
     * per candidate. A rule that says no keeps its match and drops its scope
     * for it, rather than calling `ignoreMatch()`: highlight.js resumes an
     * ignored scan at a wrong rule once a mode has resumed from more than one
     * place, and then skips text or loops.
     */
    const scopeUnless = (scope, refused) => (m) => {
        m.rule.scope = refused(m) ? undefined : scope;
    };
    const lineStartBefore = (input, index) => {
        if (index <= 0) return 0;
        const start = input.lastIndexOf('\n', index - 1) + 1;
        return start + input.slice(start, index).lastIndexOf('\r') + 1;
    };
    const lineEndFrom = (input, index) => {
        const feed = input.indexOf('\n', index);
        const end = feed === -1 ? input.length : feed;
        const cr = input.slice(index, end).indexOf('\r');
        return cr === -1 ? end : index + cr;
    };
    const nextLineStart = (input, end) => end + (input[end] === '\r' && input[end + 1] === '\n' ? 2 : 1);
    const lineAt = (input, start) => {
        const feed = input.indexOf('\n', start);
        const line = feed === -1 ? input.slice(start) : input.slice(start, feed);
        const cr = line.indexOf('\r');
        return cr === -1 ? line : line.slice(0, cr);
    };
    const previousLineStart = (input, start) => start === 0 ? -1
        : lineStartBefore(input, start - (input[start - 1] === '\n' && input[start - 2] === '\r' ? 2 : 1));
    const columnOf = (lead) => {
        if (!lead.includes('\t')) return lead.length;
        let col = 0;
        for (const ch of lead) col = ch === '\t' ? col + 4 - (col % 4) : col + 1;
        return col;
    };
    const leadColumn = (line) => columnOf(/^\uFEFF?([ \t]*)/.exec(line)[1]);
    // A fence, a table row, a `***` break or a block comment ends a label even when indented (C2-B-234).
    const LABEL_END_LINE = /^[ \t]*(?:`{3,}|:{3,}|%|\|[^\r\n]*\||\*{3,}[ \t]*$)/;
    const COMMENT_ONLY_LINE = /^[ \t]*%%(?!%)(?![ \t]*#(?:region|endregion)\b)/;
    // Whether the line starting at `at` continues a label whose marker stands at
    // `column`: indented past it, after any comment-only lines when `comments`.
    // `data.until` keeps the line found, so a run of comment lines is read once.
    const labelContinues = (input, at, data, comments) => {
        if (at <= data.until) return true;
        while (at < input.length) {
            const line = lineAt(input, at);
            if (!(comments && COMMENT_ONLY_LINE.test(line))) {
                const lead = /^[ \t]*/.exec(line)[0];
                const held = lead.length < line.length && columnOf(lead) > data.column && !LABEL_END_LINE.test(line);
                if (held) data.until = at;
                return held;
            }
            at += line.length;
            at += input[at] === '\r' && input[at + 1] === '\n' ? 2 : 1;
        }
        return false;
    };
    const markerColumn = (input, index) => columnOf(/^\uFEFF?([ \t]*)/.exec(lineAt(input, lineStartBefore(input, index + 1)))[1]);
    // A line after which a new block starts: it ends any paragraph above.
    const BLOCK_BOUNDARY_LINE = /^\uFEFF?(?:[ \t]*(?:#{1,6}(?: |$)|={1,6} +\S|\{\{ .* \}\}[ \t]*$|`{3,}|~{3,}|:{3,}|%{3,}|(?:-{3,}|\*{3,}|_{3,})[ \t]*$|\|.*\|(?:\{[^{}]*\})?[ \t]*$|\{[^{}]*\}[ \t]*$|%%|\[\^?[^\]]+\]:(?: |$)|\*\[[A-Za-z0-9]+\]:|:: )|\+[ \t]*$)/;
    const LIST_ITEM_LINE = /^\uFEFF?[ \t]*(?:[-*]|\d{1,9}[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\)|\.(?= {2}|\{[^}\r\n]{0,4096}\} {2}))|(?:[a-z]|[ivxlcdm]{2,})\.(?= )|\.(?! [ \t]*\. |\{[^}\r\n]{0,4096}\}[ \t]+\. ))(?: +[^ \t]|\{)/;
    // The two kinds of line that most documents hold, read without the long expressions.
    const PLAIN_TEXT_LINE = /^[A-Za-z0-9]+(?![A-Za-z0-9.)])/;
    const PLAIN_ITEM_LINE = /^[ \t]*(?:[-*]|\d{1,9}[.)]|[a-z][.)]) +[A-Za-z0-9]/;
    const lineKind = (line) => {
        if (PLAIN_TEXT_LINE.test(line)) return 'text';
        if (PLAIN_ITEM_LINE.test(line)) return 'item';
        if (/^\uFEFF?[ \t]*$/.test(line)) return 'blank';
        // So is one in a quote or a description (`> # h`, `:  [^n]: x`).
        if (BLOCK_BOUNDARY_LINE.test(line.replace(/^\uFEFF?(?:(?:[ \t]*>(?: |$))+|[ \t]*: +)/, ''))) return 'boundary';
        return LIST_ITEM_LINE.test(line) ? 'item' : 'text';
    };
    const LINE_MEMO = new Map();
    const memoFor = (input) => {
        let memo = LINE_MEMO.get(input);
        if (!memo) {
            // What is known of the lines of this text, by their start.
            memo = { kind: new Map(), outside: new Map(), term: new Map(), held: new Map(), note: new Map(), lazy: new Map(), fences: undefined };
            LINE_MEMO.set(input, memo);
            if (LINE_MEMO.size > 4) LINE_MEMO.delete(LINE_MEMO.keys().next().value);
        }
        return memo;
    };
    // Whether a `:: ` term reaches the `: ` line at `start`, so it is a
    // description; with none above it is paragraph text. Memoized per
    // non-blank line, so the walk is linear in the document.
    const termAbove = (input, start) => {
        const memo = memoFor(input);
        const path = [];
        let found = false;
        let at = previousLineStart(input, start);
        // Three blank lines end the list.
        for (let blanks = 0; at !== -1; ) {
            const line = lineAt(input, at);
            const blank = lineKind(line) === 'blank';
            if (!blank && memo.term.has(at)) {
                found = memo.term.get(at);
                break;
            }
            if (/^\uFEFF?[ \t]*:: /.test(line)) {
                found = true;
                path.push(at);
                break;
            }
            const above = previousLineStart(input, at);
            blanks = blank ? blanks + 1 : 0;
            const lazy = /^\uFEFF?[^ \t\r\n]/.test(line) && above !== -1 && lineKind(lineAt(input, above)) !== 'blank';
            if (blanks >= 3 || !(blank || /^\uFEFF?(?:[ \t]|: )/.test(line) || lazy)) break;
            if (!blank) path.push(at);
            at = above;
        }
        for (const line of path) memo.term.set(line, found);
        return found;
    };
    // Whether a `+` above the line at `start`, or above its attribute lines, attaches it.
    const plusAttaches = (input, start) => {
        let at = previousLineStart(input, start);
        while (at !== -1 && /^[ \t]*\{[^{}]*\}[ \t]*$/.test(lineAt(input, at))) at = previousLineStart(input, at);
        return at !== -1 && PLUS_LINE.test(lineAt(input, at)) && kindAt(input, at) !== 'text';
    };
    // Whether an item may still hold what follows the block line at `at`: a block at column 0
    // ends the item above it unless a `+` attaches it. Undefined for any other line.
    const heldBlockAt = (input, at, line) => {
        if (/^\*{3,}[ \t]*$/.test(line)) return plusAttaches(input, at);
        const isRow = (text) => text[0] === '|' && TABLE_LINE.test(text);
        if (isRow(line)) {
            let top = at;
            for (let above = previousLineStart(input, at); above !== -1 && isRow(lineAt(input, above)); above = previousLineStart(input, above)) top = above;
            return plusAttaches(input, top);
        }
        if (!/^[ \t]*(?:`{3,}|:{3,})/.test(line)) return undefined;
        const { openers, closed } = topLevelFences(input);
        // What follows the opener stands in the div.
        if (openers.has(at)) return false;
        return closed.has(at) ? plusAttaches(input, closed.get(at)) : undefined;
    };
    // The same for the caption at `start`: it goes with the table, code or quote above it.
    const heldCaptionAt = (input, start) => {
        let top = previousLineStart(input, start);
        const line = lineAt(input, top);
        if (line[0] !== '>') return heldBlockAt(input, top, line);
        for (let above = previousLineStart(input, top); above !== -1 && lineAt(input, above)[0] === '>'; above = previousLineStart(input, above)) top = above;
        return plusAttaches(input, top);
    };
    // Whether the indented line at `start` may belong to an item, a note or a description:
    // not where the first line above it that is not indented is a block of its own.
    const mayBeHeld = (input, start) => {
        const memo = memoFor(input);
        const path = [];
        let held = false;
        for (let at = previousLineStart(input, start); at !== -1; at = previousLineStart(input, at)) {
            if (memo.held.has(at)) {
                held = memo.held.get(at);
                break;
            }
            path.push(at);
            const line = lineAt(input, at);
            const captioned = isIndentedCaption(input, at, line) ? heldCaptionAt(input, at) : undefined;
            if (captioned !== undefined) {
                held = captioned;
                break;
            }
            if (COMMENT_ONLY_LINE.test(line) || (/^\uFEFF?(?:[ \t]|$)/.test(line) && !LIST_ITEM_LINE.test(line))) continue;
            if (/^%{3,}/.test(line)) continue;
            const block = heldBlockAt(input, at, line);
            if (block !== undefined) {
                held = block;
                break;
            }
            const kind = kindAt(input, at);
            if (QUOTE_LINE.test(line)) held = kind !== 'boundary';
            else if (/^\uFEFF?(?:::? |\[\^)/.test(line) || (kind !== 'text' && PLUS_LINE.test(line)) || ITEM_WITH_BLOCK.test(line)) held = true;
            else if (kind !== 'text') held = kind !== 'boundary' && kind !== 'blank';
            else {
                // Text at column 0 below a block or a blank line is a paragraph of its own.
                const above = previousLineStart(input, at);
                if (above !== -1 && !['blank', 'boundary'].includes(kindAt(input, above))) continue;
                held = plusAttaches(input, at);
            }
            break;
        }
        for (const at of path) memo.held.set(at, held);
        return held;
    };
    // The code fences and divs that open at the top level, read once per document: the starts of
    // the lines `inside` a div and of the div `openers`, and the opener of each `closed` line.
    // A bare colon line closes the innermost div that is no wider, or else opens one.
    const topLevelFences = (input) => {
        const memo = memoFor(input);
        if (memo.fences) return memo.fences;
        const inside = new Set();
        const openers = new Set();
        const closed = new Map();
        const open = [];
        const widths = [];
        let fence = '';
        let fenceStart = 0;
        let item = false;
        let blank = false;
        const body = /^\uFEFF?--- ?[A-Za-z0-9]*[ \t]*\r?\n(?:[^]*?\n)??---[ \t]*(?:\r?\n|$)/.exec(input)?.[0].length ?? 0;
        for (let at = body; at < input.length; at = nextLineStart(input, lineEndFrom(input, at))) {
            const line = lineAt(input, at).replace(/^\uFEFF/, '');
            if (widths.length > 0) inside.add(at);
            if (/^[ \t]*$/.test(line)) {
                blank = true;
                continue;
            }
            // An indented line may belong to the item, note or description above it.
            if (item && /^[ \t]/.test(line)) continue;
            if (blank) item = false;
            blank = false;
            const [, run, rest] = /^[ \t]*(`{3,}(?=[^`]*$)|%{3,}|:{3,}(?=[ \t]|$))(.*)$/.exec(line) ?? [];
            if (fence) {
                if (run?.startsWith(fence) && rest.trim() === '') {
                    if (fence[0] === '`') closed.set(at, fenceStart);
                    fence = '';
                }
            } else if (run?.[0] === ':') {
                item = false;
                const last = rest.trim() === '' ? widths.findLastIndex((width) => width <= run.length) : -1;
                if (last === -1) {
                    widths.push(run.length);
                    open.push(at);
                    openers.add(at);
                } else {
                    closed.set(at, open[last]);
                    widths.length = last;
                    open.length = last;
                }
            } else if (run) {
                fence = run;
                fenceStart = at;
            }
            else if (LIST_ITEM_LINE.test(line) || /^(?:: |\[\^)/.test(line)) item = true;
        }
        memo.fences = { inside, openers, closed };
        return memo.fences;
    };
    // Whether the paragraph holding line `start` sits outside any list item:
    // it opens at column 0 on a line that is no item, and no `+` above it
    // attaches it to one. Inside an item a marker interrupts a paragraph.
    const outsideAnyItem = (input, start) => {
        const memo = memoFor(input);
        const path = [];
        let at = start;
        let kind;
        for (;;) {
            if (memo.outside.has(at)) {
                kind = memo.outside.get(at);
                break;
            }
            path.push(at);
            const above = previousLineStart(input, at);
            const aboveKind = above === -1 ? 'blank' : kindAt(input, above);
            if (aboveKind === 'blank' || aboveKind === 'boundary') {
                const line = lineAt(input, at);
                // A description body holds its paragraph like an item does.
                kind = (lineKind(line) === 'text' || FOOTNOTE_LINE.test(line) || (PLUS_LINE.test(line) && kindAt(input, at) === 'text')) && !(/^\uFEFF?[ \t]/.test(line) && mayBeHeld(input, at))
                    && !(/^\uFEFF?: /.test(line) && termAbove(input, at))
                    && !plusAttaches(input, at);
                // A definition-shaped line in a container is text (C2-B-081).
                if (kind && FOOTNOTE_LINE.test(line) && !topLevelFences(input).inside.has(at)) kind = 'note';
                break;
            }
            at = above;
        }
        for (const line of path.reverse()) {
            // An item of a note holds the lines below it, up to the next note.
            if (kind === 'note' && OPENS_NESTED.test(lineAt(input, line)) && LIST_ITEM_LINE.test(lineAt(input, line))) kind = 'listed';
            else if (kind === 'listed' && FOOTNOTE_LINE.test(lineAt(input, line))) kind = 'note';
            memo.outside.set(line, kind);
        }
        return kind === 'listed' ? false : kind;
    };
    // The kind of the line at `at`, read with the lines above it: a heading, include,
    // attribute, term or definition line does not interrupt a paragraph (C2-B-024, C2-B-091),
    // and a caption or a snippet definition leaves none open.
    const NEVER_INTERRUPTS = /^\uFEFF?(?:[ \t]*(?:#{1,6}|={1,6}) +\S|:: +\S|\{|\[(?!\^)|\*\[|%%(?!%)(?![ \t]*#(?:region|endregion)\b))/;
    // An indented definition, attribute or include line is text of the label or paragraph above.
    const NO_INTERRUPTER = /^\uFEFF?[ \t]*(?:\{|\[[^\]\r\n]+\]: )/;
    const INDENTED_TEXT = /^\uFEFF?[ \t]+[^ \t]/;
    const LABEL_LINE = /^\uFEFF?(?:[ \t]*(?:#{1,6}|={1,6}) +\S|(?:::|\^) +\S|\*\[[A-Za-z0-9]+\]: +\S)/;
    const FOOTNOTE_LINE = /^\uFEFF?\[\^[^\]\r\n]+\]: +\S/;
    // A bullet, a bare dot and the value 1 open a list in an item, a note or a description
    // whose paragraph is open; another value does not (C2-B-015).
    const OPENS_NESTED = /^\uFEFF?[ \t]+(?:[-*]|\.|(?:0*1|[aiAI])\)|(?:0*1|[ai])\.|[AI]\.(?= {2}|\{))(?: |\{)/;
    const SNIPPET_LINE = /^\uFEFF?\{\$[^\r\n]*\}: +\S/;
    // It ends the note above it, whose text it does not continue.
    const DEFINITION_LINE = /^\uFEFF?(?:\[(?!\^)[^\]\r\n]+\]|\*\[[^\]\r\n]+\]): +\S/;
    // An item that starts with a block leaves no paragraph open.
    const ITEM_WITH_BLOCK = new RegExp('^\\uFEFF?' + MARKER_LINE_PREFIX + '(?:\\|.*\\|(?:\\{[^{}]*\\})?[ \\t]*$|:{3,}(?=[ \\w]|$)|`{3,}[^`]*$|(?:#{1,6}|={1,6}) +\\S)');
    const ITEM_WITH_DIV = new RegExp('^\\uFEFF?' + MARKER_LINE_PREFIX + ':{3,}(?=[ \\w]|$)');
    const INDENTED_CAPTION = /^\uFEFF?[ \t]+\^ +\S/;
    // Not below an image or math, which may be text of a longer paragraph.
    const isIndentedCaption = (input, at, line) => INDENTED_CAPTION.test(line) && !blankAbove(input, at)
        && !/^[ \t]*(?:!\[|\$\$)/.test(lineAt(input, previousLineStart(input, at))) && captionHost(input, at) && !quoteAboveIsText(input, at);
    const CAPTION_LINE = /^\uFEFF?\^ +\S/;
    // Whether the quote above the caption at 'start' continues a paragraph as text.
    const quoteAboveIsText = (input, start) => {
        let at = previousLineStart(input, start);
        if (!QUOTE_LINE.test(lineAt(input, at))) return false;
        while (at !== -1 && QUOTE_LINE.test(lineAt(input, at))) at = previousLineStart(input, at);
        return at !== -1 && ['text', 'item'].includes(kindAt(input, at));
    };
    const blankAbove = (input, start) => {
        const above = previousLineStart(input, start);
        return above === -1 || lineKind(lineAt(input, above)) === 'blank';
    };
    const BARE_QUOTE = /^\uFEFF?[ \t]*(?:>[ \t]*)+$/;
    // A quote line without text ends the paragraph above it, unless it is lazy text itself.
    const bareQuoteIsText = (input, start) => {
        const memo = memoFor(input);
        let at = previousLineStart(input, start);
        for (; at !== -1 && QUOTE_LINE.test(lineAt(input, at)); at = previousLineStart(input, at)) {
            if (memo.kind.has(at) && BARE_QUOTE.test(lineAt(input, at))) return memo.kind.get(at) === 'text';
        }
        return at !== -1 && ['text', 'item'].includes(kindAt(input, at));
    };
    // A `+` that continues no item or quote is paragraph text.
    const PLUS_LINE = /^\uFEFF?\+[ \t]*$/;
    const plusIsText = (input, start) => {
        if (blankAbove(input, start)) return true;
        const above = previousLineStart(input, start);
        if (/^\uFEFF?[ \t]*:{3,} *[\w"]/.test(lineAt(input, above))) return true;
        const held = heldBlockAt(input, above, lineAt(input, above));
        if (held !== undefined) return !held;
        // The `+` stands in the div, not behind the item that opens it.
        if (ITEM_WITH_DIV.test(lineAt(input, above)) && kindAt(input, above) === 'boundary') return true;
        // A caption ends its quote.
        const captioned = /^\uFEFF?[ \t]*\^ /.test(lineAt(input, above)) && kindAt(input, above) === 'boundary';
        // Up to a blank line no item or quote stands above a `+` that is text. The nearest `+` above
        // has the answer: these lines are read from the top down. A closed fence may hold blank lines.
        let hosted = false;
        for (let at = above; ; at = previousLineStart(input, at)) {
            const line = at === -1 ? '' : lineAt(input, at);
            if (/^\uFEFF?[ \t]*$/.test(line)) {
                if (!hosted) return true;
                break;
            }
            if (PLUS_LINE.test(line)) {
                if (kindAt(input, at) === 'text') return true;
                break;
            }
            if (QUOTE_LINE.test(line) && !captioned) return false;
            if (/^[ \t]*(?:`{3,}|:{3,}|%{3,})/.test(line)) {
                if (!hosted && heldBlockAt(input, at, line) === false) return true;
                break;
            }
            // An indented line may belong to an item above the blank line, and so may a comment.
            hosted ||= !(captioned && at === above) && (LIST_ITEM_LINE.test(line) || /^[ \t]/.test(line) || COMMENT_ONLY_LINE.test(line));
        }
        return kindAt(input, above) === 'text' && outsideAnyItem(input, above);
    };
    // A caption and a table row behind a marker end a paragraph unless they are part of its
    // text. These lines are read from the top down: a long run needs no deep recursion.
    const settled = (line) => (/[|:`#=]/.test(line) && ITEM_WITH_BLOCK.test(line)) || CAPTION_LINE.test(line) || BARE_QUOTE.test(line) || PLUS_LINE.test(line);
    const settleLine = (input, at) => {
        const memo = memoFor(input);
        const lines = [];
        for (let start = at; start !== -1; start = previousLineStart(input, start)) {
            const line = lineAt(input, start);
            if (!settled(line)) continue;
            if (memo.kind.has(start)) break;
            lines.push([start, line]);
        }
        for (const [start, line] of lines.reverse()) {
            const text = BARE_QUOTE.test(line) ? bareQuoteIsText(input, start)
                : PLUS_LINE.test(line) ? plusIsText(input, start)
                : ITEM_WITH_BLOCK.test(line) ? markerIsParagraphText({ input, index: start }) : blankAbove(input, start) || !captionHost(input, start) || quoteAboveIsText(input, start);
            memo.kind.set(start, text ? 'text' : 'boundary');
        }
        return memo.kind.get(at);
    };
    // A footnote definition in a paragraph or a div is text (C2-B-081).
    const opensNote = (input, at) => {
        if (topLevelFences(input).inside.has(at)) return false;
        const above = previousLineStart(input, at);
        const line = above === -1 ? '' : lineAt(input, above);
        // What a `+` attaches stands in an item.
        if (settled(line) || QUOTE_LINE.test(line)) return !PLUS_LINE.test(line) && kindAt(input, above) === 'boundary';
        return shared.definitionAllowed(input, at) || !shared.inParagraph(input, at);
    };
    // Whether the text line at `start` continues the paragraph of a note.
    const continuesNote = (input, start) => {
        const memo = memoFor(input);
        const path = [];
        let found = false;
        for (let at = start; at !== -1; at = previousLineStart(input, at)) {
            if (memo.note.has(at)) {
                found = memo.note.get(at);
                break;
            }
            path.push(at);
            const line = lineAt(input, at);
            if (FOOTNOTE_LINE.test(line)) {
                // One below the text of a note opens the next note.
                found = opensNote(input, at);
                if (found) break;
            } else if (!PLUS_LINE.test(line) && lineKind(line) !== 'text' && !(NEVER_INTERRUPTS.test(line) && !DEFINITION_LINE.test(line)) && !(lineKind(line) === 'item' && /^[^ \t]/.test(line))) break;
        }
        for (const at of path) memo.note.set(at, found);
        return found;
    };
    const kindAt = (input, at) => {
        const memo = memoFor(input);
        // Text of a note is known as 'note': a definition line below ends it.
        const known = memo.kind.get(at);
        if (known !== undefined) return known === 'note' ? 'text' : known;
        const own = lineAt(input, at);
        if (PLAIN_ITEM_LINE.test(own) && !/[|:`#=]/.test(own)) {
            memo.kind.set(at, 'item');
            return 'item';
        }
        const path = [];
        let kind = 'boundary';
        // Indented text continues the label above it, or is paragraph text below any other line.
        let indented = 0;
        for (; at !== -1; at = previousLineStart(input, at)) {
            const line = lineAt(input, at);
            if (indented && /^\uFEFF?[ \t]/.test(line) && !LABEL_LINE.test(line) && NO_INTERRUPTER.test(line) && !memo.kind.has(at)) {
                path.push(at);
                continue;
            }
            if (indented && !(INDENTED_TEXT.test(line) && lineKind(line) === 'text') && !LABEL_LINE.test(line) && !COMMENT_ONLY_LINE.test(line) && !FOOTNOTE_LINE.test(line)) {
                kind = 'text';
                // A comment above the text is no part of it.
                path.length = indented;
                break;
            }
            // A comment between a label and its text says nothing of which of the two the text is.
            if (memo.kind.has(at) && !(indented && memo.kind.get(at) === 'boundary' && COMMENT_ONLY_LINE.test(line))) {
                kind = memo.kind.get(at);
                break;
            }
            if (settled(line)) {
                kind = settleLine(input, at);
                break;
            }
            path.push(at);
            if (isIndentedCaption(input, at, line)) {
                // Indented text below the caption is a paragraph.
                if (indented) {
                    kind = 'text';
                    path.length = indented;
                }
                break;
            }
            if (INDENTED_TEXT.test(line) && lineKind(line) === 'text') {
                indented = path.length;
                continue;
            }
            if (COMMENT_ONLY_LINE.test(line)) continue;
            if (indented && LABEL_LINE.test(line)) {
                // The label ends at the first line that is not indented past its marker (C2-B-234).
                const column = leadColumn(line);
                const past = path.slice(0, indented).findLastIndex((start) => INDENTED_TEXT.test(lineAt(input, start)) && leadColumn(lineAt(input, start)) <= column);
                if (past !== -1) {
                    kind = 'text';
                    path.length = past + 1;
                    break;
                }
                indented = 0;
            }
            if (NEVER_INTERRUPTS.test(line) && (lineKind(line) === 'boundary' || SNIPPET_LINE.test(line))) continue;
            kind = !FOOTNOTE_LINE.test(line) ? lineKind(line) : continuesNote(input, at) ? 'note' : 'text';
            if (path.length > 1 && kind === 'blank') kind = 'boundary';
            break;
        }
        if (at === -1 && indented) {
            kind = 'text';
            path.length = indented;
        }
        if ((kind === 'text' || kind === 'item') && at !== -1 && path.some((start) => DEFINITION_LINE.test(lineAt(input, start))) && continuesNote(input, at)) kind = 'note';
        const definition = kind === 'note' ? path.findLastIndex((start) => DEFINITION_LINE.test(lineAt(input, start))) : -1;
        path.forEach((start, i) => memo.kind.set(start, i <= definition ? 'boundary' : kind));
        if (definition !== -1) return 'boundary';
        return kind === 'note' ? 'text' : kind;
    };
    const blockScan = blockScanner(ATTRIBUTE_BLOCKS, ATTRIBUTE_PART, (line) => shared.isInclude(line));
    shared.blockScan = blockScan;
    // Whether the line goes on with the text above it, or its marker opens no item.
    const markerIsParagraphText = (m) => {
        const start = lineStartBefore(m.input, m.index);
        const line = lineAt(m.input, start);
        const scan = blockScan(m.input);
        return LIST_ITEM_LINE.test(line) ? !scan.marks.has(start + /^\uFEFF?[ \t]*/.exec(line)[0].length) : scan.textLines.has(start);
    };
    const opensNoItem = (m) => !blockScan(m.input).marks.has(m.index + m[0].search(/[^\uFEFF \t]/));
    // The same for the marker behind the quote marks of a line.
    const QUOTE_PREFIX = /^\uFEFF?[ \t]*>(?: ?>)* ?/;
    const quotedMarkerIsParagraphText = (m) => {
        const start = lineStartBefore(m.input, m.index);
        const line = lineAt(m.input, start);
        const content = QUOTE_PREFIX.exec(line)?.[0].length ?? 0;
        const own = line.slice(content);
        return LIST_ITEM_LINE.test(own) && !blockScan(m.input).marks.has(start + content + /^\uFEFF?[ \t]*/.exec(own)[0].length);
    };

    // Bullet list items: - or *
    // A BULLET MAY BE GLUED TO AN ATTRIBUTE BLOCK, and then the required space
    // comes after the block - `-{#x} item` went uncoloured while LIST_NUMBER
    // already had the guard (#126). Same guard, spelled out rather than a
    // `\{[^}]*\}` run, because a quoted value may hold a `}`.
    // An abbreviation definition on an item's marker line, behind a glued
    // attribute block too (carve-grammars#850).
    const ABBREVIATION_ON_MARKER_LINE = {
        className: 'symbol',
        definition: true,
        begin: RegExp('(?=\\*\\[)(?<=' + LIST_MARKER_BEFORE_BLOCK + '|^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*' + GLUED_MARKER + ')'
            + '\\*\\[[A-Za-z0-9]+\\]:(?= [ \\t]*[^ \\t\\r\\n])'),
        'on:begin': (m) => {
            m.rule.scope = markerIsParagraphText({ input: m.input, index: lineStartBefore(m.input, m.index) }) ? undefined : 'symbol';
        },
        end: /$(?![^\r\n])/,
        relevance: 0,
    };

    const LIST_BULLET = {
        className: 'bullet',
        // A marker line may carry several markers (`- - A`, corpus 103).
        begin: RegExp(
            '^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*(?:[-*] +)*[-*](?:(?= )|' + GLUED_ATTR_BLOCK + ')(?![ \\t]*$(?![^\\r\\n]))',
        ),
        'on:begin': scopeUnless('bullet', opensNoItem),
        relevance: 0,
    };

    // Numbered list items: decimal (1.), alpha (a. A.), roman (i. I.)
    // A ROMAN RUN IS CASE-CONSISTENT: two classes, not one `[ivxlcdmIVXLCDM]`, which
    // matched any mixture and coloured `Vim. text` and `Mix. text` as lists where the
    // engine renders paragraphs (#118). `mix.`, `civil.` and `did.` DO open lists, so
    // the fix is the case split, not rejecting multi-letter words.
    // MARKER REQUIRES CONTENT, AND SO DOES THE ATTRIBUTE FORM: `1.{#x}`
    // with nothing after the block is a paragraph. The glued-block branch
    // spells the block out in full rather than skipping it - a quoted value
    // may contain `}` and may escape its own quote, so a `\{[^}]*\}` run
    // stops in the wrong place and `{title="a}b"} x` is a valid item (#85).
    const LIST_NUMBER = {
        className: 'bullet',
        begin: RegExp(
            '^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*(\\d+[.)]|(?:[a-zA-Z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2}))|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. ))(?:(?= )|' + GLUED_ATTR_BLOCK + ')(?![ \\t]*$(?![^\\r\\n]))',
        ),
        'on:begin': scopeUnless('bullet', opensNoItem),
        relevance: 0,
    };

    // Task list items: - [ ] or - [x]
    // `task_state` is ` `, `x`, `X`, `-`, `_`, `/`, `!`, `>` or `?` (grammar.ebnf
    // `task_state`). Only `x`/`X` render checked; the rest are still task
    // markers, and corpus 06-task-lists-2 covers the named states.
    const TASK_LIST = {
        className: 'bullet',
        begin: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*[-*] \[[ xX\-_>\/!?]\](?= )(?![ \t]*$(?![^\r\n]))/,
        'on:begin': scopeUnless('bullet', opensNoItem),
        relevance: 5,
    };

    // A `+` as the whole rest of a list item's marker line is the continuation
    // marker, like a lone `+` line.
    const MARKER_LINE_CONTINUATION = {
        className: 'punctuation',
        begin: RegExp('(?=\\+)(?<=' + LIST_MARKER_BEFORE_BLOCK + '|^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*'
            + GLUED_MARKER + '|^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*(?:(?:[-*] +(?:\\[[ xX\\-_>\\/!?]\\] +)?'
            + '|(?:[0-9]+[.)]|(?:[A-Za-z]|[ivxlcdm]{2,}|[IVXLCDM]{2,})(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2}))) +|\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. ) +))+)\\+[ \\t]*$(?![^\\r\\n])'),
        relevance: 0,
    };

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
        var frontMatter = start === lineRe.lastIndex && /^---(?:[ \t][^\r\n]*)?(?:\r\n|\r|\n|$)/.test(text.slice(start));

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

    // Definition-list description marker: `:  def`. Reused as a nested mode
    // inside DEFINITION_LIST_ENTRY - not registered as a top-level mode. The
    // body is an inline run, left to the entry's inline modes.
    // The open description's content column, which DEFINITION_LIST_ENTRY's
    // end reads; a term resets it, so no list inherits another's.
    let descriptionColumn = Infinity;
    const DESCRIPTION_MARKER = {
        className: 'punctuation',
        begin: RegExp('^(?<![^\\r\\n])([ \\t]*)(?=:)' + ':(?= (?![ \\t]*$(?![^\\r\\n])))'),
        'on:begin': (match) => {
            if (!definitionListLines(match.input).markers.has(match.index + match[1].length)) {
                match.rule.scope = undefined;
                return;
            }
            match.rule.scope = 'punctuation';
            const separator = / */y;
            separator.lastIndex = match.index + match[0].length;
            separator.test(match.input);
            descriptionColumn = match.input.startsWith(':: ', separator.lastIndex) ? Infinity : separator.lastIndex - match.index;
        },
        relevance: 5,
    };
    // An abbreviation definition on the description's own `: ` line. The opener
    // starts the inert expansion only behind a real marker, so a `:` that is no
    // marker leaves the rest of its line to the inline modes (highlight.js reads
    // `starts` when the opener ends). Outside an entry it serves one an item's
    // marker line opened, so it needs an indent there.
    const abbreviationOnDescription = (indent) => {
        const expansion = { className: 'symbol', end: /$(?![^\r\n])/ };
        return {
            className: 'symbol',
            definition: true,
            begin: RegExp('(?=\\*\\[)(?<=^(?<![^\\r\\n])' + indent + ': +)\\*\\[[A-Za-z0-9]+\\]:(?= [ \\t]*[^ \\t\\r\\n])'),
            starts: expansion,
            'on:begin': (match) => {
                const marker = match.input.lastIndexOf(':', match.index - 1);
                const isMarker = definitionListLines(match.input).markers.has(marker);
                match.rule.scope = isMarker ? 'symbol' : undefined;
                match.rule.starts = isMarker ? expansion : null;
            },
            relevance: 0,
        };
    };
    const DESCRIPTION_CONTINUATION = {
        className: 'punctuation',
        begin: /(?=\+)(?<=^(?<![^\r\n])[ \t]*: +)\+[ \t]*$(?![^\r\n])/,
        relevance: 0,
    };

    // Definition-list entry: `:: term` through its `:  def` line(s)
    // (grammar.ebnf `definition_entry`).
    //
    // A `:` description line scopes only INSIDE an entry that a real `:: `
    // term opened (carve-grammars#91) - the description mode used to be
    // registered as its own top-level mode, matched unconditionally, so a bare `:  d`
    // with no term above it (or a term the separator rule disqualified, e.g.
    // `::\tterm` - the marker separator is a literal space per the
    // tab-and-separator ruling on markup-carve/carve#698, a tab never
    // satisfies it) was scoped as a definition even though the engines render
    // it as a paragraph. The entry opens on a real term line and runs through
    // lines that are not some OTHER block opener (see
    // OTHER_BLOCK_OPENER_SOURCE above). `begin` is a zero-width lookahead so
    // DEFINITION_TERM/DESCRIPTION_MARKER (below, in `contains`) do the actual
    // per-line matching and coloring themselves.
    // An item ends the entry, a marker in text goes on with it. The entry's own `end` cannot tell
    // them apart: highlight.js skips a character where an empty end follows a refused begin.
    const MARKER_BELOW_ENTRY = {
        begin: /^(?<![^\r\n])[ \t]*(?:[-*]|(?:[0-9]+|[A-Za-z]|[ivxlcdm]{2,9}|[IVXLCDM]{2,9})[.)]|\.)(?=[ \t{])/,
        'on:begin': (m) => {
            const opens = !opensNoItem(m);
            m.rule.scope = opens ? 'bullet' : undefined;
            m.rule.endsParent = opens;
        },
        relevance: 0,
    };
    const DEFINITION_LIST_ENTRY = {
        begin: RegExp('^(?<![^\\r\\n])(?=(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*:: (?![ \\t]*$(?![^\\r\\n])))'),
        // Also ends at blank lines followed by a line no entry holds: not a
        // marker, and not indented to the open description's content column,
        // as carve-js reads it. It consumes the blank lines, since highlight.js
        // re-runs an end on the remainder, where a lookbehind sees nothing.
        end: new RegExp('^(?<![^\\r\\n])(?=' + OTHER_BLOCK_OPENER_SOURCE + ')'
            + '|\\n(?:[ \\t\\r]*\\n)+(?![ \\t]*::? +(?![ \\t]*$(?![^\\r\\n])))(?=([ \\t]*)[^\\s])'
            // An inline rule takes `---` or `{.c}` at the line start first, so the entry ends on the newline before it.
            + '|\\n(?=(?:-{3,}|\\*{3,}|_{3,}|\\{[^\\n]*\\})[ \\t]*\\r?$(?![^\\r\\n]))'
            // A definition under a term, not under a description, stands on its
            // own (C2-B-081); `on:end` reads which came last, since highlight.js
            // checks an end again on the remainder, where a lookbehind sees nothing.
            + '|\\n(?=(\\uFEFF?(?:\\[[^\\]\\r\\n]+\\]:|\\*\\[[A-Za-z0-9]+\\]:)))'),
        'on:begin': () => {
            descriptionColumn = Infinity;
        },
        'on:end': (match, response) => {
            if (match[1] !== undefined && match[1].length >= descriptionColumn) response.ignoreMatch();
            // A term resets the column to Infinity, a description sets it.
            if (match[2] !== undefined && descriptionColumn !== Infinity) response.ignoreMatch();
        },
        relevance: 0,
        // The inline modes are appended once CONTAINS exists.
        contains: [DEFINITION_TERM, DESCRIPTION_MARKER, DESCRIPTION_CONTINUATION, TABLE_CONTINUATION, bodyAttribute(':')],
    };

    /*
     * FENCED CODE AND RAW BLOCKS - ONE MODE PER BLOCK, NOT ONE PER DELIMITER.
     *
     * A code block's payload is NOT Carve (spec PART 9 §2, `code_content`:
     * "any text until matching fence, preserved literally"), and until
     * carve-grammars#309 this file said so about the delimiters only: the
     * opener and the closer were two independent single-line modes with
     * NOTHING between them, so the body was handed to the full top-level mode
     * list and
     *
     *     ```
     *     x *b* y
     *     ```
     *
     * coloured `*b*` `strong` inside code. That is the markup-carve/carve#1239
     * shape one construct over - a payload that is recognized and still live -
     * and it is worse than leaving the block unhighlighted, because the output
     * then claims the document says something it does not.
     *
     * A begin/end mode with an EMPTY `contains` is what makes a payload inert
     * in this engine: highlight.js offers a mode's `contains` and nothing else
     * inside it, so an empty list is the whole suppression. The fence runs
     * keep the `keyword` scope through `beginScope` / `endScope`, and the body
     * carries `code`: inert, or its named language's (see FENCE_LANGUAGES).
     *
     * THE CLOSER IS REQUIRED UP FRONT, the same guard `BLOCK_COMMENT` carries
     * below and for the same engine reason: highlight.js has no begin->end
     * backreference, so a mode that opens on an unpartnered fence runs to END
     * OF FILE and greys out the rest of the document.
     *
     * THE FORWARD SCAN IS BOUNDED, because proving there is NO closer costs a
     * scan to end of input and a document can carry many openers that have
     * none. The bound is 32 KB rather than the 8 KB `BLOCK_COMMENT` uses, and
     * the difference is the point: a code block THAT BIG is an ordinary
     * document (32 KB is some 800 lines of source), and past the bound the
     * fence opens no mode and its payload goes back to being live prose - which
     * is this issue again, at a size. Measured on a hostile 200 KB document
     * carrying 100 openers with no closer ahead of any of them: 23 ms at 8 KB,
     * 57 ms at 32 KB, 114 ms at 64 KB, 284 ms at 256 KB, linear in the bound
     * and linear in the document at each of them. 32 KB buys the blocks people
     * write for a cost that stays in the tens of milliseconds on a document
     * built to be slow.
     *
     * A HOSTILE DOCUMENT IS ALSO HARDER TO BUILD HERE than for `%%%`, which is
     * why the bounds differ at all. A comment fence closes on an EXACT width,
     * so a file of runs of INCREASING width leaves every one of them unmatched
     * and pays the scan once each - linear input, quadratic work. A code fence
     * closes on any run at least as long, so that same file matches every
     * opener at the next line; leaving N openers unmatched needs strictly
     * DECREASING widths, which costs O(N^2) characters to write down.
     *
     * AN UNTERMINATED FENCE runs to the end of the document, closers of the
     * containers around it included (PART 0 S1). `UNCLOSED_CODE_BLOCK` below
     * takes that shape at column 0, `UNCLOSED_INDENTED_CODE_BLOCK` an indented
     * one outside every container, and `CONTAINER_FENCE` one inside.
     *
     * THE CLOSER MATCHES ITS OPENER, and the rule is not the colon fence's.
     * A code fence closes on the SAME fence character at a length >= the
     * opener's (PART 9 §2, `code_fence_close`), where a colon fence wants an
     * exact length (§12) - so `DIV_BLOCK`'s width check next door is `!==` and
     * this one is `<`. Measured against the engine: ``` closed by ```` is one
     * code block, ```` closed by ``` is not.
     */

    // What may follow the fence on the opener line (grammar.ebnf
    // `code_fence_info`): a language token, then an optional "title", then an
    // optional [label]; or a title and label; or a label alone - in that fixed
    // order, and nothing else. The punctuation in the language token is the
    // grammar's (`c++`, `f#`, `asp.net`, `text/html`), and it may start with a
    // digit; a leading `=` is excluded there because that is the raw opener.
    //
    // STRICTER THAN THE `\s*[a-zA-Z]*` IT REPLACES, and wider where it counts.
    // The old spelling took no `c++`, no `text/html`, no digit and no `=html`,
    // so every one of those fences was NOT recognized and its body was live
    // prose - the same leak this rule is about, reached through the opener
    // rather than through the missing body. It also spelled the separator
    // `\s*`, which under the `m` flag these patterns compile with reaches
    // ACROSS the newline: on ```` ```\nfoo ```` the opener matched `` ```\nfoo ``
    // and scoped the first line of the payload as a delimiter.
    const FENCE_LANGUAGE = '[A-Za-z0-9_+#./-]+';
    const FENCE_TITLE = '"(?:\\\\.|[^"\\\\\\n])*"';
    const FENCE_LABEL = '\\[[^\\]\\n]*\\]';
    // No backtick anywhere in the info string (C2-B-118); checked once up front, a per-run check rescans the line.
    // `(?!`)` first: a fence run cut short fails at once. A lone CR is no line end (C2-B-010), so the scan runs to LF or the first backtick.
    const CODE_FENCE_INFO =
        '(?!`)(?![^\\n`]*`)(?:(?:' + FENCE_LANGUAGE + '(?: +' + FENCE_TITLE + ')?(?: +' + FENCE_LABEL + ')?'
        + '|' + FENCE_TITLE + '(?: +' + FENCE_LABEL + ')?'
        + '|' + FENCE_LABEL + ')(?: *' + OPENER_ATTR_RUN + ')?|' + OPENER_ATTR_RUN + ')';
    // A raw block is a code fence whose info string is `=` immediately followed
    // by a format name (grammar.ebnf `raw_block`): ```=html, and ``` =html with
    // the one permitted space, but never ```= html. It takes no title and no
    // label.
    const RAW_FENCE_INFO = '=[A-Za-z_][\\w-]*';
    // The ONE optional space between the fence and its info string is the
    // grammar's `[space]`, singular and never a tab: ```` ```  js ```` and
    // ```` ```<TAB>js ```` are paragraphs in the engine, where ```` ``` js ````
    // is a fence. Trailing whitespace after the info string is not part of it.
    // The opener consumes its indent and fence run only; the info string is
    // checked here and scoped by the block's own modes below.
    const FENCE_CLOSER = '\\2\\3*[ \\t]*$(?![^\\r\\n])';
    const fenceOpener = (info) =>
        '^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?([ \\t]*)(([`~])\\3{2,})(?=(?: ?' + info + ')?[ \\t]*$(?![^\\r\\n]))'
        // The closer, required ahead, on a line of its own: the same character (`\3`)
        // at a length at least the opener's (`\2`, then any number more of it). It
        // stands at any indent (C2-B-109). An indented opener may sit in an item, so
        // a closer past it counts only while no line returns to column 0.
        + '(?:(?<=(?<![^\\r\\n])\\uFEFF?`+)(?=[\\s\\S]{0,32768}?\\n[ \\t]*' + FENCE_CLOSER + ')'
        + '|(?=[\\s\\S]{0,32768}?\\n(?:\\1|(?!\\1[ \\t])[ ]*)' + FENCE_CLOSER + ')'
        + '|(?=[^\\n]*(?:\\n(?:[ \\t][^\\n]*|\\r?(?=\\n))){0,1024}?\\n[ \\t]*' + FENCE_CLOSER + '))';

    /*
     * THE BODY IS HIGHLIGHTED IN THE LANGUAGE ITS INFO STRING NAMES, when that
     * language is registered with highlight.js; otherwise it stays inert text.
     * Keys are highlight.js language names, words are the info-string words
     * from fence-languages/fence-languages.json that highlight.js can resolve
     * (tests/fence-embedding-hljs-test.js keeps the two in step). A raw block
     * (```=html) takes its format's language, and a bare fence under a `.diff`
     * attribute line is a diff.
     */
    const FENCE_LANGUAGES = {
        carve: ['carve', 'crv'],
        javascript: ['js', 'javascript', 'mjs', 'cjs', 'node', 'jsx'],
        typescript: ['ts', 'typescript', 'mts', 'cts', 'tsx'],
        json: ['json', 'json5', 'jsonc'],
        yaml: ['yaml', 'yml'],
        ini: ['toml', 'ini', 'cfg'],
        csv: ['csv'],
        tsv: ['tsv'],
        xml: ['html', 'htm', 'xhtml', 'xml', 'svg', 'xsd', 'xsl', 'xslt'],
        css: ['css'],
        scss: ['scss'],
        less: ['less'],
        php: ['php'],
        python: ['python', 'py', 'py3'],
        ruby: ['ruby', 'rb'],
        rust: ['rust', 'rs'],
        go: ['go', 'golang'],
        java: ['java'],
        kotlin: ['kotlin', 'kt', 'kts'],
        swift: ['swift'],
        dart: ['dart'],
        c: ['c', 'h'],
        cpp: ['cpp', 'c++', 'cxx', 'cc', 'hpp'],
        csharp: ['cs', 'csharp', 'c#'],
        fsharp: ['fsharp', 'fs', 'f#'],
        vbnet: ['vb', 'vbnet'],
        objectivec: ['objc', 'objectivec', 'objective-c'],
        bash: ['sh', 'bash', 'shell', 'zsh'],
        powershell: ['powershell', 'ps1', 'pwsh'],
        dos: ['bat', 'batch', 'cmd', 'dosbatch'],
        sql: ['sql'],
        lua: ['lua'],
        perl: ['perl', 'pl'],
        r: ['r'],
        julia: ['julia', 'jl'],
        clojure: ['clojure', 'clj', 'cljs', 'edn'],
        coffeescript: ['coffeescript', 'coffee'],
        groovy: ['groovy', 'gradle'],
        markdown: ['markdown', 'md'],
        latex: ['latex', 'tex'],
        handlebars: ['handlebars', 'hbs'],
        diff: ['diff', 'patch'],
        dockerfile: ['dockerfile', 'docker'],
        makefile: ['makefile', 'make'],
        twig: ['twig'],
        graphql: ['graphql', 'gql'],
        haskell: ['haskell', 'hs'],
        scala: ['scala'],
        erlang: ['erlang', 'erl'],
        ocaml: ['ocaml'],
        lisp: ['lisp'],
        d: ['d'],
        matlab: ['matlab'],
        delphi: ['pascal'],
        tcl: ['tcl'],
        applescript: ['applescript'],
        erb: ['erb'],
        haml: ['haml'],
    };
    const RAW_FENCE_LANGUAGES = { xml: ['html'], latex: ['latex', 'tex'] };
    const fenceAt = (input, at) => {
        const scan = blockScan(input);
        scan.fenceIndex ??= new Map(scan.fences.map((fence) => [fence.at, fence]));
        return scan.fenceIndex.get(at);
    };
    // The open block is shared by the block and its body modes, per document (`docState`): a Carve
    // body is highlighted as a second document inside the first. A fence that its container ends
    // before a closer is left to CONTAINER_FENCE.
    const openFence = (m, resp, at) => {
        const fence = fenceAt(m.input, at);
        if (fence?.closed) docState(m).fence = fence;
        else resp.ignoreMatch();
    };
    // Whether the line of `m` closes the open fence.
    const closesFence = (m) => {
        const { fence } = docState(m);
        return fence.closed && fence.end === lineEndFrom(m.input, m.index + /^[\r\n]*/.exec(m[0])[0].length);
    };
    const endCodeFence = (m, resp) => {
        if (closesFence(m)) bodyDone(m);
        else resp.ignoreMatch();
    };
    // The opener line a body reads its language off, in a lookbehind checked
    // only at that line's end. Words match case-insensitively.
    const anyCase = (word) => [...word].map((c) => (/[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : /[+#.\/-]/.test(c) ? '\\' + c : c)).join('');
    const OPENER_LINE = '^(?<![^\\r\\n])(?:(?<![\\s\\S])\uFEFF)?(?:[ \\t]*|'
        + LIST_MARKER_BEFORE_BLOCK.replace('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?', '')
        + ')(?:`{3,}|~{3,}) ?';
    const languageOpener = (key) => [
        ...(FENCE_LANGUAGES[key] ? [OPENER_LINE + '(?:' + FENCE_LANGUAGES[key].map(anyCase).join('|') + ')(?![A-Za-z0-9_+#./-])[^\\n]*'] : []),
        ...(RAW_FENCE_LANGUAGES[key] ? [OPENER_LINE + '=(?:' + RAW_FENCE_LANGUAGES[key].map(anyCase).join('|') + ')(?![\\w-])[ \\t]*'] : []),
        // A bare fence under a `.diff` attribute line.
        ...(key === 'diff' ? ['^(?<![^\\r\\n])[ \\t]*\\{[^{}\\n]*\\.diff(?![\\w-])[^{}\\n]*\\}[ \\t]*\\r?\\n[ \\t]*(?:`{3,}|~{3,})[ \\t]*'] : []),
    ].join('|');
    // Only the bundled `csv` and `tsv` have it.
    const HEADER_ROWS = Symbol.for('carve-grammars.headerRows');
    // The header row count of the table fence whose opener line ends at `offset`,
    // or undefined where the default stands (C2-B-209).
    const TABLE_ATTRS_AT_END = new RegExp('(?:^|[^{}])(' + OPENER_ATTR_RUN + ')[ \\t]*$');
    const TABLE_ATTR_LINE = new RegExp('^\\uFEFF?[ \\t]*((?:(?:[-*]|[0-9A-Za-z]*[.)]|:) +(?:\\[[ xX\\-_>\\/!?]\\] )?)*)(' + OPENER_ATTR_RUN + ')[ \\t]*$');
    const headerRows = (input, offset) => {
        const at = lineStartBefore(input, offset);
        const runs = [TABLE_ATTRS_AT_END.exec(lineAt(input, at))?.[1] ?? ''];
        const above = [];
        let applies = false;
        for (let line = previousLineStart(input, at); line !== -1; line = previousLineStart(input, line)) {
            const text = lineAt(input, line);
            if (COMMENT_ONLY_LINE.test(text)) continue;
            const attrs = TABLE_ATTR_LINE.exec(text);
            if (!attrs) {
                // A `+` line attaches a block; other text above takes the attribute lines in.
                applies ||= /^[ \t]*\+[ \t]*$/.test(text);
                break;
            }
            above.unshift(attrs[2]);
            applies = attrs[1] !== '' || !shared.inParagraph(input, line);
            if (attrs[1]) break;
        }
        if (applies) runs.unshift(...above);
        const items = [...runs.join('').matchAll(new RegExp(STRICT_ATTR_ITEM, 'g'))].map(([item]) => item);
        if (!items.some((item) => /^table(?:=|$)/.test(item))) return undefined;
        const count = /^header-rows(?:=(["']?)([0-9]*)\1)?$/.exec(items.findLast((item) => /^header-rows(?:=|$)/.test(item)) ?? '');
        return count ? Number(count[2] || 1) : undefined;
    };
    // The body starts at the opener's line end and ends at the newline before
    // the closer; an inner run that does not close it is payload.
    const fenceBody = (subLanguage) => ({
        begin: subLanguage ? new RegExp('(?=\\n)(?<=' + languageOpener(subLanguage) + ')') : /(?=\n)/,
        end: /\n(?=([ \t]*)(`{3,}|~{3,})[ \t]*$(?![^\r\n]))/,
        'on:end': (m, resp) => {
            // The embedded language runs between this match and the closer's.
            if (!closesFence(m)) resp.ignoreMatch();
            else if (subLanguage) lastState.embeds = true;
        },
        // Without a language the payload is inert: it contains nothing.
        ...(subLanguage ? { subLanguage: startsAfresh(subLanguage, () => lastState) } : { contains: [] }),
        ...(subLanguage === 'csv' || subLanguage === 'tsv' ? {
            'on:begin': (m) => {
                const language = hljs?.getLanguage?.(subLanguage);
                // Only the grammar in delimited.js has the field; one of the application's own is left alone.
                if (language && HEADER_ROWS in language) language[HEADER_ROWS] = headerRows(m.input, m.index);
            },
        } : {}),
    });
    const FENCE_BODIES = [...Object.keys(FENCE_LANGUAGES).map(fenceBody), fenceBody(undefined)];
    const FENCE_INFO_LEAD = '(?<=' + OPENER_LINE + ')';
    const FENCE_INFO = [
        { className: 'title', begin: new RegExp('(?=[A-Za-z0-9_+#./-])' + FENCE_INFO_LEAD + FENCE_LANGUAGE) },
        { className: 'keyword', begin: new RegExp('(?==)' + FENCE_INFO_LEAD + RAW_FENCE_INFO) },
        { className: 'string', begin: new RegExp(FENCE_TITLE) },
        { className: 'symbol', begin: new RegExp(FENCE_LABEL) },
        // The opener matched CODE_FENCE_INFO, so a run ending its line is its attribute blocks.
        { className: 'attr', begin: new RegExp(OPENER_ATTR_RUN + '(?=[ \\t]*$(?![^\\r\\n]))') },
    ];

    /**
     * A fenced block whose payload is verbatim.
     *
     * @param {string} info - the info-string shape this fence carries.
     * @returns {object} a highlight.js mode whose body is its language's.
     */
    const fencedVerbatim = (info) => ({
        className: 'code',
        // Anchored `^[ \t]*` on purpose - no container model here, see the
        // indented-block-openers note in the module docblock (carve-grammars#138).
        beginScope: 'keyword',
        begin: new RegExp(fenceOpener(info)),
        'on:begin': (m, resp) => {
            openFence(m, resp, m.index + m[0].length - m[2].length);
        },
        endScope: 'keyword',
        // The closer is a HOMOGENEOUS run: ONE fence character repeated, not a
        // character class repeated. A mixed line is payload, which is what the
        // engine calls it - a backtick fence is not closed by a run of three
        // backticks and a tilde.
        end: /^(?<![^\r\n])([ \t]*)(`{3,}|~{3,})[ \t]*$(?![^\r\n])/,
        'on:end': endCodeFence,
        // The info line, then the body, which a catch-all always opens at the
        // first line end so nothing else runs inside the payload.
        contains: [...FENCE_INFO, ...FENCE_BODIES],
        relevance: 10,
    });

    const CODE_BLOCK = fencedVerbatim(CODE_FENCE_INFO);
    const RAW_BLOCK = fencedVerbatim(RAW_FENCE_INFO);
    const MARKER_CODE_FORMS = [];
    for (let depth = 1; depth <= 8; depth++) {
        MARKER_CODE_FORMS.push([Array(depth).fill('[-*] ').join(''), depth * 2]);
        MARKER_CODE_FORMS.push([Array(depth).fill('[-*] ').join('') + '\\[[ xX\\-_>\\/!?]\\] ', depth * 2]);
    }
    for (let digits = 1; digits <= 9; digits++) {
        MARKER_CODE_FORMS.push(['[0-9]{' + digits + '}[.)] ', digits + 2]);
    }
    for (let roman = 2; roman <= 6; roman++) {
        MARKER_CODE_FORMS.push(['(?:[ivxlcdm]{' + roman + '}|[IVXLCDM]{' + roman + '})\\) ', roman + 2]);
        MARKER_CODE_FORMS.push(['(?:[ivxlcdm]{' + roman + '}|[IVXLCDM]{' + roman + '})\\.  ', roman + 3]);
    }
    MARKER_CODE_FORMS.push(['[A-Za-z]\\) ', 3], ['[A-Za-z]\\.  ', 4], ['\\.(?! [ \\t]*\\. |\\{[^}\\r\\n]{0,4096}\\}[ \\t]+\\. ) ', 2]);
    const PLAIN_LINE_BEFORE_MARKER = '(?<![^\\n])(?!(?:[-*] +|[0-9]+[.)] +|(?:[ivxlcdm]+|[IVXLCDM]+)(?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})) +|[A-Za-z](?:\\)|\\.(?= {2}|\\{[^}\\r\\n]{0,4096}\\} {2})) +|\\.(?! [ \\t]*\\. ) +|> |#{1,6} |:{2,}|\\||[-*_]{3,}|[`~]{3,}|%%|\\+))[\\S][^\\n]*\\n';
    const markerLineFence = (info, marker, width) => ({
        className: 'code',
        beginScope: 'keyword',
        begin: RegExp('(?=[`~])(?<=^(?<![^\\r\\n])(?<!' + PLAIN_LINE_BEFORE_MARKER
            + ')(?:(?<![\\s\\S])\\uFEFF)?([ \\t]*)'
            + marker + ')((`|~)\\3{2,})'
            + '(?=(?: ?' + info + ')?[ \\t]*\\r?$(?![^\\r\\n]))'
            + '(?=[^\\n]*(?:\\n[ \\t]*\\r?(?![^\\n])|\\n\\1[ ]{' + width
            + '}[ \\t]*[^ \\t\\r\\n][^\\r\\n]*\\r?)*?\\n\\1[ ]{' + width
            + '}[ \\t]*\\2\\3*[ \\t]*\\r?$(?![^\\r\\n]))'),
        'on:begin': (m, resp) => {
            openFence(m, resp, m.index);
        },
        endScope: 'keyword',
        end: /^(?<![^\r\n])([ \t]*)(`{3,}|~{3,})[ \t]*\r?$(?![^\r\n])/,
        'on:end': endCodeFence,
        contains: [...FENCE_INFO, ...FENCE_BODIES],
        relevance: 10,
    });
    const CODE_BLOCK_ON_MARKER_LINE = MARKER_CODE_FORMS.map(([marker, width]) => markerLineFence(CODE_FENCE_INFO, marker, width));
    const RAW_BLOCK_ON_MARKER_LINE = MARKER_CODE_FORMS.map(([marker, width]) => markerLineFence(RAW_FENCE_INFO, marker, width));

    // A FENCE LINE THIS GRAMMAR DOES NOT PAIR: an opener with no closer ahead,
    // and the closer of a pair the rules above did not take. It stays what both
    // delimiter rules were before #309 - a single-line mode that colours the run
    // and claims nothing under it.
    //
    // ONE MODE, not the two this replaced. `CODE_FENCE_START` and
    // `CODE_FENCE_END` matched the same lines once the opener rule stopped
    // requiring the info string to be a bare word: whichever came first in
    // `contains` took every fence line and the other could not fire. A rule that
    // cannot fire is the defect this repository has shipped three times
    // (carve-grammars#295, #298, #300), so there is one rule with one name.
    const LONE_CODE_FENCE = {
        className: 'keyword',
        // Anchored `^[ \t]*` on purpose - no container model here, see the
        // indented-block-openers note in the module docblock (carve-grammars#138).
        begin: new RegExp(
            '^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*(?:`{3,}|~{3,})'
            + '(?: ?(?:' + CODE_FENCE_INFO + '|' + RAW_FENCE_INFO + '))?[ \\t]*$(?![^\\r\\n])',
        ),
        relevance: 10,
    };

    // Div block: ::: with optional type, "title", [label], or the | / \ / >
    // sigil tokens, through its matching closer. `::: >` is the fenced block
    // quote (markup-carve/carve#1718), the third member of that family: like
    // `::: |` it takes no identifier, so it reaches no `::: name` rule and was
    // scoped as nothing at all before it was listed here. A separated kind
    // word recovers invalid metadata; sigil and typeless forms stay strict.
    //
    // A real begin/end mode (carve-grammars#125), not two independent
    // single-line modes: a per-line match left the body wide open to the
    // full top-level mode list. highlight.js has no begin->end backreference, so
    // the closer's width is checked the same way BLOCK_COMMENT already does
    // above: captured on `on:begin`, compared on `on:end`, and rejected with
    // `ignoreMatch()` on a mismatch - so the closer matches the opener's
    // colon run EXACTLY (PART 9's colon-fence depth rule: a longer or
    // shorter run does not close it, which is what lets equal-length fences
    // nest and `::::` hold `:::`). `contains` is assigned below, once the
    // full top-level mode list is known, to that list plus `'self'` (for
    // nested divs).
    /*
     * ONE STACK FOR EVERY LINE-START COLON FENCE. highlight.js tries a mode's
     * `contains` before its `end`, so a bare fence line used to open a nested
     * container instead of closing the open one, and every container ran to
     * the end of the document. Inside a container a bare line is
     * BARE_FENCE_LINE instead: it closes the container when it repeats the
     * innermost width (PART 9 §12) and otherwise stands for a nested div,
     * which the stack tracks without opening a mode for it. It never calls
     * `ignoreMatch()`, because highlight.js resumes an ignored scan at a wrong
     * rule once a mode has resumed from more than one place.
     *
     * The stack and the open code fence are kept per document (`docState`),
     * because a mode's `data` outlives one highlight call and a sub-language
     * call highlights a second document in the middle of the first.
     */
    const DOCS = new Map();
    // Of the document read last: a fence reads its own right before its body is highlighted.
    let lastState;
    const docState = (m) => {
        let state = DOCS.get(m.input);
        if (!state || m.index < state.at) {
            state = { at: m.index, stack: [], closed: null, embeds: false };
            // A text seen before moves to the end: the order is the order of nesting.
            DOCS.delete(m.input);
            DOCS.set(m.input, state);
            releaseDocs(m.input);
        }
        state.at = m.index;
        lastState = state;
        return state;
    };
    // Keeps four documents, the oldest going first, plus every document that waits
    // for the body it embeds: those enclose the `current` one, so they are longer.
    const releaseDocs = (current) => {
        if (DOCS.size <= 4) return;
        for (const [input, state] of DOCS) {
            if (input === current || (state.embeds && input.length > current.length)) continue;
            DOCS.delete(input);
            if (DOCS.size <= 4) return;
        }
    };
    // At the closer the body has been highlighted, and so has every document in it.
    const endWait = (state, input) => {
        state.embeds = false;
        releaseDocs(input);
    };
    const bodyDone = (m) => {
        if (lastState.embeds) endWait(lastState, m.input);
    };
    const BARE_COLON_FENCE = /^\uFEFF?[ \t]*:{3,}[ \t]*$(?![^\r\n])/;
    const colonFenceKind = (line) => {
        if (/^\uFEFF?[ \t]*:{3,} +figure[ \t]*$(?![^\r\n])/.test(line)) return 'figure';
        if (/^\uFEFF?[ \t]*:{3,} +>[ \t]*$(?![^\r\n])/.test(line)) return 'quote';
        return 'div';
    };
    const openColonFence = (m, resp, kind = colonFenceKind(m[0])) => {
        docState(m).stack.push({ width: m[1].length, kind, mode: true });
    };
    const closeColonFence = (m, resp) => {
        const state = docState(m);
        const top = state.stack[state.stack.length - 1];
        if (!top || top.width !== m[1].length) {
            resp.ignoreMatch();
            return;
        }
        state.stack.pop();
        state.closed = { at: m.index, kind: top.kind };
    };

    // An unclosed fence at column 0 interrupts a paragraph: code to the end of the
    // document, closers of the colon fences around it included (PART 0 S1). A fence
    // whose closer lies past the bounded lookahead above lands here too, so its own
    // closer still ends it.
    const UNCLOSED_CODE_BLOCK = {
        className: 'code',
        beginScope: 'keyword',
        begin: new RegExp(
            '^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?(`{3,}|~{3,})'
            + '(?=(?: ?(?:' + CODE_FENCE_INFO + '|' + RAW_FENCE_INFO + '))?[ \\t]*$(?![^\\r\\n]))',
        ),
        'on:begin': (m, resp) => {
            const fence = fenceAt(m.input, m.index + m[0].length - m[1].length);
            if (!fence || (fence.depth > 0 && !fence.closed)) resp.ignoreMatch();
            else docState(m).fence = fence;
        },
        end: /^(?<![^\r\n])([ \t]*)(`{3,}|~{3,})[ \t]*$(?![^\r\n])/,
        returnEnd: true,
        'on:end': (m, resp) => {
            if (closesFence(m)) bodyDone(m);
            else resp.ignoreMatch();
        },
        // Left in place by `returnEnd`, the closer is taken here, so it cannot open a fence.
        starts: {
            endScope: 'keyword',
            end: /[ \t]*(?:`{3,}|~{3,})[ \t]*$(?![^\r\n])/,
        },
        contains: [...FENCE_INFO, ...FENCE_BODIES],
        relevance: 0,
    };

    // The parts of a div opener that may stand before its attribute blocks (C2-B-119, C2-B-254).
    const DIV_ATTR_PARTS = '(?: *[-0-9A-Za-z_]+(?: +"(?:\\\\.|[^"\\\\\\n])*")?(?: +\\[[^\\]\\n]*\\])?'
        + '| +"(?:\\\\.|[^"\\\\\\n])*"(?: +\\[[^\\]\\n]*\\])?| +\\[[^\\]\\n]*\\])';
    // Such an opener stops before the blocks, and DIV_OPENER_ATTRIBUTES scopes them in the body.
    const DIV_ATTR_OPENER = '(?:' + DIV_ATTR_PARTS + '|(?= ))' + OPENER_ATTR_TAIL;
    const DIV_OPENER_LINE = /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*(:{3,})(?: +(?:\||\\|>)[^\r\n]*| *[-0-9A-Za-z_]+[^\r\n]*| +"(?:\\.|[^"\\\n])*"[^\r\n]*| +\[[^\]\n]*\]| +\S[^\r\n]*)[ \t]*$(?![^\r\n])/;
    const DIV_BLOCK = {
        beginScope: 'keyword',
        begin: RegExp(DIV_OPENER_LINE.source.replace('(:{3,})', '(:{3,})(?:' + DIV_ATTR_OPENER + '|') + ')'),
        'on:begin': openColonFence,
        endScope: 'keyword',
        end: /^(?<![^\r\n])[ \t]*(:{3,})[ \t]*$(?![^\r\n])/,
        'on:end': closeColonFence,
        relevance: 10,
    };

    // A line block (`::: |`) holds lines of text with hard breaks, so its body
    // is inline only (PART 9 line block, carve-grammars#853). It nests nothing,
    // so the first colon line of the opener's exact length closes it.
    const LINE_BLOCK = {
        beginScope: 'keyword',
        begin: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*(:{3,}) +\|[^\r\n]*$(?![^\r\n])/,
        'on:begin': (m, resp) => { resp.data.width = m[1].length; },
        endScope: 'keyword',
        end: /^(?<![^\r\n])[ \t]*(:{3,})[ \t]*$(?![^\r\n])/,
        'on:end': (m, resp) => { if (m[1].length !== resp.data.width) resp.ignoreMatch(); },
        relevance: 10,
    };

    // Composite figure block: a BARE `::: figure` opener through its matching
    // closer (PART 9 §4c, markup-carve/carve#1215).
    //
    // The kind word `figure` is RESERVED among the `:::` types: a bare opener -
    // the fence, its separator, the word `figure`, and NOTHING else - is ONE
    // figure of ordered panels, not an admonition. It carries `section` rather
    // than DIV_BLOCK's `keyword` so a consumer can tell the two readings apart,
    // and it is listed BEFORE DIV_BLOCK, whose begin also matches this line -
    // highlight.js takes the earliest match and breaks a tie by mode order.
    //
    // The `[ \t]*$` tail is the whole distinction. An opener carrying a quoted
    // title or a [label] (`::: figure "T"`, `::: figure [g]`) does not match
    // here at all and falls to DIV_BLOCK, which is the generic Tier-2 container
    // the clause says it stays.
    //
    // The separator is a SPACE run, never a tab (grammar.ebnf PART 7, MARKER
    // SEPARATORS; corpus 254 renders `:::<TAB>note` as a paragraph). A
    // tab-separated opener is not claimed here and falls to DIV_BLOCK, which
    // over-colours it exactly as it does today - a pre-existing trade this mode
    // neither widens nor fixes. Trailing whitespace after the kind word is
    // insignificant and may be a tab.
    //
    // Closer width is carried in `resp.data` and compared on `on:end`, the same
    // idiom DIV_BLOCK and BLOCK_COMMENT already use, so the closer matches the
    // opener's colon run EXACTLY. `contains` is assigned below, once the full
    // mode list is known.
    // The stack is DIV_BLOCK's, shared, so a group and the divs inside it
    // close in order.
    const FIGURE_GROUP_BLOCK = {
        beginScope: 'section',
        begin: RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*(:{3,}) +figure(?:' + OPENER_ATTR_TAIL + '|[ \\t]*$(?![^\\r\\n]))'),
        'on:begin': openColonFence,
        endScope: 'section',
        end: /^(?<![^\r\n])[ \t]*(:{3,})[ \t]*$(?![^\r\n])/,
        'on:end': closeColonFence,
        relevance: 10,
    };

    // The generic container reached only from INSIDE a composite figure group.
    // Its `contains` differs from DIV_BLOCK's (assigned below), so a bare
    // `::: figure` at any depth inside an open group reads as the generic
    // container PART 9 §4c degrades it to (GROUPS DO NOT NEST; corpus
    // 318-composite-figures-9). The scope stays `keyword` - it IS a div, and a
    // consumer selecting that must keep seeing it.
    //
    // A `::: figure` it opens is a plain div, so its closer takes no caption.
    const DIV_BLOCK_IN_GROUP = {
        ...DIV_BLOCK,
        'on:begin': (m, resp) => openColonFence(m, resp, 'div'),
    };

    // A bare fence line opens a typeless div at document level.
    const BARE_DIV_BLOCK = {
        ...DIV_BLOCK,
        begin: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*(:{3,})[ \t]*$(?![^\r\n])/,
    };
    // Inside a container: the closer of the innermost fence, or a nested div's
    // fence, which only the stack records. Whether it ends its container is
    // set per match, right before highlight.js reads it at the line end.
    const BARE_FENCE_LINE = {
        className: 'keyword',
        begin: BARE_DIV_BLOCK.begin,
        'on:begin': (m) => {
            const state = docState(m);
            const top = state.stack[state.stack.length - 1];
            BARE_FENCE_LINE.endsParent = false;
            // A figure group's closer keeps the group's own scope.
            m.rule.scope = top?.width === m[1].length && top.kind === 'figure' && top.mode ? 'section' : 'keyword';
            if (!top || top.width !== m[1].length) {
                state.stack.push({ width: m[1].length, kind: 'div', mode: false });
                return;
            }
            state.stack.pop();
            state.closed = { at: m.index, kind: top.kind };
            BARE_FENCE_LINE.endsParent = top.mode;
        },
        relevance: 0,
    };

    // A `:::` container may open on a LIST ITEM'S OWN MARKER LINE (`- ::: note`,
    // `1. ::: note`), which the spec nests inside the item (corpus
    // 116-fence-opener-with-a-nested-list-body-inside-a-list-item-2). The marker
    // stays in a lookbehind, as for the quote above, so the list modes keep
    // scoping it. Without these modes the opener was prose and its indented
    // closer opened a container of its own.
    //
    // Two things differ from the line-start modes. The container ENDS WITH ITS
    // ITEM: a column-0 line closes both, so the end is that boundary and the
    // INDENTED closer is a contained mode that ends its parent. And the opener
    // FOLDS INTO THE ITEM AS TEXT when the very next line is nonblank and below
    // the item's content column (corpus 161, 364-2 and the 482 family): the
    // content column is where the fence starts, except after a task box, which
    // puts it two past the bullet.
    const columns = (text) => [...text].reduce((col, ch) => (ch === '\t' ? col + 4 - (col % 4) : col + 1), 0);
    const foldsIntoItem = (m) => {
        const input = m.input;
        const lineStart = lineStartBefore(input, m.index);
        const prefix = input.slice(lineStart, m.index).replace(/^(?<![^\r\n])\uFEFF/, '');
        const task = /[-*] +\[[ xX\-_>\/!?]\] +$(?![^\r\n])/.exec(prefix);
        const contentColumn = task ? columns(prefix.slice(0, task.index)) + 2 : columns(prefix);
        const lineEnd = lineEndFrom(input, m.index);
        if (lineEnd === input.length) return false;
        const nextStart = nextLineStart(input, lineEnd);
        const next = lineAt(input, nextStart);
        if (/^(?<![^\r\n])[ \t]*$(?![^\r\n])/.test(next)) return false;
        return columns(/^(?<![^\r\n])[ \t]*/.exec(next)[0]) < contentColumn;
    };
    // The container and its closer share one `data` object: highlight.js gives
    // each mode its own, and the closer has to see the opener's width. The
    // stack restarts with each document, since a container still open at the
    // end of one never reaches the `end` that pops it.
    const fencesOf = (data, m) => {
        if (data.input !== m.input || m.index < data.at) data.stack = [];
        data.input = m.input;
        data.at = m.index;
        return data.stack;
    };
    // Neither mode calls `ignoreMatch()` in `on:begin` (see BARE_FENCE_LINE):
    // an indented bare fence of another width is a fence line that ends
    // nothing, and a folding opener keeps its text, drops its scope and ends
    // at its own line end.
    const markerLineContainer = (scope, opener, refused = () => false) => {
        const data = {};
        const closer = {
            scope,
            data,
            begin: /^(?<![^\r\n])[ \t]+(:{3,})[ \t]*$(?![^\r\n])/,
            'on:begin': (m) => {
                const open = fencesOf(data, m);
                const top = open[open.length - 1];
                closer.endsParent = top !== undefined && !top.folds && m[1].length === top.width;
                m.rule.scope = closer.endsParent ? scope : 'keyword';
                if (closer.endsParent) open.pop();
            },
        };
        const container = {
            beginScope: scope,
            data,
            begin: RegExp('(?=:)(?<=' + LIST_MARKER_BEFORE_BLOCK + ')(:{3,})' + opener),
            'on:begin': (m) => {
                const folds = foldsIntoItem(m) || refused(m);
                m.rule.beginScope = folds ? undefined : { _wrap: scope };
                fencesOf(data, m).push({ width: m[1].length, folds });
            },
            // Every line end is a candidate: a column-0 line ends the container,
            // and a folding opener ends at its own line end. `returnEnd` leaves
            // the newline to the parent; a refused candidate is plain text.
            end: /\n/,
            returnEnd: true,
            'on:end': (m, resp) => {
                const open = fencesOf(data, m);
                const next = m.input[m.index + m[0].length];
                if (!open[open.length - 1]?.folds && (next === undefined || /[ \t\r\n]/.test(next))) {
                    resp.ignoreMatch();
                    return;
                }
                open.pop();
            },
            relevance: 10,
        };
        return [container, closer];
    };
    const [FIGURE_GROUP_ON_MARKER_LINE, FIGURE_GROUP_MARKER_LINE_CLOSER] = markerLineContainer('section', ' +figure(?:' + OPENER_ATTR_TAIL + '|[ \\t]*$(?![^\\r\\n]))');
    const [LINE_BLOCK_ON_MARKER_LINE, LINE_BLOCK_MARKER_LINE_CLOSER] = markerLineContainer('keyword', ' +\\|[^\\r\\n]*$(?![^\\r\\n])',
        (m) => markerIsParagraphText({ input: m.input, index: lineStartBefore(m.input, m.index) }));
    // A trailing comment is left to the container's own modes, so it stays a
    // comment whether the opener holds or folds into the item as text.
    const MARKER_LINE_TAIL_COMMENT = '[ \\t]+%%|[ \\t]*\\{%';
    // Text up to that comment. A run of blanks is checked once, at its start, and taken whole.
    const MARKER_LINE_TEXT = '(?:(?!' + MARKER_LINE_TAIL_COMMENT + ')[ \\t]+(?![ \\t])|(?!\\{%)[^ \\t\\r\\n])*';
    const DIV_ON_MARKER_LINE_OPENER = '(?:' + DIV_ATTR_OPENER + '|' +
        '(?: +(?:\\||\\\\|>)[^\\r\\n]*| *[-0-9A-Za-z_]+' + MARKER_LINE_TEXT + '| +"(?:\\\\.|[^"\\\\\\n])*"' + MARKER_LINE_TEXT + '| +\\[[^\\]\\n]*\\]| +(?!\\{%)\\S' + MARKER_LINE_TEXT + ')?'
        + '(?=(?:' + MARKER_LINE_TAIL_COMMENT + ')[^\\r\\n]*$(?![^\\r\\n])|[ \\t]*$(?![^\\r\\n])))';
    // The attribute blocks ending a div or figure group opener, which the opener left to the body.
    const DIV_OPENER_ATTRIBUTES = {
        className: 'attr',
        begin: RegExp('(?=\\{)(?<=^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?(?:[ \\t]*|' + LIST_MARKER_BEFORE_BLOCK.replace('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?', '')
            + '):{3,}(?: +figure|' + DIV_ATTR_PARTS + ')? *)' + OPENER_ATTR_RUN + '(?=[ \\t]*$(?![^\\r\\n]))'),
    };
    const [DIV_ON_MARKER_LINE, DIV_MARKER_LINE_CLOSER] = markerLineContainer('keyword', DIV_ON_MARKER_LINE_OPENER);
    // Inside a group, like DIV_BLOCK_IN_GROUP: its body must not offer a group.
    const [DIV_ON_MARKER_LINE_IN_GROUP, DIV_IN_GROUP_MARKER_LINE_CLOSER] =
        markerLineContainer('keyword', DIV_ON_MARKER_LINE_OPENER);

    // Carve comments: `%%` to end of line, a `%%%` fenced block, and the
    // CriticMarkup comment `{# ... #}`.
    //
    const DELIMITED_COMMENT = {
        className: 'comment',
        // Opens only where its closer arrives in the paragraph: an unclosed
        // `{%` is text, so it cannot swallow an enclosing closer
        // (carve-grammars#461). Tempered like CRITIC_COMMENT's guard.
        begin: /\{%(?=(?:[^%\n]|%(?!\})|\n(?![ \t\r]*\n)){0,4096}%\})/,
        'on:begin': (m, resp) => { if (leavesText(m.input, m.index, m.input.indexOf('%}', m.index + 2))) resp.ignoreMatch(); },
        end: /%\}/,
        relevance: 5,
    };
    // Comments are inline leaves. Keep the containing emphasis mode open and
    // scope the hidden run as a comment inside it.
    for (const mode of [
        BOLD_ITALIC, STRONG, EMPHASIS, UNDERLINE, STRIKETHROUGH,
        HIGHLIGHT, SUBSCRIPT, SUPERSCRIPT, FORCED_STRONG, FORCED_EMPHASIS,
        FORCED_UNDERLINE, FORCED_STRIKE, FORCED_HIGHLIGHT,
    ]) {
        mode.contains = [DELIMITED_COMMENT, ...(mode.contains || [])];
    }
    const LINE_COMMENT = {
        className: 'comment',
        begin: /(?:^(?<![^\r\n])|(?<=[ \t]))%%(?!%)/,
        end: /$(?![^\r\n])/,
        relevance: 5,
    };
    // A `%%%` fence line is a DELIMITER plus an INSIGNIFICANT TAIL (spec
    // PART 9 §28): only the leading run of `%` is structural, so `%%% TODO`
    // opens and `%%% end` closes. `%%%` carries NO info string - a raw
    // passthrough block is a CODE fence whose info string is `=FORMAT`
    // (```=html) - so `%%% html` is a comment, not raw output.
    //
    // The closer must match the opener's length EXACTLY (a longer run does not
    // close a shorter fence, which is what lets `%%%%` nest `%%%`). There is no
    // begin->end backreference in highlight.js, so the width is carried across
    // in `resp.data` and a wrong-width candidate is rejected with
    // `ignoreMatch()` - the same idiom the bundled markdown grammar uses.
    const BLOCK_COMMENT = {
        className: 'comment',
        // THE CLOSER IS REQUIRED UP FRONT, as in both marker-line fences below,
        // and for the reason they already give: highlight.js has no begin->end
        // backreference, so an opener with no closer runs to END OF FILE. That
        // is the worst failure a highlighter has - everything below one stray
        // `%%%` is greyed out - and PART 9 S28 says the opposite happens: an
        // UNTERMINATED run opens nothing, degrades to a line comment, and leaves
        // the block below it visible (`%%%` / blank / `after` renders
        // `<p>after</p>`). Measured at every indent, column 0 included, and the
        // swallow reproduced at all of them (carve-grammars#260).
        //
        // The lookahead carries the width rule too: `\1(?!%)` matches the
        // opener's run EXACTLY, so `%%%` offered a `%%%%` closer is still
        // unterminated - which the engine renders with the body VISIBLE between
        // two vanished runs, not hidden.
        // THE FORWARD SCAN IS BOUNDED, and the bound is the whole reason this
        // lookahead is affordable. Proving there is NO closer costs a scan to
        // end of input, and a document can hold one unmatched run per fence
        // WIDTH, so an adversarial file pays that scan many times over: 2000
        // runs of increasing width (2 MB) took 2045 ms unbounded and 40 ms at
        // 8000 characters, and the bounded form grows linearly where the
        // unbounded one grows with the square. Prism carries the same unbounded
        // scan and measured 14.2 s on the 8 MB case, so this is the rule's cost
        // rather than this engine's (carve-grammars#260).
        //
        // A closer further than 8000 characters below its opener is therefore
        // not found, and the fence degrades to a line comment. That is the SAFE
        // direction and the one this whole rule is about: a run that opens
        // nothing leaves the text below it VISIBLE, where the failure being
        // fixed here hid it.
        // C2-B-109, C2-B-110: the closer is a bare run of at least the opener's width.
        begin: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*(%{3,})(?!%)[^\n]*$(?![^\r\n])(?=[\s\S]{0,8000}?\n[ \t]*\1%*[ \t]*$(?![^\r\n]))/,
        'on:begin': (m, resp) => {
            resp.data._fenceWidth = m[1].length;
        },
        // The closer may be INDENTED, like the opener above: leading
        // whitespace is not part of the delimiter, only the `%` run is (PART 9
        // §24 C3 - a comment is recognized at any column, carve#624/#634).
        // Anchored at column 0 the fence never closed for an indented closer,
        // so the comment swallowed the rest of the document.
        end: /^(?<![^\r\n])[ \t]*(%{3,})[ \t]*$(?![^\r\n])/,
        'on:end': (m, resp) => {
            if (m[1].length < resp.data._fenceWidth) resp.ignoreMatch();
        },
        relevance: 10,
    };
    // C2-B-111: an unclosed comment block at column 0 runs to the end of the
    // document; a bare colon fence stands in for the end of an enclosing div.
    const UNCLOSED_BLOCK_COMMENT = {
        className: 'comment',
        // A run under a marker line that opened one closes that comment instead.
        begin: /^(?<![^\r\n])(?=\uFEFF?%%%)(?<!^(?<![^\r\n])[ \t]*(?:[-*+]|[0-9]+[.)]|:|\[\^[^\]\r\n]+\]:|(?:> ?)+)[ \t]+%{3,}[ \t]*(?:\r\n?|\n))(?:(?<![\s\S])\uFEFF)?(%{3,})(?!%)[^\n]*$(?![^\r\n])(?![\s\S]*?\n[ \t]*\1%*[ \t]*$(?![^\r\n]))/,
        end: /(?=\n[ \t]*:{3,}[ \t]*$(?![^\r\n]))|$(?![\s\S])/,
        relevance: 5,
    };
    // A `%%%` run behind text on its line is a line comment (C2-B-133).
    const TRAILING_PERCENT_RUN = {
        className: 'comment',
        begin: /(?=%%%)(?<=[^ \t\r\n][^\r\n]*[ \t])%{3,}/,
        end: /$(?![^\r\n])/,
        relevance: 0,
    };
    // A fence may also open on a list item's MARKER LINE (`- %%%`), and then
    // the body is hidden exactly as it is anywhere else - §24 S2 and §28 make a
    // comment's body verbatim and invisible WHEREVER the fence sits (corpus
    // 337). `BLOCK_COMMENT` above cannot reach that shape: its begin is
    // line-anchored, so on `- %%%` it never fires, the scanner then takes the
    // REAL closer on the next line for an opener, and the comment runs to end
    // of file - swallowing every block after the item.
    //
    // The marker is matched in a LOOKBEHIND rather than consumed, so
    // `TASK_LIST`/`LIST_BULLET`/`LIST_NUMBER` still scope it as a bullet (which
    // is what tree-sitter-carve does too: a `fenced_comment_block` sits INSIDE
    // `list_item_content`, beside a `list_marker_*`, not over it).
    // `LIST_MARKER_BEFORE_BLOCK` is defined above BLOCKQUOTE, which needs the
    // same prefix for `- > x`.
    // A line that is blank, or indented by at least one column. A COLUMN-0 line
    // is neither, and that is the point: it ends the container and with it the
    // fence, so it must not be skipped over while looking for the closer
    // (corpus 326-6 - `- %%%` / `c` / `%%%` leaves `c` and the trailing
    // paragraph VISIBLE, with the unclosed opener degrading to a line comment).
    // Both alternatives are DISJOINT and each decomposes ONE way, which is what
    // keeps the `*?` repetition below linear. The previous pair was neither: a
    // whitespace-only line satisfied the blank branch AND `\n[ \t]+[^\n]*`,
    // and `[^\n]` itself accepts a space, so `  x` split two ways at the same
    // end position. That gave an n-line body 2^n parses, and an UNCLOSED fence
    // makes the engine walk all of them before the lookahead fails - `- %%%`
    // plus 24 indented lines took 379 ms, plus 30 does not finish
    // (carve-grammars#294). The blank branch now consumes the whitespace run
    // itself and asserts the line ENDS there, and the indented branch requires a
    // non-blank character after the indent. Same matched LANGUAGE as before, so
    // no highlighting moves.
    const BLANK_OR_INDENTED_LINE = '(?:\\n[ \\t]*(?![^\\n])|\\n[ \\t]+[^ \\t\\n][^\\n]*)';
    const BLOCK_COMMENT_ON_MARKER_LINE = {
        className: 'comment',
        // The closer is REQUIRED up front, unlike `BLOCK_COMMENT`. highlight.js
        // has no begin->end backreference, so without this guard an opener with
        // no closer would run to end of file - and on this shape an unclosed
        // opener is the common case (a column-0 line ends the item), where the
        // right answer is a one-line comment, not a swallowed document.
        begin: RegExp(
            '(?=%)(?<=' + LIST_MARKER_BEFORE_BLOCK + ')(%{3,})(?!%)[^\\n]*$(?![^\\r\\n])'
            // C2-B-109, C2-B-110: a bare run at least the opener's width closes it.
            + '(?=' + BLANK_OR_INDENTED_LINE + '*?\\n[ \\t]+\\1%*[ \\t]*$(?![^\\r\\n]))',
        ),
        'on:begin': (m, resp) => {
            resp.data._fenceWidth = m[1].length;
        },
        // `[ \t]+`, not `[ \t]*`: the closer sits at the item's content column,
        // and a column-0 run is a different block entirely (see above).
        end: /^(?<![^\r\n])[ \t]+(%{3,})[ \t]*$(?![^\r\n])/,
        'on:end': (m, resp) => {
            if (m[1].length < resp.data._fenceWidth) resp.ignoreMatch();
        },
        relevance: 10,
    };
    // With no closer the comment runs to the end of the item (C2-B-111): up to
    // the line, blank lines skipped, that is not indented.
    const UNCLOSED_COMMENT_ON_MARKER_LINE = {
        className: 'comment',
        begin: RegExp('(?=%)(?<=' + LIST_MARKER_BEFORE_BLOCK + ')%{3,}(?!%)[^\\n]*$(?![^\\r\\n])'),
        end: /(?=\r?\n(?:[ \t]*\r?\n)*(?![ \t\r\n]))|$(?![\s\S])/,
        relevance: 5,
    };
    const CRITIC_COMMENT = {
        className: 'comment',
        // The closing `#}` is required, or this would swallow an attribute
        // block whose id comes first (`{#id .class}`).
        //
        // A LINE BREAK IS PART OF THE BODY, and only this guard said otherwise:
        // `end` already spans lines, so a `{#` that opened ran to its `#}`
        // wherever that was. Line-bounded, the guard refused to open at all on
        // `a {# x` / `*b* y #} z` - which the engine renders as ONE comment with
        // the run LITERAL inside it - so the run coloured as bold, markup inside
        // a payload that is not Carve (carve-grammars#312).
        //
        // The newline is TEMPERED rather than admitted: a BLANK line ends the
        // paragraph and therefore the comment, measured - `a {# x` / `` /
        // `*b* y #} z` is two paragraphs with the delimiters literal in both.
        // The body still excludes `}` entirely, so the `#}` the guard finds is
        // the first one and `end` cannot overshoot it, and the scan stays
        // bounded at the 4096 carve-grammars#300 gave it.
        begin: /\{#(?!#\})(?=(?:[^#\n]|#(?!\})|\n(?![ \t\r]*\n)){0,4096}#\})(?:(?<![^\s\w"'][{]#)|(?![^}\n]{0,4096}(?<!#)[}]))(?=(?:[^#\n]|#(?!\})|\n(?![ \t\r]*\n)){0,4096}#\})/,
        'on:begin': (m, resp) => { if (leavesText(m.input, m.index, m.input.indexOf('#}', m.index + 2))) resp.ignoreMatch(); },
        end: /#\}/,
        relevance: 5,
    };

    // Mentions and tags: @name / #name (a heading `#` is line-anchored and is
    // matched earlier, so an inline `#tag` is unambiguous).
    // A mention or tag name (C2-I-092): runs of letters, digits, `_` and `-`
    // joined by single dots, holding a letter, not ending in a hyphen. A run
    // directly followed by a Unicode letter, number or mark is text, which
    // needs `u`, so 'on:begin' tests it.
    const TAG_NAME = '(?=(?:[A-Za-z0-9_-]|\\.(?=[A-Za-z0-9_-]))*[A-Za-z])[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*(?<!-)';
    // The run takes every ASCII name character, so only a letter outside ASCII can follow it; a mark refuses in `refuseGluedName`.
    const NON_ASCII_WORD_CHARACTER = WORD_CHARACTER.replace('(?:[0-9A-Za-z', '(?:[');
    const glued = (sigil) => '(?<!(?:' + LETTER_OR_DIGIT + '|' + sigil + ')(?:' + BRACED_COMMENTS + '))' + sigil + TAG_NAME + '(?![A-Za-z0-9_.-]*' + NON_ASCII_WORD_CHARACTER + ')';
    const TAG_RUN_FOLLOWER = /[A-Za-z0-9_.-]*([\p{L}\p{N}\p{M}])?/uy;
    const refuseGluedName = (m, resp) => {
        TAG_RUN_FOLLOWER.lastIndex = m.index + 1;
        if (TAG_RUN_FOLLOWER.exec(m.input)[1]) resp.ignoreMatch();
    };
    const MENTION = {
        className: 'symbol',
        begin: new RegExp(glued('@')),
        'on:begin': refuseGluedName,
        relevance: 5,
    };
    /*
     * Cross-reference with auto text: `</#id>` (grammar.ebnf
     * `auto_text_link = "</#", crossref_id, '>'`).
     *
     * This grammar had no rule for it and the run was not left alone: the id
     * begins with `#`, so TAG below claimed it and coloured a cross-reference
     * as a hashtag. Prism had the identical defect, fixed in
     * carve-grammars#307, and tree-sitter-carve#245 found the same shape a
     * layer down - a construct read as the wrong thing is worse than one read
     * as nothing.
     *
     * It sits BEFORE TAG so the intent is on the page, though position already
     * decides it: the `<` is earlier in the line than the `#`, and
     * highlight.js takes the leftmost match.
     *
     * The id charset is the spec's `crossref_id` - any character that is not
     * `>`, whitespace or a newline - because an automatic heading id PRESERVES
     * Unicode and case, so `</#Cafe-Notes>` has to scope.
     */
    const CROSS_REF = {
        className: 'link',
        begin: /<\/#[^>\s]{1,512}>/,
        relevance: 5,
    };
    const TAG = {
        className: 'symbol',
        begin: new RegExp(glued('#')),
        'on:begin': refuseGluedName,
        relevance: 5,
    };
    // Used only inside HEADING (carve-grammars#125), not TAG itself: a
    // heading's own `contains` does not carry CROSS_REF, so without the extra
    // exclusion this would wrongly claim the `#a` inside a heading
    // cross-reference `</#a>`
    // (grammar.ebnf `auto_text_link = "</#", crossref_id, '>'`) and break
    // corpus 118 (`# A </#a>`), which pins the whole thing staying unscoped.
    const HEADING_TAG = {
        className: 'symbol',
        begin: new RegExp('(?<!' + LETTER_OR_DIGIT + '|#)(?<!<\\/)#' + TAG_NAME),
        'on:begin': refuseGluedName,
        relevance: 5,
    };

    // Table separator: |---|---|
    const TABLE_SEPARATOR = {
        begin: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*\|(?=[-:| ]+\|[ \t]*$(?![^\r\n]))/,
        beginScope: 'table-boundary',
        end: [/\|/, /[ \t]*$(?![^\r\n])/],
        endScope: { 1: 'table-boundary' },
        relevance: 5,
        contains: [
            { className: 'table-operator', begin: /:?-+:?/ },
            { className: 'table-boundary', begin: /\|(?=[^\n]*\|)/ },
        ],
    };

    // A pipe-led line with no closing pipe is a paragraph (`::: |` is the line
    // block), so nothing claims it: its text keeps the inline modes.

    // Table rows: | cell | cell |
    // What may stand behind the closing pipe of a row (C2-B-166, C2-B-167). Where the row has a
    // backtick, one in the comment could close code that holds the pipe.
    const ROW_ATTRS = '(?: ?' + OPENER_ATTR_RUN.split('[^').join('[^`') + ')?';
    const ROW_COMMENT = ROW_ATTRS + /[ \t]+%%(?![^|\r\n]*\|)(?:[^`\r\n]*|(?<!`[^\r\n]*)[^\r\n]*)/.source;
    const ROW_END = '(?:(?:' + /[ \t]*\{[^}\n]*\}/.source + '|' + ROW_ATTRS + ')[ \\t]*|' + ROW_COMMENT + ')$(?![^\\r\\n])';
    const CELL_ATTRS = '[ \\t]*' + STRICT_ATTR_ITEM + '(?:[ \\t]+' + STRICT_ATTR_ITEM + ')*[ \\t]*\\}';
    // The blocks between a cell's pipe and its content; only the first may start with an alignment sign.
    const CELL_ITEMS = STRICT_ATTR_ITEM + '(?:[ \\t]+' + STRICT_ATTR_ITEM + ')*';
    const CELL_BLOCKS = '(?:\\{(?![ \\t]*\\})(?:[<>~][\\^~v]?|\\?[\\^~v])?(?:[ \\t]*' + CELL_ITEMS + ')?[ \\t]*\\}(?:\\{[ \\t]*' + CELL_ITEMS + '[ \\t]*\\})*)?';
    const ROW_START = /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*/.source;
    const ROW_REST = /(?:\\.|[^\\\n])*\|/.source + ROW_END;
    // A row behind the markers of a quote, an item, a description or a footnote, which belong to the modes before it.
    const ROW_BEHIND_MARKER = '(?=\\|)(?<=' + BLOCK_PREFIX + ')';
    const readSpanRow = spanRowReader(blockScan);
    let spanLine = { start: 0, end: -1 };
    const rowAt = (m) => {
        if (m.input !== spanLine.input || m.index < spanLine.start || m.index > spanLine.end) {
            const start = lineStartBefore(m.input, m.index);
            spanLine = { input: m.input, start, end: lineEndFrom(m.input, m.index), row: readSpanRow(m.input, start) };
        }
        return spanLine.row;
    };
    const tableSpan = (m) => {
        const mark = m.index + m[0].length - 1;
        m.rule.scope = rowAt(m)?.joined.has(mark) ? 'table-span' : undefined;
    };
    // The attribute blocks at the start of a cell: the first one stands behind the pipe that opens the
    // cell, each further one is glued to the block before it, and no pipe in them ends the cell (C2-B-169).
    let cellBlock = {};
    const cellBlockBegin = (glued) => (m, resp) => {
        const { input, index, 0: block } = m;
        const row = rowAt(m);
        const opens = glued
            ? input === cellBlock.input && index === cellBlock.end
            : !row || row.pipes.has(input[index - 1] === '=' ? index - 2 : index - 1);
        let at = block.indexOf('|');
        while (at >= 0 && row && !row.pipes.has(index + at)) at = block.indexOf('|', at + 1);
        if (!opens || at >= 0) resp.ignoreMatch();
        else cellBlock = { input, end: index + block.length };
    };
    // C2-B-166: a line whose last pipe ends no row is a paragraph.
    const isRow = (m) => blockScan(m.input).rows.get(lineStartBefore(m.input, m.index)) === m.index + m[0].indexOf('|');
    const tableRow = (header, start = ROW_START) => ({
        begin: header
            ? [
                // The adapted grammar replaces the last part, so the closing pipe is asserted here.
                new RegExp(start + '(?=\\|=' + ROW_REST + ')'),
                /\|/,
                /=/,
                /(?:[<~>][\^~v]?|\?[\^~v])?(?= |\{)/,
            ]
            : new RegExp(start + '\\|(?=' + ROW_REST + ')'),
        beginScope: header ? { 2: 'table-boundary', 3: 'table-header', 4: 'table-alignment' } : 'table-boundary',
        'on:begin': (m, resp) => { if (!isRow(m)) resp.ignoreMatch(); },
        end: [/\||(?=\n(?![ \t]*\+(?:\\.|[^\\\n])*\|[ \t]*$(?![^\r\n])))/, new RegExp('(?:' + ROW_ATTRS + '(?=[ \\t]+%%|[ \\t]*$(?![^\\r\\n]))|[ \\t]*\\{[^}\\n]*\\})?'), /(?:[ \t]+(?=%%))?/, /(?:(?<=[ \t])%%[^|\r\n]*)?/, /[ \t]*$(?![^\r\n])/],
        endScope: { 1: 'table-boundary', 2: 'meta', 4: 'comment' },
        contains: [
            TABLE_INLINE_CODE,
            ESCAPE,
            /*
             * A CELL IS AN INLINE RUN, so a trailing `%%` comment is a comment
             * here and its run ENDS AT THE CELL (`CARVE-P9-041`, corpus
             * `518-a-trailing-comment-takes-a-tab-a-run-start-and-its-whole-separator-6`).
             * Without this the cell text carried no comment scope at all
             * (carve-grammars#577) - the document-level comment rule never
             * reaches inside this mode.
             */
            { className: 'comment', begin: /(?<=[ \t])%{2,}(?:\\.|[^\\|\r\n])*/ },
            {
                begin: [/\|/, /=/, /(?:[<~>][\^~v]?|\?[\^~v])(?= |\{)/],
                beginScope: { 1: 'table-boundary', 2: 'table-header', 3: 'table-alignment' },
            },
            { begin: [/\|/, /=(?= |\{)/], beginScope: { 1: 'table-boundary', 2: 'table-header' } },
            // Braced cell alignment leads the cell's attribute blocks (C2-B-171, C2-B-182).
            {
                begin: [/(?<=(?<!\\)(?:\\\\)*\|=?)\{/, /(?:[<>~](?:[\^~v]|(?![\^~v]))|\?[\^~v])/, new RegExp('(?:' + CELL_ATTRS + '|[ \\t]*\\})')],
                beginScope: { 1: 'attr', 2: 'table-alignment', 3: 'attr' },
                'on:begin': cellBlockBegin(false),
            },
            { className: 'attr', begin: new RegExp(/(?<=(?<!\\)(?:\\\\)*\|=?)\{/.source + CELL_ATTRS), 'on:begin': cellBlockBegin(false) },
            { className: 'attr', begin: new RegExp('(?<=\\})\\{' + CELL_ATTRS), 'on:begin': cellBlockBegin(true) },
            { className: 'table-span', begin: new RegExp('(?=[ \\t<^])(?<=(?<!\\\\)(?:\\\\\\\\)*\\|=?' + CELL_BLOCKS + ')[ \\t]*[<^](?=[ \\t]*\\|)'), 'on:begin': tableSpan },
            { className: 'table-alignment', begin: /(?<=\|)(?:[<~>](?:[\^~v])?|\?[\^~v])(?= |\{)/ },
            { className: 'table-boundary', begin: new RegExp('\\|(?!' + ROW_END + ')(?=[^\\n]*\\|' + ROW_END + ')') },
        ],
        relevance: 2,
    });
    const TABLE_HEADER_ROW = tableRow(true);
    const TABLE_ROW = tableRow(false);
    const ROWS_ON_MARKER_LINE = [true, false].map((header) => tableRow(header, ROW_BEHIND_MARKER));
    const ROWS_IN_QUOTE = [true, false].map((header) => tableRow(header, ROW_BEHIND_MARKER));
    BLOCKQUOTE.contains.unshift(...ROWS_IN_QUOTE);

    // Captions: ^ caption text
    //
    // Only a captionable host takes one (PART 9 §4): an image paragraph, a
    // block quote, a table, a fenced code block, a display-math block and the
    // closer of a `::: figure` or `::: >`, adjacent or one blank line above.
    // Any other `^ ` line is paragraph text.
    // A paragraph that is one image, on an item's marker line or not.
    const SOLE_IMAGE = /^\uFEFF?[ \t]*(?:(?:[-*]|\d{1,9}[.)]) +)?!\[[\s\S]*\](?:\([^()]*(?:\([^()]*\)[^()]*)*\)|\[[^\]]*\])(?:\{[^{}]*\})?[ \t]*$/;
    const TABLE_LINE = new RegExp(/^\uFEFF?[ \t]*/.source + '(?:' + /\|(?:\\.|[^\\\n])*\|/.source + '(?:(?:' + /\{[^{}]*\}/.source + '|' + ROW_ATTRS + ')[ \\t]*|' + ROW_COMMENT + ')$|' + /\+(?:\\.|[^\\\n])*\|(?:\{[^{}]*\})?[ \t]*$/.source + ')');
    const DISPLAY_MATH_LINE = /^\uFEFF?[ \t]*\$\$(`+)(?:(?!\1).)+\1[ \t]*$/;
    const BARE_CODE_FENCE_LINE = /^\uFEFF?[ \t]*(?:`{3,}|~{3,})[ \t]*$/;
    const QUOTE_LINE = /^\uFEFF?[ \t]*>(?: |$)/;
    // Whether the line at `start` is lazy text of a quote above it.
    const continuesQuote = (input, start) => {
        const memo = memoFor(input);
        const path = [];
        let found = false;
        for (let at = start; at !== -1; at = previousLineStart(input, at)) {
            if (memo.lazy.has(at)) {
                found = memo.lazy.get(at);
                break;
            }
            const line = lineAt(input, at);
            if (QUOTE_LINE.test(line)) {
                const content = line.replace(/^\uFEFF?(?:[ \t]*>(?: |$))+/, '');
                found = !/^[ \t]/.test(line) && ['text', 'item'].includes(lineKind(content)) && !ITEM_WITH_BLOCK.test(content) && !quoteAboveIsText(input, nextLineStart(input, lineEndFrom(input, at)));
                break;
            }
            path.push(at);
            if (CAPTION_LINE.test(line) ? kindAt(input, at) !== 'text' : PLUS_LINE.test(line) || !(['text', 'item'].includes(lineKind(line)) || NEVER_INTERRUPTS.test(line))) break;
        }
        // A caption among these lines ends the quote: only the lines above it are lazy text.
        const caption = found ? path.findLastIndex((at) => INDENTED_CAPTION.test(lineAt(input, at))) : -1;
        path.forEach((at, i) => memo.lazy.set(at, found && i > caption));
        return found && caption === -1;
    };
    const captionHost = (input, start) => {
        let host = previousLineStart(input, start);
        if (host === -1) return false;
        let line = lineAt(input, host);
        if (lineKind(line) === 'blank') {
            host = previousLineStart(input, host);
            if (host === -1) return false;
            line = lineAt(input, host);
        } else {
            const commented = COMMENT_ONLY_LINE.test(line);
            while (COMMENT_ONLY_LINE.test(line)) {
                host = previousLineStart(input, host);
                if (host === -1) return false;
                line = lineAt(input, host);
            }
            if (!QUOTE_LINE.test(line)) {
                if (continuesQuote(input, host)) return true;
            } else if (commented && quoteAboveIsText(input, nextLineStart(input, lineEndFrom(input, host)))) return false;
            // C2-B-147: a code include takes a caption, but only one right below it.
            const include = line.replace(/^\uFEFF?[ \t]*(?:(?:[-*]|\d{1,9}[.)]) +)?/, '');
            const options = include.replace(/^\{\{ +(?:"(?:\\.|[^"\\])*"|“[^”]*”|[^ @#]*)/, '').replace(/(@[A-Za-z_][\w-]*:)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g, '$1');
            if (include.startsWith('{{ ') && /@code(?![\w-])/.test(options)) return (/^\uFEFF?[ \t]*\{/.test(line) || /^[ \t]/.test(input.slice(start, start + 1))) && shared.standaloneInclude(input, host, include);
        }
        if (TABLE_LINE.test(line) || BARE_CODE_FENCE_LINE.test(line)) return true;
        // A display-math block is a paragraph holding that span alone.
        if (DISPLAY_MATH_LINE.test(line)) {
            const above = previousLineStart(input, host);
            return above === -1 || lineKind(lineAt(input, above)) !== 'text';
        }
        if (/[)\]}][ \t]*$/.test(line)) {
            // The host paragraph, read up to its first line (a few at most).
            let first = host;
            for (let n = 0; n < 8 && lineKind(lineAt(input, first)) === 'text'; n++) {
                const above = previousLineStart(input, first);
                if (above === -1 || ['blank', 'boundary'].includes(lineKind(lineAt(input, above)))) break;
                first = above;
            }
            const end = lineEndFrom(input, host);
            if (SOLE_IMAGE.test(input.slice(first, end).replace(/\r(?=\n|$)/g, ''))) return true;
        }
        if (BARE_COLON_FENCE.test(line)) {
            const closed = DOCS.get(input)?.closed;
            return closed?.at === host && closed.kind !== 'div';
        }
        if (!QUOTE_LINE.test(line)) return false;
        // A quote of bare `>` lines is no caption host (CARVE-P9-080). A
        // text line above them may be a lazy line of a real quote, so it counts.
        let at = host;
        while (at !== -1 && QUOTE_LINE.test(lineAt(input, at))) {
            if (!/^\uFEFF?[ \t]*>[ \t]*$/.test(lineAt(input, at))) return true;
            at = previousLineStart(input, at);
        }
        return at !== -1 && lineKind(lineAt(input, at)) !== 'blank';
    };
    const CAPTION = {
        className: 'title.caption',
        begin: /^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*(?=\^ (?![ \t]*$(?![^\r\n])))/,
        // Without a host the line is paragraph text, inline runs and all.
        'on:begin': (m, resp) => {
            scopeUnless('title.caption', (m) => !captionHost(m.input, m.index))(m);
            resp.data.column = markerColumn(m.input, m.index);
            resp.data.until = -1;
        },
        // A caption is a label (C2-B-148, C2-B-234).
        end: LINE_BREAK_END,
        returnEnd: true,
        'on:end': (m, resp) => {
            if (m[0] && labelContinues(m.input, m.index + m[0].length, resp.data, true)) resp.ignoreMatch();
        },
        relevance: 5,
    };

    // Behind a quote with no closer every later one of its kind has none either, so those are read without a search for it.
    const includeOptions = () => {
        const body = (quote) => `(?:\\\\.|[^${quote}\\\\\\n])*${quote}`;
        const units = (...parts) => `(?:${[' *@(?=[^\\s}@])', ...parts].join('|')})*`;
        const unclosed = (quote) => `${quote}(?!${body(quote)})`;
        const behind = (quote, other) => unclosed(quote) + units(other + body(other), `[^\\s}@${other}]`)
            + `(?:${unclosed(other)}${units('[^\\s}@]')})?`;
        return `(?:(?= *@)${units('"' + body('"'), "'" + body("'"), `[^\\s}"'@]`)}(?:${behind('"', "'")}|${behind("'", '"')})?)?`;
    };

    /*
     * Reserved processor syntax: `{{ path #section @key:value }}` (PART 9
     * section 19, grammar.ebnf `include_directive`). The core leaves it
     * literal; a processor expands it only when a host supplies a resolver.
     *
     * Enclosed in one owning mode because its own selector is spelled with other
     * constructs: `#section` is TAG syntax and an option slot is MENTION
     * syntax, so without this rule `{{ ch.crv #intro }}` coloured `#intro` as
     * a hashtag - the same defect class as the cross-reference one CROSS_REF
     * exists for (carve-grammars#307).
     */
    const INCLUDE_DIRECTIVE = {
        className: 'meta',
        // THE LOOKAHEAD IS THE CLOSER. A mode that opens on `{{` alone and ends
        // at `}}` never ends when the closer is missing, and hljs then paints
        // the rest of the DOCUMENT as directive - `illegal` does not abort it.
        // Requiring the closer on the same line up front means an unterminated
        // `{{` simply never opens the mode, which is what the processor does
        // with it too: leave it as text.
        //
        // AND THE CLOSER IS THE FIRST `}}` OUTSIDE A QUOTED RUN
        // (markup-carve/carve#2013), so the lookahead has to READ what lies
        // between rather than ask whether SOME pair is on the line. Once a run
        // may hold the pair, a line whose only pair sits inside a terminated
        // one has no closer at all: `[^\n]*?\}\}` said yes there, the mode
        // opened, `end` never fired, and `|$` was all that kept the damage to a
        // single line (carve-grammars#418). TextMate and Prism read such a line
        // as no directive, their outer pattern needing a closer it cannot find,
        // and this is what lets highlight.js reach the same reading
        // (sublime-carve#47, which closed the same gap on the same technique).
        //
        // The lookahead is Prism's outer pattern, so a path is required and no
        // part holds an unquoted `}` (#434). `end` keeps `|$` as the line bound.
        begin: RegExp(
            // A directive has its line to itself, behind container markers only (C2-B-201).
            `(?=\\{\\{)(?<=^(?<![^\\r\\n])\\uFEFF?[ \\t]*(?:(?:[>:] |(?:(?:[-*]|[0-9]{1,9}[.)]|(?:[a-z]|[ivxlcdm]{2,9})[.)]|(?:[A-Z]|[IVXLCDM]{2,9})\\)|\\.)(?:\\{ *(?:[.#][\\w-]+|:(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[A-Za-z][\\w-]*|[A-Za-z_][\\w-]*=(?:"(?:\\\\.|[^"\\\\\\r\\n])*"|\\x27(?:\\\\.|[^\\x27\\\\\\r\\n])*\\x27|[^ \\t\\r\\n"\\x27}|\\\\]+))(?: +(?:[.#][\\w-]+|:(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[A-Za-z][\\w-]*|[A-Za-z_][\\w-]*=(?:"(?:\\\\.|[^"\\\\\\r\\n])*"|\\x27(?:\\\\.|[^\\x27\\\\\\r\\n])*\\x27|[^ \\t\\r\\n"\\x27}|\\\\]+)))* *\\})*|(?:[A-Z]|[IVXLCDM]{2,9})\\.(?:\\{ *(?:[.#][\\w-]+|:(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[A-Za-z][\\w-]*|[A-Za-z_][\\w-]*=(?:"(?:\\\\.|[^"\\\\\\r\\n])*"|\\x27(?:\\\\.|[^\\x27\\\\\\r\\n])*\\x27|[^ \\t\\r\\n"\\x27}|\\\\]+))(?: +(?:[.#][\\w-]+|:(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)?|[A-Za-z][\\w-]*|[A-Za-z_][\\w-]*=(?:"(?:\\\\.|[^"\\\\\\r\\n])*"|\\x27(?:\\\\.|[^\\x27\\\\\\r\\n])*\\x27|[^ \\t\\r\\n"\\x27}|\\\\]+)))* *\\})* ) (?:\\[[ !/>?Xx_-]\\] )?|\\[\\^[^\\]\\r\\n]+\\]: )[ \\t]*)*)`
            + `\\{\\{(?= +(?:"(?:\\\\.|[^"\\\\\\n])+"|“[^”\\n]+”|[^#@} \\r\\n"“][^#@} \\r\\n"]*)`
            + `(?: *#[A-Za-z0-9_][\\w-]*)?`
            // EACH OPTION OPENS ON ITS `@` (C2-B-156, C2-B-204), glued or after
            // spaces, and an unquoted value holds no `@`, so the runs split one
            // way only. A word that is no option ends the scan: on a line of
            // unclosed `{{`, each opener reads one word, not the line (#988).
            + `${includeOptions()} +\\}\\}(?=[ \\t]*\\r?$(?![^\\r\\n])))`,
            'm',
        ),
        end: /\}\}|$(?![^\r\n])/,
        relevance: 10,
        // BY PART. The mode's own boundaries are what keep TAG and MENTION out
        // of the directive, so painting the run one colour buys nothing - and a
        // reader wants the path to look like a path. `end` closes the mode, so
        // an unterminated `{{` reverts to ordinary text at the line end rather
        // than swallowing the rest of the document.
        contains: [
            {
                className: 'string',
                begin: /(?=[^#@} \r\n])(?<=\{\{ +)(?:"(?:\\.|[^"\\\n])*"|“[^”\n]+”|[^#@} \r\n"][^#@} \r\n]*)/,
            },
            {
                className: 'symbol',
                begin: /#[A-Za-z0-9_][\w-]*/,
            },
            {
                // NOT `attr`: that class is this grammar's attribute BLOCK
                // (`{#id .cls}`), and the engine sweep reads any `attr`-ish
                // scope on a non-attribute construct as a misreading. An option
                // name is a reserved word in a slot, which is what `keyword` is.
                className: 'keyword',
                // NO WHITESPACE REQUIRED before the `@`: the slot admits a
                // glued option. The lookahead keeps the name shape: a `:` and
                // its value, or a bare `@code` (I1c) ending at a space, the
                // next `@` or the line end. `@k:` with no value stays unscoped.
                begin: /@[A-Za-z_][\w-]*(?=:(?![\s}]|$)|[ @]|$)/,
            },
            {
                // An `attribute_value`, so it may be quoted and then carries
                // spaces. The quoted alternatives exclude the newline, as
                // `quoted_value` does [CARVE-P4-006]: one that did not paired
                // with a quote lines away, ate the `}}` on the way, and left
                // the mode painting the rest of the line (carve-grammars#409).
                // They ADMIT the `}}` pair, which is what puts the closer
                // outside the quoted run (markup-carve/carve#2013, superseding
                // the `\}(?!\})` bound of carve-grammars#413): `end` is scanned
                // alongside the contained modes and the earliest match wins, so
                // consuming the run here is what stops `end` firing inside it.
                // The unquoted alternative is LAST, so an unterminated quote
                // falls back to it and the closer stays at the first pair.
                className: 'literal',
                // AN UNQUOTED VALUE ENDS AT THE NEXT MARKER:
                // `include_unquoted_value` is `unquoted_value` less the `@`,
                // so `@shift:1@lines:1-8` is two options and never one whose
                // value is `1@lines:1-8`.
                begin: /(?<=:)(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|[^\s}@]+)/,
            },
        ],
    };

    // Raw format marker: {=html} or {=latex}, glued to the code span that it makes raw.
    const RAW_FORMAT = {
        className: 'meta',
        begin: /\{=[a-zA-Z]+\}/,
        'on:begin': (m, resp) => { if (m.input !== lastCode.source || m.index !== lastCode.end) resp.ignoreMatch(); },
        relevance: 5,
    };

    // Hard line break: \ at end of line
    const HARD_BREAK = {
        className: 'meta',
        begin: /\\$(?![^\r\n])/,
        relevance: 2,
    };

    // Inline extension call: :name[content] (corpus 45-inline-extensions).
    // Matched before SYMBOL, whose `:name:` shape cannot claim this one but
    // reads similarly.
    //
    // A trailing `{...}` is deliberately NOT consumed here: an attribute value
    // may itself contain braces (`:kbd[x]{k="{y}"}`), so a `\{[^}]*\}` tail
    // stops at the inner `}` and swallows half the block. ATTRIBUTE already
    // matches it correctly as its own scope.
    const EXTENSION_NAME = '(?:[A-Za-z]|[A-Za-z_][A-Za-z0-9_-]*[A-Za-z0-9])';
    const ESCAPED_COLON = /(?<=(?<!\\)(?:\\\\){0,32}\\:)/.source;
    const LEAF_ATTR_BLOCK = /\{(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^{}"'\r\n])*\}/.source;
    const LEAF_TAIL = '(?:' + LEAF_ATTR_BLOCK + ')*[ \\t]*\\r?$(?![^\\r\\n])';
    let leafGroup = 0;
    const leafLabel = (depth) => {
        const group = leafGroup++;
        const codeName = `leafTicks${group}`;
        const literalName = `leafLiteral${group}`;
        const code = '(?<!`)(?<' + codeName + '>`+)(?!`)(?:(?!(?<!`)\\k<' + codeName
            + '>(?!`))[^\\r\\n])*(?<!`)\\k<' + codeName + '>(?!`)';
        const literal = '(?<!`)(?<' + literalName + '>`+)(?!`)(?![^\\r\\n]*(?<!`)\\k<' + literalName + '>(?!`))';
        const nested = depth ? '|\\[' + leafLabel(depth - 1) + '\\]' : '';
        return '(?:' + code + '|' + literal + '|\\\\[^\\r\\n]|[^\\[\\]\\\\`\\r\\n]' + nested + '){0,512}';
    };
    const LEAF_LABEL = leafLabel(3);
    // Keep named code-span captures out of highlight.js's combined matcher:
    // Node 22 rejects duplicate capture names across its alternatives.
    const LEAF_LABEL_LINE = RegExp('^' + LEAF_LABEL + '\\]' + LEAF_TAIL);
    const LEAF_CANDIDATE = '\\[(?=[^\\r\\n]*\\]' + LEAF_TAIL + ')';
    const INLINE_EXTENSION = {
        className: 'function',
        begin: RegExp('(?:(?<!:)|' + ESCAPED_COLON + '):' + EXTENSION_NAME + '\\[(?=[^\\]\\n]*\\])'),
        end: /\]/,
        relevance: 5,
    };
    const LEAF_EXTENSION = {
        className: 'function',
        begin: RegExp('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*::' + EXTENSION_NAME
            + LEAF_CANDIDATE),
        end: RegExp('\\](?=' + LEAF_TAIL + ')'),
        relevance: 10,
    };
    const LEAF_EXTENSION_ON_MARKER_LINE = {
        className: 'function',
        begin: RegExp('(?=::)(?<=' + LIST_MARKER_BEFORE_BLOCK
            + '|^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*(?:' + MARKER_LINE_PREFIX + ')?>(?: >)* +)::' + EXTENSION_NAME
            + LEAF_CANDIDATE),
        end: LEAF_EXTENSION.end,
        relevance: 0,
    };

    // Symbol shortcodes (e.g. emoji): :name: (parser shape - name starts
    // alphanumeric, then word chars, `+` or `-`; no whitespace, so
    // `a : b : c` stays text)
    const SYMBOL = {
        className: 'symbol',
        begin: /(?<!\w):[A-Za-z0-9+-][\w+-]*:/,
        relevance: 0,
    };

    // A tag is still a tag even inside a heading's literal trailing brace run
    // (carve-grammars#125, corpus 213): a heading takes no trailing attribute
    // block, so `{#id .cls}` is ordinary heading text (that half already
    // worked - it was never scoped as an attribute), but `#id` inside it is
    // still a tag construct. Deliberately narrow - just HEADING_TAG (see its
    // own comment above), not the full inline repertoire - matching the same
    // targeted scope as the TextMate and Prism fixes for this same bug.
    /*
     * A HEADING'S TITLE AND A CAPTION'S CONTENT ARE INLINE RUNS
     * (carve-grammars#601, markup-carve/carve#2682). Neither mode had a
     * `contains` at all, so a trailing `%%` kept the block scope although the
     * engine strips it, and a span went unscoped. Same repair as the table row
     * above, since a cell is an inline run too.
     *
     * highlight.js takes the EARLIEST match among `contains`, so order settles
     * only a tie. `ESCAPE` leads because a backslashed backtick opens no span,
     * and the sigil forms precede `INLINE_CODE`, which would otherwise take the
     * run and leave the `$` or `!` behind.
     */
    /*
     * A VERBATIM MODE IN A ONE-LINE BLOCK ENDS AT THE LINE. `verbatimFence` ends
     * on a matching run or a PARAGRAPH break, so an unclosed run in a heading
     * held the mode open and scoped every block after it as code. highlight.js
     * applies a child's `end` before the parent's, so the bound has to sit on
     * the child.
     */
    const lineBounded = (mode) => ({
        ...mode,
        // FIRST in the alternation. Last, it lost the position to
        // `verbatimFence`'s own paragraph-break branch, which CONSUMES the blank
        // line, so the child popped past the parent's `$` and carried the block
        // scope onward.
        end: new RegExp(`(?=\\n)|${mode.end.source}`),
        'on:begin': runOpener(endsLine),
        'on:end': (match, response) => {
            // The line boundary is an end in its own right, never width-checked.
            if (match[0] === '') return;
            mode['on:end'](match, response);
        },
    });
    const ONE_LINE_VERBATIM = [MATH_DISPLAY, MATH_INLINE, LITERAL_INLINE, INLINE_CODE].map(lineBounded);

    // The end of the code span at `at` on its line, or of its backtick run. `unclosed` holds the lengths without a closer.
    const codeEnd = (source, at, unclosed) => {
        const runs = /`+|\n/g;
        runs.lastIndex = at;
        const open = runs.exec(source)[0].length;
        const behind = runs.lastIndex;
        if (unclosed.has(open)) return behind;
        for (let run = runs.exec(source); run && run[0] !== '\n'; run = runs.exec(source)) {
            if (run[0].length === open) return runs.lastIndex;
        }
        unclosed.add(open);
        return behind;
    };
    // The openers in front of the next closer, or of the end of the line or cell, share one search for it.
    let lineClosers = { source: null, spans: new Map() };
    const closesOnLine = (source, from, delimiter, braced, inCell) => {
        if (lineClosers.source !== source) lineClosers = { source, spans: new Map() };
        const key = delimiter + braced + inCell;
        const known = lineClosers.spans.get(key);
        if (known && known.from <= from && from <= known.at) return known.closes;
        const unclosed = new Set();
        let at = from;
        let closes = false;
        // The end of the code span at `at`. A comment closes in one, but its pipe ends no cell.
        let code = from;
        for (; at < source.length && source[at] !== '\n' && !(inCell && source[at] === '|' && at >= code); at++) {
            if (inCell && source[at] === '\\') {
                if (!/./.test(source[at + 1] ?? '')) break;
                at++;
            } else if (inCell && source[at] === '`' && at >= code) {
                code = codeEnd(source, at, unclosed);
                if (delimiter !== '#') at = code - 1;
            } else if (source[at] === delimiter && (braced ? source[at + 1] === '}' : /\S/.test(source[at - 1]))) {
                closes = true;
                break;
            }
        }
        lineClosers.spans.set(key, { from, at, closes });
        return closes;
    };
    // Whether the span opened before `from` closes on a later line of the heading `label`. A nearer opener takes the
    // closer (C2-I-051), and a span of another kind that is still open there would run past the heading.
    const closesBelow = (source, from, delimiter, braced, label) => {
        const canOpen = (at) => !/[\p{L}\p{N}:/{]/u.test(source[at - 1] ?? '') && /[^\s/]/.test(source[at + 1] ?? '');
        const canClose = (at) => /\S/.test(source[at - 1]) && !/[\p{L}\p{N}]/u.test(source[at + 1] ?? '');
        if (!braced && !('*/'.includes(delimiter) && canOpen(from - 1))) return false;
        const own = (braced ? '{' : '') + delimiter;
        const token = /\\[^\r\n]|`+|\{%(?:[^%\n]|%(?!\}))*%\}|\{%|(?<!\S)%%|\{[*/_~=^,+\-#]|[*/_~=^,+\-#]\}|[*/]|\n/g;
        token.lastIndex = from;
        const unclosed = new Set();
        const open = new Set();
        for (let m; (m = token.exec(source));) {
            const [text] = m;
            const at = m.index;
            if (text === '\n') {
                if (!labelContinues(source, at + 1, label, true)) return false;
                unclosed.clear();
            } else if (text[0] === '`') token.lastIndex = codeEnd(source, at, unclosed);
            else if (text === '{%' || text === '%%' || text === own && braced) return false;
            else if (text[0] === '\\' || text[0] === '{' && text[1] === '%') continue;
            else if (text[0] === '{') open.add(text);
            else if (text[1] === '}' && (open.has('{' + text[0]) || own === '{' + text[0])) {
                if (own === '{' + text[0]) return open.size === 0;
                open.delete('{' + text[0]);
            } else if (text[0] === own) {
                if (canClose(at)) return open.size === 0;
                if (canOpen(at)) return false;
            } else if (open.has(text) && canClose(at)) open.delete(text);
            else if ('*/'.includes(text) && canOpen(at)) open.add(text);
        }
        return false;
    };
    const unlessClosed = (inCell, label) => (m, resp) => {
        const braced = m[0] === '{';
        const at = m.index + (braced ? 1 : 0);
        if (closesOnLine(m.input, at + 1, m.input[at], braced, inCell)
            || (label && closesBelow(m.input, at + 1, m.input[at], braced, label()))) resp.ignoreMatch();
    };

    /*
     * The rest of the inline set, since the engine renders every inline
     * construct in a title or caption. An opener whose closer is not on the
     * line is text there, so the two sinks in front keep a mode that may span
     * lines from opening at all.
     */
    const LINE_INLINE = [
        { begin: /[*/_~=]/, 'on:begin': unlessClosed(false), relevance: 0 },
        // Only the brace: a heading's `{#id}` is text whose `#id` is still a tag (corpus 213).
        { begin: /\{(?=[*/_~=^,+\-#%])/, 'on:begin': unlessClosed(false), relevance: 0 },
        INLINE_FOOTNOTE, FOOTNOTE_REF, IMAGE, REFERENCE_IMAGE, SPAN, REFERENCE_LINK, CITATION, INLINE_EXTENSION,
        LINK, AUTOLINK, EMAIL_AUTOLINK, INSERT, DELETE, CRITIC_COMMENT, MENTION, CROSS_REF,
        HIGHLIGHT, SUBSCRIPT, SUPERSCRIPT, BOLD_ITALIC, STRONG, EMPHASIS, UNDERLINE, STRIKETHROUGH,
        FORCED_STRONG, FORCED_EMPHASIS, FORCED_UNDERLINE, FORCED_STRIKE, FORCED_HIGHLIGHT, REFUSED_SHAFT, comparisonAfterArrow, OPERATOR_TEXT, TYPOGRAPHY,
    ];
    // A block glued to an inline host is its attributes (`# *a b*{.q}`); a trailing `{#id}` stays text.
    HEADING.contains = [ESCAPE, ...ONE_LINE_VERBATIM, RAW_FORMAT, LINE_COMMENT, HEADING_TAG, ATTRIBUTE,
        // A heading's own lines go on below (C2-B-234), and so does a span in it.
        ...LINE_INLINE.slice(0, 2).map((mode) => ({ ...mode, 'on:begin': unlessClosed(false, () => headingLabel) })), ...LINE_INLINE.slice(2)];
    // A CAPTION'S CONTENT IS AN INLINE RUN TOO, and it was flat for the same
    // reason: `^ cap %% hidden` renders `<figcaption>cap</figcaption>` and
    // `^ cap `x %% b` c` keeps the span. No `HEADING_TAG` here - a caption takes
    // no trailing attribute block argument, so nothing asks for it.
    CAPTION.contains = [
        { begin: /\^/, 'on:begin': scopeUnless('punctuation.caption-marker', (m) => !captionHost(m.input, lineStartBefore(m.input, m.index)) || m.input.slice(lineStartBefore(m.input, m.index), m.index).trim() !== ''), relevance: 0 },
        ESCAPE, ...ONE_LINE_VERBATIM, RAW_FORMAT, LINE_COMMENT, ...LINE_INLINE,
    ];
    // A TABLE CELL IS AN INLINE RUN that ends at its pipe, so an opener whose
    // closer is not in the same cell is text.
    const CELL_SPAN = (group) => '(`+)(?!`)(?:[^`\\n]|(?!\\' + group + '(?!`))`+(?!`)){1,4096}?\\' + group + '(?!`)';
    const CELL_INLINE = [
        { begin: /[*/_~=]/, 'on:begin': unlessClosed(true), relevance: 0 },
        { begin: /\{(?=[*/_~=^,+\-#%])/, 'on:begin': unlessClosed(true), relevance: 0 },
        // The label's end is behind a pipe, and a code span may hold one.
        { begin: new RegExp('(?::[\\w-]+|!)?\\[(?=(?:[^\\\\\\n`|\\]]|\\\\.|' + CELL_SPAN(1) + '|(?!' + CELL_SPAN(2) + ')`+(?!`)){0,512}\\|)'), relevance: 0 },
        ...LINE_INLINE.slice(2),
    ];
    for (const row of [TABLE_HEADER_ROW, TABLE_ROW, TABLE_CONTINUATION_ROW, ...ROWS_ON_MARKER_LINE, ...ROWS_IN_QUOTE]) {
        row.contains.splice(row.contains.length - 1, 0, ...CELL_INLINE);
        // Math and literal sigils ahead of the cell's code span (C2-B-169).
        row.contains.unshift(...ONE_LINE_VERBATIM.filter((mode) => mode !== ONE_LINE_VERBATIM.at(-1)));
    }
    // A LABEL IS AN INLINE RUN TOO (link and span text, an extension's content,
    // an inline footnote), ending at its own `]`. A nested bracket pair is
    // skipped whole, and an opener whose closer lies past the `]` is text.
    const BRACKETED = [INLINE_FOOTNOTE, FOOTNOTE_REF, IMAGE, REFERENCE_IMAGE, SPAN, REFERENCE_LINK, CITATION, INLINE_EXTENSION, LINK];
    const BRACKET_PAIR = { begin: /\[/, end: /\]/, relevance: 0 };
    const LABEL_CONTENT = [
        ESCAPE,
        BRACKET_PAIR,
        { begin: /([*/_~=])(?!(?:\\[\s\S]|[^\\\]]){0,512}?(?<=\S)\1)/, relevance: 0 },
        { begin: /\{(?=([*/_~=^,+\-#%])(?!(?:\\[\s\S]|[^\\\]]){0,512}?\1\}))/, relevance: 0 },
        { begin: /`+(?![^`\]\n]{0,512}`)/, relevance: 0 },
        ...ONE_LINE_VERBATIM,
        ...LINE_INLINE.slice(2).filter((mode) => !BRACKETED.includes(mode)),
    ];
    BRACKET_PAIR.contains = LABEL_CONTENT;
    for (const mode of [LINK, REFERENCE_LINK, SPAN, INLINE_FOOTNOTE]) mode.contains = LABEL_CONTENT;
    // An extension's content closes at its first `]` (`:foo[a [b] c]`).
    INLINE_EXTENSION.contains = LABEL_CONTENT.filter((mode) => mode !== BRACKET_PAIR);
    LEAF_EXTENSION.contains = LABEL_CONTENT;
    LEAF_EXTENSION_ON_MARKER_LINE.contains = LABEL_CONTENT;
    BLOCKQUOTE.contains.unshift(LEAF_EXTENSION_ON_MARKER_LINE);
    // A definition term is a one-line inline run like a title.
    DEFINITION_TERM.contains = [ESCAPE, ...ONE_LINE_VERBATIM, RAW_FORMAT, LINE_COMMENT, ...LINE_INLINE];
    // A quoted div fence line scopes as an unquoted one, further words included (C2-B-122).
    BLOCKQUOTE.contains.push({
        className: 'keyword',
        begin: RegExp('(?=:)' + QUOTED + DIV_OPENER_LINE.source.slice(DIV_OPENER_LINE.source.indexOf('(:{3,})'))
            .replace('(:{3,})(?:', '(:{3,})(?:[ \\t]*$(?![^\\r\\n])|')),
        'on:begin': (m) => { m.rule.scope = quotedMarkerIsParagraphText(m) ? undefined : 'keyword'; },
    });
    // A term and its descriptions in a quoted footnote body.
    BLOCKQUOTE.contains.push(
        {
            className: 'punctuation',
            begin: /(?=:)(?<=(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*>(?: ?>)*[ \t]+)::(?= +[^ \t\r\n])/,
            'on:begin': scopeUnless('punctuation', (m) => !definitionListLines(m.input).terms.has(m.index)),
        },
        {
            className: 'punctuation',
            begin: /(?=:)(?<=(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*>(?: ?>)*[ \t]*):(?= +[^ \t\r\n])/,
            'on:begin': scopeUnless('punctuation', (m) => !definitionListLines(m.input).markers.has(m.index)),
        },
    );
    DEFINITION_TERM['on:begin'] = (match) => {
        const isText = blockScan(match.input).textLines.has(match.index);
        match.rule.scope = isText ? undefined : 'title';
        if (!isText) descriptionColumn = Infinity;
    };
    // The content of a quoted heading or caption line: entered right after
    // its marker, so no rule in it has to ask which line it is on. The fixed
    // `[#^] ` test runs first, so the long lookbehind is paid at those spots only.
    BLOCKQUOTE.contains.push({
        begin: /(?<=[#^] )(?=[^\r\n])(?<=^(?<![^\r\n])(?:(?<![\s\S])\uFEFF)?[ \t]*(?:> )+(?:#{1,6} |\^ ))(?![ \t]*$(?![^\r\n]))/,
        end: /$(?![^\r\n])/,
        contains: [ESCAPE, ...ONE_LINE_VERBATIM, { ...LINE_COMMENT, begin: /(?<=[ \t])%%/ }],
    });
    // A glued attribute block attaches on a quoted line too (carve-grammars#865);
    // a verbatim span or an escape keeps its brace out of it, and stays unscoped.
    BLOCKQUOTE.contains.push(
        ...[ESCAPE, ...ONE_LINE_VERBATIM].map(({ className, ...sink }) => sink),
        ATTRIBUTE_EMPTY, SPAN_ATTRIBUTE, ATTRIBUTE,
    );


    const inlineContent = (boundary, openCode) => [
        ESCAPE, CRITIC_COMMENT, DELIMITED_COMMENT, MATH_DISPLAY, MATH_INLINE, LITERAL_INLINE,
        ...openCode, INLINE_CODE, IMAGE, REFERENCE_IMAGE, INLINE_FOOTNOTE, FOOTNOTE_REF, SPAN,
        REFERENCE_LINK, LINK, AUTOLINK, EMAIL_AUTOLINK, MENTION, CROSS_REF, TAG, INSERT, DELETE,
        FORCED_STRONG, FORCED_EMPHASIS, FORCED_UNDERLINE, FORCED_STRIKE, FORCED_HIGHLIGHT,
        // An emphasis opener whose closer lies only past the boundary is text.
        { begin: new RegExp(`([*/_=])(?!(?:(?!${boundary}).){0,4096}?\\1)`), relevance: 0 },
        HIGHLIGHT, SUBSCRIPT, SUPERSCRIPT, BOLD_ITALIC, STRONG, EMPHASIS, UNDERLINE, REFUSED_SHAFT, comparisonAfterArrow, OPERATOR_TEXT, TYPOGRAPHY,
    ];
    // A bare run holds inline content. Inside it, a same-kind braced span nests
    // and `{**}` is text, and so is a bare opener whose closer lies only past
    // this run's.
    // Once a highlight is open its closer beats an arrow; a comparison is no closer.
    // A link whose label the LINK mode cannot read, or an autolink, is still
    // opaque to a bare closer.
    const OPAQUE_DESTINATION = { begin: new RegExp(OPAQUE_INLINE_SOURCE.replace(OPAQUE_BRACED_SOURCE + '|', '')), relevance: 0 };
    const bareContent = (d, own) => [
        ESCAPE, CRITIC_COMMENT, DELIMITED_COMMENT,
        { begin: new RegExp(`\\{${d}${d}\\}`), relevance: 0 },
        ...inlineContent('(?!)', []).slice(3).filter((mode) => mode !== own
            && !(d === '=' && mode === TYPOGRAPHY)
            && mode.begin?.source !== '([*/_=])(?!(?:(?!(?!)).){0,4096}?\\1)'),
        OPAQUE_DESTINATION,
    ];
    for (const [d, mode] of [['\\*', STRONG], ['/', EMPHASIS], ['_', UNDERLINE], ['~', STRIKETHROUGH], ['=', HIGHLIGHT]]) {
        const others = ['*', '/', '_', '~', '='].filter((c) => `\\${c}` !== d && c !== d).map((c) => (c === '*' ? '\\*' : c)).join('');
        const crossing = {
            begin: new RegExp(`([${others}])(?=[^\\n]*?${bareCloser('\\1')})(?=(?:${sameKindAtoms(d)}|(?!${sameKindAtoms(d)})(?!${bareCloser('\\1')})[^\\n])*?${bareCloser(d)})`),
            relevance: 0,
        };
        const content = bareContent(d, mode);
        const at = content.findIndex((m) => m === HIGHLIGHT || m === STRONG || m === EMPHASIS);
        content.splice(at, 0, crossing);
        // The `=` of a comparison is no closer (PART 9 §9).
        const comparison = d === '=' ? [{ className: 'literal', begin: /[>!]=|<=(?![=>])/, relevance: 0 }] : [];
        mode.contains = [{ begin: new RegExp(`\\s${d}`), relevance: 0 }, DELIMITED_COMMENT, ...comparison, ...content];
    }

    // A braced span holds inline content. Its own bare delimiter is text inside
    // it while a braced span of its kind nests, a code span still open at its
    // closer ends there, and a bare opener whose closer lies only past the
    // span's closer is text.
    for (const [d, mode, own] of [
        ['\\*', FORCED_STRONG, [STRONG]], ['/', FORCED_EMPHASIS, [EMPHASIS]], ['_', FORCED_UNDERLINE, [UNDERLINE]],
        ['~', FORCED_STRIKE, [STRIKETHROUGH]], ['=', FORCED_HIGHLIGHT, [HIGHLIGHT]], ['\\^', SUPERSCRIPT, []],
        [',', SUBSCRIPT, []], ['\\+', INSERT, []], ['-', DELETE, []],
    ]) {
        const closer = `${d}\\}`;
        // An insertion or deletion has no atoms: a braced opener whose own
        // closer lies only past this one is text.
        const unscoped = mode === INSERT || mode === DELETE
            ? [{ begin: new RegExp(`\\{([*/_~=^,+-])(?=(?:(?!\\1\\})[^\\n]){0,4096}?${closer})`), relevance: 0 }]
            : [];
        const nests = !unscoped.length;
        // A nested span of this kind holds its own closer, so it is skipped.
        const skip = nests ? `${sameKindAtoms(d)}|(?!${sameKindAtoms(d)})` : '';
        mode.contains = [
            ESCAPE, CRITIC_COMMENT, DELIMITED_COMMENT, ...unscoped,
            ...(mode === FORCED_HIGHLIGHT ? [] : [ARROW_BEFORE_BRACE_LIKE]),
            // Once an exact arrow has been scoped, its final character is a
            // valid left boundary for the next exact comparison.
            ...(mode === FORCED_HIGHLIGHT ? [] : [comparisonAfterArrow]),
            ...(mode === DELETE ? [
                { begin: /<(?:(?:-{4,})(?=(?:!=|<=)-\})|(?:={4,})(?=-{3,}\}))/, relevance: 0 },
                REFUSED_SHAFT,
                // Choose one partition for the entire dash run before its closer.
                { begin: /(?:(?<!-)(?:--->|-->)|(?<=(?<!\\)(?:\\\\){0,32}\\-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<===>|<==>|<===|<==))(?=(?:---)+-\})/, beginScope: 'literal', end: /(?=-\})/,
                    contains: [{ className: 'literal', begin: /---/, relevance: 0 }], relevance: 0 },
                { begin: /(?:(?<!-)(?:--->|-->)|(?<=(?<!\\)(?:\\\\){0,32}\\-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<===>|<==>|<===|<==))(?=(?:--)+-\})/, beginScope: 'literal', end: /(?=-\})/,
                    contains: [{ className: 'literal', begin: /--/, relevance: 0 }], relevance: 0 },
                { begin: [/(?:(?<!-)(?:--->|-->)|(?<=(?<!\\)(?:\\\\){0,32}\\-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<===>|<==>|<===|<==))/, /---(?=(?:--)+-\})/],
                    beginScope: { 1: 'literal', 2: 'literal' }, end: /(?=-\})/,
                    contains: [{ className: 'literal', begin: /--/, relevance: 0 }], relevance: 0 },
                { className: 'literal', begin: /(?:<--->|<-->)(?=---\})/, relevance: 0 },
                DELETE_OPERATOR_PREFIX,
                { className: 'literal', begin: /(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<---|<--|<===>|<==>|<===|<==)(?!(?<=-)-(?!\}))(?!(?<==)=))(?=-\})/, relevance: 0 },
                { className: 'literal', begin: /(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<===>|<==>|<===|<==))(?=--\})/, relevance: 0 },
                { className: 'literal', begin: /(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<---|<--|<===>|<==>|<===|<==))(?!(?<==)=)(?!(?<=-)-)(?=-?[<>!=]{1,2}-\})/, relevance: 0 },
                { className: 'literal', begin: /(?:(?<!-)(?:--->|-->))(?=---\})/, relevance: 0 },
                { className: 'literal', begin: /(?<![<>=!])(?:!=|<=|>=)(?=-\})/, relevance: 0 },
                { className: 'literal', begin: /(?:(?<!-)|(?<=\\-))-{2,}(?=[<!=]*-\})/, relevance: 0 },
                DELETE_INVALID_AT_EDGE,
                { begin: /[<>!=-](?=-\})/, relevance: 0 },
            ] : []),
            ...(nests ? [{ begin: new RegExp(`\\{${d}${d}\\}`), relevance: 0 }] : []),
            { className: 'code', begin: /(?:\$\$?|!)?`+(?![^`\n]{0,4096}`)/, end: new RegExp(`(?=${closer})`) },
            {
                begin: new RegExp(`([${['\\*', '/', '_', '~', '='].filter((c) => c !== d).join('')}])(?=[^\\n]*?${bareCloser('\\1')})(?=(?:${skip}(?!${bareCloser('\\1')})[^\\n])*?${closer})`),
                relevance: 0,
            },
            ...inlineContent('(?!)', []).slice(3).filter((m) => (nests || m !== mode) && !own.includes(m)
                // The `=` of `=}` closes a highlight, so it ends no comparison.
                && !(mode === FORCED_HIGHLIGHT && m === comparisonAfterArrow)
                && m.begin?.source !== '([*/_=])(?!(?:(?!(?!)).){0,4096}?\\1)')
                .map((m) => m === OPERATOR_TEXT && mode === DELETE ? OPERATOR_TEXT_DELETE
                    : m === OPERATOR_TEXT && mode === FORCED_STRONG ? OPERATOR_TEXT_STRONG : m),
            // Give a smart run at the content edge its chance before a bare
            // copy of this span's delimiter consumes its first character.
            { begin: new RegExp(`${d}(?!\\})`), relevance: 0 },
            OPAQUE_DESTINATION,
        ];
    }

    // The `=` of a braced highlight's `=}` is a closer, not an operator
    // neighbor. Claim an arrow at that edge before the whole-run text sink.
    const arrowAtHighlightCloser = {
        className: 'literal',
        begin: /(?:(?:(?<!-)|(?<=\{-))(?:--->|-->)|(?:(?<!=)|(?<=\{=)|(?<=\\=))(?:===>|==>)|(?:<--->|<-->|<---|<--|<===>|<==>|<===|<==)(?!(?<=-)-)(?:(?!(?<==)=)|(?==\})))(?==\})/,
        relevance: 0,
    };
    const leftEqualArrowAtHighlightCloser = {
        className: 'literal', begin: /(?:<===|<==)(?==\})/, relevance: 0,
    };
    const operatorTextAtHighlightCloser = { ...OPERATOR_TEXT, begin: new RegExp(OPERATOR_TEXT.begin.source
        .replace('(?=[-<>=!]*[<>=!])', '(?![-<>=!]*?(?<![<>=!])(?:!=|<=|>=)(?==\\}))(?![-<>=!]*?(?:<===|<==)(?==\\}))(?=[-<>=!]*[<>=!])')) };
    // Reuse the escape and shaft guards with the active closer as the right boundary.
    const signAfterHighlightArrow = {
        ...comparisonAfterArrow,
        begin: new RegExp(comparisonAfterArrow.begin.source.replaceAll('(?![<>=!])', '(?==\\})')),
    };
    const signAtHighlightCloser = {
        className: 'literal',
        begin: /(?:(?<![<>=!])|(?<=\{=))(?:!=|<=|(?<!--)>=)(?==\})/,
        relevance: 0,
    };
    const dashRunAtHighlightCloser = [
        { begin: /(?<![<-])---(?=(?:---)*[<!]=\})/, beginScope: 'literal',
            end: /(?=[<!]=\})/, contains: [{ className: 'literal', begin: /---/ }], relevance: 0 },
        { begin: /(?<![<-])--(?=(?:--)*[<!]=\})/, beginScope: 'literal',
            end: /(?=[<!]=\})/, contains: [{ className: 'literal', begin: /--/ }], relevance: 0 },
        { begin: /(?<![<-])---(?=(?:--)+[<!]=\})/, beginScope: 'literal',
            end: /(?=[<!]=\})/, contains: [{ className: 'literal', begin: /--/ }], relevance: 0 },
    ];
    const dashAtHighlightCloser = { className: 'literal', begin: /-{2,}(?==\}|[<!=]=?=\}|<={4,}\})/, relevance: 0 };
    const longArrowTextAtHighlightCloser = { begin: /(?<![-<>=!])-{4,}>(?==\})/, relevance: 0 };
    const invalidAtHighlightCloser = {
        begin: /(?<![-<>=!])(?![-<>=!]*?(?<![<>=!])(?:!=|<=|(?<!--)>=)(?==\}))(?![<>=!]{0,3}(?<!<)-{2,}(?==\}))(?![-<>=!]*?(?:<===|<==)(?==\}))(?![-<>=!]*?(?:(?<!-)(?:--->|-->)|(?<!=)(?:===>|==>)|(?:<--->|<-->|<---|<--|<===>|<==>|<===|<==)(?!(?<=-)-)(?!(?<==)=)(?!(?<==)\})))(?!(?:[-<>=!]*?(?:!=|<=|>=)(?!=\})(?![<>!]|=(?!\}))[-<>=!]*=\}))[-<>=!]+(?==\})/,
        relevance: 0,
    };
    const terminalOperatorText = { begin: /[<>!](?==\})/, relevance: 0 };
    FORCED_HIGHLIGHT.contains.splice(FORCED_HIGHLIGHT.contains.indexOf(OPERATOR_TEXT), 1,
        { begin: /<-{4,}(?=(?:!=|<=)=\})/, relevance: 0 },
        arrowAtHighlightCloser, signAfterHighlightArrow, signAtHighlightCloser, leftEqualArrowAtHighlightCloser,
        ...dashRunAtHighlightCloser, dashAtHighlightCloser,
        longArrowTextAtHighlightCloser, invalidAtHighlightCloser, terminalOperatorText, operatorTextAtHighlightCloser);
    // No operator in a deletion or a braced highlight takes the first character of the closer.
    for (const [mode, d] of [[DELETE, '-'], [FORCED_HIGHLIGHT, '=']]) {
        mode.contains = mode.contains.map((m) => (m.begin instanceof RegExp && !m.end && !m.contains && [undefined, 'literal'].includes(m.className)
            ? { ...m, begin: new RegExp(`(?:${m.begin.source})(?<![^{]${d}(?=\\}))`, m.begin.flags) } : m));
    }

    /*
     * A fence that no rule above took, such as an unclosed one in a container. It runs to its
     * closer or to the end of its container and takes no lazy line (PART 0 S1, S2;
     * carve-grammars#871, #873, #874). `quoted` picks the fences behind a quote mark, reached
     * through BLOCKQUOTE.
     */
    // Any info string opens a fence, also one that is no language (C2-B-117).
    const CODE_FENCE_LINE = '`{3,}[^`\\n]*$(?![^\\r\\n])';
    const CONTAINER_FENCE_LINE = '(?:' + CODE_FENCE_LINE + '|%{3,})';
    const containerFence = (quoted, line, onMarkerLine = false) => ({
        className: 'code',
        begin: RegExp(quoted || onMarkerLine
            ? '(?=[`%])(?<=' + BLOCK_PREFIX + ')' + line
            : '^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*' + line),
        'on:begin': (m, resp) => {
            const at = m.index + m[0].search(/[`%]/);
            const run = fenceAt(m.input, at);
            const comment = m.input.charAt(at) === '%';
            if (run ? run.quoted !== quoted : !comment) {
                resp.ignoreMatch();
                return;
            }
            m.rule.scope = comment ? 'comment' : 'code';
            resp.data.fenceEnd = run ? run.end : -1;
        },
        // The line break is left to the quote, which ends there.
        end: /\r?\n|\r|$(?![\s\S])/,
        returnEnd: true,
        'on:end': (m, resp) => {
            if (m.index < resp.data.fenceEnd) resp.ignoreMatch();
        },
        relevance: 0,
    });
    const CONTAINER_FENCE = containerFence(false, CODE_FENCE_LINE);
    const CONTAINER_FENCE_ON_MARKER_LINE = containerFence(false, CODE_FENCE_LINE, true);
    // An indented fence outside every container reads like one at column 0
    // (C2-B-111). Only the walk tells it from a fence in an item.
    const UNCLOSED_INDENTED_CODE_BLOCK = {
        ...UNCLOSED_CODE_BLOCK,
        begin: new RegExp(UNCLOSED_CODE_BLOCK.begin.source.replace('(`{3,}|~{3,})', '[ \\t]+(`{3,}|~{3,})')),
        'on:begin': (m, resp) => {
            if (fenceAt(m.input, m.index + m[0].length - m[1].length)?.depth !== 0) {
                resp.ignoreMatch();
                return;
            }
            UNCLOSED_CODE_BLOCK['on:begin'](m, resp);
        },
    };
    // After BLOCK_COMMENT, which takes a closed comment fence first.
    const CONTAINER_COMMENT_FENCE = containerFence(false, '%{3,}');
    BLOCKQUOTE.contains.splice(BLOCKQUOTE.contains.indexOf(UNTERMINATED_BLOCK_COMMENT), 0, containerFence(true, CONTAINER_FENCE_LINE));

    /*
     * Snippets (C2-B-236, C2-I-128), the TextMate rules' spelling. A definition
     * `{$name}: value` stands at column 0 outside every container; its marker
     * parts and glued blocks hold no id, and its value is inline content of
     * that line. A use `{{ $name }}` goes ahead of INCLUDE_DIRECTIVE, which
     * would read `$name` as a path; a name of another shape, no space, a tab
     * or an option makes no use and stays with the include rule.
     */
    const SNIPPET_NAME = '[A-Za-z0-9_][A-Za-z0-9_-]*';
    const SNIPPET_PART_TAIL = /:(?:[A-Za-z0-9]{1,8}(?:-[A-Za-z0-9]{1,8})*)?|[A-Za-z_][A-Za-z0-9_-]*=(?:"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|[^\s"'{}|\\]+)|[A-Za-z][A-Za-z0-9_-]*/.source;
    const SNIPPET_DEFINITION_PART = '(?:\\.[A-Za-z0-9_-]+|' + SNIPPET_PART_TAIL + ')';
    const SNIPPET_USE_PART = '(?:[.#][A-Za-z0-9_-]+|' + SNIPPET_PART_TAIL + ')';
    const snippetBlock = (part) => '\\{ *' + part + '(?: +' + part + ')* *\\}';
    // Only below a blank line, a block line, an attribute line with no id or
    // another definition: under paragraph text, a quote line or an item it is
    // a lazy line (C2-B-024), as a reference definition there is, and under an
    // attribute line with an id it is a paragraph (#6865). The line above is
    // refused in the regex, since each ignoreMatch builds highlight.js a new
    // matcher; a run of definition lines is traced to its first line once.
    const SNIPPET_HEAD = '\\{\\$' + SNIPPET_NAME + '(?:(?: +' + SNIPPET_DEFINITION_PART + ')+ *)?\\}(?:'
        + snippetBlock(SNIPPET_DEFINITION_PART) + ')*: (?=[ \\t]*[^ \\t\\r\\n])';
    const SNIPPET_RUN = '\\[[^\\]\\r\\n]+\\]:|\\*\\[[A-Za-z0-9]+\\]:|' + SNIPPET_HEAD
        + '|\\{(?:"[^"\\r\\n]*"|\'[^\'\\r\\n]*\'|[^{}#"\'\\r\\n])*\\}[ \\t]*\\r?$';
    const SNIPPET_ABOVE = '\\uFEFF?(?:[ \\t]*\\r?$|[ \\t]*%%|#{1,6} |={1,6} |`{3,}|~{3,}|:{3,}|(?:\\*{3,}|-{3,}|_{3,})[ \\t]*\\r?$'
        + '|\\||' + SNIPPET_RUN + ')';
    const snippetRunLine = RegExp('^\\uFEFF?(?:' + SNIPPET_RUN + ')');
    const snippetAboveLine = RegExp('^(?:' + SNIPPET_ABOVE + ')');
    let snippetInput = null;
    let snippetVerdicts = null;
    const snippetRunAllowed = (input, at) => {
        if (input !== snippetInput) {
            snippetInput = input;
            snippetVerdicts = new Map();
        }
        const run = [];
        let start = at;
        let allowed;
        for (;;) {
            if (snippetVerdicts.has(start)) {
                allowed = snippetVerdicts.get(start);
                break;
            }
            run.push(start);
            if (start === 0) {
                allowed = true;
                break;
            }
            const above = previousLineStart(input, start);
            const text = lineAt(input, above);
            if (!snippetRunLine.test(text)) {
                allowed = snippetAboveLine.test(text);
                break;
            }
            start = above;
        }
        for (const line of run) snippetVerdicts.set(line, allowed);
        return allowed;
    };
    const SNIPPET_DEFINITION = {
        begin: [
            RegExp('(?=\\uFEFF?\\{\\$)^(?<![^\\r\\n])(?<!(?<![^\\r\\n])(?!' + SNIPPET_ABOVE + ')(?<![^\\r\\n])[^\\r\\n]*\\r?\\n)(?:(?<![\\s\\S])\\uFEFF)?\\{\\$'),
            RegExp(SNIPPET_NAME),
            RegExp('(?:(?: +' + SNIPPET_DEFINITION_PART + ')+ *)?'),
            /\}/,
            RegExp('(?:' + snippetBlock(SNIPPET_DEFINITION_PART) + ')*'),
            /:(?= (?=[ \t]*[^ \t\r\n]))/,
        ],
        beginScope: { 1: 'punctuation', 2: 'variable', 3: 'attr', 4: 'punctuation', 5: 'attr', 6: 'punctuation' },
        'on:begin': (m, resp) => {
            if (!snippetRunAllowed(m.input, lineStartBefore(m.input, m.index))) resp.ignoreMatch();
        },
        end: /(?=\r\n|\r|\n)|$(?![\s\S])/,
        relevance: 0,
    };
    const SNIPPET_USE = {
        className: 'template-variable',
        begin: RegExp('\\{\\{(?= +\\$' + SNIPPET_NAME + ' +\\}\\})'),
        beginScope: 'punctuation',
        end: /\}\}/,
        endScope: 'punctuation',
        contains: [{ className: 'variable', begin: RegExp('\\$' + SNIPPET_NAME) }],
        relevance: 0,
    };
    const BLOCK_USE_LINE = RegExp('^[ \\t]*\\{\\{ +\\$' + SNIPPET_NAME + ' +\\}\\}[ \\t]*$');
    // A use carries no attributes: valid blocks glued after it are text. A
    // braced or critic comment there is no valid block and keeps its scope.
    const SNIPPET_USE_BLOCKS = {
        begin: RegExp('(?<=\\{\\{ +\\$' + SNIPPET_NAME + ' +\\}\\})(?:' + snippetBlock(SNIPPET_USE_PART) + ')+'),
        relevance: 0,
    };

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
    // A `+` that attaches the next block to a list item or quote (C2-B-059,
    // markup-carve/carve#7679): alone at column 0 directly under the host's
    // lines, or as the whole content of an item's marker line. Whether it takes
    // effect also turns on the next line, so it is scoped regardless of it.
    const PLUS_ATTACH = [
        { className: 'punctuation', begin: RegExp(PLUS_ATTACH_LINE_SOURCE, 'm'), relevance: 0 },
        { className: 'punctuation', begin: RegExp(PLUS_MARKER_LINE_SOURCE, 'm'), relevance: 0 },
    ];
    // A quoted item's marker line is read inside the quote mode.
    BLOCKQUOTE.contains.unshift(PLUS_ATTACH[1]);
    const CONTAINS = [
        // Block-level elements (order matters - more specific first)
        ...PLUS_ATTACH,
        ...FRONT_MATTER,
        ...LATER_METADATA,
        HEADING,
        CODE_BLOCK,        // ``` ... ``` - before the delimiter-only fallback
        RAW_BLOCK,         // ```=html ... ``` - same, with the raw info string
        ...CODE_BLOCK_ON_MARKER_LINE,
        ...RAW_BLOCK_ON_MARKER_LINE,
        UNCLOSED_CODE_BLOCK,  // an unpaired fence at column 0: to the end of the document
        UNCLOSED_INDENTED_CODE_BLOCK,  // the same, indented outside every container
        CONTAINER_FENCE_ON_MARKER_LINE,
        CONTAINER_FENCE,   // an unclosed fence in a container: to the end of it
        LONE_CODE_FENCE,   // a fence line neither of those paired: the line only
        LEAF_EXTENSION,
        LEAF_EXTENSION_ON_MARKER_LINE,
        LINE_BLOCK,        // Must be before DIV_BLOCK (both match `::: |`)
        FIGURE_GROUP_BLOCK,  // Must be before DIV_BLOCK (both match `::: figure`)
        DIV_BLOCK,
        BARE_DIV_BLOCK,    // document level only - every container list drops it
        LINE_BLOCK_ON_MARKER_LINE,    // Must be before DIV_ON_MARKER_LINE, as above
        FIGURE_GROUP_ON_MARKER_LINE,  // Must be before DIV_ON_MARKER_LINE, as above
        DIV_ON_MARKER_LINE,
        HORIZONTAL_RULE,
        TABLE_SEPARATOR,
        TABLE_CONTINUATION,
        TABLE_CONTINUATION_ROW,
        TABLE_HEADER_ROW,
        TABLE_ROW,
        ...ROWS_ON_MARKER_LINE,
        QUOTED_LINE_BLOCK,  // Must be before BLOCKQUOTE (both match `> ::: |`)
        BLOCKQUOTE,
        CAPTION,
        TASK_LIST,         // Must be before LIST_BULLET
        LIST_BULLET,
        LIST_NUMBER,
        ...markersBehindMarker('^(?<![^\\r\\n])(?:(?<![\\s\\S])\\uFEFF)?[ \\t]*', (m) => !blockScan(m.input).marks.has(m.index)),
        MARKER_LINE_CONTINUATION,
        DEFINITION_LIST_ENTRY,  // `:: term` / `:  definition` (carve-grammars#91)
        // A marker after a block inside the list (an item, a fence) ended the entry.
        DESCRIPTION_MARKER,
        abbreviationOnDescription('[ \\t]+'),
        SNIPPET_DEFINITION, // {$name}: value - column 0, top level only
        FOOTNOTE_DEF,      // Must be before REFERENCE_DEF
        ABBREVIATION_DEF,  // Must be before REFERENCE_DEF (*[ABBR]: vs [ref]:)
        ABBREVIATION_ON_MARKER_LINE,
        REFERENCE_DEF,

        // Inline elements (order matters - more specific first)
        INLINE_FOOTNOTE,   // ^[content] - before FOOTNOTE_REF ([^label])
        FOOTNOTE_REF,
        IMAGE,             // Must be before LINK (starts with !)
        REFERENCE_IMAGE,   // ![alt][ref] and ![alt][] - before REFERENCE_LINK
        SPAN,              // Must be before LINK ([text]{attr} vs [text](url))
        REFERENCE_LINK,    // Must be before LINK ([text][ref] vs [text](url))
        CITATION,          // Must be after SPAN/REF_LINK (no (url)/[ref]/{attr} tail)
        CODE_CALLOUT,      // <n> callout markers
        INLINE_EXTENSION,  // :name[content] - before SYMBOL and LINK
        SYMBOL,            // :name: shortcodes
        LINK,
        AUTOLINK,
        EMAIL_AUTOLINK,
        INCLUDE_DIRECTIVE, // {{ path }} - before MENTION/TAG, which claim its selector
        RAW_FORMAT,        // {=html} - must be before INSERT/DELETE braces
        INSERT,            // {+text+}
        DELETE,            // {-text-}
        BLOCK_COMMENT,     // %%% fence - before LINE_COMMENT
        BLOCK_COMMENT_ON_MARKER_LINE,  // `- %%%` - the marker is left to the list rules
        UNCLOSED_COMMENT_ON_MARKER_LINE,
        UNCLOSED_BLOCK_COMMENT,        // a column-0 `%%%` run with no closer: to the end
        CONTAINER_COMMENT_FENCE,       // an unclosed `%%%` run in a container: to the end of it
        UNTERMINATED_BLOCK_COMMENT,    // a `%%%` run with no closer - AFTER both fences
        DELIMITED_COMMENT, // {% ... %}
        LINE_COMMENT,      // %% to end of line
        TRAILING_PERCENT_RUN,
        CRITIC_COMMENT,    // {# ... #} - must be before ATTRIBUTE
        MENTION,
        CROSS_REF,         // </#id> - before TAG, which claims the `#id`
        TAG,
        HIGHLIGHT,         // =text=
        SUBSCRIPT,         // ,text,
        SUPERSCRIPT,       // ^text^
        BOLD_ITALIC,       // the combined opener - before STRONG and EMPHASIS
        STRONG,
        EMPHASIS,          // /text/
        UNDERLINE,         // _text_
        STRIKETHROUGH,     // ~text~
        MATH_DISPLAY,      // $$`...` - before $`...` and inline code
        MATH_INLINE,       // $`...` - before inline code (leading $)
        LITERAL_INLINE,    // !`...` - before inline code (leading !)
        INLINE_CODE,       // `code` at any fence width
        FORCED_STRONG,
        FORCED_EMPHASIS,
        FORCED_UNDERLINE,
        FORCED_STRIKE,
        FORCED_HIGHLIGHT,
        {
            begin: new RegExp('(?<!\\\\)(?:\\\\\\\\)*\\\\\\[(?=(?:[^\\[\\]\\\\\\n]|\\\\.)*\\]\\{[ \\t]*(?:' + ATTR_ITEM + '(?:[ \\t]+' + ATTR_ITEM + ')*[ \\t]*)?\\})'),
            end: new RegExp('\\](?:\\{[ \\t]*(?:' + ATTR_ITEM + '(?:[ \\t]+' + ATTR_ITEM + ')*[ \\t]*)?\\})?'),
            relevance: 0,
            contains: [ESCAPE, STRONG, EMPHASIS, INLINE_CODE],
        },
        ATTRIBUTE_EMPTY,
        SPAN_ATTRIBUTE,
        ATTRIBUTE,
        ESCAPE,
        HARD_BREAK,
        REFUSED_SHAFT, comparisonAfterArrow, OPERATOR_TEXT, TYPOGRAPHY,        // dashes/arrows - after the structural rules
    ];

    // A term's lazy lines and a description's body read as a paragraph does;
    // a reference definition there still registers.
    // A description body collects abbreviation definitions, on its `: ` line too (carve-grammars#842).
    DEFINITION_LIST_ENTRY.contains.push(ABBREVIATION_DEF, abbreviationOnDescription('[ \\t]*'), FOOTNOTE_DEF, REFERENCE_DEF, ...CONTAINS.slice(CONTAINS.indexOf(INLINE_FOOTNOTE)));
    FOOTNOTE_DEF.contains.push(...CONTAINS.slice(CONTAINS.indexOf(INLINE_FOOTNOTE)));
    // A fence in a description or note runs to its own end.
    // The container rules read those behind a marker; one rule per column would cost each backtick.
    const ON_MARKER_LINE = new Set([...CODE_BLOCK_ON_MARKER_LINE, ...RAW_BLOCK_ON_MARKER_LINE]);
    DEFINITION_LIST_ENTRY.contains.unshift(...CONTAINS.slice(CONTAINS.indexOf(CODE_BLOCK), CONTAINS.indexOf(LONE_CODE_FENCE)).filter((mode) => !ON_MARKER_LINE.has(mode)), BLOCKQUOTE, MARKER_BELOW_ENTRY, PLUS_ATTACH[0]);
    FOOTNOTE_DEF.contains.unshift(CONTAINER_FENCE_ON_MARKER_LINE, BLOCKQUOTE);
    for (const body of [DEFINITION_LIST_ENTRY, FOOTNOTE_DEF]) body.contains.unshift(...ROWS_ON_MARKER_LINE);
    // A comment block hides line-block lines too (C2-B-109, C2-B-111), but a
    // line comment there is text (C2-B-135).
    LINE_BLOCK.contains = [BLOCK_COMMENT, UNCLOSED_BLOCK_COMMENT, ...CONTAINS.slice(CONTAINS.indexOf(INLINE_FOOTNOTE))
        .filter((mode) => !(mode.className === 'comment' && /%%(?!%)|%\{3,\}/.test(mode.begin?.source ?? '') && !mode.begin.source.includes('\\{%')))];
    LINE_BLOCK_ON_MARKER_LINE.contains = [LINE_BLOCK_MARKER_LINE_CLOSER, ...LINE_BLOCK.contains];

    // A div's body holds the full top-level mode list, abbreviation definitions
    // included (markup-carve/carve#4874, carve-grammars#852), minus the
    // bare opener, which BARE_FENCE_LINE stands in for. DIV_BLOCK is in that
    // list, so a div nests in a div.
    const IN_CONTAINER = CONTAINS
        .filter((mode) => !LATER_METADATA.includes(mode) && mode !== SNIPPET_DEFINITION)
        .map((mode) => (mode === BARE_DIV_BLOCK ? BARE_FENCE_LINE : mode));
    DIV_BLOCK.contains = [DIV_OPENER_ATTRIBUTES, ...IN_CONTAINER];
    BARE_DIV_BLOCK.contains = IN_CONTAINER;

    // A composite figure's body is the div body MINUS FIGURE_GROUP_BLOCK (PART 9
    // §4c: GROUPS DO NOT NEST - a bare `::: figure` inside an open group is a
    // generic container at any depth, corpus 318-composite-figures-9). Dropping
    // the mode is what makes the inner opener fall to the div mode, which is
    // exactly the generic reading the clause asks for.
    //
    // The div reached from here is DIV_BLOCK_IN_GROUP rather than DIV_BLOCK, so
    // the exclusion survives a level of nesting: DIV_BLOCK still offers
    // FIGURE_GROUP_BLOCK (a bare opener inside a `::: note` IS a group - only a
    // group suppresses one), and this variant does not, so
    // `::: figure` > `::: note` > `::: figure` reads generic too.
    //
    // RESIDUAL, written down rather than left to be rediscovered: a bare opener
    // reached through a LIST ITEM or a BLOCKQUOTE inside a group is matched by
    // the top-level modes again, so it over-colours as a group there. That is
    // the same block-context limit every mode in this file has (see the
    // indented-block-openers note in the module docblock); tree-sitter-carve is
    // where a real container model lives.
    const IN_GROUP = IN_CONTAINER
        .filter((mode) => mode !== FIGURE_GROUP_BLOCK && mode !== FIGURE_GROUP_ON_MARKER_LINE)
        .map((mode) => {
            if (mode === DIV_BLOCK) return DIV_BLOCK_IN_GROUP;
            if (mode === DIV_ON_MARKER_LINE) return DIV_ON_MARKER_LINE_IN_GROUP;
            return mode;
        });
    FIGURE_GROUP_BLOCK.contains = [DIV_OPENER_ATTRIBUTES, ...IN_GROUP];
    DIV_BLOCK_IN_GROUP.contains = [DIV_OPENER_ATTRIBUTES, ...IN_GROUP];

    // A marker-line container's body is the line-start one's, led by its closer.
    DIV_ON_MARKER_LINE.contains = [DIV_MARKER_LINE_CLOSER, DIV_OPENER_ATTRIBUTES, ...IN_CONTAINER];
    FIGURE_GROUP_ON_MARKER_LINE.contains = [FIGURE_GROUP_MARKER_LINE_CLOSER, DIV_OPENER_ATTRIBUTES, ...IN_GROUP];
    DIV_ON_MARKER_LINE_IN_GROUP.contains = [DIV_IN_GROUP_MARKER_LINE_CLOSER, DIV_OPENER_ATTRIBUTES, ...IN_GROUP];

    // Every inline list that reads a tag reads an unattached block as one atom
    // first: after the attached-block rules, before a sink that takes a lone `{`.
    {
        const attached = [ATTRIBUTE, ATTRIBUTE_EMPTY, SPAN_ATTRIBUTE];
        const tagish = [TAG, HEADING_TAG, MENTION];
        const braceSink = (mode) => mode && !mode.className && mode.begin instanceof RegExp && mode.begin.source.startsWith('\\{(?=(');
        const seen = new Set();
        const visit = (mode) => {
            if (!mode || typeof mode !== 'object' || seen.has(mode)) return;
            seen.add(mode);
            for (const child of [].concat(mode.contains || [], mode.starts || [], mode.variants || [])) visit(child);
            const list = mode.contains;
            if (!Array.isArray(list) || list.includes(ATTRIBUTE_UNATTACHED) || !list.some((m) => tagish.includes(m))) return;
            const last = Math.max(...attached.map((m) => list.indexOf(m)));
            const first = list.findIndex((m) => tagish.includes(m) || braceSink(m));
            list.splice(last >= 0 ? last + 1 : first, 0, BROKEN_BLOCK, ATTRIBUTE_UNATTACHED);
        };
        CONTAINS.forEach(visit);
        visit({ contains: CONTAINS });
    }
    // C2-I-024: a line comment takes every closer on its line, so a form whose
    // closing line holds a comment ahead of the closer stays open there.
    {
        const span = '(?<!`)(`{1,16})(?!`)(?:[^\\n`]|(?!(?<!`)\\1(?!`))`)*(?<!`)\\1(?!`)';
        const lone = '(?<!`)(`{1,16})(?!`)(?![^\\n]*?(?<!`)\\2(?!`))';
        const commentOnLine = RegExp('^(?:[ \\t>]*%%|(?:[^\\n`\\\\]|\\\\[^\\n]|' + span + '|' + lone + ')*?[ \\t]%%)');
        const takenByComment = (input, from, to) => {
            const head = input.slice(from, to);
            return commentOnLine.test(head.slice(head.lastIndexOf('\n') + 1));
        };
        const labelEnd = (input, from) => {
            let depth = 0;
            // Bounded like the label patterns, so a run of open brackets stays linear.
            for (let i = from, stop = Math.min(input.length, from + 2048); i < stop && input[i] !== '\n'; i++) {
                if (input[i] === '\\') i++;
                else if (input[i] === '[') depth++;
                else if (input[i] === ']' && --depth === 0) return i;
            }
            return -1;
        };
        // A link's or span's label is inline content, an image's alt text is not;
        // a reference label behind either is (C2-I-077).
        const labelTaken = (input, index, altText) => {
            const open = input.indexOf('[', index);
            const close = open < 0 ? -1 : labelEnd(input, open);
            if (close < 0) return false;
            if (!altText && takenByComment(input, open, close)) return true;
            if (input[close + 1] !== '[') return false;
            const second = labelEnd(input, close + 1);
            return second >= 0 && takenByComment(input, close + 1, second);
        };
        const gate = (mode, label) => {
            const before = mode['on:begin'];
            const end = mode.end && new RegExp(mode.end.source, 'gm');
            mode['on:begin'] = (m, resp) => {
                // The mode's own check first: the comment check below scans to the closer.
                before?.(m, resp);
                if (resp.isMatchIgnored) return;
                let taken;
                if (label) taken = labelTaken(m.input, m.index, label === 'alt');
                else if (!end) taken = takenByComment(m.input, m.index, m.index + m[0].length);
                else {
                    end.lastIndex = m.index + m[0].length;
                    const closer = end.exec(m.input);
                    taken = takenByComment(m.input, m.index, closer ? closer.index : m.index);
                }
                if (taken) resp.ignoreMatch();
            };
        };
        [STRONG, EMPHASIS, UNDERLINE, BOLD_ITALIC, HIGHLIGHT, SUBSCRIPT, SUPERSCRIPT, STRIKETHROUGH, INSERT, DELETE,
            FORCED_STRONG, FORCED_EMPHASIS, FORCED_UNDERLINE, FORCED_STRIKE, FORCED_HIGHLIGHT, INLINE_FOOTNOTE].forEach((mode) => gate(mode));
        [LINK, REFERENCE_LINK, SPAN, INLINE_EXTENSION].forEach((mode) => gate(mode, 'label'));
        [IMAGE, REFERENCE_IMAGE].forEach((mode) => gate(mode, 'alt'));
        // The plain shape, a comment in the first label, fails in the regex:
        // each refused begin costs highlight.js a new matcher on first use.
        for (const mode of [LINK, REFERENCE_LINK, SPAN, INLINE_EXTENSION, INLINE_FOOTNOTE]) {
            mode.begin = RegExp('(?=[\\[:^])(?![^\\[\\n]{0,64}\\[[^\\[\\]`\\n]{0,512}?[ \\t]%%)(?:' + mode.begin.source + ')');
        }
    }
    // C2-B-024: a quote marker, a term, an attribute line or an include directive
    // directly under paragraph text is a lazy line of that paragraph.
    {
        const lazy = (input, index) => {
            // Only white space may stand before it on its line. Reading back to
            // the first other character, not slicing from the line start,
            // keeps a long line of directives linear (#988).
            let at = index;
            while (at > 0 && input[at - 1] !== '\n') {
                if (input[at - 1].trim() !== '') return false;
                at--;
            }
            return blockScan(input).textLines.has(at);
        };
        let quoteIsText = false;
        BLOCKQUOTE['on:begin'] = (m, resp) => {
            quoteIsText = !blockScan(m.input).marks.has(m.index + m[0].length - 1);
            if (quoteIsText) resp.ignoreMatch();
        };
        for (const row of ROWS_IN_QUOTE) {
            row['on:begin'] = (m, resp) => {
                if (quoteIsText || !isRow(m)) resp.ignoreMatch();
            };
        }
        const validLeafLabel = (m) => {
            const lineEnd = m.input.indexOf('\n', m.index);
            return LEAF_LABEL_LINE.test(m.input.slice(m.index + m[0].length, lineEnd < 0 ? undefined : lineEnd));
        };
        LEAF_EXTENSION['on:begin'] = (m, resp) => {
            if (!validLeafLabel(m)) { resp.ignoreMatch(); return; }
            m.rule.scope = lazy(m.input, m.index) ? undefined : 'function';
        };
        LEAF_EXTENSION_ON_MARKER_LINE['on:begin'] = (m, resp) => {
            if (!validLeafLabel(m)) resp.ignoreMatch();
        };
        const ATTRIBUTE_LINE = CONTAINS.find((mode) => mode.className === 'attr' && mode.begin?.source?.startsWith('(?:(?=\\{)(?<=(?:^(?<![^\\r\\n])|\\n))'));
        const LOOSE_DESCRIPTION = CONTAINS.find((mode) => mode.className === 'punctuation' && mode.begin?.source === '^(?<![^\\r\\n])([ \\t]*)(?=:):(?= (?![ \\t]*$(?![^\\r\\n])))');
        // The common shape, a column-0 text line right above, is refused in the
        // regex: every ignoreMatch makes highlight.js build another matcher.
        const TEXT_ABOVE = '^(?!\\uFEFF?(?:#{1,6}(?: |$)|={1,6} |`{3,}|(?:\\*{3,}|-{3,}|_{3,})[ \\t]*$|\\[\\^?[^\\]\\r\\n]+\\]:|\\*\\[|\\^ |\\+[ \\t]*$))'
            + '(?!\\uFEFF?(?:>[ \\t]*)+\\r?$)\\uFEFF?[^ \\t\\r\\n:%|{][^\\r\\n]*\\r?\\n';
        // `ahead` opens on a line start where it allows blanks: scanning a run of
        // blanks from each of its positions is quadratic.
        const refuse = (mode, ahead, above) => {
            mode.begin = RegExp('(?=' + ahead + ')(?<!' + above + ')(?:' + mode.begin.source + ')');
        };
        refuse(ATTRIBUTE_LINE, '\\{', TEXT_ABOVE);
        refuse(INCLUDE_DIRECTIVE, '\\{\\{', TEXT_ABOVE + '[ \\t]*');
        refuse(DEFINITION_LIST_ENTRY, '^[ \\t]*::', TEXT_ABOVE);
        refuse(LOOSE_DESCRIPTION, '^[ \\t]*:', TEXT_ABOVE + '::[^\\r\\n]*\\r?\\n');
        for (const mode of [DEFINITION_LIST_ENTRY, INCLUDE_DIRECTIVE, ATTRIBUTE_LINE, LOOSE_DESCRIPTION]) {
            const before = mode['on:begin'];
            mode['on:begin'] = (m, resp) => {
                const isText = mode === INCLUDE_DIRECTIVE
                    ? blockScan(m.input).textLines.has(lineStartBefore(m.input, m.index)) : lazy(m.input, m.index);
                if (isText) return resp.ignoreMatch();
                return before?.(m, resp);
            };
        }
    }
    // A quoted line holds the inline set a heading does (C2-B-147). Each mode
    // ends with the quote line, so no span carries the next line's `>` (C2-B-001).
    {
        const lineBound = (mode) => (mode.end ? { ...mode, endsWithParent: true } : mode);
        // An unpaired delimiter stays in the quote buffer without a flush.
        const inline = [ESCAPE, ...ONE_LINE_VERBATIM, RAW_FORMAT, DELIMITED_COMMENT, LINE_COMMENT, ATTRIBUTE_EMPTY,
            SPAN_ATTRIBUTE, ATTRIBUTE, BROKEN_BLOCK, ATTRIBUTE_UNATTACHED, CROSS_REF, TAG, SYMBOL, ...LINE_INLINE]
            .map((mode) => mode === LINE_INLINE[0] ? { ...mode, skip: true } : lineBound(mode));
        const sink = BLOCKQUOTE.contains.findIndex((mode) => !mode.className && mode.begin === ESCAPE.begin);
        BLOCKQUOTE.contains.splice(sink, 0, ...inline);
        const content = BLOCKQUOTE.contains.find((mode) => mode.contains?.some((child) => child.begin?.source === '(?<=[ \\t])%%'));
        content.contains.push(...inline.slice(ONE_LINE_VERBATIM.length + 4));
        // The offsets of the runs that no escape, comment or code span of their quoted line takes.
        const freeRuns = (input, start) => {
            const end = (input.indexOf('\n', start) + 1 || input.length + 1) - 1;
            const last = new Map();
            for (const run of input.slice(start, end).matchAll(/`+/g)) last.set(run[0].length, start + run.index);
            const free = new Set();
            const unclosed = new Set();
            const token = /\\.|\{%|\{#(?![\w-][^{}]*\})|`+/gs;
            token.lastIndex = start;
            for (let part; (part = token.exec(input)) && part.index < end;) {
                const [text] = part;
                if (text[0] === '\\') continue;
                if (text[0] === '{') {
                    if (unclosed.has(text)) continue;
                    const close = input.indexOf(text[1] + '}', token.lastIndex);
                    if (close === -1 || leavesText(input, part.index, close)) unclosed.add(text);
                    else token.lastIndex = close + 2;
                } else if (last.get(text.length) > part.index) {
                    const closer = RegExp('(?<!`)' + text + '(?!`)', 'g');
                    closer.lastIndex = token.lastIndex;
                    token.lastIndex = closer.exec(input).index + text.length;
                } else free.add(part.index);
            }
            return { input, start, end, free };
        };
        let runs = {};
        const isFree = (input, at) => {
            if (runs.input !== input || at < runs.start || at > runs.end) runs = freeRuns(input, lineStartBefore(input, at));
            return runs.free.has(at);
        };
        // Code that goes on in lazy lines holds the quote open with it.
        BLOCKQUOTE.contains.push(...[MATH_DISPLAY, MATH_INLINE, LITERAL_INLINE, INLINE_CODE]
            .map((mode) => ({
                ...mode,
                'on:begin': (m, resp) => {
                    // A fence run in text: the span takes the quote markers on its lines, as a fence does.
                    if (isFree(m.input, m.index + m[0].length - widthOf(m[0]))) runOpener(endsText)(m, resp);
                    else resp.ignoreMatch();
                    if (widthOf(m[0]) > 2) return;
                    // In a line that goes on with a text the run may be the closer of one above.
                    if (!resp.isMatchIgnored && blockScan(m.input).textLines.has(lineStartBefore(m.input, m.index))) resp.ignoreMatch();
                },
            })));
        // Rows in a list or quote keep the attributes, tags and symbols their lines have.
        for (const row of [...ROWS_ON_MARKER_LINE, ...ROWS_IN_QUOTE]) {
            row.contains.splice(row.contains.indexOf(CELL_INLINE[0]), 0, RAW_FORMAT, DELIMITED_COMMENT, ATTRIBUTE_EMPTY,
                SPAN_ATTRIBUTE, ATTRIBUTE, BROKEN_BLOCK, ATTRIBUTE_UNATTACHED, TAG, SYMBOL);
        }
        for (const row of ROWS_IN_QUOTE) row.contains = row.contains.map(lineBound);
    }

    // A definition's value reads as a quoted line's text does, bounded by its
    // line. Every inline list reads a use: ahead of the include directive, or
    // first where there is none (no other rule opens on `{{`).
    {
        const lineBound = (mode) => (mode.end ? { ...mode, endsWithParent: true } : mode);
        SNIPPET_DEFINITION.contains = [ESCAPE, ...ONE_LINE_VERBATIM, RAW_FORMAT, DELIMITED_COMMENT, LINE_COMMENT, ATTRIBUTE_EMPTY,
            SPAN_ATTRIBUTE, ATTRIBUTE, BROKEN_BLOCK, ATTRIBUTE_UNATTACHED, CROSS_REF, TAG, SYMBOL, ...LINE_INLINE].map(lineBound);
        const inline = [INCLUDE_DIRECTIVE, STRONG, EMPHASIS, INLINE_CODE, LINK];
        const isInline = (mode) => inline.some((known) => mode === known || (mode.begin && mode.begin === known.begin));
        const seen = new Set();
        const visit = (mode) => {
            if (!mode || typeof mode !== 'object' || seen.has(mode)) return;
            seen.add(mode);
            for (const child of [].concat(mode.contains ?? [], mode.variants ?? [], mode.starts ?? [])) visit(child);
            const list = mode.contains;
            if (!Array.isArray(list) || list.includes(SNIPPET_USE) || !list.some((child) => child && typeof child === 'object' && isInline(child))) return;
            const at = list.findIndex((child) => child === INCLUDE_DIRECTIVE || child?.begin === INCLUDE_DIRECTIVE.begin);
            list.splice(at === -1 ? 0 : at, 0, SNIPPET_USE, SNIPPET_USE_BLOCKS);
        };
        visit({ contains: CONTAINS });
    }

    // A refused begin resumes on the rules after it, which may find nothing for
    // the rest of the document; a line break stops that scan at the line. Only
    // resume matchers carry it: in the full matcher it would end every scan at
    // the line and cost one more scan per line (isolateResumeMatchers).
    CONTAINS.push({ begin: /\n/, relevance: 0, resumeStop: true });

    // A word-only bare span in a quote has no child mode to enter. Match it
    // as one token before its general begin/end mode, which handles nesting.
    for (let i = BLOCKQUOTE.contains.length - 1; i >= 0; i--) {
        const mode = BLOCKQUOTE.contains[i];
        if (!mode?.bareDelimiter) continue;
        BLOCKQUOTE.contains.splice(i, 0, {
            className: mode.className,
            match: new RegExp(mode.begin.source + '[A-Za-z0-9]{1,4096}' + mode.bareCloser.source),
            relevance: mode.relevance,
            ...(mode.bareSpanOf01 ? { bareSpanOf01: true } : {}),
        });
    }

    return {
        // `crv` is the canonical file extension, and every surface this package
        // ships answers it (tests/lib/aliases.js). `registerLanguage` registers
        // the definition's own aliases, so listing it here is the whole
        // registration. No casing variant belongs in this list: highlight.js
        // lowercases both what it stores and what `getLanguage` is asked for,
        // so `Carve` already resolves and a second spelling would be dead.
        name: 'Carve',
        aliases: ['carve', 'crv'],
        case_insensitive: false,
        contains: CONTAINS,
    };
    };
}));
