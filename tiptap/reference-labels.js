import { Decoration } from '@tiptap/pm/view';

// C2-H-144 through C2-H-148, keep-case. Every reversed smart glyph except ™
// spells only ASCII punctuation, so it joins the same separator run.
function slug(text) {
    const value = text.normalize('NFC')
        .replace(/[\u00ad\u200b-\u200d\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu, '')
        .replaceAll('™', '(tm)')
        .replace(/[«±»–—‘’‚“”„‟…←→↔⇐⇒⇔≠≤≥\x00-\x2f\x3a-\x40\x5b-\x60\x7b-\x7f]+/gu, '-')
        .replace(/^-|-$/g, '') || 's';
    return /^\p{N}/u.test(value) ? 's-' + value : value;
}

const SNIPPET_DEPTH = 16;
const SNIPPET_NODES = 100_000;
const DERIVED_BYTES = 1_000_000;
const utf8 = new TextEncoder();
/** What a retained node holds that stands nowhere in the text. */
const UNSEEN = new Set(['snippet_definition', 'citation_definition', 'link_reference_definition', 'abbreviation_def', 'frontmatter', 'comment', 'critic_comment']);
const partsOf = (node) => node.pairs?.flatMap(({ base, annotation }) => [...base, ...annotation]) ?? node.children ?? [];

/** The fields that a copy drops: positions, the id, and what the parser resolved (C2-N-092). */
const DROPPED = new Set(['pos', 'segments', 'id', 'expansion']);
const TARGET = new Set(['href', 'src', 'title']);

/** The nodes and the cost of a copy of `value` (C2-N-094). */
function measure(value, size = { nodes: 0, cost: 0 }) {
    if (typeof value === 'string') size.cost += utf8.encode(value).length;
    if (value === null || typeof value !== 'object') return size;
    if (!Array.isArray(value) && typeof value.type === 'string') {
        size.nodes++;
        size.cost += 32;
    }
    for (const [key, item] of Object.entries(value)) {
        if (!DROPPED.has(key) && !(TARGET.has(key) && value.key !== undefined)) measure(item, size);
    }
    return size;
}

/** The snippet definitions of a document, which its uses copy (C2-N-090 to C2-N-094). */
class Snippets {
    definitions = new Map();
    open = [];

    /** A new pass over the document. Its size stands in for the length of the source, which the editor does not have. */
    start(doc) {
        this.nodes = SNIPPET_NODES;
        this.cost = Math.max(DERIVED_BYTES, 8 * doc.content.size);
    }

    add(definition) {
        if (this.definitions.has(definition.name)) return;
        const { children = [], attrs } = definition;
        const copy = measure(children);
        const wrapped = (type) => measure({ type, attrs }, { ...copy });
        this.definitions.set(definition.name, { children, inline: attrs ? wrapped('span') : copy, block: wrapped('paragraph') });
    }

    /** Calls `visit` with the copy that `name` stands for, or returns false where a use stays as written. */
    use({ name, mode }, visit) {
        const definition = this.definitions.get(name);
        const size = definition?.[mode === 'block' ? 'block' : 'inline'];
        if (!size || this.open.includes(name) || this.open.length >= SNIPPET_DEPTH ||
            size.nodes > this.nodes || size.cost > this.cost) return false;
        this.nodes -= size.nodes;
        this.cost -= size.cost;
        this.open.push(name);
        visit(definition.children);
        this.open.pop();
        return true;
    }
}

/** The plain text of a node of the document tree (C2-H-143). */
function treeText(node, snippets) {
    switch (node.type) {
        case 'image': return node.alt ?? '';
        case 'soft_break': case 'hard_break': return ' ';
        case 'abbreviation': return node.key;
        case 'mention': return '@' + node.target;
        case 'tag': return '#' + node.name;
        case 'autolink': return node.text ?? node.href;
        case 'non_breaking_space': return '\u00a0';
        case 'ruby': return node.pairs.map(({ base, annotation }) => `${childText(base, snippets)}(${childText(annotation, snippets)})`).join('');
        case 'comment': case 'raw_inline': case 'critic_comment': case 'symbol': case 'citation_group':
        case 'footnote_ref': case 'inline_footnote': case 'xref': return '';
        case 'inline_extension': return node.name === 'index' ? '' : childText(partsOf(node), snippets);
        case 'snippet_use': {
            let text = `{{ $${node.name} }}`;
            snippets.use(node, (children) => { text = childText(children, snippets); });
            return text;
        }
        default: return node.glyph ?? node.value ?? childText(partsOf(node), snippets);
    }
}

function childText(nodes, snippets) {
    return nodes.map((node) => treeText(node, snippets)).join('');
}

function inlineText(node, snippets) {
    if (node.marks.some((mark) => mark.type.name === 'carveInlineFootnote' ||
        (mark.type.name === 'carveInlineExtension' && mark.attrs.carve?.name === 'index'))) return '';
    if (node.isText) return node.text;
    switch (node.type.name) {
        case 'image': return node.attrs.alt ?? '';
        case 'carveMath': return node.attrs.value ?? '';
        case 'hardBreak': case 'carveSoftBreak': return ' ';
        case 'carveInline': return treeText(node.attrs.carve ?? {}, snippets);
        default: return '';
    }
}

function headingLabels(headings, taken, snippets) {
    const labels = new Map();
    const counts = new Map();
    for (const node of headings) {
        let text = '';
        node.forEach((child) => { text += inlineText(child, snippets); });
        let id = node.attrs.carve?.attrs?.id;
        if (!id) {
            const base = slug(text);
            let number = counts.get(base) ?? 1;
            id = base;
            while (taken.has(id)) id = base + '-' + ++number;
            counts.set(base, number);
            taken.add(id);
        }
        if (!labels.has(id)) labels.set(id, text.trim().replace(/\s+/gu, ' '));
    }
    return labels;
}

function decorate(node, pos, attrs) {
    return Decoration.node(pos, pos + node.nodeSize, attrs);
}

// The panels of a numbered group share its number (C2-H-095).
function labelPanels(group, label, labels) {
    let count = 0;
    group.forEach((child) => {
        if (child.type.name !== 'carveCaptioned' && child.type.name !== 'table') return;
        const panel = child.type.name === 'table' ? child : child.firstChild;
        const id = panel.attrs.carve?.attrs?.id;
        let suffix = '';
        for (let n = ++count; n > 0; n = Math.floor((n - 1) / 26)) {
            suffix = String.fromCharCode(97 + (n - 1) % 26) + suffix;
        }
        if (id && !labels.has(id)) labels.set(id, label + suffix);
    });
}

// Visit the owner's caption immediately, before its nested figures open.
function numberCaption({ node, pos }, counts, labels, decorations, numbers, snippets) {
    const caption = node.lastChild;
    if (caption?.type.name !== 'carveCaption') return;
    const start = pos + node.nodeSize - caption.nodeSize;
    const id = node.firstChild.attrs.carve?.attrs?.id;
    let numbered = false;
    caption.forEach((paragraph, offset) => {
        if (numbered || !paragraph.isTextblock) return;
        let prefix = '';
        paragraph.forEach((child, at) => {
            if (numbered) return;
            if (child.attrs.carve?.type !== 'caption_number') {
                prefix += inlineText(child, snippets);
                return;
            }
            numbered = true;
            const key = prefix.trimEnd();
            const number = (counts.get(key) ?? 0) + 1;
            counts.set(key, number);
            decorations.push(decorate(child, start + offset + 1 + at, { 'data-caption-number': String(number) }));
            numbers?.set(child, number);
            const label = (key + ' ' + number).trim();
            if (id && !labels.has(id)) labels.set(id, label);
            if (node.firstChild.type.name === 'carveFigureGroup') labelPanels(node.firstChild, label, labels);
        });
    });
}

/** Numbers the notes of the body first, then those inside each note, note by note (C2-H-087). */
class Notes {
    definitions = new Map();
    numbers = new Map();
    bodies = [];

    constructor(decorations, snippets) {
        this.decorations = decorations;
        this.snippets = snippets;
    }

    /** The number of the note `key`, which its first reference gives it. */
    numberOf(key) {
        const definition = this.definitions.get(key);
        if (definition && !this.numbers.has(key)) {
            this.numbers.set(key, this.bodies.push((visit) => this.scan(definition.node, definition.pos + 1, visit)));
        }
        return this.numbers.get(key);
    }

    reference(node, pos) {
        const { key } = node.attrs;
        const number = this.numberOf(key);
        this.decorations.push(decorate(node, pos, number
            ? { 'data-number': String(number) }
            : { 'data-number': '[^' + key + ']', class: 'is-unresolved' }));
    }

    /** Counts the notes in nodes of the document tree, which the editor keeps whole in one node. */
    retained(nodes) {
        this.count(this.found(nodes));
    }

    /** The keys of the notes in `nodes`, with a list for an inline note: its snippets expand inside the ones around it. */
    found(nodes, out = []) {
        for (const node of nodes) {
            if (UNSEEN.has(node.type)) continue;
            if (node.type === 'footnote_ref') out.push(node.key);
            else if (node.type === 'inline_footnote') out.push(this.found(partsOf(node)));
            else if (node.type === 'snippet_use') this.snippets.use(node, (children) => this.found(children, out));
            else this.found(partsOf(node), out);
        }
        return out;
    }

    count(found) {
        for (const note of found) {
            if (Array.isArray(note)) this.bodies.push(() => this.count(note));
            else this.numberOf(note);
        }
    }

    inline(items, inNote = false) {
        let previous;
        let body;
        for (const item of items) {
            const { node, pos } = item;
            const note = inNote ? undefined : node.marks.find((mark) => mark.type.name === 'carveInlineFootnote');
            if (note) {
                if (!previous?.eq(note)) {
                    const own = body = [];
                    this.bodies.push(() => this.inline(own, true));
                }
                body.push(item);
            } else if (node.type.name === 'carveFootnoteRef') {
                this.reference(node, pos);
            } else if (node.type.name === 'carveInline' && node.attrs.carve) {
                this.retained([node.attrs.carve]);
            }
            previous = note;
        }
    }

    scan(root, start, visit) {
        root.descendants((node, pos, parent) => {
            if (node.type.name === 'carveFootnote') return false;
            visit(node, start + pos, parent);
            if (node.type.name === 'carveBlock' && node.attrs.carve) this.retained([node.attrs.carve]);
            if (!node.isTextblock) return;
            const items = [];
            node.forEach((child, offset) => { items.push({ node: child, pos: start + pos + 1 + offset }); });
            this.inline(items);
            return false;
        });
    }

    number(doc, visit) {
        this.scan(doc, 0, visit);
        // The iteration includes the notes first referenced in an earlier one.
        for (const body of this.bodies) body(visit);
    }
}

// The caption numbers as the editor shows them, by caption number node.
export function displayedCaptionNumbers(doc) {
    const numbers = new Map();
    labelDecorations(doc, numbers);
    // A number mark without a number, as in a panel's caption, shows as it is written.
    doc.descendants(node => {
        if (node.attrs.carve?.type === 'caption_number' && !numbers.has(node)) numbers.set(node, '#');
    });
    return numbers;
}

export function labelDecorations(doc, numbers = null) {
    const decorations = [];
    const taken = new Set();
    const headings = [];
    const figures = [];
    const references = [];
    const snippets = new Snippets();
    const notes = new Notes(decorations, snippets);
    doc.descendants((node, pos) => {
        const data = node.attrs.carve;
        if (data?.attrs?.id) taken.add(data.attrs.id);
        for (const mark of node.marks) {
            const id = mark.attrs.carve?.attrs?.id;
            if (id) taken.add(id);
        }
        if (data?.type === 'snippet_definition') snippets.add(data);
        if (data?.type === 'xref') references.push({ node, pos });
        if (node.type.name === 'carveFootnote' && !notes.definitions.has(data?.key)) {
            notes.definitions.set(data?.key, { node, pos });
        }
    });
    snippets.start(doc);
    notes.number(doc, (node, pos, parent) => {
        if (node.type.name === 'heading') headings.push(node);
        if (node.type.name === 'carveCaptioned' && parent.type.name !== 'carveFigureGroup') figures.push({ node, pos });
    });
    snippets.start(doc);
    const labels = headingLabels(headings, taken, snippets);
    const counts = new Map();
    for (const figure of figures) numberCaption(figure, counts, labels, decorations, numbers, snippets);
    const normalized = new Map();
    for (const [id, label] of labels) {
        const key = id.normalize('NFC');
        if (!normalized.has(key)) normalized.set(key, label);
    }
    for (const { node, pos } of references) {
        const { key } = node.attrs.carve;
        const label = normalized.get(key?.normalize('NFC'));
        decorations.push(decorate(node, pos, label !== undefined
            ? { 'data-label': label }
            : { 'data-label': '</#' + key + '>', class: 'is-unresolved' }));
    }

    return decorations;
}
