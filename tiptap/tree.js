/**
 * The mapping between the Carve 0.2 tree and ProseMirror JSON.
 *
 * Each ProseMirror node and mark keeps the tree fields the editor does not own in its `carve`
 * attribute, so `proseMirrorToTree(treeToProseMirror(tree))` gives the same tree for any
 * document. A node the content model cannot hold becomes an atom that carries the whole node.
 * A link or image destination the URL policy denies is `null` in the editor attribute and kept in `carve`.
 * `$`-prefixed keys of `carve` are the kit's own bookkeeping; no tree field starts with `$`.
 */

import { blankText } from './cell-breaks.js';
import { gridOf, limitColumns, limitRows, loadedColspan, padRows, sameCells, spanCount, unpadded, writtenColspan } from './table-columns.js';
import { explicitHeader, placeTableRows } from './table-headers.js';
import { isUrlAllowed } from './url-policy.js';

/** V8 14.6 misses an astral letter with `[\p{L}\p{N}]$`, so this is an alternation. */
export const ENDS_IN_WORD = /(?:\p{L}|\p{N})$/u;

const DROPPED = new Set(['type', 'pos', 'segments', 'srcByteLength']);

/** Inline containers that become marks: tree type, mark name, the fields the mark owns. */
const MARK_TYPES = [
    ['strong', 'bold'],
    ['emphasis', 'italic'],
    ['underline', 'underline'],
    ['strike', 'strike'],
    ['highlight', 'highlight'],
    ['subscript', 'subscript'],
    ['superscript', 'superscript'],
    ['insert', 'carveInsert'],
    ['delete', 'carveDelete'],
    ['small_caps', 'carveSmallCaps'],
    ['span', 'carveSpan'],
    ['link', 'link', ['href']],
    ['inline_footnote', 'carveInlineFootnote'],
    ['inline_extension', 'carveInlineExtension'],
];
const MARK_OF_TREE = new Map(MARK_TYPES.map(([tree, mark, owned]) => [tree, { mark, owned: owned ?? [] }]));
/** Marks whose content reads on into the text beside them. */
const MARK_TREES = new Set(MARK_TYPES.map(([tree]) => tree).filter((tree) => tree !== 'inline_footnote'));
const TREE_OF_MARK = new Map(MARK_TYPES.map(([tree, mark, owned]) => [mark, { tree, owned: owned ?? [] }]));

/** Block containers whose children are blocks: tree type, node name, the fields the node owns. */
const CONTAINERS = [
    ['block_quote', 'blockquote'],
    ['div', 'carveDiv'],
    ['admonition', 'carveAdmonition', ['kind']],
    ['directive', 'carveDirective'],
    ['section', 'carveSection'],
    ['figure_group', 'carveFigureGroup'],
    ['block_extension', 'carveBlockExtension'],
    ['footnote', 'carveFootnote'],
    ['definition_description', 'carveDefinitionDescription'],
    ['caption', 'carveCaption'],
];
const CONTAINER_OF_TREE = new Map(CONTAINERS.map(([tree, node, owned]) => [tree, { node, owned: owned ?? [] }]));
const TREE_OF_CONTAINER = new Map(CONTAINERS.map(([tree, node, owned]) => [node, { tree, owned: owned ?? [] }]));

/** Textblocks whose children are inlines. */
const TEXTBLOCKS = [
    ['paragraph', 'paragraph'],
    ['heading', 'heading', ['level']],
    ['definition_term', 'carveDefinitionTerm'],
    ['line', 'carveLine'],
    ['citation_definition', 'carveCitationDefinition'],
];
const TEXTBLOCK_OF_TREE = new Map(TEXTBLOCKS.map(([tree, node, owned]) => [tree, { node, owned: owned ?? [] }]));
const TREE_OF_TEXTBLOCK = new Map(TEXTBLOCKS.map(([tree, node, owned]) => [node, { tree, owned: owned ?? [] }]));
TREE_OF_TEXTBLOCK.set('carveMedia', { tree: 'paragraph', owned: [] });

/** Atoms that hold their text as `value`. */
const SOURCE_BLOCKS = [
    ['comment', 'carveComment'],
    ['raw_block', 'carveRawBlock'],
    ['frontmatter', 'carveFrontmatter'],
];
const SOURCE_OF_TREE = new Map(SOURCE_BLOCKS);
const TREE_OF_SOURCE = new Map(SOURCE_BLOCKS.map(([tree, node]) => [node, tree]));

/** Nodes whose title (`Inline[]`) is edited as a leading `carveTitle` child. */
const TITLED = new Set(['div', 'admonition', 'directive']);

/** A copy of `value` without positions, at any depth. */
function clean(value) {
    if (Array.isArray(value)) return value.map(clean);
    if (value === null || typeof value !== 'object') return value;
    const out = {};
    for (const [key, item] of Object.entries(value)) {
        if (item === undefined || key === 'pos' || key === 'segments' || key === 'srcByteLength') continue;
        out[key] = clean(item);
    }
    return out;
}

/** The fields of `node` other than its type, positions and the names in `omit`. */
function fields(node, omit = []) {
    const out = {};
    for (const [key, value] of Object.entries(node)) {
        if (value === undefined || DROPPED.has(key) || omit.includes(key)) continue;
        out[key] = clean(value);
    }
    return out;
}

/** `carve` as an attribute value: null when it holds nothing. */
function carveAttr(carve) {
    return Object.keys(carve).length > 0 ? carve : null;
}

/**
 * The block types that hold each field (the node table of C2-A-050). Tiptap copies attributes when it turns one block
 * into another, and from the document or a list when that is what the selection stands in; the rest stay behind.
 */
const FIELD_OWNERS = {
    astVersion: ['document'], srcByteLength: ['document'], extensions: ['document'], stages: ['document'], resources: ['document'],
    generatedId: ['heading'], role: ['paragraph'], level: ['heading', 'section'],
    marker: ['list'], spacing: ['list'], task: ['list_item'],
    kind: ['admonition', 'directive'], tocTarget: ['directive'],
    title: ['admonition', 'directive', 'div', 'code_block'], groupLabel: ['admonition', 'directive', 'div', 'code_block'],
    syntax: ['code_block'], format: ['frontmatter', 'raw_block'], form: ['comment'],
    key: ['footnote', 'citation_definition', 'link_reference_definition', 'abbreviation_def'],
    namespace: ['footnote', 'citation_definition', 'link_reference_definition', 'abbreviation_def'],
    name: ['block_extension', 'leaf_extension', 'snippet_definition'],
    version: ['block_extension'], fallback: ['block_extension'], props: ['block_extension'], slots: ['block_extension'],
    payload: ['block_extension'], resourceIds: ['block_extension'], source: ['block_extension'],
    caption: ['block_quote', 'code_block', 'figure_group', 'include', 'paragraph', 'table'], short: ['caption'],
    columns: ['table'], rowHeadColumns: ['table_body'],
    header: ['table_cell'], span: ['table_cell'], colspan: ['table_cell'], rowspan: ['table_cell'],
    align: ['table_cell'], valign: ['table_cell'], scope: ['table_cell'], headerIds: ['table_cell'],
};

/** The tree fields of a `carve` attribute, without the kit's own keys; with `type`, without the fields of other block types. */
function treeFields(carve, type = null) {
    const out = {};
    if (carve === null || typeof carve !== 'object') return out;
    for (const [key, value] of Object.entries(carve)) {
        if (key.startsWith('$')) continue;
        if (type !== null && Object.hasOwn(FIELD_OWNERS, key) && !FIELD_OWNERS[key].includes(type)) continue;
        out[key] = value;
    }
    return out;
}

/** Nodes that stand only in the document, so a quote or list put around one cannot hold it. */
const DOCUMENT_ONLY = new Set([
    'footnote', 'link_reference_definition', 'abbreviation_def', 'snippet_definition', 'citation_definition', 'frontmatter',
]);

function carveOf(pm) {
    const carve = pm?.attrs?.carve;
    return carve !== null && typeof carve === 'object' ? carve : {};
}

const PLACEHOLDER = { type: 'paragraph' };

/** A figure's paragraph of one image or display formula, and the comment lines after it, as the `carveMedia` it is there. */
export function asMedia(pm) {
    // Malformed content is left for the content check.
    if (!Array.isArray(pm?.content) || !pm.content.every((child) => child?.type && (child.type !== 'text' || typeof child.text === 'string'))) return pm;
    // Plain spaces beside the media are not saved.
    const content = pm.content.filter((child) => child.type !== 'text' || child.marks?.length || !/^[ \t]*$/.test(child.text));
    const [media, ...rest] = content;
    const fits = pm?.type === 'paragraph' && (media?.type === 'image' || (media?.type === 'carveMath' && media.attrs?.display === true))
        && !media.marks?.length && rest.length % 2 === 0
        && rest.every((child, at) => (at % 2 === 0 ? child.type === 'carveSoftBreak' : child.type === 'carveInline' && child.attrs?.carve?.type === 'comment'));
    return fits ? { ...pm, type: 'carveMedia', content } : pm;
}

function blockAtom(node, state) {
    const carve = heldReferences(node, clean(node), state);
    const held = state.formats?.size > 0 ? formatsIn(node, state.formats) : [];
    if (held.length > 0) carve.$formats = held;
    return { type: 'carveBlock', attrs: { carve } };
}

/** The path and format of each block of `formats` in `root`. */
export function formatsIn(root, formats) {
    const found = [];
    const visit = (value, path) => {
        if (value === null || typeof value !== 'object') return;
        if (formats.has(value)) found.push([path, formats.get(value)]);
        for (const [key, item] of Object.entries(value)) if (key !== 'attrs' && key !== 'pos') visit(item, `${path}/${key}`);
    };
    visit(root, '');
    return found;
}

const isTableFormat = (value) => value === 'csv' || value === 'tsv';

/** Whether `format` says how a block like `node` is written. */
export function takesFormat(node, format) {
    return node?.type === 'table' ? isTableFormat(format) : node?.type === 'block_quote' && format === 'fenced';
}

function inlineAtom(node, marks) {
    return withMarks({ type: 'carveInline', attrs: { carve: clean(node) } }, marks);
}

function withMarks(pm, marks) {
    if (marks.length > 0) pm.marks = marks;
    return pm;
}

// ---------------------------------------------------------------------------
// Application nodes and marks
// ---------------------------------------------------------------------------

/** The host's `mapping` option, checked: `nodes` and `marks`, each a Map from ProseMirror name to entry. */
function mappingOf(mapping) {
    const out = { nodes: new Map(), marks: new Map() };
    if (mapping === undefined || mapping === null) return out;
    for (const kind of ['nodes', 'marks']) {
        for (const [name, entry] of Object.entries(mapping[kind] ?? {})) out[kind].set(name, mappingEntry(kind, name, entry));
    }
    return out;
}

function mappingEntry(kind, name, entry) {
    if (entry?.carve !== undefined && typeof entry.carve !== 'boolean') throw new TypeError(`mapping: "carve" of "${name}" must be a boolean`);
    if (entry?.marks !== undefined && typeof entry.marks !== 'boolean') throw new TypeError(`mapping: "marks" of "${name}" must be a boolean`);
    if (typeof entry?.toTree === 'function' || typeof entry?.fromTree === 'function') return entry;
    const allowed = kind === 'marks' ? ['span'] : ['span', 'div'];
    const attributes = entry?.attributes ?? [];
    if (!allowed.includes(entry?.as) || typeof entry.class !== 'string' || entry.class === '' ||
        !Array.isArray(attributes) || !attributes.every((attribute) => typeof attribute === 'string') ||
        (entry.content !== undefined && typeof entry.content !== 'boolean')) {
        throw new TypeError(`mapping: the ${kind === 'marks' ? 'mark' : 'node'} "${name}" needs "as" (${allowed.join(' or ')}), a "class" and string "attributes", or "toTree" and "fromTree"`);
    }
    for (const attribute of attributes) {
        if (kind === 'marks' && attribute === 'carve') {
            throw new TypeError(`mapping: the mark "${name}" cannot keep the attribute "carve": it is reserved for source metadata`);
        }
        if (/^(?:id|class)$/i.test(attribute)) {
            throw new TypeError(`mapping: the ${kind === 'marks' ? 'mark' : 'node'} "${name}" cannot keep the attribute "${attribute}": Carve folds a key named id or class into the node's id and classes (C2-A-034). Map it with toTree and fromTree, for example as data-id.`);
        }
    }
    // A declared node is an atom unless it has `content: true`.
    return { as: entry.as, class: entry.class, attributes, content: entry.content === true, carve: entry.carve === true, marks: entry.marks === true };
}

/** The Carve attributes of a declared node or mark: its class, and each declared attribute with a value as a key/value pair. */
function mappedAttrs(entry, attrs) {
    const keyValues = [];
    for (const name of entry.attributes) {
        const value = attrs?.[name];
        if (value !== null && value !== undefined) keyValues.push([name, typeof value === 'string' ? value : JSON.stringify(value)]);
    }
    return keyValues.length > 0 ? { classes: [entry.class], keyValues } : { classes: [entry.class] };
}

/** Whether `node` is exactly what a declared entry saves, so loading it as the host type loses nothing. */
function declared(entry, node, type, atom = false) {
    if (entry.as !== type || node.type !== type || Object.keys(fields(node, ['children', 'attrs'])).length > 0) return false;
    if (atom && (node.children ?? []).length > 0) return false;
    const attrs = node.attrs ?? {};
    if (Object.keys(attrs).some((key) => key !== 'classes' && key !== 'keyValues')) return false;
    if (!Array.isArray(attrs.classes) || attrs.classes.length !== 1 || attrs.classes[0] !== entry.class) return false;
    const seen = new Set();
    return (attrs.keyValues ?? []).every(([key, value]) => entry.attributes.includes(key) && typeof value === 'string' && !seen.has(key) && seen.add(key));
}

function declaredAttrs(node) {
    const attrs = Object.fromEntries(node.attrs?.keyValues ?? []);
    return Object.keys(attrs).length > 0 ? attrs : undefined;
}

