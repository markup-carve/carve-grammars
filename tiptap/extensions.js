import { CarveDecorations } from './editor-decorations.js';
import { withLinkInsertion } from './link-command.js';
import { dropEditedCounts, WRITTEN_COLSPAN } from './table-columns.js';
import { withTableCommands } from './table-commands.js';
import { htmlText, readCarve } from './one-line.js';
import { Extension, extensions, InputRule, Mark, Node } from '@tiptap/core';
import { DOMSerializer, Fragment } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Mapping } from '@tiptap/pm/transform';
import StarterKit from '@tiptap/starter-kit';
import Code from '@tiptap/extension-code';
import CodeBlock from '@tiptap/extension-code-block';
import Highlight from '@tiptap/extension-highlight';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import * as TableModule from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import BulletList from '@tiptap/extension-bullet-list';
import OrderedList from '@tiptap/extension-ordered-list';
import ListItem from '@tiptap/extension-list-item';
import { CarveMarkRules, outsideCode, withCodePasteRule, withoutMarkdownRules } from './mark-rules.js';
import { CarveBlockCommands } from './block-commands.js';
import { CarveEditRepairs, CarveEditingRules, CarvePasteFallback } from './editing-rules.js';
import { withCarveToggle } from './list-toggle.js';
import { resolveLabels } from './labels.js';
import { CarveWrapperRules } from './wrapper-rules.js';
import { carveDivView } from './panel-bar.js';
import { DEFAULT_FRONTMATTER_FIELDS, frontmatterView } from './frontmatter-view.js';
import { migrateProseMirrorJson } from './migrate.js';
import { CarveFieldFocus, focusSource, sourceText, sourceView } from './source-view.js';

// Tiptap 3 exports Table by name only, Tiptap 2 only as the default.
const Table = TableModule.Table ?? Reflect.get(TableModule, 'default');

const htmlMarks = new WeakMap();

/** The number of loaded cells and marks of a row element that the kit wrote. */
function markCount(row) {
    if (!row) return 0;
    if (!htmlMarks.has(row)) {
        const pattern = readCarve(row)?.$spanPattern;
        htmlMarks.set(row, Array.isArray(pattern) ? pattern.length : 0);
    }
    return htmlMarks.get(row);
}

/**
 * The `colspan` of a pasted or loaded cell element, at most 1,000 as the HTML Standard says: the editor builds an entry
 * per column. A loaded row may have more marks.
 */
function htmlColspan(element) {
    const count = Number.parseInt(element.getAttribute('colspan') ?? '', 10);
    if (!(count > 1)) return 1;
    return count > WRITTEN_COLSPAN ? Math.min(count, Math.max(WRITTEN_COLSPAN, markCount(element.closest('tr')))) : count;
}

function withColspanLimit(cell) {
    return cell.extend({
        addAttributes() {
            const attributes = this.parent?.() ?? {};
            return { ...attributes, colspan: { ...attributes.colspan, parseHTML: htmlColspan } };
        },
    });
}

/** The `carve` attribute: tree fields the editor does not own. Not copied when a node is split. */
const carveAttribute = {
    default: null,
    keepOnSplit: false,
    parseHTML: readCarve,
    renderHTML: (attributes) => {
        const carve = attributes.carve;
        if (carve === null || carve === undefined) return {};
        const out = { 'data-carve': JSON.stringify(carve) };
        if (typeof carve.task?.mark === 'string') out['data-task-state'] = carve.task.mark;
        const classes = carve.attrs?.classes;
        if (Array.isArray(classes) && classes.length > 0) out.class = classes.join(' ');
        return out;
    },
};

const STOCK_TYPES = [
    'doc', 'paragraph', 'heading', 'blockquote', 'codeBlock', 'horizontalRule', 'bulletList', 'orderedList', 'listItem',
    'taskList', 'taskItem', 'hardBreak', 'image', 'table', 'tableRow', 'tableCell', 'tableHeader',
    'bold', 'italic', 'underline', 'strike', 'highlight', 'subscript', 'superscript', 'code', 'link',
];

/** Adds the `carve` attribute to stock nodes and every mark in the editor schema. */
const stock = extensions.Commands.config.addCommands();

