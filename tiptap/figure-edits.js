import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { Mapping } from '@tiptap/pm/transform';

// The kit's blocks the tree holds no caption on (C2-A-050); a host's own block may map to one that does.
const uncaptionable = new Set([
    'heading', 'horizontalRule', 'bulletList', 'orderedList', 'taskList', 'carveDiv', 'carveAdmonition', 'carveDirective',
    'carveSection', 'carveBlockExtension', 'carveFootnote', 'carveCaptioned', 'carveDefinitionList', 'carveLineBlock',
    'carveCitationDefinition', 'carveComment', 'carveRawBlock', 'carveFrontmatter',
]);
const media = node => node.type.name === 'image' || (node.type.name === 'carveMath' && node.attrs.display);
const comment = node => node.type.name === 'carveInline' && node.attrs.carve?.type === 'comment';

export function figureDepth($pos) {
    const depth = $pos.depth - 1;
    return depth > 0 && $pos.node(depth).type.name === 'carveCaptioned' && $pos.index(depth) === 0
        && $pos.parent.type.name === 'paragraph' ? depth : 0;
}

export function besideFigure(view, text) {
    const { selection, schema, tr } = view.state;
    const { $from } = selection;
    const depth = figureDepth($from);
    if (!depth || !selection.empty) return false;
    const at = $from.parentOffset ? $from.after(depth) : $from.before(depth);
    tr.insert(at, schema.nodes.paragraph.create(null, text ? schema.text(text, view.state.storedMarks) : null));
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1 + text.length)).scrollIntoView());
    return true;
}

function pastedMedia(slice) {
    let { content } = slice;
    if (content.childCount === 1 && content.firstChild.type.name === 'paragraph') content = content.firstChild.content;
    const node = content.childCount === 1 ? content.firstChild : null;
    // A linked image holds no caption, so the pasted link gives way to it.
    return node && media(node) ? node.mark([]) : null;
}

export function pasteFigure(view, slice) {
    const { selection, tr } = view.state;
    const { $from, $to } = selection;
    const depth = figureDepth($from);
    if (!depth || !$from.sameParent($to) || !slice.size) return false;
    // A selected trailing comment is not a selection of the media.
    if (!selection.empty && $from.parentOffset > 0) return true;
    const replacement = selection.empty ? null : pastedMedia(slice);
    if (replacement) {
        tr.replaceWith($from.pos, $to.pos, replacement);
        tr.setSelection(NodeSelection.create(tr.doc, $from.pos));
        view.dispatch(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
        return true;
    }
    const start = selection.empty && $from.parentOffset ? $from.after(depth) : $from.before(depth);
    const end = selection.empty ? start : $from.after(depth);
    tr.replaceRange(start, end, slice);
    tr.setSelection(TextSelection.near(tr.doc.resolve(tr.mapping.map(end)), -1));
    view.dispatch(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
    return true;
}

function figureBody(body) {
    const children = [];
    body.forEach(child => {
        if (!child.isText || child.text.trim()) children.push(child);
    });
    return children.length % 2 === 1 && media(children[0]) && !children[0].marks.length &&
        children.slice(1).every((child, i) => i % 2 ? comment(child) : child.type.name === 'carveSoftBreak');
}

export function invalidMedia(node, previous) {
    if (node.type.name !== 'carveCaptioned' || node.firstChild.type.name !== 'paragraph') return false;
    if (previous?.type === node.type && previous.firstChild.type.name === 'blockquote') return false;
    let marked = false;
    let present = false;
    node.firstChild.forEach(child => {
        if (!media(child)) return;
        present = true;
        if (child.marks.length) marked = true;
    });
    // A direct break or inline insertion must not silently strip the caption
    // while the media is still there. A lifted quote is repaired separately.
    return marked || (present && previous?.type === node.type && previous.firstChild.type.name === 'paragraph'
        && !figureBody(node.firstChild));
}

// A caption number becomes ordinary text when its owner is lifted. Count
// surviving owners in opening order, including those inside a quote.
function captionNumbers(doc) {
    const counts = new Map();
    const numbers = new Map();
    doc.descendants((node, pos, parent) => {
        if (node.type.name !== 'carveCaptioned') return;
        const panel = parent.type.name === 'carveFigureGroup';
        let prefix = '';
        node.lastChild.firstChild?.forEach(child => {
            if (child.attrs.carve?.type === 'caption_number') {
                if (panel) {
                    numbers.set(child, '#');
                    return;
                }
                const key = prefix.trim();
                const number = (counts.get(key) ?? 0) + 1;
                counts.set(key, number);
                numbers.set(child, number);
            } else prefix += child.textContent;
        });
    });
    return numbers;
}

function liftCaption(schema, caption, numbers) {
    const blocks = [];
    caption.forEach(block => {
        if (!block.isTextblock || !block.content.size) return;
        const content = [];
        block.forEach(child => content.push(numbers.has(child) ? schema.text(String(numbers.get(child)), child.marks) : child));
        blocks.push(schema.nodes.paragraph.create(block.attrs, content));
    });
    return blocks;
}

function replacement(node, previous, schema, numbers) {
    const body = node.firstChild;
    const oldType = previous?.type.name === 'carveCaptioned' ? previous.firstChild.type.name : null;
    const result = [];
    if (!body.isTextblock || body.content.size) result.push(body);
    if (oldType === 'table' && !result.length) return [];
    if (oldType === 'paragraph' && body.type.name === 'paragraph') {
        // Deleting the media can leave its trailing comment lines behind.
        if (body.firstChild?.type.name === 'carveSoftBreak' && body.childCount > 1 && comment(body.child(1))) return [];
        return result;
    }
    return result.concat(liftCaption(schema, node.lastChild, numbers));
}

export function repairFigures(transactions, old, state) {
    if (!transactions.some(tr => tr.docChanged)) return null;
    const broken = [];
    state.doc.descendants((node, pos) => {
        if (node.type.name !== 'carveCaptioned') return true;
        const body = node.firstChild;
        if (uncaptionable.has(body.type.name) || (body.type.name === 'paragraph' && !figureBody(body))) {
            broken.push(pos);
            return false;
        }
        return true;
    });
    if (!broken.length) return null;
    const mapping = new Mapping();
    for (const transaction of transactions) mapping.appendMapping(transaction.mapping);
    const inverse = mapping.invert();
    const numbers = captionNumbers(state.doc);
    const tr = state.tr;
    for (const pos of broken.reverse()) {
        const node = state.doc.nodeAt(pos);
        const previous = old.doc.nodeAt(inverse.map(pos));
        const blocks = replacement(node, previous, state.schema, numbers);
        tr.replaceWith(pos, pos + node.nodeSize, blocks);
        if (blocks.length && state.selection.from > pos && state.selection.from < pos + node.nodeSize && blocks[0].isTextblock) {
            tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1 + blocks[0].content.size)));
        }
    }
    return tr;
}
