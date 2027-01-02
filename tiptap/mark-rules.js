import { Extension, InputRule, PasteRule, getMarksBetween, markPasteRule } from '@tiptap/core';
import { Mark } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';

/** The marks typed and pasted with Carve 0.2 spellings (C2-I-043, C2-I-046), by delimiter character. */
const BARE = new Map([['*', 'bold'], ['/', 'italic']]);
const BRACED = new Map([
    ['*', 'bold'], ['/', 'italic'], ['_', 'underline'], ['~', 'strike'], ['=', 'highlight'],
    ['^', 'superscript'], [',', 'subscript'], ['+', 'carveInsert'], ['-', 'carveDelete'],
]);

/** The stock marks whose Markdown input and paste rules (`**x**`, `_x_`, `~~x~~`, `==x==`) the kit replaces. */
export const CARVE_RULED_MARKS = ['bold', 'italic', 'underline', 'strike', 'highlight', 'subscript', 'superscript'];

const WORD = /[\p{L}\p{N}]/u;
const WHOLE = /[\p{M}︀-️‍]/u;
const isWord = (char) => char !== undefined && WORD.test(char);
// The start and the end of the content are whitespace, and so is a no-break space (C2-I-047, C2-I-048).
const isSpace = (char) => char === undefined || char === ' ' || char === '\t' || char === '\n' || char === ' ';

/**
 * The delimited spans of plain text, paired as C2-I-047 to C2-I-053 pair them: escapes and code spans are
 * text, a bare `*` or `/` opens and closes by its neighbors, a run of two is text, and a bare span with its
 * own delimiter between two word characters does not form. Each span is `{ from, to, open, close, mark }`.
 */
export function carveMarkSpans(text) {
    const chars = Array.from(text);
    const offsets = [];
    let offset = 0;
    for (const char of chars) {
        offsets.push(offset);
        offset += char.length;
    }
    offsets.push(offset);
    const masked = new Uint8Array(chars.length);
    // `next` skips masked runs, so nested braced spans mask each character once.
    const next = Int32Array.from({ length: chars.length + 1 }, (_, index) => index);
    const unmasked = (index) => {
        while (next[index] !== index) index = next[index] = next[next[index]];
        return index;
    };
    const mask = (from, to) => {
        for (let index = unmasked(from); index < to; index = unmasked(index)) {
            masked[index] = 1;
            next[index] = index + 1;
        }
    };
    const stack = [];
    // Open entries per kind: a closer looks down the stack only when one of its kind is there, and a found
    // entry drops everything above it, so the pairing stays linear.
    const open = new Map();
    const key = (braced, char) => (braced ? `{${char}` : char);
    const push = (entry) => {
        stack.push(entry);
        open.set(key(entry.braced, entry.char), (open.get(key(entry.braced, entry.char)) ?? 0) + 1);
    };
    const nearest = (braced, char) => {
        if (!open.get(key(braced, char))) return undefined;
        for (let index = stack.length - 1; ; index--) if (stack[index].braced === braced && stack[index].char === char) return { ...stack[index], index };
    };
    const drop = (entry) => {
        for (let index = entry.index; index < stack.length; index++) open.set(key(stack[index].braced, stack[index].char), open.get(key(stack[index].braced, stack[index].char)) - 1);
        stack.length = entry.index;
    };
    const inside = ownMarks(chars);
    const spans = [];
    // The end of the last braced opener or closer: its mark is not part of a bare run after it.
    let token = -1;
    const close = (at, entry, closeLength) => {
        drop(entry);
        const end = at + closeLength;
        if (!entry.braced && ownMarkInside(inside.get(entry.char), masked, entry.at + 1, at)) return;
        spans.push({ from: offsets[entry.at], to: offsets[end], open: entry.braced ? 2 : 1, close: closeLength, mark: entry.mark });
        if (entry.braced) mask(entry.at, end);
    };
    for (let at = 0; at < chars.length; at++) {
        const char = chars[at];
        if (char === '\\') {
            at++;
            continue;
        }
        if (char === '`') {
            const end = codeSpanEnd(chars, at);
            if (end > at) {
                mask(at, end);
                at = end - 1;
                continue;
            }
            while (chars[at + 1] === '`') at++;
            continue;
        }
        if (WHOLE.test(chars[at + 1] ?? '')) continue;
        if (BRACED.has(char) && chars[at + 1] === '}') {
            const entry = nearest(true, char);
            if (entry !== undefined) {
                // An empty braced span is text.
                if (entry.at + 2 < at) close(at, entry, 2);
                else drop(entry);
                at++;
                token = at + 1;
                continue;
            }
        }
        if (char === '{' && BRACED.has(chars[at + 1]) && !WHOLE.test(chars[at + 2] ?? '')) {
            push({ at, char: chars[at + 1], mark: BRACED.get(chars[at + 1]), braced: true });
            at++;
            token = at + 1;
            continue;
        }
        if (!BARE.has(char)) continue;
        const before = token === at && chars[at - 1] === char ? '{' : chars[at - 1];
        const after = chars[at + 1];
        // C2-I-049: a run of two or more of one delimiter is text.
        if (before === char || after === char) {
            while (chars[at + 1] === char) at++;
            continue;
        }
        const entry = nearest(false, char);
        if (entry !== undefined && !isSpace(before) && !isWord(after)) {
            close(at, entry, 1);
            continue;
        }
        if (!isWord(before) && !isSpace(after)) push({ at, char, mark: BARE.get(char), braced: false });
    }
    return spans.sort((a, b) => a.from - b.from || b.to - a.to);
}