export const CarveAttributes = Extension.create({
    name: 'carveAttributes',
    addGlobalAttributes() {
        // Tiptap 2 needs explicit type names; Tiptap 3 also accepts the `marks` group.
        const marks = this.extensions.filter((extension) => extension.type === 'mark').map((extension) => extension.name);
        return [{ types: [...new Set([...STOCK_TYPES, ...marks])], attributes: { carve: carveAttribute } }];
    },
    onBeforeCreate() {
        this.editor.options.content = migrateProseMirrorJson(this.editor.options.content);
    },
    addProseMirrorPlugins: () => [new Plugin({ appendTransaction: dropEditedCounts })],
    addCommands() {
        return {
            setContent: (content, ...rest) => (props) => {
                // Tiptap 3 inserts over the whole document, which may be one selected block.
                props.tr.setMeta('carveReplacesDocument', true);
                try {
                    return stock.setContent(migrateProseMirrorJson(content), ...rest)(props);
                } finally {
                    props.tr.setMeta('carveReplacesDocument', false);
                }
            },
            // Tiptap 2 clears every mark; Tiptap 3 honors clearable: false. Keep tree metadata in both.
            unsetAllMarks: (options = {}) => ({ tr, dispatch, editor }) => {
                if (tr.selection.empty || !dispatch) return true;
                const keep = new Set(options.ignoreClearable === true ? [] : [...(editor.extensionManager.nonClearableMarks ?? []), 'carveTextData']);
                for (const range of tr.selection.ranges) {
                    for (const mark of Object.values(editor.schema.marks)) {
                        if (!keep.has(mark.name)) tr.removeMark(range.$from.pos, range.$to.pos, mark);
                    }
                }
                return true;
            },
            // `setContent` keeps the attributes of the current doc node, which hold the document's own fields.
            // Built on the transaction, since Tiptap 2 and 3 disagree on `setContent`'s second argument.
            setCarveContent: (content, options = {}) => ({ tr, dispatch, editor }) => {
                const doc = editor.schema.nodeFromJSON(migrateProseMirrorJson(content));
                if (dispatch) {
                    tr.replaceWith(0, tr.doc.content.size, doc.content).setDocAttribute('carve', doc.attrs.carve ?? null);
                    tr.setMeta('carveSetContent', true);
                    // Tiptap clears a document that was fully selected and has no text, also one just loaded.
                    tr.setMeta('preventClearDocument', true);
                    if (options.emitUpdate === false) tr.setMeta('preventUpdate', true);
                }
                return true;
            },
        };
    },
});

// The kit's own HTML is parsed above the stock rules (priority 50), which claim every <p>, <pre>, <del>, <sup>.
const OWN = 60;
// Stock textblock rules that keep spaces when the HTML is the kit's own: above the stock rule, below OWN.
const KIT_TEXT = 55;

const KIT_MARKUP = '[data-carve], [data-carve-type], [data-carve-soft-break]';
const kitRoots = new WeakMap();

/** Whether `element` was parsed from HTML that carries the kit's markup, which keeps text whitespace as the tree has it. */
function inKitHtml(element) {
    let root = element;
    while (root.parentNode) root = root.parentNode;
    let kit = kitRoots.get(root);
    if (kit === undefined) {
        kit = typeof root.querySelector === 'function' && root.querySelector(KIT_MARKUP) !== null;
        // A live document changes; a parsed HTML string does not.
        if (root.nodeType !== 9) kitRoots.set(root, kit);
    }
    return kit;
}

/**
 * `extension` with a copy of each parse rule that keeps the text of the kit's own HTML as written (#1039).
 * HTML from elsewhere still collapses its source indentation.
 */
function withKitWhitespace(extension) {
    return extension.extend({
        parseHTML() {
            const rules = this.parent?.() ?? [];
            return [
                ...rules.map((rule) => ({
                    ...rule,
                    priority: KIT_TEXT,
                    preserveWhitespace: 'full',
                    getAttrs: (element) => (inKitHtml(element) ? (rule.getAttrs ? rule.getAttrs(element) : rule.attrs ?? null) : false),
                })),
                ...rules,
            ];
        },
    });
}

