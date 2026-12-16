import { Fragment, Slice } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { CellSelection, TableMap } from '@tiptap/pm/tables';

const cells = new Set(['tableCell', 'tableHeader']);
const lines = new Set([...cells, 'carveCaption', 'carveTitle', 'carveDefinitionTerm']);
const isBreak = node => ['hardBreak', 'carveSoftBreak'].includes(node.type.name);

export function lineDepth($pos) {
    for (let depth = $pos.depth; depth > 0; depth--) {
        if (lines.has($pos.node(depth).type.name)) return depth;
    }
    return 0;
}

function breaks(node) {
    let count = 0;
    node.descendants(child => {
        if (isBreak(child)) count++;
        if (child.isText) count += child.text.match(/[\r\n]/g)?.length ?? 0;
    });
    return count;
}

export function validLine(node, previous) {
    if (!lines.has(node.type.name)) return true;
    if (!node.isTextblock && (node.childCount !== 1 || node.firstChild.type.name !== 'paragraph')) return false;
    // Already authored continuations remain editable. Do not introduce new ones.
    const count = breaks(node);
    return !count || (previous?.type === node.type && count <= breaks(previous));
}

// Delay separators until the next inline, so empty blocks and trailing breaks
// cannot introduce a space at the edge of a cell.
function inlineContent(fragment, schema) {
    const content = [];
    let separate = false;
    fragment.descendants(node => {
        if (!node.isInline) {
            if (node.isTextblock) separate = true;
            return true;
        }
        if (isBreak(node)) {
            separate = true;
            return false;
        }
        if (separate && content.length && !/\s$/.test(content.at(-1).text ?? '') && !/^\s/.test(node.text ?? '')) {
            content.push(schema.text(' '));
        }
        separate = false;
        content.push(node.isText ? node.withText(node.text.replace(/\s*[\r\n]\s*/g, ' ')) : node);
        return false;
    });
    return Fragment.from(content);
}

function normalizeCells(fragment, schema) {
    const children = [];
    fragment.forEach(node => {
        if (cells.has(node.type.name) && !validLine(node)) {
            const paragraph = schema.nodes.paragraph.create(null, inlineContent(node.content, schema));
            children.push(node.copy(Fragment.from(paragraph)));
        } else {
            children.push(node.isLeaf || node.isTextblock ? node : node.copy(normalizeCells(node.content, schema)));
        }
    });
    return Fragment.from(children);
}

export function transformPasted(slice, view) {
    const { schema, selection } = view.state;
    if (selection instanceof CellSelection && !slice.content.firstChild?.type.spec.tableRole) {
        const paragraph = schema.nodes.paragraph.create(null, inlineContent(slice.content, schema));
        return new Slice(Fragment.from(paragraph), 1, 1);
    }
    return new Slice(normalizeCells(slice.content, schema), slice.openStart, slice.openEnd);
}

export function pasteLine(view, slice) {
    const { selection, schema, tr } = view.state;
    const { $from, $to } = selection;
    const depth = lineDepth($from);
    if (selection instanceof CellSelection || !depth || !$from.sameParent($to)) return false;
    // Leave rectangular table pastes to prosemirror-tables.
    if (cells.has($from.node(depth).type.name) && slice.content.firstChild?.type.spec.tableRole) return false;
    const content = inlineContent(slice.content, schema);
    if (!content.size) return true;
    tr.replaceWith(selection.from, selection.to, content);
    tr.setSelection(TextSelection.create(tr.doc, selection.from + content.size));
    view.dispatch(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
    return true;
}

function down(editor, $from, depth) {
    const pos = $from.before(depth - 2);
    const map = TableMap.get($from.node(depth - 2));
    const { bottom, left } = map.findCell($from.before(depth) - pos - 1);
    if (bottom === map.height && !editor.commands.addRowAfter()) return true;
    const { tr } = editor.state;
    const fresh = TableMap.get(tr.doc.nodeAt(pos));
    const below = fresh.map[bottom * fresh.width + left];
    if (below !== undefined) editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 2 + below))).scrollIntoView());
    return true;
}

export function enterLine(editor, depth) {
    const { selection, tr, schema } = editor.state;
    const { $from } = selection;
    if (!selection.empty) return true;
    const name = $from.node(depth).type.name;
    if (cells.has(name)) return down(editor, $from, depth);
    if (name === 'carveCaption') {
        const pos = $from.after(depth - 1);
        if (tr.doc.resolve(pos).nodeAfter?.type.name !== 'paragraph') tr.insert(pos, schema.nodes.paragraph.create());
        editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1))).scrollIntoView());
    }
    return true;
}
