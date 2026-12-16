import { Fragment, Slice } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import { displayedCaptionNumbers } from './reference-labels.js';
import { Mapping, ReplaceAroundStep } from '@tiptap/pm/transform';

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

// The one image or formula a paste brings, in the form a caption can stand under:
// no link around it, no line break in its text, no reference without a label.
function pastedMedia(slice) {
    let { content } = slice;
    if (content.childCount === 1 && content.firstChild.type.name === 'paragraph') content = content.firstChild.content;
    const node = content.childCount === 1 ? content.firstChild : null;
    if (!node || !media(node)) return null;
    if (node.type.name !== 'image') return node.mark([]);
    const { carve } = node.attrs;
    return node.type.create({
        ...node.attrs,
        alt: node.attrs.alt?.replace(/\s*\n\s*/g, ' ') ?? null,
        carve: carve?.refForm === 'shortcut' ? carve.attrs && { attrs: carve.attrs } : carve,
    });
}

// A caption's text outside its figure: a caption number becomes its number.
function plainInline(content, schema, numbers = new Map()) {
    const out = [];
    content.forEach((child) => out.push(child.type.name === 'carveInline' && child.attrs.carve?.type === 'caption_number'
        ? schema.text(String(numbers.get(child) ?? child.attrs.carve.n ?? 1), child.marks) : child));
    return out;
}

// The pasted content as blocks: whole blocks stay as they are, an incomplete
// figure gives its blocks (a caption its paragraphs, numbers as text), and
// inline content at the top (one <b>two</b>) forms a paragraph.
function pastedBlocks(slice, schema) {
    const blocks = [];
    let inline = [];
    const flush = () => {
        if (inline.length) blocks.push(schema.nodes.paragraph.create(null, inline));
        inline = [];
    };
    const take = (node) => {
        if (node.isInline) {
            inline.push(node);
            return;
        }
        flush();
        if (node.type.name === 'carveCaption') {
            node.forEach((block) => blocks.push(block.isTextblock ? block.type.create(block.attrs, plainInline(block.content, schema), block.marks) : block));
        } else if (node.type.name === 'carveCaptioned' && !node.type.validContent(node.content)) {
            node.forEach(take);

        } else if (node.isTextblock && node.attrs.carve?.role) {
            // Only the role from the copied context goes; authored classes and ids stay.
            const { role, ...carve } = node.attrs.carve;
            blocks.push(node.type.create({ ...node.attrs, carve: Object.keys(carve).length ? carve : null }, node.content, node.marks));
        } else {
            // A wrapper the copy cut open (an item without its first paragraph) is not a
            // whole block: its text blocks go in instead.
            const valid = (candidate) => {
                try {
                    candidate.check();
                    return true;
                } catch {
                    return false;
                }
            };
            // An invalid wrapper gives its children; a valid child (a rule, a list) stays whole.
            const unwrap = (candidate) => {
                if (valid(candidate) || candidate.isTextblock || candidate.isLeaf) blocks.push(candidate);
                else candidate.forEach(unwrap);
            };
            unwrap(node);
        }
    };
    slice.content.forEach(take);
    flush();
    return blocks;
}