function carveAttributes(extra = {}) {
    return () => ({ carve: carveAttribute, ...extra });
}

function plainAttribute(name, fallback = null) {
    return {
        default: fallback,
        parseHTML: (element) => element.getAttribute(`data-${name}`) ?? fallback,
        renderHTML: (attributes) => (attributes[name] === null || attributes[name] === undefined ? {} : { [`data-${name}`]: String(attributes[name]) }),
    };
}

function containerNode(name, treeType, { content = 'block+', group = 'block', tag = 'div', extra = {}, className, dataOf } = {}) {
    return Node.create({
        name,
        ...(group ? { group } : {}),
        content,
        defining: true,
        addAttributes: carveAttributes(extra),
        parseHTML: () => [{ tag: `${tag}[data-carve-type="${treeType}"]`, priority: OWN }],
        renderHTML: ({ HTMLAttributes, node }) => [tag, {
            ...HTMLAttributes,
            ...dataOf?.(node),
            'data-carve-type': treeType,
            class: [className ?? `carve-${treeType.replace(/_/g, '-')}`, HTMLAttributes.class].filter(Boolean).join(' '),
        }, 0],
    });
}

function textblockNode(name, treeType, { group = 'block', tag = 'p' } = {}) {
    return Node.create({
        name,
        ...(group ? { group } : {}),
        content: 'inline*',
        addAttributes: carveAttributes(),
        parseHTML: () => [{ tag: `${tag}[data-carve-type="${treeType}"]`, preserveWhitespace: 'full', priority: OWN }],
        renderHTML: ({ HTMLAttributes }) => [tag, { ...HTMLAttributes, 'data-carve-type': treeType }, 0],
    });
}

/** Tiptap drops a text of only a line feed (and two spaces) from the HTML it reads, so an attribute has it too. */
const droppedText = (text) => (/^\n(?:\s\s)?$/.test(text) ? { 'data-carve-value': text } : {});

/** A block that readers do not see. Its text is an attribute, edited in a field (see source-view.js). */
function sourceNode(name, treeType, label) {
    const className = `carve-${treeType.replace(/_/g, '-')}`;
    return Node.create({
        name,
        // Enter on the selected block goes into its field before an item around it splits.
        priority: 150,
        group: 'block',
        atom: true,
        selectable: true,
        addOptions: () => ({ labels: {} }),
        addAttributes: carveAttributes({ value: { default: '', validate: 'string', parseHTML: (element) => element.getAttribute('data-carve-value') ?? htmlText(element), rendered: false } }),
        // Makes the text the node's `textContent`, as it was while it was content.
        extendNodeSchema: (extension) => (extension.name === name ? { leafText: sourceText } : {}),
        parseHTML: () => [{ tag: `pre[data-carve-type="${treeType}"]`, priority: OWN }],
        renderHTML: ({ HTMLAttributes, node }) => ['pre', { ...HTMLAttributes, ...droppedText(sourceText(node)), 'data-carve-type': treeType, class: [className, HTMLAttributes.class].filter(Boolean).join(' ') }, ['code', sourceText(node)]],
        renderText: ({ node }) => sourceText(node),
        addNodeView() {
            return sourceView(className, resolveLabels(this.options.labels)[label], treeType);
        },
        addKeyboardShortcuts() {
            const enter = () => this.editor.state.selection.node?.type === this.type && focusSource(this.editor);
            return { Enter: enter, 'Shift-Enter': enter, 'Mod-Enter': enter };
        },
    });
}

const MEDIA = 'img, [data-carve-type="math"]';

/** Whether an HTML paragraph holds one image or formula and otherwise only what may follow it in a figure. */
function holdsMedia(element) {
    return element.querySelectorAll(MEDIA).length === 1 && !element.querySelector('a, strong, em')
        && [...element.childNodes].every((child) => (child.nodeType === 3 ? !child.textContent.trim() : child.matches?.(`${MEDIA}, [data-carve-soft-break], [data-carve-type="inline"]`)));
}