/** The index after the code span opened by the backtick run at `at`, or `at` when the run does not close. */
function codeSpanEnd(chars, at) {
    let size = 0;
    while (chars[at + size] === '`') size++;
    for (let index = at + size; index < chars.length;) {
        if (chars[index] !== '`') {
            index++;
            continue;
        }
        let run = 0;
        while (chars[index + run] === '`') run++;
        if (run === size) return index + run;
        index += run;
    }
    return at;
}

/** The code spans of plain text, each `{ from, to, value }` (C2-I-014 to C2-I-016). */
function codeSpans(text) {
    const spans = [];
    for (let at = 0; at < text.length; at++) {
        if (text[at] === '\\') {
            at++;
            continue;
        }
        if (text[at] !== '`') continue;
        const end = codeSpanEnd(text, at);
        let size = 1;
        while (text[at + size] === '`') size++;
        if (end > at) spans.push({ from: at, to: end, value: text.slice(at + size, end - size).replace(/^ (?=`)|(?<=`) $/g, '') });
        at = Math.max(end, at + size) - 1;
    }
    return spans;
}

/** Per bare delimiter, the indexes where it stands between two word characters, in order. */
function ownMarks(chars) {
    const out = new Map([...BARE.keys()].map((char) => [char, []]));
    for (let index = 1; index < chars.length - 1; index++) {
        if (BARE.has(chars[index]) && isWord(chars[index - 1]) && isWord(chars[index + 1])) out.get(chars[index]).push(index);
    }
    return out;
}

/** C2-I-053: the span's own content, outside atoms and braced spans, holds its delimiter between two word characters. */
function ownMarkInside(indexes, masked, from, to) {
    let low = 0;
    let high = indexes.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (indexes[middle] < from) low = middle + 1;
        else high = middle;
    }
    for (let at = low; at < indexes.length && indexes[at] < to; at++) if (!masked[indexes[at]]) return true;
    return false;
}

/** The marks of the text character at `pos`. */
function marksAt(doc, pos) {
    return doc.nodeAt(pos)?.marks ?? [];
}

function applySpan(state, range, span, closer, schema) {
    const type = schema.marks[span.mark];
    if (type === undefined) return false;
    // A delimiter inside code is content, also code another paste rule marked first.
    const blocked = getMarksBetween(range.from, range.to, state.doc).some((item) => item.mark.type.spec.code ||
        item.mark.type.excluded.find((excluded) => excluded === type && excluded !== item.mark.type));
    if (blocked) return false;
    // Tiptap 2 runs an input rule before the typed closer is in the document.
    const close = state.doc.textBetween(range.to - span.close, range.to) === closer ? span.close : span.close - 1;
    const end = range.to - close;
    // An opener inside text an earlier rule marked is that span's content, not a new opener.
    if (end - range.from > span.open && !Mark.sameSet(marksAt(state.doc, range.from), marksAt(state.doc, end - 1))) return false;
    const { tr } = state;
    tr.delete(end, range.to);
    tr.delete(range.from, range.from + span.open);
    tr.addMark(range.from, end - span.open, type.create());
    tr.removeStoredMark(type);
    return true;
}