// A selection from a figure's media line into its caption or past the figure.
// With the media selected the paste replaces the figure; without it the media
// stays as a figure of its own. The unselected rest of the line the selection
// ends in stays as a paragraph after the pasted blocks.
export function pasteAcrossFigure(view, slice) {
    const { selection, schema } = view.state;
    const { $from, $to } = selection;
    const depth = figureDepth($from);
    if (!depth || $from.sameParent($to) || !slice.size || !$to.parent.isTextblock) return false;
    const figure = $from.node(depth);
    const start = $from.before(depth);
    const insideFigure = $to.depth > depth && $to.node(depth) === figure;
    // Only into its own caption, or into a plain block beside the figure: anything else
    // (a cell, a nested list) is ProseMirror's paste, which the figure repair follows.
    const parent = $from.node(depth - 1);
    const nextMedia = figureDepth($to);
    const sibling = !insideFigure && ((nextMedia && $to.parentOffset === 0 && $to.node(nextMedia - 1) === parent)
        || ($to.depth === depth && $to.node(depth - 1) === parent && !$to.parent.attrs.carve?.$type));
    if (!insideFigure && !sibling) return false;
    // A selection ending where another figure's media starts leaves that figure whole.
    const nextFigure = !insideFigure && figureDepth($to);
    if (nextFigure && $to.parentOffset > 0) return false;
    const atBoundary = !insideFigure && $to.parentOffset === 0;
    const end = insideFigure ? $from.after(depth) : atBoundary ? $to.before(nextFigure || $to.depth) : $to.after();
    const blocks = pastedBlocks(slice, schema);
    const pasted = blocks.length;
    // A caption's rest takes the number it shows now, not the one it was loaded with.
    const rest = atBoundary ? [] : plainInline($to.parent.content.cut($to.parentOffset), schema, displayedCaptionNumbers(view.state.doc));
    const last = blocks[pasted - 1];
    let joined = 0;
    // Past the figure the last pasted line joins the rest, as a paste into text does; a caption's rest
    // stays a paragraph of its own.
    // A block with attributes of its own (an anchor) and source text keep the rest where it is.
    const ownFields = Object.keys($to.parent.attrs.carve?.attrs ?? {}).length > 0;
    const source = $to.parent.type.spec.code;
    let kept = null;
    if (rest.length && insideFigure) blocks.push(schema.nodes.paragraph.create(null, rest));
    else if (rest.length && !ownFields && !source && !last?.type.spec.code
        && last?.type.validContent(last.content.append(Fragment.from(rest)))) {
        blocks[pasted - 1] = last.copy(last.content.append(Fragment.from(rest)));
        joined = Fragment.from(rest).size;
    } else if (rest.length) {
        kept = $to.parent.copy(Fragment.from(rest));
        blocks.push(kept);
    }
    // The media kept: its line stays, without the caption the selection reached into.
    if ($from.parentOffset > 0) blocks.unshift(figure.firstChild.cut(0, $from.parentOffset));
    if (!blocks.length) return false;
    const tr = view.state.tr.replaceWith(start, end, blocks);
    // The rebuilt rest is still the original block, whose id a pasted copy must not take.
    if (kept) tr.setMeta('carveOriginal', kept);
    let caret = start;
    const placed = blocks.slice(0, ($from.parentOffset > 0 ? 1 : 0) + pasted);
    placed.forEach((node) => { caret += node.nodeSize; });
    // Inside the last pasted text, else after the last pasted block (a rule, a table).
    const lastPlaced = placed[placed.length - 1];
    tr.setSelection(lastPlaced?.isTextblock
        ? TextSelection.create(tr.doc, caret - 1 - joined)
        : Selection.near(tr.doc.resolve(Math.min(caret, tr.doc.content.size)), 1));
    view.dispatch(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
    return true;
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

export function figureBody(body) {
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
export function captionNumbers(doc) {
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
        const node = tr.doc.nodeAt(pos);
        const previous = old.doc.nodeAt(inverse.map(pos));
        const blocks = replacement(node, previous, state.schema, numbers);
        // A body that stays keeps its position, so repairs computed on the edit still map onto it.
        if (blocks[0] === node.firstChild) {
            const end = pos + 1 + node.firstChild.nodeSize;
            tr.step(new ReplaceAroundStep(pos, pos + node.nodeSize, pos + 1, end, new Slice(Fragment.from(blocks.slice(1)), 0, 0), 0));
        } else tr.replaceWith(pos, pos + node.nodeSize, blocks);
        if (blocks.length && state.selection.from > pos && state.selection.from < pos + node.nodeSize && blocks[0].isTextblock) {
            tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1 + blocks[0].content.size)));
        }
    }
    return tr;
}

// Carve numbers a caption once, outside any mark. A number anywhere else (pasted,
// dropped or lifted out of its caption) becomes the number it showed.
export function repairNumbers(transactions, old, state) {
    if (!transactions.some(tr => tr.docChanged)) return null;
    const tr = state.tr;
    const numbered = new Set();
    state.doc.descendants((node, pos, parent, index) => {
        if (node.attrs.carve?.type !== 'caption_number') return;
        const at = tr.mapping.map(pos);
        if (state.doc.resolve(pos).node(-1).type.name !== 'carveCaption' || numbered.has(parent)) {
            tr.replaceWith(at, at + node.nodeSize, state.schema.text(String(node.attrs.carve.n ?? 1), node.marks));
            return;
        }
        numbered.add(parent);
        // Letters right behind the number sign would read as a tag.
        const next = parent.maybeChild(index + 1);
        if (next?.isText && /^[A-Za-z0-9_-]/.test(next.text)) tr.insertText(' ', at + node.nodeSize);
        if (node.marks.length) tr.replaceWith(at, at + node.nodeSize, node.mark([]));
    });
    return tr.docChanged ? tr : null;
}