function inlineMark(name, treeType, tag = 'span') {
    return Mark.create({
        name,
        addAttributes: carveAttributes(),
        parseHTML: () => [{ tag: `${tag}[data-carve-type="${treeType}"]`, priority: OWN }],
        renderHTML: ({ HTMLAttributes }) => [tag, { ...HTMLAttributes, 'data-carve-type': treeType }, 0],
    });
}

/** A short text standing for an atom in the editor. */
function atomLabel(node) {
    if (node === null || typeof node !== 'object') return '';
    for (const key of ['glyph', 'value', 'text', 'raw', 'label', 'target', 'name', 'key', 'href', 'path']) {
        if (typeof node[key] === 'string' && node[key] !== '') return node[key];
    }
    if (node.type === 'soft_break') return ' ';
    if (node.type === 'non_breaking_space') return ' ';
    return node.type ?? '';
}

export const CarveDiv = containerNode('carveDiv', 'div', { content: 'carveTitle? block+' }).extend({
    addOptions: () => ({ labels: {} }),
    addNodeView() {
        const labels = resolveLabels(this.options.labels);
        return (props) => carveDivView(props, labels);
    },
});
export const CarveAdmonition = containerNode('carveAdmonition', 'admonition', {
    content: 'carveTitle? block+',
    extra: { kind: plainAttribute('kind', 'note') },
});
export const CarveDirective = containerNode('carveDirective', 'directive', { content: 'carveTitle? block+' });
export const CarveSection = containerNode('carveSection', 'section', { tag: 'section' });
export const CarveFigureGroup = containerNode('carveFigureGroup', 'figure_group', { tag: 'figure' });
export const CarveBlockExtension = containerNode('carveBlockExtension', 'block_extension');
export const CarveFootnote = containerNode('carveFootnote', 'footnote', {
    tag: 'aside',
    dataOf: (node) => (typeof node.attrs.carve?.key === 'string' ? { 'data-key': node.attrs.carve.key } : {}),
});
export const CarveCaption = containerNode('carveCaption', 'caption', { group: '', tag: 'figcaption' });
/** A block with its caption: the tree keeps the caption as a field of the block. */
export const CarveCaptioned = containerNode('carveCaptioned', 'captioned', { content: '(block | carveMedia) carveCaption', tag: 'figure' });
/**
 * The line of a figure with its image or display formula and the comment lines after it. It takes no text and no marks.
 * The medium is optional only so that ProseMirror never fills in an empty image; the figure rules remove a line without one.
 */
export const CarveMedia = textblockNode('carveMedia', 'media', { group: '' }).extend({
    content: 'carveMedium? (carveSoftBreak | carveInline)*',
    marks: '',
    parseHTML: () => [
        { tag: 'p[data-carve-type="media"]', priority: OWN },
        // The HTML of 0.2.8 and earlier has a plain paragraph there.
        { tag: 'p', context: 'carveCaptioned/', priority: OWN, getAttrs: (element) => (holdsMedia(element) ? null : false) },
    ],
});
export const CarveDefinitionList = containerNode('carveDefinitionList', 'definition_list', {
    content: '(carveDefinitionTerm | carveDefinitionDescription | carveComment)+',
    tag: 'dl',
});
export const CarveDefinitionTerm = textblockNode('carveDefinitionTerm', 'definition_term', { group: '', tag: 'dt' });
export const CarveDefinitionDescription = containerNode('carveDefinitionDescription', 'definition_description', { group: '', tag: 'dd' });
export const CarveLineBlock = containerNode('carveLineBlock', 'line_block', { content: '(carveLine | carveComment)+' });
export const CarveLine = textblockNode('carveLine', 'line', { group: '' });
export const CarveTitle = textblockNode('carveTitle', 'title', { group: '', tag: 'div' });
export const CarveCitationDefinition = textblockNode('carveCitationDefinition', 'citation_definition');
export const CarveComment = sourceNode('carveComment', 'comment', 'comment');
export const CarveRawBlock = sourceNode('carveRawBlock', 'raw_block', 'rawBlock');
/** Configured with `fields`: the quick fields shown above the frontmatter text (see frontmatter-view.js). */
export const CarveFrontmatter = sourceNode('carveFrontmatter', 'frontmatter', 'frontmatter').extend({
    addOptions: () => ({ fields: DEFAULT_FRONTMATTER_FIELDS, labels: {} }),
    addNodeView() {
        return frontmatterView(this.options.fields, resolveLabels(this.options.labels));
    },
});

