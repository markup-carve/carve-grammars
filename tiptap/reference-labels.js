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

function inlineText(node) {
    if (node.marks.some((mark) => mark.type.name === 'carveInlineFootnote' ||
        (mark.type.name === 'carveInlineExtension' && mark.attrs.carve?.name === 'index'))) return '';
    if (node.isText) return node.text;
    const data = node.attrs.carve;
    switch (node.type.name) {
        case 'image': return node.attrs.alt ?? '';
        case 'carveMath': return node.attrs.value ?? '';
        case 'hardBreak': case 'carveSoftBreak': return ' ';
        case 'carveInline':
            if (data?.type === 'abbreviation') return data.key;
            if (data?.type === 'mention') return '@' + data.target;
            if (data?.type === 'tag') return '#' + data.name;
            if (data?.type === 'autolink') return data.text ?? data.href;
            if (['comment', 'raw_inline', 'critic_comment', 'symbol', 'citation_group'].includes(data?.type)) return '';
            if (data?.type === 'non_breaking_space') return '\u00a0';
            return data?.glyph ?? data?.value ?? '';
        default: return '';
    }
}

function headingLabels(headings, taken) {
    const labels = new Map();
    const counts = new Map();
    for (const node of headings) {
        let text = '';
        node.forEach((child) => { text += inlineText(child); });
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
function numberCaption({ node, pos }, counts, labels, decorations, numbers) {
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
                prefix += inlineText(child);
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

class Notes {
    definitions = new Map();
    numbers = new Map();
    count = 0;

    constructor(decorations) {
        this.decorations = decorations;
    }

    reference(node, pos) {
        const { key } = node.attrs;
        if (this.definitions.has(key) && !this.numbers.has(key)) this.numbers.set(key, ++this.count);
        const number = this.numbers.get(key);
        this.decorations.push(decorate(node, pos, number
            ? { 'data-number': String(number) }
            : { 'data-number': '[^' + key + ']', class: 'is-unresolved' }));
    }

    scan(root, start, visit) {
        root.descendants((node, pos, parent) => {
            if (node.type.name === 'carveFootnote') return false;
            visit(node, start + pos, parent);
            if (!node.isTextblock) return;
            let previous;
            node.forEach((child, offset) => {
                const note = child.marks.find((mark) => mark.type.name === 'carveInlineFootnote');
                if (note && !previous?.eq(note)) this.count++;
                if (child.attrs.carve?.type === 'inline_footnote') this.count++;
                previous = note;
                if (child.type.name === 'carveFootnoteRef') this.reference(child, start + pos + 1 + offset);
            });
            return false;
        });
    }

    number(doc, visit) {
        this.scan(doc, 0, visit);
        // Map iteration includes references discovered in earlier definitions.
        for (const key of this.numbers.keys()) {
            const { node, pos } = this.definitions.get(key);
            this.scan(node, pos + 1, visit);
        }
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
    const notes = new Notes(decorations);
    doc.descendants((node, pos) => {
        const data = node.attrs.carve;
        if (data?.attrs?.id) taken.add(data.attrs.id);
        for (const mark of node.marks) {
            const id = mark.attrs.carve?.attrs?.id;
            if (id) taken.add(id);
        }
        if (data?.type === 'xref') references.push({ node, pos });
        if (node.type.name === 'carveFootnote' && !notes.definitions.has(data?.key)) {
            notes.definitions.set(data?.key, { node, pos });
        }
    });
    notes.number(doc, (node, pos, parent) => {
        if (node.type.name === 'heading') headings.push(node);
        if (node.type.name === 'carveCaptioned' && parent.type.name !== 'carveFigureGroup') figures.push({ node, pos });
    });
    const labels = headingLabels(headings, taken);
    const counts = new Map();
    for (const figure of figures) numberCaption(figure, counts, labels, decorations, numbers);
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