/** The host node a tree node loads as, or undefined. */
function loadMapped(node, position, state, marks = []) {
    for (const [name, entry] of state.mapping.nodes) {
        if (entry.as === undefined) {
            const pm = entry.fromTree?.(node, {
                position,
                blocks: (children) => loadBlocks(children ?? [], state),
                inlines: (children) => loadInlines(children ?? [], state),
            });
            if (pm !== null && pm !== undefined) return mappedMarks(pm, entry, position, marks);
            continue;
        }
        if (!declared(entry, node, position === 'block' ? 'div' : 'span', !entry.content)) continue;
        const pm = { type: name };
        const attrs = declaredAttrs(node);
        if (attrs !== undefined) pm.attrs = attrs;
        const children = node.children ?? [];
        if (children.length > 0) pm.content = position === 'block' ? loadBlocks(children, state) : loadInlines(children, state);
        return mappedMarks(pm, entry, position, marks);
    }
    return undefined;
}

function mappedMarks(pm, entry, position, marks) {
    if (position === 'inline' && !Object.hasOwn(pm, 'marks') && (entry.marks === true || entry.content === true || Object.hasOwn(pm, 'content'))) {
        return withMarks(pm, marks);
    }
    return pm;
}

/** The host mark an inline container loads as, or undefined. */
function loadMappedMark(node, state, depth) {
    for (const [name, entry] of state.mapping.marks) {
        let mark;
        if (entry.as === undefined) {
            mark = entry.fromTree?.(node);
        } else if (declared(entry, node, 'span')) {
            mark = { type: name };
            const attrs = declaredAttrs(node);
            if (attrs !== undefined) mark.attrs = attrs;
        }
        if (mark === null || mark === undefined) continue;
        const carve = mark.attrs?.carve;
        if (carve !== undefined && (carve === null || typeof carve !== 'object' || Array.isArray(carve))) {
            throw new TypeError(`the mark "${name}" cannot use a scalar "carve" attribute: it is reserved for source metadata`);
        }
        return { ...mark, attrs: { ...mark.attrs, carve: { ...carve, $id: ++state.id, $depth: depth } } };
    }
    return undefined;
}

/** The tree node of a host node. */
/** A host's node, copied so that saving never writes to what the host holds. Nodes saved here are already the save's own. */
function ownNode(node, ctx) {
    if (node === null || typeof node !== 'object' || ctx.from.has(node)) return node;
    const out = { ...node };
    for (const key of ['children', 'title']) if (Array.isArray(out[key])) out[key] = out[key].map((child) => ownNode(child, ctx));
    if (out.caption !== undefined) out.caption = ownNode(out.caption, ctx);
    return out;
}

function saveMapped(pm, entry, position, ctx, ptr) {
    if (entry.as === undefined) {
        if (typeof entry.toTree !== 'function') throw new TypeError(`proseMirrorToTree: the mapping of the ProseMirror node "${pm.type}" has no toTree`);
        const node = ownNode(entry.toTree(pm, {
            position,
            blocks: (content) => saveBlocks(content ?? [], ctx, ptr, 0, true),
            inlines: (content) => saveInlines(content ?? [], ctx, ptr),
        }), ctx);
        // An expanded include holds the definitions of its file (C2-A-052).
        if (node?.type === 'include' || !Array.isArray(node?.children) || !node.children.some((child) => DOCUMENT_ONLY.has(child?.type))) return node;
        ctx.hoisted.push(...node.children.filter((child) => DOCUMENT_ONLY.has(child?.type)));
        node.children = node.children.filter((child) => !DOCUMENT_ONLY.has(child?.type));
        return node;
    }
    const want = position === 'block' ? 'div' : 'span';
    if (entry.as !== want) {
        throw new TypeError(`proseMirrorToTree: the ProseMirror node "${pm.type}" is mapped to a ${entry.as} and cannot stand as ${position === 'block' ? 'a block' : 'an inline'}`);
    }
    const content = pm.content ?? [];
    if (!entry.content && content.length > 0) {
        throw new TypeError(`proseMirrorToTree: the ProseMirror node "${pm.type}" has content; map it with content: true`);
    }
    return { type: want, attrs: mappedAttrs(entry, pm.attrs), children: position === 'block' ? saveBlocks(content, ctx, ptr) : saveInlines(content, ctx, ptr) };
}

function saveMappedMark(mark, entry) {
    if (entry.as === undefined) {
        if (typeof entry.toTree !== 'function') throw new TypeError(`proseMirrorToTree: the mapping of the ProseMirror mark "${mark.type}" has no toTree`);
        const node = { ...entry.toTree(mark), children: [] };
        // As in `markNode`: an empty address of a reference is none.
        if (node.type === 'link' && node.key !== undefined && node.href === '') delete node.href;
        return node;
    }
    return { type: 'span', attrs: mappedAttrs(entry, mark.attrs), children: [] };
}

// ---------------------------------------------------------------------------
// Tree to ProseMirror
// ---------------------------------------------------------------------------

/**
 * ProseMirror JSON of a Carve 0.2 document tree (the result of carve-js `parse`).
 *
 * @param {object} tree a `document` node
 * @param {{ urlPolicy?: { deny?: readonly string[], allow?: readonly string[] }, mapping?: object }} [options] `mapping`: the host's own nodes and marks
 * @returns {object} a ProseMirror `doc` node as JSON
 */
export function treeToProseMirror(tree, options = {}) {
    if (tree?.type !== 'document') throw new TypeError('treeToProseMirror expects a Carve document tree');
    const state = { lines: options.lines, formats: options.formats, id: 0, urlPolicy: options.urlPolicy ?? {}, mapping: mappingOf(options.mapping), defined: new WeakSet() };
    for (const { node, resolves } of referencesOf(tree)) if (resolves()) state.defined.add(node);
    const content = loadBlocks(tree.children ?? [], state);
    // Each top-level node knows which block of the loaded tree it is, so the source of that block can be kept.
    if ((tree.children ?? []).length > 0) {
        for (const [index, node] of content.entries()) {
            // A host node keeps its place only when its schema has the `carve` attribute.
            if (!state.mapping.nodes.has(node.type) || state.mapping.nodes.get(node.type).carve === true) node.attrs = { ...node.attrs, carve: { ...node.attrs?.carve, $index: index } };
        }
    }
    for (const node of content) noteLiteralCr(node, state.mapping);
    return {
        type: 'doc',
        attrs: { carve: carveAttr(fields(tree, ['children'])) },
        content,
    };
}

const DEFINES = new Map([['link_reference_definition', 'link'], ['abbreviation_def', 'abbr']]);

const REFERENCES = new Map([['link', 'link'], ['image', 'link'], ['abbreviation', 'abbr']]);

/** The references of `tree` with their parents. Definitions reach into included files, never out of them (C2-N-054). */
function referencesOf(tree) {
    const found = [];
    const visit = (nodes, parent, scopes) => {
        for (const node of nodes) {
            if (DEFINES.has(node.type)) scopes[0].add(`${DEFINES.get(node.type)}:${node.key}`);
            if (REFERENCES.has(node.type) && node.key !== undefined) {
                const name = `${REFERENCES.get(node.type)}:${node.key}`;
                if (node.namespace === undefined || node.namespace === REFERENCES.get(node.type)) found.push({ node, parent, resolves: () => scopes.some((scope) => scope.has(name)) });
            }
            const inner = node.type === 'include' ? [new Set(), ...scopes] : scopes;
            for (const children of [node.children, node.title, node.caption?.children]) if (Array.isArray(children)) visit(children, node, inner);
        }
    };
    visit([tree], null, [new Set()]);
    return found;
}

/** Marks a reference that has a definition; one without names a heading, or comes from a host's own tree. A link and an image also note their address, and an image its title, which a host can change. */
function markDefined(node, carve, state) {
    if (state.defined.has(node)) carve.$defined = true;
    if (node.type === 'link' && node.key !== undefined) carve.$address = node.href ?? null;
    if (node.type === 'image' && node.key !== undefined) Object.assign(carve, { $address: node.src ?? null, $title: node.tooltip ?? '' });
    return carve;
}

/** The same for the references inside a node the editor keeps whole, by their place in it. */
function heldReferences(node, carve, state) {
    const held = referencesOf(node).flatMap((reference, at) => state.defined.has(reference.node) ? [at] : []);
    if (held.length > 0) carve.$defined = held;
    return carve;
}

/** Notes on a saved node which of its references had a definition. The editor changes none of their addresses. */
function restoreHeld(node, held, ctx) {
    for (const [at, reference] of referencesOf(node).entries()) {
        ctx.loaded?.add(reference.node);
        if (Array.isArray(held) && held.includes(at)) ctx.defined.add(reference.node);
    }
    return node;
}

/** Whether a list would take the line comment behind it as its own; a block comment stands there. */
function takesComment(node, before) {
    return node.type === 'comment' && node.form === 'line' && (before?.type === 'list' || before?.type === 'definition_list');
}

function freeComments(nodes, ctx) {
    for (const [at, node] of nodes.entries()) {
        if (takesComment(node, nodes[at - 1]) && !ctx.whole.has(node)) node.form = 'block';
    }
    return nodes;
}

/** Blocks as ProseMirror nodes; an empty list becomes one empty paragraph, which the way back drops. */
function loadBlocks(children, state) {
    const out = children.map((child, at) => {
        const pm = loadBlock(child, state);
        if (takesComment(child, children[at - 1]) && pm.type === 'carveComment') pm.attrs = { ...pm.attrs, carve: { ...pm.attrs.carve, $placed: true } };
        return pm;
    });
    return out.length > 0 ? out : [{ ...PLACEHOLDER }];
}

function loadBlock(node, state) {
    if (node.caption !== undefined && node.type !== 'caption') {
        const { caption, ...rest } = node;
        if (state.formats?.has(node)) state.formats.set(rest, state.formats.get(node));
        state.caption = true;
        const captionNode = loadContainer(caption, state);
        state.caption = false;
        if ((caption.children ?? []).length === 0) captionNode.attrs.carve = { ...captionNode.attrs.carve, $empty: true };
        return { type: 'carveCaptioned', content: [asMedia(loadBlock(rest, state)), captionNode] };
    }
    const mapped = loadMapped(node, 'block', state);
    if (mapped !== undefined) return mapped;
    if (TEXTBLOCK_OF_TREE.has(node.type)) return loadTextblock(node, state);
    if (CONTAINER_OF_TREE.has(node.type)) return loadContainer(node, state);
    if (SOURCE_OF_TREE.has(node.type)) return loadSource(node, SOURCE_OF_TREE.get(node.type));
    switch (node.type) {
        case 'code_block': return loadCodeBlock(node);
        case 'thematic_break': return { type: 'horizontalRule', attrs: { carve: carveAttr(fields(node)) } };
        case 'list': return loadList(node, state);
        case 'definition_list': return loadMixed(node, 'carveDefinitionList', state);
        case 'line_block': return loadMixed(node, 'carveLineBlock', state);
        case 'table': return loadTable(node, state);
        default: return blockAtom(node, state);
    }
}

function loadTextblock(node, state, extra = {}) {
    const { node: name, owned } = TEXTBLOCK_OF_TREE.get(node.type);
    const carve = { ...fields(node, ['children', ...owned]), ...extra };
    // A loaded empty paragraph is content; only one the editor made is a placeholder.
    if ((node.children ?? []).length === 0 && (NEEDS_CONTENT.has(name) || Object.keys(carve).length === 0)) carve.$empty = true;
    const joined = carve.$type === 'cell_paragraph' && joinsRows(node.children ?? []);
    const children = joined ? withoutJoins(node.children) : node.children ?? [];
    if (joined) carve.$joined = true;
    if (isLoose(children, carve.$type ?? node.type, state.caption)) carve.$loose = true;
    // No source spells this role, so only its tree tells it from a comment added in the editor.
    if (node.role !== undefined && (node.children ?? []).some((child) => child.type === 'comment' && child.form !== 'line')) carve.$anyForm = true;
    const attrs = { carve: carveAttr(carve) };
    for (const key of owned) attrs[key] = node[key];
    const content = loadInlines(children, state);
    if (node.type === 'paragraph' && node.role === undefined && withRole({ children: [], ...node }, false).role !== undefined) {
        const only = content.find((child) => (child.type === 'image' || child.type === 'carveMath') && child.attrs);
        // A host's own image node may drop the mark, so its paragraph holds it.
        const holder = only ?? { attrs };
        holder.attrs.carve = { ...holder.attrs.carve, $inline: true };
    }
    const pm = { type: name, attrs };
    if (content.length > 0) pm.content = content;
    return pm;
}

function loadContainer(node, state) {
    const { node: name, owned } = CONTAINER_OF_TREE.get(node.type);
    const titled = TITLED.has(node.type) && Array.isArray(node.title) && node.title.length > 0;
    const carve = fields(node, ['children', ...owned, ...(titled ? ['title'] : [])]);
    if (NEEDS_CONTENT.has(name) && (node.children ?? []).length === 0) carve.$empty = true;
    if (state.formats?.get(node) === 'fenced') carve.$fenced = true;
    const attrs = { carve: carveAttr(carve) };
    for (const key of owned) attrs[key] = node[key];
    const content = loadBlocks(node.children ?? [], state);
    if (titled) {
        const title = loadInlines(node.title, state);
        const tidy = clean(node.title);
        tidyTitle(tidy);
        const loose = JSON.stringify(tidy) !== JSON.stringify(clean(node.title)) ? { attrs: { carve: { $loose: true } } } : {};
        content.unshift(title.length > 0 ? { type: 'carveTitle', ...loose, content: title } : { type: 'carveTitle' });
    }
    return { type: name, attrs, content };
}

function loadSource(node, name) {
    const value = node.value ?? '';
    const carve = fields(node, ['value']);
    if (node.type !== 'comment' && value !== '' && !value.endsWith('\n')) carve.$newline = false;
    if (node.form === 'line' && /[ \t]$|\n/.test(value)) carve.$loose = true;
    return { type: name, attrs: { value, carve: carveAttr(carve) } };
}