/** Any block the kit has no editable node for, kept whole. */
export const CarveBlock = Node.create({
    name: 'carveBlock',
    group: 'block',
    atom: true,
    selectable: true,
    addAttributes: carveAttributes(),
    parseHTML: () => [{ tag: 'div[data-carve-type="block"]', priority: OWN }],
    renderHTML: ({ HTMLAttributes, node }) => ['div', {
        ...HTMLAttributes,
        'data-carve-type': 'block',
        class: `carve-block carve-block-${String(node.attrs.carve?.type ?? '').replace(/_/g, '-')}`,
    }, atomLabel(node.attrs.carve)],
});

/** Any inline the kit has no editable node or mark for, kept whole. */
export const CarveInline = Node.create({
    name: 'carveInline',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: carveAttributes(),
    parseHTML: () => [{ tag: 'span[data-carve-type="inline"]', priority: OWN }],
    renderHTML: ({ HTMLAttributes, node }) => ['span', {
        ...HTMLAttributes,
        'data-carve-type': 'inline',
        class: `carve-inline carve-inline-${String(node.attrs.carve?.type ?? '').replace(/_/g, '-')}`,
    }, atomLabel(node.attrs.carve)],
    renderText: ({ node }) => atomLabel(node.attrs.carve),
});

/**
 * A source line end inside a paragraph (`soft_break`), shown and copied as the space HTML shows. Not a text "\n":
 * ProseMirror turns that into a space on the next edit or paste next to it (carve#6268).
 */
export const CarveSoftBreak = Node.create({
    name: 'carveSoftBreak',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: false,
    addAttributes: carveAttributes(),
    // `leafText` is what ProseMirror's own text paths (textContent, the clipboard's text/plain) use.
    extendNodeSchema: (extension) => (extension.name === 'carveSoftBreak' ? { leafText: () => ' ' } : {}),
    parseHTML: () => [{ tag: 'span[data-carve-soft-break]', priority: OWN }],
    renderHTML: ({ HTMLAttributes }) => ['span', { ...HTMLAttributes, 'data-carve-soft-break': '' }, ' '],
    renderText: () => ' ',
    addProseMirrorPlugins: () => [new Plugin({ appendTransaction: strandedSoftBreaksDropped })],
});

/**
 * A split at a line boundary (Enter, or a block inserted there) strands a soft break at the edge of a
 * textblock, where a line feed has no source spelling; inside a mark it would come back as a spelled
 * edge break (`{*\nx*}`). A break is stranded only when the neighbour it had on that side still exists
 * but now sits in another textblock: a deleted neighbour (`[a\nb](u)` without `a`), a break already at
 * an edge and a replaced document keep theirs, which a link can spell (`[\nx](u)`).
 */
function strandedSoftBreaksDropped(transactions, old, state) {
    if (!transactions.some((tr) => tr.docChanged)) return null;
    const mapping = new Mapping();
    for (const tr of transactions) mapping.appendMapping(tr.mapping);
    const inverse = mapping.invert();
    const doomed = [];
    state.doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        const edges = [];
        if (node.firstChild?.type.name === 'carveSoftBreak') edges.push([pos + 1, -1]);
        if (node.lastChild?.type.name === 'carveSoftBreak' && node.childCount > 1) edges.push([pos + node.content.size, 1]);
        for (const [at, side] of edges) {
            const was = inverse.mapResult(at, 1);
            if (was.deleted || old.doc.nodeAt(was.pos)?.type.name !== 'carveSoftBreak') continue;
            const $was = old.doc.resolve(was.pos);
            // The old neighbour on the outer side: the node before a leading break, after a trailing one.
            const neighbour = side < 0 ? $was.nodeBefore : old.doc.resolve(was.pos + 1).nodeAfter;
            if (neighbour === null || !$was.parent.isTextblock) continue;
            const edge = side < 0 ? was.pos : was.pos + 1;
            const moved = mapping.mapResult(edge, side);
            if (moved.deleted) continue;
            const $now = state.doc.resolve(moved.pos);
            if ($now.parent.isTextblock && $now.start() !== pos + 1) doomed.push(at);
        }
        return false;
    });
    if (doomed.length === 0) return null;
    const tr = state.tr;
    for (const at of doomed.sort((x, y) => y - x)) tr.delete(at, at + 1);
    return tr;
}