/** The form of the clipboard that ProseMirror read for the paste in progress, by view: `html` or `text`. */
const forms = new WeakMap();
export const pasteForm = (view) => forms.get(view);

/** Notes that form until the paste is in the document. ProseMirror before 1.41 does not tell `transformPasted`. */
const notePasteForm = () => {
    const note = (view, form) => {
        forms.set(view, form);
        // A handler can end the paste without a change.
        queueMicrotask(() => forms.delete(view));
    };
    return new Plugin({
        // A drop focuses the editor first, which updates the view too.
        view: () => ({ update: (view, before) => { if (view.state.doc !== before.doc) forms.delete(view); } }),
        props: {
            transformPastedHTML(html, view) {
                note(view, 'html');
                return html;
            },
            transformPastedText(text, _plain, view) {
                note(view, 'text');
                return text;
            },
        },
    });
};

/**
 * Whether what is pasted has its formatting, so that a `*` or `/` in it is a character. VS Code copies source as HTML
 * too, and an insertion with `applyPasteRules` is no paste.
 */
function isFormatted(editor, { pasteEvent, dropEvent }) {
    const types = Array.from((pasteEvent?.clipboardData ?? dropEvent?.dataTransfer)?.types ?? []);
    return pasteForm(editor.view) === 'html' && !types.includes('vscode-editor-data');
}

/** Input and paste rules that type and paste marks the way Carve 0.2 spells them. */
export const CarveMarkRules = Extension.create({
    name: 'carveMarkRules',
    // Before the stock Code rule, so a delimiter inside a pasted code span is read as code.
    priority: 101,
    addInputRules() {
        const schema = this.editor.schema;
        return [new InputRule({
            find: (text) => {
                const span = carveMarkSpans(text).findLast((item) => item.to === text.length);
                return span === undefined ? null : { index: span.from, text: text.slice(span.from), data: span };
            },
            handler: ({ state, range, match }) => (applySpan(state, range, match.data, match[0].slice(-match.data.close), schema) ? undefined : null),
        })];
    },
    addProseMirrorPlugins: () => [notePasteForm()],
    addPasteRules() {
        const { editor, editor: { schema } } = this;
        return [new PasteRule({
            find: (text) => carveMarkSpans(text).map((span) => ({ index: span.from, text: text.slice(span.from, span.to), data: span })),
            handler: ({ state, range, match, ...events }) => {
                if (!isFormatted(editor, events)) applySpan(state, range, match.data, match[0].slice(-match.data.close), schema);
            },
        })];
    },
});

/** The Code mark with a paste rule for plain text that reads code spans as Carve does. */
export function withCodePasteRule(code) {
    return code.extend({
        addPasteRules() {
            const { editor } = this;
            const rule = markPasteRule({
                find: (text) => codeSpans(text).map(({ from, to, value }) => ({ index: from, text: text.slice(from, to), replaceWith: value })),
                type: this.type,
            });
            return [new PasteRule({
                find: rule.find,
                handler: (props) => (isFormatted(editor, props) ? null : rule.handler(props)),
            })];
        },
    });
}

/** The paste rules of a Link, which find addresses, without the addresses in code spans. */
export function outsideCode(rules) {
    return rules.map((rule) => (typeof rule.find !== 'function' ? rule : new PasteRule({
        find: (text, event) => {
            let read = '';
            let last = 0;
            for (const { from, to } of codeSpans(text)) {
                read += text.slice(last, from) + ' '.repeat(to - from);
                last = to;
            }
            return rule.find(read + text.slice(last), event);
        },
        handler: rule.handler,
    })));
}

/** `extension` without its own input and paste rules. */
export function withoutMarkdownRules(extension) {
    return CARVE_RULED_MARKS.includes(extension.name) ? extension.extend({ addInputRules: () => [], addPasteRules: () => [] }) : extension;
}