function loadCodeBlock(node) {
    const value = node.value ?? '';
    const newline = value.endsWith('\n');
    const text = newline && !value.endsWith('\n\n') ? value.slice(0, -1) : value;
    const carve = fields(node, ['value', 'syntax']);
    if (!newline) carve.$newline = false;
    if (value === '') carve.$emptyCode = true;
    const pm = { type: 'codeBlock', attrs: { language: node.syntax ?? null, carve: carveAttr(carve) } };
    if (text !== '') pm.content = [{ type: 'text', text }];
    return pm;
}

function taskChecked(task) {
    return task?.mark === 'x' || task?.mark === 'X';
}

function loadList(node, state) {
    const items = node.children ?? [];
    if (items.length === 0) return blockAtom(node, state);
    const tasks = items.every((item) => item.task !== undefined);
    const type = tasks ? 'taskList' : node.marker?.kind === 'ordered' ? 'orderedList' : 'bulletList';
    const attrs = { carve: carveAttr(fields(node, ['children'])) };
    if (type === 'orderedList') {
        attrs.start = node.marker?.start ?? 1;
        if (LETTER_STYLES.has(node.marker.style)) attrs.type = node.marker.style;
    }
    return {
        type,
        attrs,
        content: items.map((item) => {
            const itemFields = fields(item, ['children']);
            if ((item.children ?? []).length === 0) itemFields.$empty = true;
            const itemAttrs = { carve: carveAttr(itemFields) };
            if (tasks) itemAttrs.checked = taskChecked(item.task);
            // Tiptap items start with a paragraph; an empty one, which the way back drops, leads any other block.
            const content = loadBlocks(item.children ?? [], state);
            if (content[0].type !== 'paragraph') content.unshift({ ...PLACEHOLDER });
            return { type: tasks ? 'taskItem' : 'listItem', attrs: itemAttrs, content };
        }),
    };
}

/** Definition lists and line blocks: their children are their own node types and comments. */
function loadMixed(node, name, state) {
    const children = node.children ?? [];
    if (children.length === 0) return blockAtom(node, state);
    const carve = fields(node, ['children']);
    if (node.type === 'definition_list' && children[0].type !== 'definition_term') carve.$loose = true;
    return {
        type: name,
        attrs: { carve: carveAttr(carve) },
        content: children.map((child) => loadBlock(child, state)),
    };
}

function loadTable(node, state) {
    const sections = [];
    const rows = [];
    // Counts with no mark cells describe an imported span (C2-A-093); they save back without marks.
    const cells = (node.children ?? []).flatMap((section) => (section.children ?? []).flatMap((row) => row.children ?? []));
    const hasMarks = cells.some((cell) => cell.span !== undefined);
    const bare = !hasMarks && cells.some((cell) => cell.colspan > 1 || cell.rowspan > 1);
    for (const [index, section] of (node.children ?? []).entries()) {
        if (section.type === 'comment') {
            sections.push({ $node: clean(section) });
            continue;
        }
        const entry = { type: section.type, ...fields(section, ['children']) };
        sections.push(entry);
        let before = [];
        for (const row of section.children ?? []) {
            if (row.type === 'comment') {
                before.push(clean(row));
                continue;
            }
            const carve = { ...fields(row, ['children']), $section: index };
            if (hasMarks) carve.$rowIndex = rows.length;
            if (hasMarks) {
                if ((row.children ?? []).some((cell) => cell.span !== undefined)) {
                    carve.$spanPattern = (row.children ?? []).map((cell) => cell.span ?? null);
                } else carve.$bareSpans = true;
                carve.$spanCounts = (row.children ?? []).filter((cell) => cell.span === undefined)
                    .map((cell) => [spanCount(cell.colspan), spanCount(cell.rowspan)]);
                carve.$spanHeaders = (row.children ?? []).filter((cell) => cell.span === undefined)
                    .map((cell) => cell.header === true);
            }
            if (before.length > 0) carve.$before = before;
            before = [];
            // ProseMirror has no cell where a span mark stands: the covering cell's counts span it.
            const content = (row.children ?? []).filter((cell) => cell.span === undefined).map((cell) => loadCell(cell, state));
            if (hasMarks) content.forEach((cell, at) => { cell.attrs.carve = { ...(cell.attrs.carve ?? {}), $cellIndex: at }; });
            if (section.type !== 'table_head' && content.length > 0 && content.every((cell) => cell.type === 'tableHeader')) carve.$th = true;
            rows.push({ type: 'tableRow', attrs: { carve }, content });
        }
        if (before.length > 0) entry.$after = before;
        if (!(section.children ?? []).some((row) => row.type !== 'comment')) entry.$empty = true;
    }
    const explicit = state.lines && explicitHeader(node, state.lines);
    const { width, missing } = gridOf(rows.map((row) => row.content.map((cell) => [cell.attrs.colspan ?? 1, cell.attrs.rowspan ?? 1])));
    // A row without cells of its own needs a row span over each column.
    if (rows.length === 0 || rows.some((row, index) => row.content.length === 0 && (row.attrs.carve.$spanPattern?.length !== width || missing[index] > 0))) {
        const atom = blockAtom(node, state);
        if (explicit) atom.attrs.carve.$explicitHeader = true;
        return atom;
    }
    const shown = limitRows(rows);
    if (shown === rows) padRows(rows, missing);
    const carve = { ...fields(node, ['children']), $sections: sections };
    if (explicit) carve.$explicitHeader = true;
    // Without the source, a cell with such a space or a line feed tells: no other table can hold it.
    if ((state.formats?.has(node) || cells.some(needsDataTable)) && isDelimited(node)) carve.$data = state.formats?.get(node) ?? 'csv';
    if (hasMarks) {
        carve.$rowCount = rows.length;
        carve.$rowSections = rows.map((row) => row.attrs.carve.$section);
    }
    if (bare) carve.$bareSpans = true;
    return { type: 'table', attrs: { carve }, content: shown };
}

/** Whether the writer can spell a table as CSV or TSV: plain text cells, header cells only in leading rows, no spans, no comments (C2-W-066). */
function isDelimited(table) {
    const rowsOf = (group) => (group.children ?? []).filter((row) => row.type === 'table_row');
    const plain = ({ attrs, align, valign, span, colspan = 1, rowspan = 1, children = [] }) => {
        const [text, ...more] = children[0]?.children ?? [];
        return (attrs ?? align ?? valign ?? span) === undefined && colspan === 1 && rowspan === 1 && children.length < 2
            && (children[0]?.type ?? 'cell_paragraph') === 'cell_paragraph' && more.length === 0
            && (text === undefined || (text.type === 'text' && text.attrs === undefined));
    };
    // A count key the parse left in the attributes cannot stand beside a count the data form has to write.
    const keys = new Set(table.attrs?.keyValues?.map(([key]) => key));
    const heads = table.children.filter((group) => group.type === 'table_head').flatMap(rowsOf).length;
    if (keys.has('header-rows') && heads !== 1) return false;
    if (['body-rows', 'body-header-rows', 'body-header-cols'].some((key) => keys.has(key)) && table.children.some((group) => group.type === 'table_body' && rowsOf(group)[0]?.children?.every((cell) => cell.header === true))) return false;
    return table.children.every((group) => {
        if (group.attrs !== undefined || group.type === 'comment' || rowsOf(group).length !== (group.children ?? []).length) return false;
        let leading = group.type !== 'table_foot';
        return rowsOf(group).every((row) => {
            const cells = row.children ?? [];
            leading &&= cells.every((cell) => cell.header === true);
            return row.attrs === undefined && (leading || group.type !== 'table_head')
                && cells.every((cell) => cell.header === leading && plain(cell));
        });
    });
}

// Two halves with one id would be two of it, and a reference is known by its node.
const staysWhole = (node) => node.attrs?.id !== undefined || node.key !== undefined;
const isSplitMark = (node) => MARK_TREES.has(node.type) && node.type !== 'inline_extension' && Array.isArray(node.children);

/** Text or code with a hard break for each line feed. A mark around it closes before the break and opens again behind it. */
function brokenLines(node, ctx) {
    // Each part points at the editor node it comes from.
    const from = (part) => (ctx.from.has(node) ? tag(part, ctx, ctx.from.get(node)) : part);
    if (staysWhole(node)) return [node];
    if (node.type === 'text' || node.type === 'code') {
        if (!node.value.includes('\n')) return [node];
        return node.value.split(/\r?\n/).flatMap((value, at) => [...(at > 0 ? [from({ type: 'hard_break' })] : []), ...(value === '' ? [] : [from({ ...node, value })])]);
    }
    if (!isSplitMark(node)) return [node];
    const children = node.children.flatMap((child) => brokenLines(child, ctx));
    if (!children.some((child) => child.type === 'hard_break')) return [node];
    const out = [];
    let part = null;
    for (const child of children) {
        if (child.type === 'hard_break') {
            out.push(child);
            part = null;
        } else if (part === null) out.push(part = from({ ...node, children: [child] }));
        else part.children.push(child);
    }
    return out;
}

/** The continuation rows of a cell with the content `brokenLines(children)`: one for each break that content or another break follows. */
function continuationRows(children) {
    let rows = 0;
    let open = false;
    const next = (isBreak) => {
        if (open) rows++;
        open = isBreak;
    };
    const readValue = (node, marked) => {
        const { type, value } = node;
        for (let at = 0; ;) {
            const end = value.indexOf('\n', at);
            const line = end < 0 ? value.slice(at) : value.slice(at, end).replace(/\r$/, '');
            if (marked || type === 'code' ? line !== '' : !blankText({ type, value: line })) next(false);
            if (end < 0) return;
            next(true);
            at = end + 1;
        }
    };
    const read = (node, marked) => {
        if (node.type === 'hard_break') next(true);
        else if (staysWhole(node)) next(false);
        else if (node.type === 'text' || node.type === 'code') readValue(node, marked);
        else if (isSplitMark(node)) node.children.forEach((child) => read(child, true));
        else next(false);
    };
    children.forEach((node) => read(node, false));
    return rows;
}

/** Whether a row with the cell contents `lines` stays within the empty fragments that the writer gives one (C2-L-035) with a break for each line feed. */
function fitsRow(lines) {
    const rows = lines.map(continuationRows);
    const most = rows.reduce((most, count) => Math.max(most, count), 0);
    return rows.reduce((empty, count) => empty + most - count, 0) <= 10_000;
}

/** An edit made the table one that only pipes can spell, so loaded spaces go too, and a line feed becomes a hard break where the row has room for it. */
function trimCells(table, ctx) {
    for (const row of table.children.flatMap((group) => group.children ?? [])) {
        const cells = (row.children ?? []).map(({ children = [] }) => (children.length === 1 && children[0].type === 'cell_paragraph' ? children[0] : null));
        const fits = fitsRow(cells.map((line) => line?.children ?? []));
        for (const line of cells) if (line !== null) line.children = tidyInlines(fits ? line.children.flatMap((child) => brokenLines(child, ctx)) : line.children, line.type);
    }
}

function needsDataTable(cell) {
    const inlines = (cell.children ?? []).flatMap((child) => child.type === 'cell_paragraph' ? child.children ?? [] : []);
    return /^[ \t]|\n/.test(textSource(inlines[0])) || /[ \t]$/.test(textSource(inlines[inlines.length - 1]));
}

function loadCell(cell, state) {
    const content = (cell.children ?? []).map((child) => child.type === 'cell_paragraph'
        ? loadTextblock({ ...child, type: 'paragraph' }, state, { $type: 'cell_paragraph' })
        : loadBlock(child, state));
    const carve = fields(cell, ['children', 'header', 'colspan', 'rowspan']);
    if (content.length === 0) carve.$empty = true;
    const attrs = { carve: carveAttr(carve) };
    if (cell.colspan > 1) attrs.colspan = cell.colspan;
    if (cell.rowspan > 1) attrs.rowspan = cell.rowspan;
    return {
        type: cell.header ? 'tableHeader' : 'tableCell',
        attrs,
        content: content.length > 0 ? content : [{ ...PLACEHOLDER }],
    };
}

function loadInlines(children, state) {
    const out = [];
    pushInlines(children, [], new Set(), out, state);
    return out;
}

function pushInlines(children, marks, open, out, state) {
    for (const child of children) {
        const hostMark = Array.isArray(child.children) && child.children.length > 0 ? loadMappedMark(child, state, marks.length) : undefined;
        if (hostMark !== undefined && !open.has(hostMark.type)) {
            const inner = new Set(open);
            inner.add(hostMark.type);
            pushInlines(child.children, [...marks, hostMark], inner, out, state);
            continue;
        }
        const hostNode = loadMapped(child, 'inline', state, marks);
        if (hostNode !== undefined) {
            out.push(hostNode);
            continue;
        }
        const spec = MARK_OF_TREE.get(child.type);
        if (spec !== undefined && Array.isArray(child.children) && child.children.length > 0 && !open.has(spec.mark)) {
            const attrs = { carve: markDefined(child, { ...fields(child, ['children', ...spec.owned]), $id: ++state.id, $depth: marks.length }, state) };
            for (const key of spec.owned) attrs[key] = child[key] ?? null;
            if (spec.mark === 'link' && child.key === undefined && typeof child.tooltip === 'string' && child.tooltip !== '') {
                attrs.title = child.tooltip;
                attrs.carve.$titled = true;
            }
            if (spec.mark === 'link' && denied(attrs.href, state)) {
                attrs.carve.href = attrs.href;
                attrs.href = null;
            }
            const inner = new Set(open);
            inner.add(spec.mark);
            pushInlines(child.children, [...marks, { type: spec.mark, attrs }], inner, out, state);
            continue;
        }
        out.push(loadLeaf(child, marks, open, state));
    }
}

function denied(url, state) {
    return typeof url === 'string' && !isUrlAllowed(url, state.urlPolicy);
}