export const CarveMath = Node.create({
    name: 'carveMath',
    group: 'inline carveMedium',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: carveAttributes({
        value: plainAttribute('value', ''),
        display: {
            default: false,
            parseHTML: (element) => element.getAttribute('data-display') === 'true',
            renderHTML: (attributes) => ({ 'data-display': attributes.display ? 'true' : 'false' }),
        },
    }),
    parseHTML: () => [{ tag: 'span[data-carve-type="math"]', priority: OWN }],
    renderHTML: ({ HTMLAttributes, node }) => ['span', { ...HTMLAttributes, 'data-carve-type': 'math', class: 'carve-math' }, node.attrs.value],
    renderText: ({ node }) => node.attrs.value,
});

export const CarveFootnoteRef = Node.create({
    name: 'carveFootnoteRef',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: carveAttributes({ key: plainAttribute('key', '') }),
    parseHTML: () => [{ tag: 'sup[data-carve-type="footnote_ref"]', priority: OWN }],
    // Shown as the HTML target shows a reference, a superscript label; the source spelling is for renderText.
    renderHTML: ({ HTMLAttributes, node }) => ['sup', { ...HTMLAttributes, 'data-carve-type': 'footnote_ref', class: 'carve-footnote-ref', title: `[^${node.attrs.key}]` }, String(node.attrs.key)],
    renderText: ({ node }) => `[^${node.attrs.key}]`,
});

export const CarveInsert = inlineMark('carveInsert', 'insert', 'ins');
export const CarveDelete = inlineMark('carveDelete', 'delete', 'del');
export const CarveSmallCaps = inlineMark('carveSmallCaps', 'small_caps');
export const CarveSpan = inlineMark('carveSpan', 'span');
export const CarveInlineFootnote = inlineMark('carveInlineFootnote', 'inline_footnote');
export const CarveInlineExtension = inlineMark('carveInlineExtension', 'inline_extension');

/** Opaque fields of a text node, which ProseMirror text nodes cannot hold as attributes. */
export const CarveTextData = Mark.create({
    name: 'carveTextData',
    inclusive: false,
    clearable: false,
    addAttributes: () => ({ carve: carveAttribute }),
    parseHTML: () => [{ tag: 'span[data-carve-type="text-data"]', priority: OWN }],
    renderHTML: ({ HTMLAttributes }) => ['span', { ...HTMLAttributes, 'data-carve-type': 'text-data' }, 0],
});

export const CARVE_NODES = [
    CarveDiv, CarveAdmonition, CarveDirective, CarveSection, CarveFigureGroup, CarveBlockExtension, CarveFootnote,
    CarveCaption, CarveCaptioned, CarveMedia, CarveDefinitionList, CarveDefinitionTerm, CarveDefinitionDescription, CarveLineBlock,
    CarveLine, CarveTitle, CarveCitationDefinition, CarveComment, CarveRawBlock, CarveFrontmatter, CarveBlock,
    CarveInline, CarveSoftBreak, CarveMath, CarveFootnoteRef,
];
export const CARVE_MARKS = [CarveInsert, CarveDelete, CarveSmallCaps, CarveSpan, CarveInlineFootnote, CarveInlineExtension, CarveTextData];

/**
 * A link or image with no destination (an unresolved reference, a denied URL) renders no href or src,
 * which the stock rules do not parse.
 */
function withoutDestination(extension, tag, attribute) {
    return extension.extend({
        parseHTML() {
            return [
                ...(this.parent?.() ?? []),
                { tag: `${tag}[data-carve]`, getAttrs: (element) => (element.getAttribute(attribute) ? false : { [attribute]: null }) },
            ];
        },
    });
}
const renderedView = ({ node }) => DOMSerializer.renderSpec(document, node.type.spec.toDOM(node));
/** Tiptap reads an HTML attribute like `001` as a number unless it has its own reader. */
const asText = (name, attribute) => ({ ...attribute, parseHTML: (element) => element.getAttribute(name) });

