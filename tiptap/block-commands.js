import { Extension, extensions, getNodeType } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { markupStep } from './anchor-rules.js';
import { lines } from './one-line.js';

/** Blocks whose text is data or hidden, which a command over several blocks must not turn into visible content. */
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

/** Whether the selection covers a data block and more. Inside a single one, a command is meant for it. */
export function coversData(state) {
    const blocks = selectedBlocks(state);
    return blocks.length > 1 && blocks.some(({ node }) => DATA.has(node.type.name));
}

/** A figure's image or formula, a caption, a cell: lines that stay what they are when the blocks around them change. */
const fixedLine = ({ node, parent, index }) => lines.has(parent.type.name) ||
    (parent.type.name === 'carveCaptioned' && index === 0 && node.type.name === 'paragraph');

/** The blocks of the selection that can become `type`. An empty paragraph among them is a placeholder, such as the one Tiptap keeps at the end. */
function convertible(state, type) {
    return selectedBlocks(state).filter(({ node, parent, index }) => !fixedLine({ node, parent, index }) && node.isTextblock && !DATA.has(node.type.name) &&
        !(node.type.name === 'paragraph' && node.content.size === 0) && parent.canReplaceWith(index, index + 1, type));
}

const matches = (node, type, attributes) => node.type === type && Object.entries(attributes).every(([name, value]) => node.attrs[name] === value);

const withinBlock = ({ $from, $to }) => $from.sameParent($to) && $from.parent.isTextblock;

const stock = extensions.Commands.config.addCommands();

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
    addCommands() {
        return {
            clearNodes: () => (props) => {
                const first = props.tr.steps.length;
                const cleared = stock.clearNodes()(props);
                if (props.dispatch) carryAttributes(props.tr, first);
                return cleared;
            },
            setNode: (typeOrName, attributes = {}) => (props) => {
                const { state, tr, dispatch } = props;
                const type = getNodeType(typeOrName, state.schema);
                const blocks = type.isTextblock && !withinBlock(state.selection) ? convertible(state, type) : [];
                // Stock also lifts blocks out of a list to convert them.
                if (blocks.length === 0) {
                    if (coversData(state)) return false;
                    if (!type.isTextblock || withinBlock(state.selection)) return stock.setNode(typeOrName, attributes)(props);
                    // Tried on a copy first: lifting blocks that still cannot convert would be an edit of its own.
                    const copy = EditorState.create({ doc: tr.doc, selection: state.selection }).tr;
                    stock.clearNodes()({ state, tr: copy, dispatch: () => {} });
                    if (!convertible(copy, type).length) return false;
                    if (!dispatch) return true;
                    return props.chain().clearNodes().command(({ tr: cleared }) => {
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
                const blocks = withinBlock(state.selection) ? [] : convertible(state, type);
                if (blocks.length === 0) {
                    if (coversData(state)) return false;
                    return withinBlock(state.selection) ? stock.toggleNode(typeOrName, toggleTypeOrName, attributes)(props)
                        : commands.setNode(typeOrName, attributes);
                }
                return blocks.every(({ node }) => matches(node, type, attributes)) ? commands.setNode(toggleTypeOrName) : commands.setNode(typeOrName, attributes);
            },
        };
    },
});
