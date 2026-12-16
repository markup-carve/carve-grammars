/** Blocks whose text is data or hidden: no edit may move text between them and visible blocks by accident. */
export const HIDDEN = new Set(['carveFrontmatter', 'carveComment', 'carveRawBlock']);

const hidden = (node) => HIDDEN.has(node.type.name);

/** Whether a key at the caret moves the text of a visible block into a hidden block next to it. */
export function hidesText(tr, state) {
    const { empty, $from } = state.selection;
    if (!empty || !$from.parent.isTextblock) return false;
    let start = $from.start();
    let block = $from.parent;
    if (hidden(block)) {
        block = null;
        state.doc.nodesBetween($from.after(), state.doc.content.size, (node, pos) => {
            if (block === null && node.isTextblock) {
                block = node;
                start = pos + 1;
            }
            return block === null;
        });
    }
    if (block === null || hidden(block) || block.content.size === 0) return false;
    const at = tr.doc.resolve(tr.mapping.map(start, -1));
    if (!hidden(at.parent)) return false;
    // A command that turns the block itself into a hidden one is no join.
    const was = tr.before.resolve(tr.mapping.invert().map(at.start(), -1));
    return hidden(was.parent);
}

/** After a deletion from a hidden block into a visible one, what is left of the visible block gets its own block back. */
export function separateText(transactions, before, after) {
    const { empty, $from, $to } = before.selection;
    if (empty || !hidden($from.parent) || !$to.parent.isTextblock || hidden($to.parent)) return null;
    const rest = $to.parent.content.cut($to.parentOffset);
    if (rest.size === 0) return null;
    const map = (pos, side) => transactions.reduce((at, tr) => tr.mapping.map(at, side), pos);
    const at = after.doc.resolve(map($to.pos, 1));
    const first = after.doc.resolve(map($from.start(), -1));
    if (!hidden(at.parent) || !at.sameParent(first)) return null;
    const own = $to.parent.copy(rest);
    const outer = at.node(-1);
    const index = at.indexAfter(-1);
    const block = outer.canReplaceWith(index, index, own.type) ? own : after.schema.nodes.paragraph.create(null, rest);
    if (!outer.canReplaceWith(index, index, block.type)) return null;
    return after.tr.insert(at.after(), block).delete(at.pos, at.end());
}