const CarveLink = withoutDestination(Link, 'a', 'href').extend({
    addAttributes() {
        const { title, ...attributes } = this.parent();
        // The Link of Tiptap 2 has no title.
        return title === undefined ? attributes : { ...attributes, title: asText('title', title) };
    },
    addPasteRules() {
        const rules = this.parent?.() ?? [];
        // A Markdown link's own text can be code.
        return this.options.markdownLinks ? rules : outsideCode(rules);
    },
});
const CarveImage = withoutDestination(Image, 'img', 'src').extend({
    group() {
        return this.options.inline ? 'inline carveMedium' : 'block';
    },
    addOptions() {
        return { ...this.parent?.(), resolveSrc: null };
    },
    addAttributes() {
        const { alt, title, ...attributes } = this.parent();
        return {
            ...attributes,
            alt: asText('alt', alt),
            title: asText('title', title),
            src: {
                default: null,
                // The original destination answers to allowBase64 on every parse path; a refused one falls back to src.
                parseHTML: (element) => {
                    const original = element.getAttribute('data-carve-src');
                    return original && (this.options.allowBase64 || !original.startsWith('data:')) ? original : element.getAttribute('src');
                },
            },
        };
    },
    parseHTML() {
        return [
            {
                tag: 'img[data-carve-src]',
                priority: OWN,
                getAttrs: (element) => (!this.options.allowBase64 && element.getAttribute('data-carve-src').startsWith('data:') ? false : null),
            },
            ...(this.parent?.() ?? []),
        ];
    },
    addNodeView() {
        const parent = this.parent?.();
        // Tiptap 2 has no image view and, unlike Tiptap 3, calls whatever this returns.
        if (!parent) return renderedView;
        if (typeof this.options.resolveSrc !== 'function') return parent;
        // The stock (resizable) view sets src from the node: hand it a copy carrying the resolved URL, so the
        // original destination is never requested. The document keeps the original in node.attrs.src.
        const shown = (node) => {
            const src = node.attrs.src;
            const resolved = typeof src === 'string' && src ? this.options.resolveSrc(src) : null;
            return resolved ? node.type.create({ ...node.attrs, src: resolved }, node.content, node.marks) : node;
        };
        return (props) => {
            const node = shown(props.node);
            const view = parent({ ...props, node, HTMLAttributes: { ...props.HTMLAttributes, src: node.attrs.src } });
            if (!view) return view;
            const img = view.dom.matches?.('img') ? view.dom : view.dom.querySelector('img');
            const mark = (node) => {
                if (!img) return;
                const src = node.attrs.src;
                if (typeof src === 'string' && src) img.setAttribute('data-carve-src', src);
                else img.removeAttribute('data-carve-src');
            };
            mark(props.node);
            const update = view.update?.bind(view);
            if (update) view.update = (node, ...args) => {
                const accepted = update(shown(node), ...args);
                if (accepted) mark(node);
                return accepted;
            };
            return view;
        };
    },
    renderHTML({ node, HTMLAttributes }) {
        const src = node.attrs.src;
        if (typeof this.options.resolveSrc !== 'function' || typeof src !== 'string' || !src) {
            return this.parent?.({ node, HTMLAttributes });
        }
        const resolved = this.options.resolveSrc(src);
        return this.parent?.({ node, HTMLAttributes: {
            ...HTMLAttributes,
            src: resolved || src,
            'data-carve-src': src,
        } });
    },
});

const CarveCodeBlock = CodeBlock.extend({
    parseHTML() {
        return [
            {
                tag: 'pre[data-carve-value]',
                priority: KIT_TEXT,
                getAttrs: (element) => (element.textContent === '' && element.getAttribute('data-carve-value') !== '' ? null : false),
                getContent: (element, schema) => Fragment.from(schema.text(element.getAttribute('data-carve-value'))),
            },
            ...(this.parent?.() ?? []),
        ];
    },
    renderHTML({ node, HTMLAttributes }) {
        return this.parent?.({ node, HTMLAttributes: { ...HTMLAttributes, ...droppedText(node.textContent) } });
    },
});