function loadLeaf(node, marks, open, state) {
    switch (node.type) {
        case 'text':
            if (node.value === '') return inlineAtom(node, marks);
            if (node.id === undefined && node.attrs === undefined && node.data === undefined && node.metadata === undefined &&
                node.dir === undefined && node.lang === undefined) return withMarks({ type: 'text', text: node.value }, marks);
            {
                const metadata = fields(node, ['value']);
                const carried = Object.keys(metadata).length > 0 ? [...marks, { type: 'carveTextData', attrs: { carve: metadata } }] : marks;
                return withMarks({ type: 'text', text: node.value }, carried);
            }
        case 'code':
            if (node.value === '' || open.has('code')) return inlineAtom(node, marks);
            return {
                type: 'text',
                text: node.value,
                marks: [...marks, { type: 'code', attrs: { carve: { ...fields(node, ['value']), $id: ++state.id, $depth: marks.length } } }],
            };
        case 'hard_break':
            return withMarks({ type: 'hardBreak', attrs: { carve: carveAttr(fields(node)) } }, marks);
        case 'soft_break':
            return withMarks({ type: 'carveSoftBreak', attrs: { carve: carveAttr(fields(node)) } }, marks);
        case 'image': {
            const blank = denied(node.src, state);
            return withMarks({
                type: 'image',
                attrs: {
                    src: blank ? null : node.src ?? null,
                    alt: node.alt ?? null,
                    title: node.tooltip ?? null,
                    carve: carveAttr(markDefined(node, fields(node, blank ? ['alt', 'tooltip'] : ['src', 'alt', 'tooltip']), state)),
                },
            }, marks);
        }
        case 'math':
            return withMarks({
                type: 'carveMath',
                attrs: { value: node.value, display: node.display === true, carve: carveAttr(fields(node, ['value', 'display'])) },
            }, marks);
        case 'footnote_ref':
            return withMarks({
                type: 'carveFootnoteRef',
                attrs: { key: node.key, carve: carveAttr(fields(node, ['key', 'namespace'])) },
            }, marks);
        default: {
            const atom = inlineAtom(node, marks);
            heldReferences(node, atom.attrs.carve, state);
            return atom;
        }
    }
}

// ---------------------------------------------------------------------------
// ProseMirror to tree
// ---------------------------------------------------------------------------

/**
 * The Carve 0.2 document tree of ProseMirror JSON from an editor that uses the kit's schema
 * (`editor.getJSON()`), ready for carve-js `write`.
 *
 * @param {object} doc a ProseMirror `doc` node as JSON
 * @param {{ mapping?: object }} [options] `mapping`: the host's own nodes and marks
 * @returns {object} a `document` node
 */
export function proseMirrorToTree(doc, options = {}) {
    return proseMirrorToTreeWithOrigins(doc, options).tree;
}

/**
 * The tree of `doc`; for each top-level block the index of the loaded block it came from
 * (`undefined` for a block the editor added); by tree path, the JSON pointer of the ProseMirror
 * node or mark each tree node came from (`pointers`); and the attributes the save did not read.
 */
export function proseMirrorToTreeWithOrigins(given, options = {}) {
    if (given?.type !== 'doc') throw new TypeError('proseMirrorToTree expects a ProseMirror doc node');
    const doc = withoutCrLf(given, mappingOf(options.mapping));
    const identityV1 = (carveOf(doc).extensions ?? []).some((entry) => entry?.name === 'carve.identity' && entry.version === '1');
    const ctx = { explicit: options.explicit, formats: options.formats, mapping: mappingOf(options.mapping), from: new WeakMap(), lineFeeds: new WeakSet(), fed: false, cell: false, cellLine: null, figureLine: null, dataTable: false, textIds: new Set(), identityV1, hoisted: [], leading: new WeakSet(), whole: new WeakSet(), places: new WeakMap(), captions: new WeakSet(), defined: new WeakSet(), readdressed: new WeakSet(), retitled: [], loaded: options.loaded, caption: false };
    const children = [];
    const origins = [];
    for (const [at, pm] of (doc.content ?? []).entries()) {
        if (isLeftEmpty(pm)) continue;
        const index = carveOf(pm).$index;
        for (const node of saveBlockRun(pm, ctx, `/content/${at}`)) {
            children.push(node);
            origins.push(Number.isInteger(index) ? index : undefined);
        }
        // Right behind its block, as the first of two definitions with one key counts (C2-B-085).
        for (const node of ctx.hoisted.splice(0)) {
            const first = ctx.leading.has(node) && children[0]?.type !== 'frontmatter';
            children[first ? 'unshift' : 'push'](node);
            origins[first ? 'unshift' : 'push'](ctx.places.get(node));
        }
    }
    const tree = { type: 'document', ...treeFields(carveOf(doc)), astVersion: '3.0', children: freeComments(children, ctx) };
    detachReferences(tree, ctx);
    ctx.from.set(tree, '');
    // A host's mapping can copy or move an image, or give it an address, so a lost title is known by its text.
    const lostTitles = new Set(ctx.retitled.flatMap((image) => (image.key === undefined ? [] : [image.tooltip])));
    return { tree, origins, pointers: pointersOf(tree, ctx.from), ignored: ignoredAttributes(given, ctx.mapping, lostTitles) };
}

/** A link or abbreviation whose definition an edit removed keeps its destination or text (C2-A-077, C2-A-079). An image with a new address or title leaves its definition. */
function detachReferences(tree, { defined, readdressed, captions }) {
    for (const { node, parent, resolves } of referencesOf(tree)) {
        if (!readdressed.has(node) && (!defined.has(node) || resolves())) continue;
        if (node.type === 'abbreviation') {
            Object.assign(node, { type: 'text', value: node.key });
            for (const key of ['key', 'namespace', 'expansion']) delete node[key];
        } else if ((node.href ?? node.src) !== undefined) {
            for (const key of ['key', 'namespace', 'refForm']) delete node[key];
            for (const key of ['href', 'src']) if (node[key] !== undefined) node[key] = destination(node[key], node);
            // On one line now, the image can be a block of its own.
            if (node.type === 'image' && parent?.type === 'paragraph') Object.assign(parent, withRole(parent, captions.has(parent), parent.caption !== undefined, parent.caption !== undefined));
        }
    }
}

/** Pointers for saved nodes, keeping a core id on only the first fragment of an editor split. */
function pointersOf(tree, from) {
    const out = {};
    let seenIds;
    const visit = (node, path) => {
        const legacy = node.data?.['carve.identity'];
        if (typeof legacy?.id === 'string' && typeof node.id !== 'string') node.id = legacy.id;
        if (node.data && Object.hasOwn(node.data, 'carve.identity')) {
            if (Object.keys(node.data).length === 1) delete node.data;
            else {
                node.data = { ...node.data };
                delete node.data['carve.identity'];
            }
        }
        if (node.type === 'document' && Array.isArray(node.extensions)) {
            const kept = node.extensions.filter((entry) => entry?.name !== 'carve.identity');
            // C2-A-161: an empty list that the tree came with is a value of its own.
            if (kept.length === 0 && node.extensions.length > 0) delete node.extensions;
            else node.extensions = kept;
        }
        if (typeof node.id === 'string') {
            seenIds ??= new Set();
            if (seenIds.has(node.id)) delete node.id;
            else seenIds.add(node.id);
        }
        if (from.has(node)) out[path] = from.get(node);
        for (const [key, value] of Object.entries(node)) {
            if (key === 'data' || key === 'attrs' || key === 'metadata' || key === 'resources') continue;
            if (key === 'slots' && value !== null && typeof value === 'object') {
                for (const [name, nodes] of Object.entries(value)) {
                    if (Array.isArray(nodes)) for (const [index, item] of nodes.entries()) {
                        if (typeof item?.type === 'string') visit(item, `${path}/slots/${name}/${index}`);
                    }
                }
                continue;
            }
            if (Array.isArray(value)) {
                for (const [index, item] of value.entries()) if (typeof item?.type === 'string') visit(item, `${path}/${key}/${index}`);
            } else if (typeof value?.type === 'string') {
                visit(value, `${path}/${key}`);
            }
        }
    };
    visit(tree, '');
    return out;
}

/**
 * The ProseMirror JSON pointer for a tree path, such as the `path` of a lint finding on the
 * saved document: the pointer of that node, or of its nearest ancestor that came from one
 * (a span mark cell, a table section). Null when no ancestor did.
 *
 * @param {Record<string, string>} pointers the `pointers` of `proseMirrorToTreeWithOrigins`
 * @param {string} path
 * @returns {string | null}
 */
export function proseMirrorPointer(pointers, path) {
    let at = path;
    for (;;) {
        if (Object.hasOwn(pointers, at)) return pointers[at];
        if (at === '') return null;
        at = at.slice(0, at.lastIndexOf('/'));
    }
}

function tag(node, ctx, ptr) {
    if (node !== null && typeof node === 'object' && !ctx.from.has(node)) ctx.from.set(node, ptr);
    return node;
}

/** The attributes each node and mark reads; any other attribute with a value is reported as ignored. */
const READ = {
    heading: ['level'],
    codeBlock: ['language'],
    orderedList: ['start', 'type'],
    taskItem: ['checked'],
    tableCell: ['colspan', 'rowspan'],
    tableHeader: ['colspan', 'rowspan'],
    image: ['src', 'alt', 'title', 'width', 'height'],
    link: ['href', 'title'],
    carveAdmonition: ['kind'],
    carveMath: ['value', 'display'],
    carveFootnoteRef: ['key'],
    carveComment: ['value'],
    carveRawBlock: ['value'],
    carveFrontmatter: ['value'],
};

/** Values the kit's own extensions give every node or mark of a type, which carry nothing to lose. */
const STOCK = { link: { target: '_blank', rel: 'noopener noreferrer nofollow' } };

/** Whether the marker of a numbered list holds its `start` or `type`. A list keeps the style of its Carve marker. */
function inMarker(pm, attribute, value) {
    const marker = markerOf(pm);
    return attribute === 'type' ? value === marker.style : value === (marker.start ?? 1) || isStart(value, marker);
}

/** Each attribute of `doc` the save did not read, with the JSON pointer of its node or mark. */
function ignoredAttributes(doc, mapping, lostTitles) {
    const out = [];
    const visit = (pm, path) => {
        const host = /\/marks\/\d+$/.test(path) ? mapping.marks.get(pm.type) : mapping.nodes.get(pm.type);
        // A declared mapping reads its attributes; a callback reads what it needs.
        const read = host !== undefined ? host.attributes ?? Object.keys(pm.attrs ?? {}) : READ[pm.type] ?? [];
        for (const [attribute, value] of Object.entries(pm.attrs ?? {})) {
            if (attribute === 'carve' || value === null || value === undefined) continue;
            // A reference takes its title from the definition. An image with a new one leaves it, which needs an address.
            const defined = attribute === 'title' && host === undefined && carveOf(pm).key !== undefined &&
                (pm.type === 'link' ? value !== (carveOf(pm).tooltip ?? '') : pm.type === 'image' && (pm.attrs.src ?? carveOf(pm).src ?? null) === null && hasNewTitle(pm) && lostTitles.has(oneLineTitle(String(value))));
            if (read.includes(attribute) && !defined && !(pm.type === 'orderedList' && host === undefined && !inMarker(pm, attribute, value))) continue;
            if (STOCK[pm.type]?.[attribute] === value) continue;
            out.push({ path, type: pm.type, attribute, value });
        }
        // A `^` below a cell of more than one column joins nothing (C2-B-172), so such a cell keeps only its columns.
        if ((pm.type === 'tableCell' || pm.type === 'tableHeader') && spanCount(loadedColspan(pm.attrs)) > 1 && spanCount(pm.attrs?.rowspan) > 1) {
            out.push({ path, type: pm.type, attribute: 'rowspan', value: pm.attrs.rowspan });
        }
        for (const [index, mark] of (pm.marks ?? []).entries()) visit(mark, `${path}/marks/${index}`);
        for (const [index, child] of (pm.content ?? []).entries()) visit(child, `${path}/content/${index}`);
    };
    visit(doc, '');
    return out;
}

/** An empty paragraph with nothing carried is editor state (a placeholder, a fresh line), not content. */
function isPlaceholder(pm) {
    return pm.type === 'paragraph' && (pm.content ?? []).length === 0 &&
        Object.keys(carveOf(pm)).every((key) => key === '$index');
}

/** Blocks no Carve source spells while they are empty, which an edit leaves until text is typed into them. */
const NEEDS_CONTENT = new Set(['paragraph', 'heading', 'carveFootnote', 'carveDefinitionTerm', 'carveDefinitionDescription']);

/** Whether an edit left `pm` without content to write. A node loaded empty has `$empty` and stays. */
function isLeftEmpty(pm) {
    if (carveOf(pm).$loose === true) return false;
    if (isPlaceholder(pm)) return true;
    if (pm.type === 'text') return /^[ \t]*$/.test(pm.text) && (pm.marks ?? []).length === 0;
    return NEEDS_CONTENT.has(pm.type) && carveOf(pm).$empty !== true && (pm.content ?? []).every(isLeftEmpty);
}

/** `content` is the content of the node at `base`, from index `offset` on. `keep`: definitions stay here. */
function saveBlocks(content, ctx, base, offset = 0, keep = false) {
    const out = [];
    for (const [index, pm] of content.entries()) {
        if (isLeftEmpty(pm)) continue;
        const held = ctx.hoisted.length;
        for (const node of saveBlockRun(pm, ctx, `${base}/content/${index + offset}`)) {
            (DOCUMENT_ONLY.has(node.type) ? ctx.hoisted : out).push(node);
            // Only the block a document opens with is its frontmatter; a later one is metadata where it stands (C2-B-232).
            if (node.type === 'frontmatter' && !(carveOf(pm).$index > 0)) ctx.leading.add(node);
            if (DOCUMENT_ONLY.has(node.type) && Number.isInteger(carveOf(pm).$index)) ctx.places.set(node, carveOf(pm).$index);
        }
        if (keep) out.push(...ctx.hoisted.splice(held));
    }
    return freeComments(out, ctx);
}

