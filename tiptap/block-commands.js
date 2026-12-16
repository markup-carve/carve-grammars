import { Extension, extensions, getNodeType } from '@tiptap/core';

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

/** The blocks of the selection that can become `type`. An empty paragraph among them is a placeholder, such as the one Tiptap keeps at the end. */
function convertible(state, type) {
    return selectedBlocks(state).filter(({ node, parent, index }) => node.isTextblock && !DATA.has(node.type.name) &&
        !(node.type.name === 'paragraph' && node.content.size === 0) && parent.canReplaceWith(index, index + 1, type));
}

const matches = (node, type, attributes) => node.type === type && Object.entries(attributes).every(([name, value]) => node.attrs[name] === value);

const withinBlock = ({ $from, $to }) => $from.sameParent($to) && $from.parent.isTextblock;

const stock = extensions.Commands.config.addCommands();

/**
 * `setNode` and `toggleNode` (headings, paragraphs, code blocks) over more than one block: each block keeps its own id and
 * attributes, where the stock commands drop them, and data blocks stay as they are.
 */
export const CarveBlockCommands = Extension.create({
    name: 'carveBlockCommands',
    addCommands() {
        return {
            setNode: (typeOrName, attributes = {}) => (props) => {
                const { state, tr, dispatch } = props;
                const type = getNodeType(typeOrName, state.schema);
                const blocks = type.isTextblock && !withinBlock(state.selection) ? convertible(state, type) : [];
                // Stock also lifts blocks out of a list to convert them.
                if (blocks.length === 0) return coversData(state) ? false : stock.setNode(typeOrName, attributes)(props);
                const changes = blocks.filter(({ node }) => !matches(node, type, attributes));
                if (dispatch) {
                    // Back to front, so the earlier positions stay valid.
                    for (const { node, pos } of changes.reverse()) {
                        const carve = type.spec.attrs?.carve !== undefined ? { carve: node.attrs.carve } : {};
                        tr.setBlockType(pos + 1, pos + 1, type, { ...carve, ...attributes });
                    }
                }
                return changes.length > 0;
            },
            toggleNode: (typeOrName, toggleTypeOrName, attributes = {}) => (props) => {
                const { state, commands } = props;
                const type = getNodeType(typeOrName, state.schema);
                const blocks = withinBlock(state.selection) ? [] : convertible(state, type);
                if (blocks.length === 0) return coversData(state) ? false : stock.toggleNode(typeOrName, toggleTypeOrName, attributes)(props);
                return blocks.every(({ node }) => matches(node, type, attributes)) ? commands.setNode(toggleTypeOrName) : commands.setNode(typeOrName, attributes);
            },
        };
    },
});