/** `extension` with input rules that leave a title or a term alone: a block typed there would land outside its container. */
function withBodyInputRules(extension) {
    return extension.extend({
        addInputRules() {
            return (this.parent?.() ?? []).map((rule) => new InputRule({
                find: rule.find,
                handler: (props) => (['carveTitle', 'carveDefinitionTerm'].includes(props.state.doc.resolve(props.range.from).parent.type.name) ? null : rule.handler(props)),
            }));
        },
    });
}

// StarterKit's Bold, Italic and Strike type Markdown spellings; the kit's own rules type Carve's.
const CarveStarterKit = StarterKit.extend({
    // Tiptap 2's StarterKit has no addOptions, and without one its extend() leaves options undefined.
    addOptions() {
        return this.parent?.() ?? {};
    },
    addExtensions() {
        return (this.parent?.() ?? []).map((extension) => {
            const kept = extension.name === 'horizontalRule' ? withBodyInputRules(extension) : withoutMarkdownRules(extension);
            return extension.name === 'paragraph' || extension.name === 'heading' ? withKitWhitespace(kept) : kept;
        });
    },
});

/**
 * The stock Tiptap extensions the kit maps to, set up for the Carve tree, plus the Carve nodes and marks.
 * `CarveKit.configure({ starterKit: {...} })` passes options to StarterKit (`code: false` leaves the code mark
 * out); `link`, `image`, `table`, `taskItem`, `codeBlock` and `carveFrontmatter` pass options to those extensions.
 */
export const CarveKit = Extension.create({
    name: 'carveKit',
    addOptions() {
        return { editingRules: true, starterKit: {}, link: {}, image: {}, table: {}, taskItem: {}, codeBlock: {}, carveFrontmatter: {}, labels: {} };
    },
    addExtensions() {
        const options = this.options;
        return [
            ...(options.editingRules ? [CarveEditingRules, CarveEditRepairs, CarvePasteFallback] : []),
            CarveStarterKit.configure({
                // Tiptap 3 folds these into StarterKit; Tiptap 2 ignores the keys.
                underline: false,
                link: false,
                listKeymap: false,
                ...options.starterKit,
                code: false,
                codeBlock: false,
                bulletList: false,
                orderedList: false,
                listItem: false,
            }),
            // Carve lets any inline wrap a code span. `starterKit: { code: false }` leaves the mark out.
            ...(options.starterKit?.code === false ? [] : [withCodePasteRule(Code.extend({ excludes: '' })).configure(typeof options.starterKit?.code === 'object' ? options.starterKit.code ?? {} : {})]),
            CarveCodeBlock.configure(options.codeBlock),
            withCarveToggle(BulletList, 'toggleBulletList'),
            withCarveToggle(OrderedList, 'toggleOrderedList'),
            ListItem,
            withCarveToggle(TaskList, 'toggleTaskList', options.editingRules),
            TaskItem.configure({ nested: true, ...options.taskItem }),
            withoutMarkdownRules(Underline),
            (options.editingRules ? withLinkInsertion(CarveLink) : CarveLink).configure({ openOnClick: false, autolink: false, ...options.link }),
            withoutMarkdownRules(Highlight),
            withoutMarkdownRules(Subscript),
            withoutMarkdownRules(Superscript),
            CarveImage.configure({ inline: true, ...options.image }),
            (options.editingRules ? withTableCommands(Table) : Table).configure(options.table),
            TableRow,
            withColspanLimit(TableHeader),
            withColspanLimit(TableCell),
            ...(options.editingRules ? [CarveDecorations] : []),
            CarveMarkRules,
            ...CARVE_NODES.map((node) => {
                if (node === CarveFrontmatter) return node.configure({ ...options.carveFrontmatter, labels: options.labels });
                if ([CarveDiv, CarveComment, CarveRawBlock].includes(node)) return node.configure({ labels: options.labels });
                return node;
            }),
            ...(options.editingRules ? [CarveWrapperRules] : []),
            ...CARVE_MARKS,
            CarveBlockCommands.configure({ editingRules: options.editingRules }),
            CarveFieldFocus,
            CarveAttributes,
        ];
    },
});