/** The nodes `pm` saves as: none, one, or a definition list after the descriptions an edit left without a term. */
function saveBlockRun(pm, ctx, ptr, keepEmpty = false) {
    const held = ctx.hoisted.length;
    const node = saveBlock(pm, ctx, ptr);
    if (node === null) return [];
    // A wrapper that held nothing but definitions has no content left.
    if (ctx.hoisted.length > held && node.children?.length === 0 && node.title === undefined && node.caption === undefined) return [];
    if (pm.type === 'carveDefinitionList' && carveOf(pm).$loose === true) node.children = saveBlocks(pm.content ?? [], ctx, ptr);
    const bare = Array.isArray(node.children) && node.children.length === 0 && carveOf(pm).$empty !== true && carveOf(pm).$loose !== true;
    if (bare && !keepEmpty && NEEDS_CONTENT.has(pm.type)) return [];
    if (pm.type !== 'carveDefinitionList' || carveOf(pm).$loose === true) return [node];
    const entries = (pm.content ?? []).map((child, at) => saveBlocks([child], ctx, ptr, at));
    const out = [];
    let list = [];
    let named = false;
    let after = null;
    let edited = false;
    const close = () => {
        const trailing = [];
        if (list.some((child) => child.type === 'definition_term')) {
            while (list[0].type === 'comment') out.push(list.shift());
            while (edited && list[list.length - 1].type === 'comment') trailing.unshift(list.pop());
            const { attrs, id, ...rest } = node;
            out.push(out.some((block) => block.type === 'definition_list') ? tag({ ...rest, children: list }, ctx, ptr) : Object.assign(node, { children: list }));
        } else out.push(...list);
        out.push(...trailing);
        list = [];
    };
    for (const [at, child] of (pm.content ?? []).entries()) {
        if (child.type === 'carveDefinitionTerm' && after !== 'carveDefinitionTerm') {
            named = false;
            // The description between two terms is gone; in one list they would share the next one.
            if (list.findLast((entry) => entry.type !== 'comment')?.type === 'definition_term') close();
        }
        if (child.type.startsWith('carveDefinition')) after = child.type;
        const [entry] = entries[at];
        if (entry === undefined) {
            edited = true;
            continue;
        }
        if (entry.type === 'definition_term') named = true;
        if (entry.type === 'definition_description' && !named) {
            close();
            out.push(...entry.children);
        } else list.push(entry);
    }
    close();
    return out;
}

function saveBlock(pm, ctx, ptr) {
    return tag(saveBlockOf(pm, ctx, ptr), ctx, ptr);
}

function saveBlockOf(pm, ctx, ptr) {
    const carve = carveOf(pm);
    const host = ctx.mapping.nodes.get(pm.type);
    if (host !== undefined) return saveMapped(pm, host, 'block', ctx, ptr);
    if (TREE_OF_TEXTBLOCK.has(pm.type)) return saveTextblock(pm, ctx, ptr);
    if (TREE_OF_CONTAINER.has(pm.type)) return saveContainer(pm, ctx, ptr);
    if (TREE_OF_SOURCE.has(pm.type)) return saveSource(pm, TREE_OF_SOURCE.get(pm.type), ctx);
    switch (pm.type) {
        case 'carveCaptioned': {
            const [body, caption] = pm.content ?? [];
            // An empty caption the editor made (to fill the wrapper) is no caption.
            const empty = caption === undefined || (carveOf(caption).$empty !== true && (caption.content ?? []).every(isLeftEmpty));
            const outer = ctx.figureLine;
            ctx.figureLine = empty ? null : body;
            const node = saveBlock(body, ctx, `${ptr}/content/0`);
            ctx.figureLine = outer;
            if (node !== null && !empty) node.caption = saveBlock(caption, ctx, `${ptr}/content/1`);
            return node;
        }
        case 'carveBlock': {
            const { $index: _index, $literalCr: _literalCr, $explicitHeader, $defined, $formats, ...node } = carve;
            const saved = clean(node);
            restoreHeld(saved, $defined, ctx);
            if ($explicitHeader && saved.type === 'table') ctx.explicit?.add(saved);
            for (const [path, format] of $formats ?? []) {
                const block = path.split('/').slice(1).reduce((at, key) => at?.[key], saved);
                if (takesFormat(block, format)) ctx.formats?.set(block, format);
            }
            return saved;
        }
        case 'codeBlock': {
            const text = textOf(pm);
            // Text typed into a fence that was loaded empty has lines, and each ends with a line feed (C2-B-222).
            const bare = carve.$newline === false && (carve.$emptyCode !== true || text === '');
            const node = { type: 'code_block', ...treeFields(carve, 'code_block'), value: text + (bare || text.endsWith('\n') ? '' : '\n') };
            const language = pm.attrs?.language;
            if (typeof language === 'string' && language !== '') node.syntax = language;
            return node;
        }
        case 'horizontalRule': return { type: 'thematic_break', ...treeFields(carve) };
        case 'bulletList':
        case 'orderedList':
        case 'taskList': return saveList(pm, ctx, ptr);
        case 'carveDefinitionList': return { type: 'definition_list', ...treeFields(carve), children: [] };
        case 'carveLineBlock': return { type: 'line_block', ...treeFields(carve), children: saveBlocks(pm.content ?? [], ctx, ptr).flatMap((line) => (ctx.fed || (hasInnerBreak(line) && !ctx.whole.has(line)) ? splitLine(line, ctx) : [line])) };
        case 'table': return saveTable(pm, ctx, ptr);
        // A block image, as Tiptap's Image extension makes by default, is an image paragraph (C2-A-136, C2-H-020).
        case 'image': return withRole({ type: 'paragraph', role: 'image', children: [saveLeaf(pm, ctx, ptr)] }, false, false, ctx.figureLine === pm);
        default: throw new TypeError(`proseMirrorToTree: no Carve node for the ProseMirror node "${pm.type}"`);
    }
}

/** `children` with each soft break read from a line feed (`withLineFeeds`) as a space: a cell or a title has one line. */
function spaced(children, ctx) {
    return children.map((node) => {
        if (ctx.lineFeeds.has(node)) return { type: 'text', value: ' ' };
        return Array.isArray(node.children) ? Object.assign(node, { children: spaced(node.children, ctx) }) : node;
    });
}

/** Whether a line has a hard break other than the one Carve spells at its end. */
function hasInnerBreak(node, line = true) {
    const children = node.children ?? [];
    return children.some((child, at) => (child.type === 'hard_break' ? !line || at < children.length - 1 : hasInnerBreak(child, false)));
}

/** Split a line at imported soft breaks and at inner hard breaks, copying marks that cross each break. */
function splitLine(line, ctx) {
    if (line?.type !== 'line') return [line];
    const lines = [tag({ ...line, children: [] }, ctx, ctx.from.get(line))];
    const visit = (nodes, ancestors = []) => {
        for (const node of nodes) {
            if (ctx.lineFeeds.has(node) || (node.type === 'hard_break' && !ctx.whole.has(line) && node !== line.children.at(-1))) {
                // A hard break keeps the spaces before it, which a line end drops.
                const last = lines[lines.length - 1].children;
                if (node.type === 'hard_break' && /[ \t]$/.test(last[last.length - 1]?.value ?? '')) last.push(node);
                lines.push(tag({ type: 'line', children: [] }, ctx, ctx.from.get(line)));
                for (const ancestor of ancestors) ancestor.copy = null;
                continue;
            }
            // Inline footnote content renders in the endnote section, outside the line block.
            if (node.type !== 'inline_footnote' && Array.isArray(node.children) && node.children.length > 0) {
                visit(node.children, [...ancestors, { node, copy: null, written: false }]);
                continue;
            }
            let parent = lines[lines.length - 1];
            for (const ancestor of ancestors) {
                if (ancestor.copy === null) {
                    ancestor.copy = tag({ ...ancestor.node, children: [] }, ctx, ctx.from.get(ancestor.node));
                    for (const noted of [ctx.defined, ctx.loaded]) if (noted?.has(ancestor.node)) noted.add(ancestor.copy);
                    if (ancestor.written && ancestor.copy.attrs?.id !== undefined) {
                        const { id: _id, ...attrs } = ancestor.copy.attrs;
                        if (Object.keys(attrs).length > 0) ancestor.copy.attrs = attrs;
                        else delete ancestor.copy.attrs;
                    }
                    parent.children.push(ancestor.copy);
                    ancestor.written = true;
                }
                parent = ancestor.copy;
            }
            parent.children.push(node);
        }
    };
    visit(line.children);
    return lines;
}

/** Frontmatter and raw blocks end with a line feed; a comment of more than one line is a block comment. */
function saveSource(pm, type, ctx) {
    // JSON of 0.2.8 and earlier, and of an engine that still writes it, has the text as content.
    const node = { type, ...treeFields(carveOf(pm), type), value: typeof pm.attrs?.value === 'string' ? pm.attrs.value : textOf(pm) };
    if (type === 'comment') {
        if (carveOf(pm).$loose === true) {
            ctx.whole.add(node);
            return node;
        }
        // One the host inserted names no form.
        node.form ??= 'line';
        if (node.form !== 'block' && node.value.includes('\n')) node.form = 'block';
        else if (node.form === 'line') node.value = node.value.replace(/[ \t]+$/, '');
        // It stood behind a list when it was loaded.
        if (carveOf(pm).$placed === true && node.form === 'line') ctx.whole.add(node);
    } else if (node.value !== '' && !node.value.endsWith('\n') && carveOf(pm).$newline !== false) node.value += '\n';
    return node;
}

function textOf(pm) {
    return (pm.content ?? []).map((child) => child.text ?? '').join('');
}

function saveTextblock(pm, ctx, ptr) {
    const { tree, owned } = TREE_OF_TEXTBLOCK.get(pm.type);
    const carve = carveOf(pm);
    // A cell's paragraph that was pasted or lifted out of its cell is a paragraph.
    const type = carve.$type === 'cell_paragraph' && !ctx.cellBlocks?.has(pm) ? tree : carve.$type ?? tree;
    const node = { type, ...treeFields(carve, type) };
    for (const key of owned) if (pm.attrs?.[key] !== undefined && pm.attrs[key] !== null) node[key] = pm.attrs[key];
    node.children = saveInlines(pm.content ?? [], ctx, ptr, true);
    const saved = [pm, ...pm.content ?? []];
    // Outside its cell it is spelled as any other paragraph.
    if (carve.$loose === true && (carve.$type !== 'cell_paragraph' || type === 'cell_paragraph')) ctx.whole.add(node);
    else node.children = tidyInlines(node.children, ctx.cellLine === pm ? 'cell_paragraph' : type, loadedInline(saved) || (ctx.cellLine === pm && ctx.dataTable), ctx.caption);
    if (carve.$joined === true && type === 'cell_paragraph') node.children = withJoins(node.children);
    if (node.type !== 'paragraph') return node;
    const out = withRole(node, ctx.caption || loadedInline(saved), ctx.figureLine === pm || (carve.$anyForm === true && node.role !== undefined), ctx.figureLine === pm);
    if (ctx.caption) ctx.captions.add(out);
    return out;
}

const startsRow = (children, at) => children[at - 1]?.type === 'hard_break';

/** Whether a cell comes from an engine that joins its rows with a space, also behind a hard break (C2-B-184). The editor shows no such space. */
function joinsRows(children) {
    const starts = children.filter((node, at) => startsRow(children, at));
    const last = children[children.length - 1];
    return starts.length > 0 && starts.every((node) => node.type === 'text' && node.value.startsWith(' ') && (node.value !== ' ' || (node !== last && Object.keys(node).every((key) => ['type', 'value', 'pos'].includes(key)))));
}

const withoutJoins = (children) => children.flatMap((node, at) => {
    if (!startsRow(children, at)) return [node];
    return node.value === ' ' ? [] : [{ ...node, value: node.value.slice(1) }];
});

/** The reverse of `withoutJoins`. */
const withJoins = (children) => children.flatMap((node, at) => {
    if (!startsRow(children, at)) return [node];
    if (node.type !== 'text') return [{ type: 'text', value: ' ' }, node];
    node.value = ` ${node.value}`;
    return [node];
});

/** Inline content as Carve can spell it. A line of verse keeps its spaces. */
function tidyInlines(children, type, spaces = false, caption = false) {
    // Only a data fence can hold a cell that ends in a space, so a typed one would rewrite the whole table.
    if (type === 'cell_paragraph' && !spaces) dropTrailingSpaces(children);
    // Before the comments: a space that goes anyway is no reason to brace one.
    const tidy = spaces || type === 'line' ? children : withoutEdgeSpaces(children);
    closeLineComments(tidy);
    separateInlines(tidy);
    if (type === 'paragraph' && !caption && tidy[0]?.type === 'comment' && tidy[0].form === 'line') brace(tidy[0]);
    return tidy;
}

function separateInlines(children) {
    joinCode(children);
    partNames(children);
    breakAbbreviations(children);
    turnQuotes(children);
}

const QUOTES = {
    '"': { open: ['left_double_quote', '“'], close: ['right_double_quote', '”'] },
    "'": { open: ['left_single_quote', '‘'], close: ['right_single_quote', '’'] },
};

const textSource = (node) => ({ text: node?.value, abbreviation: node?.key, smart_punctuation: node?.source })[node?.type] ?? '';

