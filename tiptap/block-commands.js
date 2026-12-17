import { createNodeFromContent, Extension, extensions, getNodeType } from '@tiptap/core';
import { AllSelection, EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { liftTarget } from '@tiptap/pm/transform';
import { markupStep } from './anchor-rules.js';
import { lines } from './one-line.js';
import { besideFigureAt, figureDepth, holdsOther, lineComment, outsideFigure, pasteAcrossFigure } from './figure-edits.js';
import { migrateProseMirrorJson } from './migrate.js';
import { behindSource, inEditor, sourceSelected } from './source-view.js';
import { Fragment, Slice } from '@tiptap/pm/model';

/** Blocks whose text readers do not see. Commands pass over them. */
const DATA = new Set(['carveFrontmatter', 'carveComment', 'carveRawBlock']);

/** The blocks with text and the leaf blocks in the selection, which is several ranges for table cells. */
function selectedBlocks({ doc, selection }) {
    const blocks = [];
    for (const { $from, $to } of selection.ranges) {
        doc.nodesBetween($from.pos, $to.pos, (node, pos, parent, index) => {
            if (!node.isTextblock && !node.isLeaf) return true;
            blocks.push({ node, pos, parent, index });
            return false;
        });
    }
    return blocks;
}

/** Whether the selection covers a data block and more. */
export function coversData(state) {
    const blocks = selectedBlocks(state);
    return blocks.length > 1 && blocks.some(({ node }) => DATA.has(node.type.name));
}

/** A figure's image or formula, a caption, a cell: lines that stay what they are when the blocks around them change. */
const fixedLine = ({ node, parent, index }) => lines.has(node.type.name) || lines.has(parent.type.name) ||
    (parent.type.name === 'carveCaptioned' && index === 0 && node.type.name === 'carveMedia');

function holdsFixedLine(block) {
    let found = false;
    block.descendants((node, pos, parent, index) => {
        found ||= !node.isInline && fixedLine({ node, parent, index });
        return !found && !node.isTextblock;
    });
    return found;
}

/** The blocks of the selection that can become `type`. An empty paragraph among them is a placeholder, such as the one Tiptap keeps at the end. */
function convertible(state, type, rules = true) {
    return selectedBlocks(state).filter(({ node, parent, index }) => !(rules && fixedLine({ node, parent, index })) && node.isTextblock &&
        !(node.type.name === 'paragraph' && node.content.size === 0) && parent.canReplaceWith(index, index + 1, type));
}

const matches = (node, type, attributes) => node.type === type && Object.entries(attributes).every(([name, value]) => node.attrs[name] === value);

const withinBlock = ({ $from, $to }) => $from.sameParent($to) && $from.parent.isTextblock;

const stock = extensions.Commands.config.addCommands();

/** The content a command inserts. Invalid content is left to the command, which refuses it. */
function parsed(value, { schema, options }, { parseOptions, errorOnInvalidContent = options.enableContentCheck } = {}) {
    try {
        const content = Fragment.from(createNodeFromContent(value, schema, {
            parseOptions: { preserveWhitespace: 'full', ...(parseOptions ?? options.parseOptions) }, errorOnInvalidContent,
        }));
        content.forEach((node) => node.check());
        return content;
    } catch {
        return null;
    }
}

/** Inserts over a range that starts in a figure and ends in the text of what follows it, as a paste there. */
function insertAcross({ state, tr, dispatch }, { from, to }, content, inline, { updateSelection = true, applyInputRules, applyPasteRules } = {}) {
    if (from === undefined) return false;
    const { schema } = state;
    // Not the state's: an earlier step of the same command can have changed the document.
    const { doc } = tr;
    const [$from, $to] = [doc.resolve(from), doc.resolve(to)];
    // Up to the figure's own caption the stock command writes text, but loses another inline node to the image's line.
    if (!$to.parent.isTextblock || (to <= $from.after(figureDepth($from)) && ($from.sameParent($to) || !holdsOther(inline, lineComment)))) return false;
    if (!dispatch) return true;
    // Plain text goes in as it is, as in the stock command.
    const literal = typeof content === 'string' && inline.content.every((node) => node.isText && !node.marks.length);
    const added = literal ? Fragment.from(schema.text(content)) : inline;
    const { selection, steps: { length: earlier } } = tr;
    return pasteAcrossFigure({
        state: { doc, schema, tr, selection: new TextSelection($from, $to) },
        dispatch() {
            tr.setMeta('paste', undefined).setMeta('uiEvent', undefined);
            if (!earlier) tr.setMeta('carveRange', { from, to });
            const inserted = { from: tr.selection.from - added.size, text: literal ? content : added };
            if (applyInputRules) tr.setMeta('applyInputRules', inserted);
            if (applyPasteRules) tr.setMeta('applyPasteRules', inserted);
            if (updateSelection) return;
            const moved = tr.mapping.slice(earlier);
            const caret = tr.selection.from;
            // The image or formula that stays is written anew, as a paragraph.
            const kept = (pos) => pos >= $from.start() && (pos < from || (pos === from && !selection.empty && selection.to === from));
            const place = (pos) => {
                if (kept(pos)) return moved.map($from.before(figureDepth($from)), -1) + 1 + pos - $from.start();
                if (pos < from || pos > $to.end()) return moved.map(pos);
                // What was replaced has no place of its own any more. The rest of the last block is written anew too, so
                // a place in it counts from the block's end.
                return pos < to || (pos === to && selection.from < to) ? caret : moved.map($to.after()) - 1 - ($to.end() - pos);
            };
            // A selected node that was replaced, as a whole or in part, leaves the caret where the new content ends.
            const replaced = selection.from >= $from.before(figureDepth($from)) && !kept(selection.from) && selection.from < to && moved.mapResult(selection.from).deletedAfter;
            if (selection instanceof NodeSelection && replaced) tr.setSelection(TextSelection.create(tr.doc, caret));
            else if (selection instanceof NodeSelection && (kept(selection.from) || (selection.from >= to && selection.from < $to.end()))) tr.setSelection(NodeSelection.create(tr.doc, place(selection.from)));
            else if (!(selection instanceof TextSelection)) tr.setSelection(selection.map(tr.doc, moved));
            else tr.setSelection(TextSelection.between(tr.doc.resolve(place(selection.anchor)), tr.doc.resolve(place(selection.head))));
        },
    }, new Slice(added, 0, 0), true);
}

/** Whether the caret's block stands right before or behind a data block or a block the kit keeps whole. An empty block that can go is removed instead. */
function besideData({ selection: { empty, $from } }, side) {
    if (!empty || !$from.parent.isTextblock) return false;
    const [owner, index] = [$from.node(-1), $from.index(-1)];
    if (!$from.parent.content.size && owner.canReplace(index, index + 1)) return false;
    const block = owner.maybeChild(index + side);
    return Boolean(block) && (DATA.has(block.type.name) || block.type.name === 'carveBlock');
}

// Clearing a block resets its attributes. Its id, classes and key-values are the author's, not
// formatting, so they come along.
function carryAttributes(tr, first) {
    for (let index = first, { length } = tr.steps; index < length; index++) {
        const step = tr.steps[index];
        const attrs = markupStep(step) && tr.docs[index].nodeAt(step.from)?.attrs.carve?.attrs;
        if (!attrs) continue;
        const pos = tr.mapping.slice(index + 1).map(step.from + 1) - 1;
        const node = tr.doc.nodeAt(pos);
        if (node?.isTextblock && !node.attrs.carve?.attrs) tr.setNodeAttribute(pos, 'carve', { ...node.attrs.carve, attrs });
    }
}

// `clearNodes` as in Tiptap 3: Tiptap 2 lifts less deeply and throws on a selected block with inline atoms.
// `keep` leaves figure lines, captions, titles and cells where they are.
function clearBlocks(tr, keep = false) {
    const first = tr.steps.length;
    for (const { $from, $to } of tr.selection.ranges) {
        let before;
        do {
            before = tr.doc;
            const outer = tr.mapping.slice(first);
            const start = tr.steps.length;
            before.nodesBetween(outer.map($from.pos), outer.map($to.pos), (node, pos, parent, index) => {
                if (node.isInline || node.type.name === 'carveMedia' || (keep && node.isTextblock && fixedLine({ node, parent, index }))) return false;
                if (keep && holdsFixedLine(node)) return true;
                const moved = tr.mapping.slice(start);
                const $start = tr.doc.resolve(moved.map(pos));
                const range = $start.blockRange(tr.doc.resolve(moved.map(pos + node.nodeSize)));
                if (!range) return true;
                const depth = liftTarget(range);
                if (node.isTextblock) {
                    const { defaultType } = $start.parent.contentMatchAt($start.index());
                    const target = tr.doc.nodeAt(range.start);
                    if (defaultType && target && !target.hasMarkup(defaultType) && defaultType.validContent(target.content)) {
                        tr.setNodeMarkup(range.start, defaultType);
                    }
                }
                if (depth !== null) tr.lift(range, depth);
                return true;
            });
        } while (!tr.doc.eq(before));
    }
    carryAttributes(tr, first);
}

function convert(tr, blocks, type, attributes) {
    // Back to front, so the earlier positions stay valid.
    for (const { node, pos } of blocks.reverse()) {
        const carve = type.spec.attrs?.carve !== undefined ? { carve: node.attrs.carve } : {};
        tr.setBlockType(pos + 1, pos + 1, type, { ...carve, ...attributes });
    }
}

/**
 * `setNode` and `toggleNode` (headings, paragraphs, code blocks) over more than one block: each block keeps its own id and
 * attributes, where the stock commands drop them, and data blocks stay as they are.
 */
export const CarveBlockCommands = Extension.create({
    name: 'carveBlockCommands',
    addOptions: () => ({ editingRules: true }),
    addCommands() {
        const rules = this.options.editingRules;
        // The stock commands delete an atom beside the caret at once. Refusing leaves it to the next command of the
        // key, which selects the block.
        const joining = (name, side) => () => (props) => !(rules && besideData(props.state, side)) && stock[name]()(props);
        return {
            joinBackward: joining('joinBackward', -1),
            joinForward: joining('joinForward', 1),
            blur: () => (props) => {
                const { editor, view } = props;
                // The field of a block can have the focus in place of the text.
                requestAnimationFrame(() => {
                    if (editor.isDestroyed) return;
                    const { activeElement } = view.root;
                    if (inEditor(view, activeElement)) activeElement.blur();
                });
                return stock.blur()(props);
            },
            insertContentAt: (given, value, options) => (props) => {
                const content = migrateProseMirrorJson(value);
                // Content goes behind a selected block whose text readers do not see, not over it. Stock commands name the
                // selection as the range, the horizontal rule of Tiptap 2 with one position before it.
                const { from, to } = props.tr.selection;
                const over = rules && !props.tr.getMeta('carveReplacesDocument') && sourceSelected(props.tr) && given.to === to && (given.from === from || (value?.type === 'horizontalRule' && given.from === from - 1 && !props.tr.selection.$from.parentOffset));
                const position = over ? behindSource(props.tr) : given;
                const beside = rules ? besideFigureAt(props.tr.doc, position) : null;
                const inFigure = rules && figureDepth(props.tr.doc.resolve(position.from ?? position));
                const nodes = (inFigure || beside !== null) && parsed(content, props.editor, options);
                const inline = inFigure && nodes && props.state.schema.nodes.paragraph.validContent(nodes) ? nodes : null;
                // A single paragraph is text for a caption or in place of the image, but has no place in the image's line.
                const caret = position.from === undefined || position.from === position.to;
                if (beside !== null && nodes?.firstChild?.isBlock && ((inFigure && caret) || nodes.childCount > 1 || nodes.firstChild.type.name !== 'paragraph')) {
                    if (!props.tr.docChanged) props.tr.setMeta('carveRange', { from: beside, to: beside });
                    return stock.insertContentAt(beside, content, options)(props);
                }
                const outside = inline && outsideFigure(props.tr.doc, position, inline);
                const { doc } = props.tr;
                if (inline?.size && insertAcross(props, position, content, inline, options)) {
                    // The stock command, run on a copy, reports content the schema does not know.
                    if (props.dispatch && props.editor.options.emitContentError) stock.insertContentAt(position, content, options)({ ...props, tr: EditorState.create({ doc }).tr });
                    return true;
                }
                if (inline && !outside && !props.tr.docChanged && position.from < position.to) props.tr.setMeta('carveRange', position);
                if (!outside) {
                    const { tr, tr: { selection, steps: { length: earlier } } } = props;
                    const done = stock.insertContentAt(position, content, options)(props);
                    // Text over the image and a part of the caption: a selection in what it replaced ends behind it.
                    if (done && inline && options?.updateSelection === false && tr.steps.length > earlier && selection instanceof TextSelection
                        && !selection.empty && selection.from < position.to && selection.to > position.from) {
                        const moved = tr.mapping.slice(earlier);
                        const place = (pos) => tr.doc.resolve(moved.map(pos >= position.from && pos < position.to ? position.to : pos));
                        tr.setSelection(TextSelection.between(place(selection.anchor), place(selection.head)));
                    }
                    return done;
                }
                if (!props.dispatch) return true;
                const { tr } = props;
                const { selection, steps: { length: earlier } } = tr;
                tr.replaceWith(outside.from, outside.to, props.state.schema.nodes.paragraph.create(outside.attrs, outside.rest));
                const inserted = stock.insertContentAt(outside.from + 1, content, options)(props);
                if (options?.updateSelection === false && inserted && outside.from < outside.to) {
                    const moved = tr.mapping.slice(earlier);
                    // Behind the new text, where the comments of the image's line follow. What is gone leaves its places there.
                    const end = moved.map(outside.to) - 1 - outside.rest.size;
                    const line = doc.resolve(position.to).end();
                    const place = (pos) => (pos < outside.from || pos >= outside.to ? moved.map(pos) : pos >= position.to && pos <= line ? end + pos - position.to : end);
                    if (selection instanceof NodeSelection && selection.from >= position.to && selection.to <= line) tr.setSelection(NodeSelection.create(tr.doc, place(selection.from)));
                    else if (!(selection instanceof AllSelection) && selection.from < outside.to && selection.to > outside.from) tr.setSelection(TextSelection.between(tr.doc.resolve(place(selection.anchor)), tr.doc.resolve(place(selection.head))));
                }
                return inserted;
            },
            clearNodes: () => (props) => {
                if (!rules) return stock.clearNodes()(props);
                if (props.dispatch) clearBlocks(props.tr);
                return true;
            },
            setNode: (typeOrName, attributes = {}) => (props) => {
                const { state, tr, dispatch } = props;
                const type = getNodeType(typeOrName, state.schema);
                const blocks = type.isTextblock && !withinBlock(state.selection) ? convertible(state, type, rules) : [];
                // Stock also lifts blocks out of a list to convert them.
                if (blocks.length === 0) {
                    if (coversData(state)) return false;
                    if (!rules || !type.isTextblock || withinBlock(state.selection)) return stock.setNode(typeOrName, attributes)(props);
                    // Tried on a copy first: lifting blocks that still cannot convert would be an edit of its own.
                    const copy = EditorState.create({ doc: tr.doc, selection: state.selection }).tr;
                    clearBlocks(copy, true);
                    if (!convertible(copy, type).length) return false;
                    if (!dispatch) return true;
                    return props.chain().command(({ tr: cleared }) => {
                        clearBlocks(cleared, true);
                        convert(cleared, convertible(cleared, type), type, attributes);
                        return true;
                    }).run();
                }
                const changes = blocks.filter(({ node }) => !matches(node, type, attributes));
                if (dispatch) convert(tr, [...changes], type, attributes);
                return changes.length > 0;
            },
            toggleNode: (typeOrName, toggleTypeOrName, attributes = {}) => (props) => {
                const { state, commands } = props;
                const type = getNodeType(typeOrName, state.schema);
                const blocks = withinBlock(state.selection) ? [] : convertible(state, type, rules);
                if (blocks.length === 0) {
                    if (coversData(state)) return false;
                    return !rules || withinBlock(state.selection) ? stock.toggleNode(typeOrName, toggleTypeOrName, attributes)(props)
                        : commands.setNode(typeOrName, attributes);
                }
                return blocks.every(({ node }) => matches(node, type, attributes)) ? commands.setNode(toggleTypeOrName) : commands.setNode(typeOrName, attributes);
            },
        };
    },
});