/** A straight quote takes its direction from the characters beside it (C2-I-104, C2-I-105). */
function turnQuotes(children) {
    const nodes = children.filter((node) => !(node.type === 'comment' && node.form === 'braced') && !(node.type === 'text' && node.value === ''));
    let opened = false;
    for (const [at, node] of nodes.entries()) {
        if (Array.isArray(node.children)) turnQuotes(node.children);
        const quote = node.type === 'smart_punctuation' && Object.hasOwn(QUOTES, node.source) ? QUOTES[node.source] : undefined;
        if (quote === undefined) {
            opened = false;
            continue;
        }
        const before = nodes[at - 1];
        const left = before?.type === 'smart_punctuation' ? '' : textSource(before);
        const right = textSource(nodes[at + 1]);
        const opens = before === undefined || opened || ['soft_break', 'hard_break', 'non_breaking_space'].includes(before.type) || /[ \t\n\u00a0([{=:“‘]$/.test(left);
        const apostrophe = node.source === "'" && (/^[0-9]/.test(right) || (!opens && ENDS_IN_WORD.test(left) && /^[\p{L}\p{N}]/u.test(right)));
        opened = opens && !apostrophe;
        [node.kind, node.glyph] = apostrophe ? ['apostrophe', '’'] : opens ? quote.open : quote.close;
    }
}

const NAME_SOURCE = {
    tag: (node) => `#${node.name}`,
    mention: (node) => node.kind === 'user' ? `@${node.target}` : undefined,
    symbol: (node) => `:${node.name}:`,
};

/** Whether the source behind a tag or mention would be read into its name (C2-I-092). The writer escapes text that starts with punctuation. */
function runsOn(name, children, at, closer) {
    const next = children[at + 1];
    let part = textSource(next);
    // The writer cannot escape a lone hyphen or dot in front of the closing underline.
    let rest = at + 2;
    while (closer !== '' && rest < children.length && /^[.-]+$/.test(textSource(children[rest]))) rest++;
    const bare = closer !== '' && rest >= children.length && /^[.-]+$/.test(part) && !/--|\.\./.test(part);
    if (next !== undefined && next.type !== 'smart_punctuation' && !bare) return /^[\p{L}\p{N}\p{M}]/u.test(part);
    const parts = [name, part];
    let end = at + 2;
    while (end < children.length && /^[\w.-]*$/.test(part) && (part = textSource(children[end])) !== '') {
        parts.push(part);
        end++;
    }
    if (end >= children.length) parts.push(closer);
    const source = parts.join('');
    const [run] = /^[\w.-]*/.exec(source);
    if (/^[\p{L}\p{N}\p{M}]/u.test(source.slice(run.length, run.length + 2))) return true;
    let { length } = /^[\w-]+(?:\.[\w-]+)*/.exec(run)?.[0] ?? '';
    while (length > 0 && '.-'.includes(run[length - 1])) length--;
    return length !== name.length;
}

/** A tag, mention or symbol right behind a word is plain text in Carve. An empty comment keeps the text behind a tag or mention out of its name. */
function partNames(children, closer = '') {
    let before;
    for (let at = 0; at < children.length; at++) {
        const node = children[at];
        if (Array.isArray(node.children)) partNames(node.children, node.type === 'underline' ? '_' : '');
        if (node.type === 'comment' && node.form === 'braced') continue;
        const last = before;
        before = node;
        if (!Object.hasOwn(NAME_SOURCE, node.type)) continue;
        const source = NAME_SOURCE[node.type](node);
        const glued = last !== undefined && ENDS_IN_WORD.test({ text: last.value, abbreviation: last.key, tag: last.name, mention: last.target }[last.type] ?? '');
        if (glued && source !== undefined && node.attrs === undefined) {
            Object.assign(node, { type: 'text', value: source });
            for (const key of ['name', 'target', 'kind']) delete node[key];
        } else if (node.type !== 'symbol' && runsOn(node.name ?? node.target, children, at, closer)) {
            children.splice(++at, 0, { type: 'comment', form: 'braced', value: '' });
        }
    }
}

/** Code beside code is one span, since two would share their backticks. A space or an empty comment parts it from math and literal text before it, and raw text from each of them. Attributes part them already. */
function joinCode(children) {
    for (let at = 0; at < children.length; at++) {
        const node = children[at];
        const before = children[at - 1];
        if (Array.isArray(node.children)) joinCode(node.children);
        if (before === undefined || Object.keys(before.attrs ?? {}).length > 0) continue;
        if (node.type === 'raw_inline' && ['code', 'math', 'literal_inline'].includes(before.type)) children.splice(at++, 0, { type: 'comment', form: 'braced', value: '' });
        if (node.type !== 'code') continue;
        if (before.type === 'code') {
            const plain = [before, node].some((code) => Object.keys(code).length === 2);
            if (plain) {
                Object.assign(before, node, { value: before.value + node.value });
                children.splice(at--, 1);
            } else children.splice(at++, 0, { type: 'comment', form: 'braced', value: '' });
        } else if (before.type === 'math' || before.type === 'literal_inline') {
            const [space] = /^ *(?=[^ ])/.exec(node.value) ?? [''];
            node.value = node.value.slice(space.length);
            children.splice(at++, 0, space === '' ? { type: 'comment', form: 'braced', value: '' } : { type: 'text', value: space });
        }
    }
}

/** An abbreviation with a letter or digit beside it, also across marks and comments, is part of a longer word. */
function breakAbbreviations(children) {
    const runs = [[]];
    const visit = (nodes) => {
        for (const node of nodes) {
            if (node.type === 'text' || node.type === 'abbreviation') runs[runs.length - 1].push(node);
            else if (MARK_TREES.has(node.type) && Array.isArray(node.children)) visit(node.children);
            else if (node.type !== 'comment') {
                runs.push([]);
                if (Array.isArray(node.children)) {
                    visit(node.children);
                    runs.push([]);
                }
            }
        }
    };
    visit(children);
    for (const run of runs) {
        const texts = run.map((node) => node.type === 'text' ? node.value : node.key).map((text) => [/^[\p{L}\p{N}]/u.test(text), ENDS_IN_WORD.test(text)]);
        for (const [at, node] of run.entries()) {
            if (node.type !== 'abbreviation' || !(texts[at - 1]?.[1] || texts[at + 1]?.[0])) continue;
            Object.assign(node, { type: 'text', value: node.key });
            for (const key of ['key', 'namespace', 'expansion']) delete node[key];
        }
    }
}

/** Whether loaded content is spelled some other way (a caption that starts with a comment, a host's own tree), so a save keeps it. */
function isLoose(children, type, caption) {
    if (type === 'line' && hasInnerBreak({ children })) return true;
    const suspect = (nodes) => nodes.some((node, at) => ['comment', 'abbreviation', 'code', 'raw_inline', 'tag', 'mention', 'symbol', 'smart_punctuation'].includes(node.type) || (['soft_break', 'hard_break'].includes(node.type) && nodes[at + 1]?.type === 'soft_break') || (node.type === 'text' && /^[ \t]|[ \t]$|^$/.test(node.value)) ||
        (Array.isArray(node.children) && suspect(node.children)));
    return suspect(children) && JSON.stringify(tidyInlines(clean(children), type, false, caption)) !== JSON.stringify(clean(children));
}

function tidyTitle(title) {
    // The space typed before the next word of a title has no spelling at its end.
    dropTrailingSpaces(title);
    closeLineComments(title);
    separateInlines(title);
}

/** The spaces and empty lines at the end of a title or a cell. */
function dropTrailingSpaces(children) {
    while (children.length > 0) {
        const last = children[children.length - 1];
        if (last.type === 'text') last.value = last.value.replace(/[ \t]+$/, '');
        if (last.type !== 'soft_break' && !(last.type === 'text' && last.value === '')) return;
        children.pop();
    }
}

/** Spaces typed at the start of a source line are no content there, and neither is a line of nothing else. */
function withoutEdgeSpaces(children, nested = false) {
    const out = [];
    for (const [at, node] of children.entries()) {
        const before = out[out.length - 1];
        const breaks = before?.type === 'hard_break' || before?.type === 'soft_break';
        const starts = breaks || (before === undefined && !nested);
        if (node.type === 'soft_break' && starts) continue;
        // A mark holds the spaces at its own edges.
        if (MARK_TREES.has(node.type) && Array.isArray(node.children)) node.children = withoutEdgeSpaces(node.children, true);
        if (node.type === 'text' && starts) {
            const value = node.value.replace(/^[ \t]+/, '');
            if (value === '') continue;
            node.value = value;
        }
        out.push(node);
    }
    while (!nested && out[out.length - 1]?.type === 'soft_break') out.pop();
    return out;
}

/** A braced comment ends at its first `%}`. */
function brace(comment) {
    comment.form = 'braced';
    comment.value = comment.value.replaceAll('%}', '% }');
}

/** A line comment runs to the line end, so one an edit put before other content becomes a braced comment. */
function closeLineComments(children, inMark = false) {
    const [comment, blank] = children.slice(-2);
    // Spaces typed at the end of a line are no content behind its comment.
    if (!inMark && comment?.type === 'comment' && comment.form === 'line' && blank !== undefined && isBlankText(blank)) children.pop();
    for (let at = 0; at < children.length; at++) {
        const node = children[at];
        if (Array.isArray(node.children)) closeLineComments(node.children, true);
        if (node.type !== 'comment' || node.form !== 'line') continue;
        const next = children[at + 1];
        if (next === undefined ? inMark : next.type !== 'soft_break') {
            brace(node);
            continue;
        }
        // Spaces in front of a line comment are no content either, but one with the host's id keeps its place.
        while (isBlankText(children[at - 1] ?? node)) children.splice(--at, 1);
        const before = children[at - 1];
        if (before?.type !== 'text') continue;
        const value = before.value.replace(/[ \t]+$/, '');
        if (value === '') brace(node);
        else before.value = value;
    }
}

function loadedInline(saved) {
    return saved.some((pm) => carveOf(pm).$inline === true);
}

/** The editor edits the content, so the role follows it: one image or display math, with at most blank text beside it. */
export function withRole({ role: loaded, ...node }, inline, anyForm = false, captioned = false) {
    // The role paragraph's source cannot hold the blank text.
    const kept = node.children.filter((child) => !isBlankText(child));
    const only = roleTarget(kept, anyForm);
    if (only === undefined) return node;
    // A loaded role stays with its shape. An image alone in a caption is inline content there. `$inline` is a loaded paragraph without one, such as a wrapped reference label (C2-B-197).
    // Over several lines it is inline content (C2-B-197, C2-B-198). Only above a caption the role stays, since the figure needs it.
    const role = (only.type === loaded && (captioned || !overLines(only))) || (onOneLine(only) && !inline)
        ? only.type : undefined;
    return role === undefined ? node : { ...node, role, children: kept };
}

function isBlankText(node) {
    return node.type === 'text' && /^[ \t]*$/.test(node.value) && Object.keys(node).length === 2;
}

/** The one image or display math, when only comment lines follow it (C2-A-136, C2-A-184). `anyForm`: also a comment that is no line, beside a loaded role or above a caption, which needs the role. */
function roleTarget([first, ...rest], anyForm) {
    const comments = rest.length % 2 === 0 &&
        rest.every((node, at) => (at % 2 === 0 ? node.type === 'soft_break' : node.type === 'comment' && (anyForm || node.form === 'line')));
    return comments && (first?.type === 'image' || (first?.type === 'math' && first.display === true)) ? first : undefined;
}

/** Whether the node has a one-line spelling that the reader promotes. */
function onOneLine(node) {
    return !overLines(node) && (node.type === 'math' || node.refForm !== 'shortcut');
}

const overLines = (node) => (node.type === 'math' ? node.value : node.alt ?? '').includes('\n');

function saveContainer(pm, ctx, ptr) {
    const { tree, owned } = TREE_OF_CONTAINER.get(pm.type);
    const node = { type: tree, ...treeFields(carveOf(pm)) };
    for (const key of owned) if (pm.attrs?.[key] !== undefined && pm.attrs[key] !== null) node[key] = pm.attrs[key];
    if (tree === 'block_quote' && carveOf(pm).$fenced === true) ctx.formats?.set(node, 'fenced');
    let content = pm.content ?? [];
    let offset = 0;
    if (content[0]?.type === 'carveTitle') {
        const saved = saveInlines(content[0].content ?? [], ctx, `${ptr}/content/0`);
        const title = ctx.fed ? spaced(saved, ctx) : saved;
        if (carveOf(content[0]).$loose !== true) tidyTitle(title);
        if (title.length > 0) node.title = title;
        content = content.slice(1);
        offset = 1;
    }
    ctx.caption = tree === 'caption';
    node.children = saveBlocks(content, ctx, ptr, offset);
    ctx.caption = false;
    return node;
}

const LETTER_STYLES = new Set(['a', 'A', 'i', 'I']);

/** The marker of a list that has no Carve one of its kind, from `type` as HTML import reads it (C2-M-031). */
export function defaultMarker(name, attrs) {
    if (name !== 'orderedList') return { kind: 'bullet', char: '-' };
    return { kind: 'ordered', style: LETTER_STYLES.has(attrs?.type) ? attrs.type : '1', delimiter: '.' };
}

/** C2-B-045: letters and numerals have no number below 1. */
const isStart = (start, { style }) => Number.isInteger(start) && start >= (style === '1' ? 0 : 1) && start <= 999_999_999;

function markerOf(pm) {
    const { marker } = treeFields(carveOf(pm));
    const wanted = pm.type === 'orderedList' ? 'ordered' : pm.type === 'bulletList' ? 'bullet' : null;
    return marker === undefined || (wanted !== null && marker.kind !== wanted) ? defaultMarker(pm.type, pm.attrs) : marker;
}

function saveList(pm, ctx, ptr) {
    const fieldsOf = treeFields(carveOf(pm));
    let marker = markerOf(pm);
    if (pm.type === 'orderedList' && isStart(pm.attrs?.start, marker) && pm.attrs.start !== (marker.start ?? 1)) {
        const { start: _start, ...unnumbered } = marker;
        marker = pm.attrs.start === 1 ? unnumbered : { ...marker, start: pm.attrs.start };
    }
    // An item with nothing in it is what Enter or a toggle leaves behind, unless it was loaded empty.
    const children = [];
    for (const [at, item] of (pm.content ?? []).entries()) {
        const itemPtr = `${ptr}/content/${at}`;
        const saved = saveBlocks(item.content ?? [], ctx, itemPtr);
        if (carveOf(item).$empty !== true && saved.length === 0) continue;
        const itemFields = treeFields(carveOf(item));
        const node = tag({ type: 'list_item', ...itemFields }, ctx, itemPtr);
        if (item.type === 'taskItem') {
            const checked = item.attrs?.checked === true;
            if (itemFields.task === undefined || taskChecked(itemFields.task) !== checked) node.task = { mark: checked ? 'x' : ' ' };
        }
        node.children = saved;
        children.push(node);
    }
    if (!children.length) return null;
    const list = { type: 'list', spacing: 'tight', ...fieldsOf, marker, children };
    // The reader takes a list as loose when a line comment block ends an item before the last.
    if (children.slice(0, -1).some(({ children: blocks }) => blocks.length > 1 && blocks.at(-1).type === 'comment' && blocks.at(-1).form === 'line')) list.spacing = 'loose';
    return list;
}

function saveTable(pm, ctx, ptr) {
    const carve = carveOf(pm);
    const dataTable = ctx.dataTable;
    ctx.dataTable = isTableFormat(carve.$data);
    const sections = Array.isArray(carve.$sections) && carve.$sections.length > 0 ? [...carve.$sections] : [{ type: 'table_body' }];
    const pmRows = (pm.content ?? []).map((row, at) => {
        const cells = row.content ?? [];
        const padding = (cell) => carveOf(cell).$pad === true && (cell.content ?? []).every(isPlaceholder);
        // Only the padding behind the last written cell goes: in between, it keeps the cells after it in their column.
        // The commands pass over padding, so an alignment it still has from an earlier text is out of date.
        const kept = [...cells.slice(0, cells.findLastIndex((cell) => !padding(cell)) + 1).entries()]
            .map(([index, cell]) => {
                const single = unpadded(cell.attrs?.carve?.$colspan ? { ...cell, attrs: { ...cell.attrs, colspan: loadedColspan(cell.attrs) } } : cell);
                if (!padding(cell)) return [index, single];
                const { align, ...carve } = carveOf(cell);
                return [index, { ...single, attrs: { ...single.attrs, carve } }];
            });
        return {
            carve: carveOf(row),
            cells: kept.map(([, cell]) => cell),
            ptr: `${ptr}/content/${at}`,
            cellPtrs: kept.map(([index]) => `${ptr}/content/${at}/content/${index}`),
        };
    });
    const placed = placeTableRows(pmRows, sections, carve.$explicitHeader);
    const rowsOf = sections.map(() => []);
    const sameRows = placed.length === carve.$rowCount && placed.every((row, at) =>
        row.carve.$rowIndex === at && row.carve.$section === carve.$rowSections?.[at]);
    const { width, limited } = spanRows(placed, carve.$bareSpans === true, rowsOf, ctx, sameRows);
    ctx.dataTable = dataTable;
    const children = [];
    for (const [index, section] of sections.entries()) {
        if (section.$node !== undefined) {
            children.push(section.$node);
            continue;
        }
        const rows = rowsOf[index];
        if (!rows.some((row) => row.type === 'table_row') && section.$empty !== true) continue;
        if (Array.isArray(section.$after)) rows.push(...section.$after);
        children.push({ ...treeFields(section), type: section.type, children: rows });
    }
    const node = { type: 'table', ...treeFields(carve), children };
    // The listed columns stay beside a count above the limit, and the writer reports them.
    const columns = Array.isArray(node.columns) ? node.columns.slice(0, limited ? undefined : width) : [];
    while (columns.length < width) columns.push({ type: 'table_column' });
    node.columns = columns;
    if (carve.$explicitHeader === true) ctx.explicit?.add(node);
    if (isTableFormat(carve.$data)) {
        if (isDelimited(node)) ctx.formats?.set(node, carve.$data);
        else trimCells(node, ctx);
    }
    return node;
}

const COLSPAN_MARK = { type: 'table_cell', header: false, span: 'colspan', children: [] };
const ROWSPAN_MARK = { type: 'table_cell', header: false, span: 'rowspan', children: [] };

/**
 * Saves the rows into `rowsOf`; returns the width of the widest row, and whether a count is above the limit. A span becomes the cell's counts and the mark
 * cells it covers (C2-B-172 to C2-B-174): a row span stops at the end of its group, and a cell that spans both ways
 * keeps its columns, since a `^` below a cell of more than one column joins nothing. Empty cells stand where the
 * rest of a cut span was, so the cells beside it keep their columns.
 */
function spanRows(placed, bare, rowsOf, ctx, sameRows) {
    let below = [];
    let cut = [];
    let width = 0;
    const { marked, limited, countsOnly } = limitColumns(placed, sameRows);
    let precedingUnchanged = sameRows && !countsOnly;
    const ends = [];
    for (let index = placed.length - 1; index >= 0; index--) {
        ends[index] = placed[index + 1]?.section === placed[index].section ? ends[index + 1] : index + 1;
    }
    for (const [index, row] of placed.entries()) {
        const unchanged = sameCells(row);
        const preserve = precedingUnchanged && unchanged;
        const rowBare = bare || preserve;
        const pattern = preserve && Array.isArray(row.carve.$spanPattern) ? row.carve.$spanPattern : null;
        precedingUnchanged &&= unchanged;
        if (index > 0 && placed[index - 1].section !== row.section) below = [];
        const left = ends[index] - index;
        const cells = [];
        let column = 0;
        const header = row.cells.length > 0 && row.cells.every((cell) => cell.type === 'tableHeader');
        const covered = () => {
            while ((below[column] ?? 0) > 0 || (cut[column] ?? 0) > 0) {
                if (!((below[column] ?? 0) > 0)) cells.push({ type: 'table_cell', header, children: [{ type: 'cell_paragraph', children: [] }] });
                else if (!rowBare && !countsOnly) cells.push({ ...ROWSPAN_MARK });
                column++;
            }
        };
        for (const [at, pmCell] of row.cells.entries()) {
            covered();
            const cell = saveCell(pmCell, ctx, row.cellPtrs[at]);
            const count = spanCount(pmCell.attrs?.colspan);
            const colspan = writtenColspan(count, marked[index]?.[at]);
            const full = spanCount(pmCell.attrs?.rowspan);
            let rowspan = Math.min(full, left);
            if (colspan > 1 && rowspan > 1 && !rowBare) rowspan = 1;
            if (!rowBare && full > rowspan) for (let offset = 0; offset < colspan; offset++) cut[column + offset] = full;
            if (colspan > 1) cell.colspan = count;
            if (rowspan > 1) cell.rowspan = rowspan;
            cells.push(cell);
            for (let offset = 1; offset < colspan; offset++) if (!rowBare && !countsOnly) cells.push({ ...COLSPAN_MARK });
            for (let offset = 0; offset < colspan; offset++) if (rowspan > 1) below[column + offset] = rowspan;
            column += colspan;
        }
        covered();
        width = Math.max(width, column);
        below = below.map((count) => Math.max(0, (count ?? 0) - 1));
        cut = cut.map((count) => Math.max(0, (count ?? 0) - 1));
        if (Array.isArray(row.carve.$before)) rowsOf[row.section].push(...row.carve.$before);
        const saved = pattern === null ? cells : restoreSpanPattern(pattern, cells);
        rowsOf[row.section].push(tag({ type: 'table_row', ...treeFields(row.carve), children: saved }, ctx, row.ptr));
    }
    return { width, limited };
}

/** Restore the supplied row's marks while its editable cells retain their original order. */
function restoreSpanPattern(pattern, cells) {
    let at = 0;
    return pattern.map((span) => span === null ? cells[at++]
        : { ...(span === 'colspan' ? COLSPAN_MARK : ROWSPAN_MARK) });
}

function saveCell(pm, ctx, ptr) {
    const content = pm.content ?? [];
    const single = content.filter((child) => !isPlaceholder(child)).length === 1;
    const children = [];
    for (const [at, child] of content.entries()) {
        if (isPlaceholder(child)) continue;
        (ctx.cellBlocks ??= new Set()).add(child);
        const outer = { cell: ctx.cell, cellLine: ctx.cellLine };
        ctx.cell = true;
        ctx.cellLine = single && child.type === 'paragraph' ? child : null;
        // The paragraph of a cleared cell keeps its id and metadata.
        const saved = saveBlockRun(child, ctx, `${ptr}/content/${at}`, single && child.type === 'paragraph');
        Object.assign(ctx, outer);
        const [node] = saved;
        if (node === undefined) continue;
        if ((child.type === 'paragraph' || child.type === 'image') && carveOf(child).$type === undefined && single) {
            node.type = 'cell_paragraph';
            delete node.role;
        }
        if (node.type === 'cell_paragraph' && ctx.fed) node.children = spaced(node.children, ctx);
        children.push(...saved);
    }
    // A cell the editor created empty still needs content; an empty cell reads as one empty cell paragraph.
    if (children.length === 0 && carveOf(pm).$empty !== true) children.push({ type: 'cell_paragraph', children: [] });
    const { colspan: _colspan, rowspan: _rowspan, ...carved } = treeFields(carveOf(pm));
    return tag({ type: 'table_cell', ...carved, header: pm.type === 'tableHeader', children }, ctx, ptr);
}

/** A title is written on one line. */
const oneLineTitle = (title) => title.replace(/[ \t\r\n]+/g, (space) => (/[\r\n]/.test(space) ? ' ' : space));

/** Whether the title of a loaded reference image was changed. JSON from an older version of the kit has no `$title`. */
function hasNewTitle(pm) {
    const { $title } = carveOf(pm);
    return typeof $title === 'string' && oneLineTitle(String(pm.attrs?.title ?? '')) !== oneLineTitle($title);
}

/**
 * The title Tiptap's Link gives a link; a reference takes it from its definition. A loaded title is also in `carve`,
 * since the Link of Tiptap 2 has no `title`: there it is undefined, and only an empty or null one was removed.
 */
function withLinkTitle(node, mark) {
    const title = mark.attrs?.title;
    if (mark.type !== 'link' || node.key !== undefined || title === undefined || title === node.tooltip) return node;
    if (typeof title === 'string' && title !== '') node.tooltip = oneLineTitle(title);
    else if ((title === '' || title === null) && mark.attrs.carve?.$titled === true) delete node.tooltip;
    return node;
}

/** The size Tiptap's Image gives an image, as the attributes Carve writes it with. A loaded one has them in `carve`. */
function withImageSize(node, attrs) {
    const size = ['width', 'height'].filter((name) => attrs?.[name] !== null && attrs?.[name] !== undefined && attrs[name] !== '');
    if (size.length === 0) return node;
    const others = (node.attrs?.keyValues ?? []).filter(([name]) => !size.includes(name.toLowerCase()));
    node.attrs = { ...node.attrs, keyValues: [...others, ...size.map((name) => [name, String(attrs[name])])] };
    return node;
}

/** Values that the mapping or built-in mark writes, excluding editor-only attributes. */
function savedMarkValues(mark, mapping) {
    const host = mapping.marks.get(mark.type);
    if (host?.as !== undefined) return mappedAttrs(host, mark.attrs).keyValues ?? [];
    if (host !== undefined) {
        const outer = Object.entries(mark.attrs ?? {}).filter(([name]) => name !== 'carve' && !host.ignoredAttributes?.includes(name));
        return [outer.sort(([a], [b]) => a.localeCompare(b)), Object.entries(treeFields(mark.attrs?.carve)).sort(([a], [b]) => a.localeCompare(b))];
    }
    const spec = TREE_OF_MARK.get(mark.type);
    const values = treeFields(mark.attrs?.carve);
    for (const name of spec?.owned ?? []) {
        const value = mark.attrs?.[name];
        if (value !== null && value !== undefined) values[name] = name === 'href' ? destination(value, values) : value;
    }
    return withLinkTitle(values, mark);
}

/** A loaded id and the attributes the editor owns identify one mark instance. */
function markKey(mark, mapping) {
    const id = mark.attrs?.carve?.$id;
    const values = savedMarkValues(mark, mapping);
    return JSON.stringify([mark.type, id ?? null, values]);
}

/** Give legacy host marks distinct free depths; editor-added kit marks stay innermost. */
function openingDepths(fresh, openCount, mapping) {
    let used;
    let next = openCount;
    for (const entry of fresh) {
        const depth = entry.mark.attrs?.carve?.$depth;
        if (Number.isInteger(depth)) entry.depth = depth;
        else if (mapping.marks.has(entry.mark.type)) {
            used ??= new Set(fresh.map(({ mark }) => mark.attrs?.carve?.$depth).filter((value) => Number.isInteger(value)));
            while (used.has(next)) next++;
            entry.depth = next;
            used.add(next);
        } else entry.depth = Infinity;
    }
}

const withLf = (text) => text.replaceAll('\r\n', '\n');

/**
 * `pm` without the CR of each CRLF in its text, also where a mark parts the two: that CR belongs to the line ending
 * (C2-B-010). A lone CR is text. An address (`destination`) and the attributes of a host's own node stay as they are.
 */
function withoutCrLf(pm, mapping) {
    const literal = carveOf(pm).$literalCr === true;
    let out = pm;
    if (typeof pm?.text === 'string' && pm.text.includes('\r\n')) out = { ...out, text: withLf(pm.text) };
    if (pm?.attrs && !literal && !mapping.nodes.has(pm.type)) {
        for (const [name, value] of Object.entries(pm.attrs)) {
            if (typeof value !== 'string' || name === 'src' || name === 'href' || !value.includes('\r\n')) continue;
            if (out.attrs === pm.attrs) out = { ...out, attrs: { ...pm.attrs } };
            out.attrs[name] = withLf(value);
        }
    }
    if (!Array.isArray(pm?.content)) return out;
    const content = pm.content.map((child, at) => {
        if (literal && child?.type === 'text') return child;
        const next = pm.content[at + 1];
        const parted = child?.type === 'text' && child.text?.endsWith('\r') && next?.type === 'text' && next.text?.startsWith('\n');
        return withoutCrLf(parted ? { ...child, text: child.text.slice(0, -1) } : child, mapping);
    });
    return content.some((child, at) => child !== pm.content[at]) ? { ...out, content } : out;
}

/**
 * Notes a literal CR before a line feed on the loaded node that holds the text, so a save keeps it. The parser dropped
 * the CR of each line ending, so one that is left there is content. A host's node needs the `carve` attribute for it.
 */
function noteLiteralCr(pm, mapping) {
    if (pm.type === 'text') return;
    for (const child of pm.content ?? []) noteLiteralCr(child, mapping);
    if (mapping.nodes.has(pm.type) && mapping.nodes.get(pm.type).carve !== true) return;
    const own = { ...pm, content: (pm.content ?? []).filter((child) => child.type === 'text') };
    if (withoutCrLf(own, mapping) !== own) pm.attrs = { ...pm.attrs, carve: { ...carveOf(pm), $literalCr: true } };
}

/** Whitespace around a line feed in text, which one soft break replaces. */
const LINE_FEED = /[ \t]*\n[ \t\n]*/;

/** `content` of a data cell without the line feeds at either end that a mark covers. */
function edgeLineFeedsDropped(content) {
    // Marked text keeps its other line feeds until `trimCells`.
    const out = content.map((pm, at) => ({ pm, at })).filter(({ pm }) => pm?.text !== '');
    const fed = ({ pm }) => pm?.type === 'text' && pm.marks?.length > 0 && !pm.marks.some((mark) => mark.type === 'code');
    let start = 0;
    let end = out.length;
    // Whether the entry `at` an edge held only line feeds; otherwise it loses those at the edge.
    const drops = (at, edge) => {
        const { pm, at: index } = out[at];
        if (!edge.exec(pm.text)?.[0].includes('\n')) return false;
        const text = pm.text.replace(edge, '');
        out[at] = { pm: { ...pm, text }, at: index };
        return text === '';
    };
    while (start < end && fed(out[start]) && drops(start, /^[ \t\n]+/)) start++;
    while (end > start && fed(out[end - 1]) && drops(end - 1, /(?<![ \t\n])[ \t\n]+$/)) end--;
    return out.slice(start, end);
}

/**
 * `content` with each line feed in plain text read as a soft break, as the HTML importer reads it.
 * Only the HTML input stream puts one there: it turns a lone CR, which is text (C2-B-010), into a
 * line feed (C2-H-195 row 1). A break at either end of the textblock is dropped. Null when no text holds one.
 */
function withLineFeeds(content, ctx) {
    if (!content.some((pm) => pm?.type === 'text' && pm.text?.includes('\n'))) return null;
    if (ctx.cell && ctx.dataTable) return edgeLineFeedsDropped(content);
    const out = [];
    for (const [at, pm] of content.entries()) {
        if (pm?.text === '') continue;
        // Code keeps its line feeds; so does a cell's plain text, which the writer spells as a data table (C2-B-180).
        const marks = pm?.marks ?? [];
        if (pm?.type !== 'text' || !pm.text?.includes('\n') || marks.some((mark) => mark.type === 'code') || (ctx.cell && marks.length === 0)) {
            out.push({ pm, at });
            continue;
        }
        for (const [index, part] of pm.text.split(LINE_FEED).entries()) {
            if (index > 0) {
                const soft = { type: 'carveSoftBreak', ...(pm.marks ? { marks: pm.marks } : {}) };
                ctx.lineFeeds.add(soft);
                ctx.fed = true;
                out.push({ pm: soft, at });
            }
            if (part !== '') out.push({ pm: { ...pm, text: part }, at });
        }
    }
    const fed = (entry) => entry !== undefined && ctx.lineFeeds.has(entry.pm);
    while (fed(out[0])) out.shift();
    while (fed(out[out.length - 1])) out.pop();
    return out.filter((entry, index) => !(fed(entry) && out[index - 1]?.pm.type === 'carveSoftBreak'));
}

/**
 * An unmarked soft break at either end of a textblock has no source spelling: a line feed there ends or
 * opens the block. Splitting a paragraph at a line boundary (Enter, or a block inserted there) leaves one,
 * so it is dropped as withLineFeeds drops an imported one. A marked break sits in a container such as a
 * link (`[\nx](u)`), which spells it, and stays.
 */
function edgeSoftBreaksDropped(entries) {
    const bare = (entry) => entry.pm?.type === 'carveSoftBreak' && !(entry.pm.marks?.length > 0);
    let first = 0;
    let last = entries.length;
    while (first < last && bare(entries[first])) first++;
    while (last > first && bare(entries[last - 1])) last--;
    return first === 0 && last === entries.length ? entries : entries.slice(first, last);
}

/** A mark that is one thing in the document: a note, a citation, or a span others can refer to. */
export function isWholeMark(mark) {
    // The type of an editor mark is an object, that of a JSON mark its name.
    return ['carveInlineFootnote', 'carveInlineExtension'].includes(mark.type.name ?? mark.type) || typeof mark.attrs?.carve?.attrs?.id === 'string';
}

function saveInlines(content, ctx, base, textblock = false) {
    const fed = withLineFeeds(content, ctx);
    // withoutCrLf empties a text that held only the CR.
    const loaded = (fed ?? content.map((pm, at) => ({ pm, at }))).filter(({ pm }) => pm?.text !== '');
    const entries = textblock ? edgeSoftBreaksDropped(loaded) : loaded;
    const leaves = entries.map((entry) => {
        const { pm, at } = entry;
        const ptr = `${base}/content/${at}`;
        const kept = [...(pm.marks ?? []).entries()].filter(([, mark]) => mark.type !== 'code' && mark.type !== 'carveTextData');
        const marks = kept.map(([, mark]) => mark);
        return { pm, ptr, marks, markPtrs: kept.map(([index]) => `${ptr}/marks/${index}`), keys: marks.map((mark) => markKey(mark, ctx.mapping)) };
    });
    // How far each mark runs from each leaf: a longer run opens outside a shorter one.
    const runs = leaves.map(() => new Map());
    for (let index = leaves.length - 1; index >= 0; index--) {
        for (const key of leaves[index].keys) runs[index].set(key, 1 + (runs[index + 1]?.get(key) ?? 0));
    }
    const root = { children: [] };
    const stack = [];
    for (const [index, leaf] of leaves.entries()) {
        let keep = 0;
        while (keep < stack.length && leaf.keys.includes(stack[keep].key)) keep++;
        // A note or citation cut in two would be two of them, so a mark that ends inside one closes before it.
        const open = new Set(stack.slice(0, keep).map((entry) => entry.key));
        const whole = Math.max(0, ...leaf.marks.map((mark, order) => (isWholeMark(mark) && !open.has(leaf.keys[order]) ? runs[index].get(leaf.keys[order]) : 0)));
        if (whole > 0) keep = Math.min(keep, ...stack.slice(0, keep).flatMap((entry, at) => (runs[index].get(entry.key) < whole ? [at] : [])));
        stack.length = keep;
        const opened = new Set(stack.map((entry) => entry.key));
        const fresh = leaf.marks
            .map((mark, order) => ({ mark, order, key: leaf.keys[order], ptr: leaf.markPtrs[order] }))
            .filter((entry) => !opened.has(entry.key));
        openingDepths(fresh, stack.length, ctx.mapping);
        fresh.sort((a, b) => runs[index].get(b.key) - runs[index].get(a.key) || a.depth - b.depth || a.order - b.order);
        for (const entry of fresh) {
            const node = tag(markNode(entry.mark, ctx), ctx, entry.ptr);
            (stack[stack.length - 1]?.node ?? root).children.push(node);
            stack.push({ key: entry.key, node });
        }
        const node = saveLeaf(leaf.pm, ctx, leaf.ptr);
        if (fed !== null && ctx.lineFeeds.has(leaf.pm)) ctx.lineFeeds.add(node);
        (stack[stack.length - 1]?.node ?? root).children.push(node);
    }
    return root.children;
}

const DESTINATION_SPACE = /[ \t\r\n]/;

/**
 * A destination holds no whitespace (C2-I-067): as in the HTML import, whitespace is removed at the edges and percent-encoded
 * elsewhere (C2-M-050). A lone CR is no line ending (C2-B-010): a parsed destination can hold one and keeps it.
 * A reference keeps the address it resolved to, as a heading id can hold a space.
 */
export function destination(url, node) {
    if (node.key !== undefined || typeof url !== 'string' || !/[ \t\n]/.test(url)) return url;
    let start = 0;
    let end = url.length;
    while (start < end && DESTINATION_SPACE.test(url[start])) start++;
    while (end > start && DESTINATION_SPACE.test(url[end - 1])) end--;
    return url.slice(start, end).replace(/[ \t\r\n]/g, encodeURIComponent);
}

function markNode(mark, ctx) {
    const host = ctx.mapping.marks.get(mark.type);
    if (host !== undefined) return saveMappedMark(mark, host);
    const spec = TREE_OF_MARK.get(mark.type);
    if (spec === undefined) throw new TypeError(`proseMirrorToTree: no Carve node for the ProseMirror mark "${mark.type}"`);
    const node = { type: spec.tree, ...treeFields(mark.attrs?.carve) };
    for (const key of spec.owned) if (mark.attrs?.[key] !== undefined && mark.attrs[key] !== null) node[key] = key === 'href' ? destination(mark.attrs[key], node) : mark.attrs[key];
    withLinkTitle(node, mark).children = [];
    if (mark.attrs?.carve?.$defined === true) ctx.defined.add(node);
    if (node.type === 'link' && node.key !== undefined) {
        // JSON from an older version of the kit has no `$address`.
        const address = mark.attrs.carve.$address;
        // Tiptap empties an address whose scheme it does not allow.
        if (!node.href) {
            if (typeof address === 'string') node.href = address;
            else delete node.href;
        }
        if (address === (node.href ?? null)) ctx.loaded?.add(node);
        else if (address !== undefined) {
            for (const key of ['key', 'namespace', 'refForm']) delete node[key];
            node.href = destination(node.href, node);
        }
    }
    return node;
}

function saveLeaf(pm, ctx, ptr) {
    return tag(saveLeafOf(pm, ctx, ptr), ctx, ptr);
}

/** A split text node may leave its metadata mark on several fragments; only one keeps its host id. */
function textMetadata(mark, ctx) {
    const metadata = treeFields(mark?.attrs?.carve);
    const id = ctx.identityV1 ? metadata.data?.['carve.identity']?.id : undefined;
    if (typeof id !== 'string') return metadata;
    if (!ctx.textIds.has(id)) {
        ctx.textIds.add(id);
        return metadata;
    }
    const data = { ...metadata.data };
    delete data['carve.identity'];
    if (Object.keys(data).length > 0) metadata.data = data;
    else delete metadata.data;
    return metadata;
}

/** Whether the alt text of a reference image is still its key, which is written as in the source. */
function namesItself({ key, alt }) {
    const name = (text) => text.replace(/[ \t\n]+/g, ' ').replace(/^ | $/g, '');
    return name(String(key).replace(/\\([!-/:-@[-`{-~])/g, '$1')) === name(alt ?? '');
}

function saveLeafOf(pm, ctx, ptr) {
    const host = ctx.mapping.nodes.get(pm.type);
    if (host !== undefined) return saveMapped(pm, host, 'inline', ctx, ptr);
    const carve = carveOf(pm);
    switch (pm.type) {
        case 'text': {
            const code = (pm.marks ?? []).find((mark) => mark.type === 'code');
            if (code !== undefined) return { type: 'code', ...treeFields(code.attrs?.carve), value: pm.text };
            const carrier = (pm.marks ?? []).find((mark) => mark.type === 'carveTextData');
            return carrier === undefined ? { type: 'text', value: pm.text } : { type: 'text', ...textMetadata(carrier, ctx), value: pm.text };
        }
        case 'hardBreak': return { type: 'hard_break', ...treeFields(carve) };
        case 'carveSoftBreak': return { type: 'soft_break', ...treeFields(carve) };
        case 'image': {
            const node = { type: 'image', ...treeFields(carve) };
            if (carve.$defined === true) ctx.defined.add(node);
            // A new address makes a reference a direct image. JSON from an older version of the kit has no `$address`.
            if (pm.attrs?.src && carve.$address !== undefined && pm.attrs.src !== carve.$address) ctx.readdressed.add(node);
            for (const [attr, key] of [['src', 'src'], ['alt', 'alt'], ['title', 'tooltip']]) {
                const value = pm.attrs?.[attr];
                if (typeof value === 'string') node[key] = key === 'src' ? destination(value, node) : key === 'tooltip' ? oneLineTitle(value) : value;
            }
            // So does a new title, when there is an address to write it with.
            if (hasNewTitle(pm)) {
                ctx.retitled.push(node);
                if (node.src) ctx.readdressed.add(node);
                if (node.tooltip === '') delete node.tooltip;
            }
            // Here the alt text is the name of the reference, so another one needs the form that has both.
            if (['collapsed', 'shortcut'].includes(node.refForm) && !namesItself(node)) node.refForm = 'full';
            return withImageSize(node, pm.attrs);
        }
        case 'carveMath': return { type: 'math', ...treeFields(carve), display: pm.attrs?.display === true, value: pm.attrs?.value ?? '' };
        case 'carveFootnoteRef': return { type: 'footnote_ref', ...treeFields(carve), key: String(pm.attrs?.key ?? ''), namespace: 'footnote' };
        case 'carveInline': {
            const { $defined, ...node } = clean(carve);
            // Quotes and dashes in code are the characters that were typed.
            if (node.type === 'smart_punctuation' && typeof node.source === 'string' && (pm.marks ?? []).some((mark) => mark.type === 'code')) return { type: 'code', value: node.source };
            return restoreHeld(node, $defined, ctx);
        }
        default: throw new TypeError(`proseMirrorToTree: no Carve node for the ProseMirror inline "${pm.type}"`);
    }
}
