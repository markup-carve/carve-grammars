import { Fragment, Slice } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { displayedCaptionNumbers } from './reference-labels.js';
import { Mapping, ReplaceAroundStep } from '@tiptap/pm/transform';

// The kit's blocks the tree holds no caption on (C2-A-050); a host's own block may map to one that does.
const uncaptionable = new Set([
    'heading', 'horizontalRule', 'bulletList', 'orderedList', 'taskList', 'carveDiv', 'carveAdmonition', 'carveDirective',
    'carveSection', 'carveBlockExtension', 'carveFootnote', 'carveCaptioned', 'carveDefinitionList', 'carveLineBlock',
    'carveCitationDefinition', 'carveComment', 'carveRawBlock', 'carveFrontmatter',
]);
export const media = node => node.type.name === 'image' || (node.type.name === 'carveMath' && node.attrs.display);
const comment = node => node.type.name === 'carveInline' && node.attrs.carve?.type === 'comment';
// New behind a figure's image, only a comment that ends its line (`%%`) has a spelling, not one in braces.
export const lineComment = node => comment(node) && node.attrs.carve.form !== 'braced';

export function figureDepth($pos) {
    const depth = $pos.depth - 1;
    return depth > 0 && $pos.node(depth).type.name === 'carveCaptioned' && $pos.index(depth) === 0
        && $pos.parent.type.name === 'carveMedia' ? depth : 0;
}

/** A figure's media line outside its figure, where it is a paragraph. Other blocks stay as they are. */
export const asParagraph = node => node.type.name === 'carveMedia' ? node.type.schema.nodes.paragraph.create(node.attrs, node.content) : node;

/** Whether a media line holds an inline node that is no comment, such as a symbol. */
export function holdsOther(line, fits = comment) {
    let other = false;
    line.forEach(child => { other ||= child.type.name === 'carveInline' && !fits(child); });
    return other;
}

/** Where inline content goes that a command inserts into a media line which cannot hold it: beside or over the figure. */
export function outsideFigure(doc, position, content) {
    const { from, to } = typeof position === 'number' ? { from: position, to: position } : position;
    const $from = doc.resolve(from);
    const depth = figureDepth($from);
    if (!depth || to > $from.end() || !content.childCount) return null;
    let fits = true;
    content.forEach(child => { fits &&= media(child) || lineComment(child) || child.type.name === 'carveSoftBreak'; });
    if (fits || !content.firstChild.isInline || (content.childCount === 1 && content.firstChild.type.name === 'hardBreak')) return null;
    if (from < to) return $from.parentOffset === 0 ? { from: $from.before(depth), to: $from.after(depth), rest: $from.parent.content.cut(to - $from.start()), attrs: $from.parent.attrs } : null;
    const at = $from.parentOffset ? $from.after(depth) : $from.before(depth);
    return { from: at, to: at, rest: Fragment.empty, attrs: null };
}

/** The place beside the figure around `position` for blocks, which its media line and caption cannot take. Null for a range of text. */
export function besideFigureAt(doc, position) {
    const { from, to } = typeof position === 'number' ? { from: position, to: position } : position;
    const $from = doc.resolve(from);
    let depth = figureDepth($from);
    for (let at = $from.depth; !depth && at > 1; at--) {
        if ($from.node(at).type.name === 'carveCaption' && $from.node(at - 1).type.name === 'carveCaptioned') depth = at - 1;
    }
    if (!depth || !(from === to || ($from.nodeAfter && media($from.nodeAfter) && to === from + 1))) return null;
    return from === to && $from.index(depth) === 0 && $from.parentOffset === 0 ? $from.before(depth) : $from.after(depth);
}

/** Makes the paragraph opened for an input method one step with what it writes, however late that comes. */
export function opensInput(view, tr) {
    closeHistory(tr).setMeta('composition', view.input?.compositionID);
}

/**
 * Writes text beside the figure of the caret, or over what is selected in its media line. Without text it only opens a
 * paragraph: for a caret, or with `composing` also for a selection, which stays because the input can be canceled.
 */
export function besideFigure(view, text, composing = false) {
    const { selection, schema, tr } = view.state;
    const { $from, $to, empty } = selection;
    const depth = figureDepth($from);
    if (!depth || !$from.sameParent($to) || (!empty && !text && !composing)) return false;
    const words = Fragment.from(text ? schema.text(text, view.state.storedMarks) : null);
    const paragraph = schema.nodes.paragraph.create(null, words);
    let at = $from.before(depth);
    // Without its image or formula there is no figure; the comments and attributes of the line stay.
    if (text && !empty && $from.parentOffset === 0) tr.replaceWith(at, $from.after(depth), asParagraph($to.parent.copy(words.append($to.parent.content.cut($to.parentOffset)))));
    else {
        if (text && !empty) tr.delete($from.pos, $to.pos);
        if ($from.parentOffset || !empty) at = tr.mapping.map($from.after(depth));
        tr.insert(at, paragraph);
    }
    if (composing) opensInput(view, tr);
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1 + text.length)).scrollIntoView());
    return true;
}

// The one image or formula a paste brings, in the form a caption can stand under:
// no link around it, no line break in its text, a reference that names its label.
function pastedMedia(slice) {
    let { content } = slice;
    if (content.childCount === 1 && ['paragraph', 'carveMedia'].includes(content.firstChild.type.name)) content = content.firstChild.content;
    const node = content.childCount === 1 ? content.firstChild : null;
    if (!node || !media(node)) return null;
    // A formula over several lines cannot have a caption.
    if (node.type.name !== 'image') return node.attrs.value?.includes('\n') ? null : node.mark([]);
    const { carve } = node.attrs;
    return node.type.create({
        ...node.attrs,
        alt: node.attrs.alt?.replace(/\s*\n\s*/g, ' ') ?? null,
        carve: carve?.refForm === 'shortcut' ? { ...carve, refForm: 'collapsed' } : carve,
    });
}

// A caption's text outside its figure: a caption number becomes its number.
export function plainInline(content, schema, numbers = new Map()) {
    const out = [];
    content.forEach((child) => out.push(child.type.name === 'carveInline' && child.attrs.carve?.type === 'caption_number'
        ? schema.text(String(numbers.get(child) ?? child.attrs.carve.n ?? '#'), child.marks) : child));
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
    const take = (part) => {
        if (part.isInline) {
            inline.push(part);
            return;
        }
        const node = asParagraph(part);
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
                // A title or a term is only a block inside its owner.
                if (candidate.isTextblock && !(candidate.type.spec.group ?? '').split(' ').includes('block')) {
                    blocks.push(schema.nodes.paragraph.create(null, candidate.content));
                } else if (valid(candidate) || candidate.isTextblock || candidate.isLeaf) blocks.push(candidate);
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
// A selection that ends where a block in another wrapper starts does not reach into that block:
// it ends with the block before it.
function selectionEnd($to, depth, $from) {
    if ($to.parentOffset > 0 || $to.depth < 1) return $to;
    let boundary = $to.depth;
    while (boundary > 1 && $to.index(boundary - 1) === 0) boundary--;
    const beside = boundary === depth && $to.node(depth - 1) === $from.node(depth - 1);
    const inside = $to.depth > depth && $to.node(depth) === $from.node(depth);
    if (beside || inside) return $to;
    const previous = Selection.findFrom($to.doc.resolve($to.before(boundary)), -1, true);
    return previous && previous.to > $from.pos ? previous.$to : $to;
}

/** With `written`, the slice is text that takes the place of the image, with the id and classes of its line. */
export function pasteAcrossFigure(view, slice, written = false) {
    const { selection, schema } = view.state;
    const { $from } = selection;
    const depth = figureDepth($from);
    if (!depth || $from.sameParent(selection.$to) || !slice.size || !selection.$to.parent.isTextblock) return false;
    const $to = selectionEnd(selection.$to, depth, $from);
    const figure = $from.node(depth);
    const start = $from.before(depth);
    const insideFigure = $to.depth > depth && $to.node(depth) === figure;
    // Only into its own caption, or into a plain block beside the figure: anything else
    // (a cell, a nested list) is ProseMirror's paste, which the figure repair follows.
    const parent = $from.node(depth - 1);
    // A selection ending where a block beside the figure starts, at any depth in it, leaves that block whole.
    let boundary = $to.parentOffset === 0 ? $to.depth : 0;
    while (boundary > depth && $to.index(boundary - 1) === 0) boundary--;
    const atBoundary = !insideFigure && boundary === depth && $to.node(depth - 1) === parent;
    const sibling = atBoundary || (!insideFigure && ($to.depth === depth && $to.node(depth - 1) === parent && !$to.parent.attrs.carve?.$type));
    if (!insideFigure && !sibling) return false;
    const end = insideFigure ? $from.after(depth) : atBoundary ? $to.before(depth) : $to.after();
    const blocks = pastedBlocks(slice, schema);
    const pasted = blocks.length;
    // A caption's rest takes the number it shows now, not the one it was loaded with.
    const rest = atBoundary ? [] : plainInline($to.parent.content.cut($to.parentOffset), schema, displayedCaptionNumbers(view.state.doc));
    const last = blocks[pasted - 1];
    let joined = 0;
    // Past the figure the last pasted line joins the rest, as a paste into text does; a caption's rest
    // stays a paragraph of its own.
    // A block with attributes of its own (an anchor) and code keep the rest where it is.
    const ownFields = Object.keys($to.parent.attrs.carve?.attrs ?? {}).length > 0;
    const code = $to.parent.type.spec.code;
    let kept = null;
    if (rest.length && insideFigure) blocks.push(schema.nodes.paragraph.create(null, rest));
    else if (rest.length && !ownFields && !code && !last?.type.spec.code
        && last?.type.validContent(last.content.append(Fragment.from(rest)))) {
        blocks[pasted - 1] = last.copy(last.content.append(Fragment.from(rest)));
        joined = Fragment.from(rest).size;
    } else if (rest.length) {
        kept = $to.parent.copy(Fragment.from(rest));
        blocks.push(kept);
    }
    const { carve } = $from.parent.attrs;
    if (written && carve?.attrs && !$from.parentOffset && pasted && blocks[0].type.name === 'paragraph') {
        blocks[0] = blocks[0].type.create({ ...blocks[0].attrs, carve: { ...blocks[0].attrs.carve, attrs: carve.attrs } }, blocks[0].content);
    }
    // The media kept: its line stays, without the caption the selection reached into.
    if ($from.parentOffset > 0) blocks.unshift(asParagraph(figure.firstChild.cut(0, $from.parentOffset)));
    if (!blocks.length) return false;
    const { tr } = view.state;
    // In a chain of commands, earlier steps are part of the transaction.
    const earlier = tr.steps.length;
    tr.replaceWith(start, end, blocks);
    const inserted = tr.mapping.slice(earlier).map(end);
    // The rebuilt rest is still the original, whose ids a pasted copy must not take.
    tr.setMeta('carveOriginal', [kept, ...rest]);
    // A rule between that end and the selection's own has no text position, but it is selected too.
    const rules = [];
    if ($to.pos < selection.to) $to.doc.nodesBetween($to.pos, selection.to, (node, pos) => {
        if (node.isLeaf && node.isBlock && pos >= end) rules.push([pos, pos + node.nodeSize]);
    });
    for (const [from, to] of rules.reverse()) tr.deleteRange(tr.mapping.slice(earlier).map(from), tr.mapping.slice(earlier).map(to));
    const count = ($from.parentOffset > 0 ? 1 : 0) + pasted;
    const placed = blocks.slice(0, count);
    // Counted from the end: a pasted list item gets a list around it on insertion.
    const caret = blocks.slice(count).reduce((at, node) => at - node.nodeSize, inserted);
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

export const isPaste = tr => Boolean(tr.getMeta('paste')) || ['paste', 'drop'].includes(tr.getMeta('uiEvent'));

export function figureBody(body) {
    const children = [];
    body.forEach(child => {
        if (!child.isText || child.text.trim()) children.push(child);
    });
    return children.length % 2 === 1 && media(children[0]) && !children[0].marks.length &&
        children.slice(1).every((child, i) => i % 2 ? comment(child) : child.type.name === 'carveSoftBreak');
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

// Whether text from outside `[start, end]` of the old document is now in `[from, to]`.
function movedInto(doc, mapping, start, end, from, to) {
    let found = false;
    doc.descendants((node, pos) => {
        if (found || (pos >= start && pos + node.nodeSize <= end)) return false;
        if (!node.isInline) return true;
        for (let at = pos; at < pos + node.nodeSize && !found; at++) {
            const now = mapping.mapResult(at, 1);
            found = !now.deletedAfter && now.pos >= from && now.pos < to;
        }
        return false;
    });
    return found;
}

// Whether an edit replaced a range that began before `start` and reached it, in positions of the old document.
function reachedInto(transactions, start) {
    let reached = false;
    const before = new Mapping();
    for (const map of transactions.flatMap(tr => tr.mapping.maps)) {
        const back = before.invert();
        map.forEach((from, to) => { reached ||= to > from && back.map(from, -1) < start && back.map(to, -1) >= start; });
        before.appendMap(map);
    }
    return reached;
}

// An edit across blocks can leave content in a caption that was never part of it.
function foreign(caption, previous) {
    let found = false;
    caption.descendants(child => {
        if (!child.isInline) return;
        let own = false;
        previous.descendants(old => { own ||= child.isText ? Boolean(old.text?.includes(child.text)) : child.eq(old); });
        found ||= !own;
    });
    return found;
}

// An offset in a caption's line after its number became text, which can have several digits.
function liftedOffset(line, offset, numbers) {
    let lifted = offset;
    line.forEach((child, at) => {
        if (at < offset && numbers.has(child)) lifted += String(numbers.get(child)).length - child.nodeSize;
    });
    return lifted;
}

function replacement(node, previous, schema, numbers, moved, reached) {
    const body = node.firstChild;
    const oldType = previous?.type.name === 'carveCaptioned' ? previous.firstChild.type.name : null;
    const result = [];
    if (!body.isTextblock || body.content.size) result.push(body);
    if (oldType === 'table' && !result.length) return [];
    // The caption goes with its image only when the edit left it alone: what a selection spared of it stays as text.
    // A caption can look untouched after it, when the new text is what the old one lost.
    if (oldType === 'carveMedia' && ['paragraph', 'carveMedia'].includes(body.type.name) && !reached() && !moved() && !foreign(node.lastChild, previous.lastChild)
        && (result.length || node.lastChild.eq(previous.lastChild))) {
        // Deleting the media can leave its trailing comment lines behind.
        if (body.firstChild?.type.name === 'carveSoftBreak' && body.childCount > 1 && comment(body.child(1))) return [];
        return result;
    }
    const lifted = liftCaption(schema, node.lastChild, numbers);
    // The caption's text stands for a body that is gone.
    const { attrs } = body.attrs.carve ?? {};
    if (!result.length && attrs && lifted.length) {
        const [first] = lifted;
        lifted[0] = first.type.create({ ...first.attrs, carve: { ...first.attrs.carve, attrs } }, first.content);
    }
    return result.concat(lifted);
}

/** Whether the figure group at `$pos` is in another one, at any depth. Carve has no nested groups. */
export function nestedGroup($pos) {
    for (let depth = $pos.depth; depth > 0; depth--) if ($pos.node(depth).type.name === 'carveFigureGroup') return true;
    return false;
}

// A group pasted or dropped into another gives its blocks, or becomes a plain container when it has attributes.
function openNestedGroups(tr) {
    let found;
    do {
        found = null;
        tr.doc.descendants((node, pos) => {
            if (found === null && node.type.name === 'carveFigureGroup' && nestedGroup(tr.doc.resolve(pos))) found = pos;
            return found === null && !node.isTextblock;
        });
        if (found === null) return;
        const group = tr.doc.nodeAt(found);
        const { attrs } = group.attrs.carve ?? {};
        if (attrs) {
            let holders = 0;
            tr.doc.descendants(node => { if (attrs.id && node.attrs.carve?.attrs?.id === attrs.id) holders++; });
            // A pasted copy leaves its id with the original.
            const { id, ...rest } = attrs;
            const own = holders < 2 ? attrs : rest;
            if (Object.keys(own).length) {
                tr.setNodeMarkup(found, group.type.schema.nodes.carveDiv, { carve: { attrs: own } });
                continue;
            }
        }
        const end = found + group.nodeSize;
        tr.step(new ReplaceAroundStep(found, end, found + 1, end - 1, Slice.empty, 0, true));
    } while (found !== null);
}

// The outermost figure whose body can no longer carry a caption.
function brokenFigure(doc) {
    let broken = null;
    doc.descendants((node, pos) => {
        if (broken !== null) return false;
        if (node.type.name !== 'carveCaptioned') return true;
        const body = node.firstChild;
        if (uncaptionable.has(body.type.name) || (body.type.name === 'carveFigureGroup' && nestedGroup(doc.resolve(pos))) || (['paragraph', 'carveMedia'].includes(body.type.name) && !figureBody(body))) broken = pos;
        return broken === null;
    });
    return broken;
}

// Figures a host or a paste brought with a paragraph for their media line, as 0.2.7 stored them.
function plainLines(doc) {
    const lines = [];
    doc.descendants((node, pos) => {
        if (node.type.name === 'carveCaptioned' && node.firstChild.type.name === 'paragraph' && figureBody(node.firstChild)
            && node.type.schema.nodes.carveMedia.validContent(node.firstChild.content)) lines.push(pos + 1);
        return !node.isTextblock;
    });
    return lines;
}

// A deleted comment leaves its line break behind, and a deleted break leaves its comment: each comment stands behind
// one break, so the figure stays.
function tidyLines(tr) {
    const lines = [];
    tr.doc.descendants((node, pos) => {
        if (node.type.name === 'carveMedia' && !figureBody(node)) lines.push([node, pos]);
        return !node.isTextblock;
    });
    for (const [line, pos] of lines.reverse()) {
        const [first, ...rest] = Array.from({ length: line.childCount }, (_, at) => line.child(at));
        if (!first || !media(first) || !rest.every(child => comment(child) || child.type.name === 'carveSoftBreak')) continue;
        // One by one from the end, so the caret stays where the edit was.
        const isBreak = child => child?.type.name === 'carveSoftBreak';
        for (let at = rest.length - 1, end = pos + 1 + line.content.size; at >= 0; end -= rest[at].nodeSize, at--) {
            if (isBreak(rest[at]) && (!rest[at + 1] || isBreak(rest[at + 1]))) tr.delete(end - rest[at].nodeSize, end);
            else if (!isBreak(rest[at]) && !isBreak(rest[at - 1])) tr.insert(end - rest[at].nodeSize, line.type.schema.nodes.carveSoftBreak.create());
        }
    }
}

export function repairFigures(transactions, old, state) {
    if (!transactions.some(tr => tr.docChanged)) return null;
    const mapping = new Mapping();
    for (const transaction of transactions) mapping.appendMapping(transaction.mapping);
    const inverse = mapping.invert();
    const lines = plainLines(state.doc);
    let pos = brokenFigure(state.doc);
    const pasted = transactions.some(isPaste);
    if (pos === null && !lines.length && !pasted) return null;
    const numbers = captionNumbers(state.doc);
    // A caption that loses its figure keeps the number it showed.
    for (const [node, number] of displayedCaptionNumbers(old.doc)) if (numbers.has(node)) numbers.set(node, number);
    const tr = state.tr.setMeta('carveFigureRepair', true);
    for (const line of lines) tr.setNodeMarkup(line, state.schema.nodes.carveMedia, tr.doc.nodeAt(line).attrs);
    tidyLines(tr);
    pos = brokenFigure(tr.doc);
    // Opening an outer figure first keeps every step valid; each round leaves one figure less.
    for (; pos !== null; pos = brokenFigure(tr.doc)) {
        // The line becomes a paragraph before its figure goes: only a figure holds a media line.
        const line = tr.doc.nodeAt(pos + 1);
        if (line.type.name === 'carveMedia') tr.setNodeMarkup(pos + 1, state.schema.nodes.paragraph, line.attrs);
        const node = tr.doc.nodeAt(pos);
        const origin = inverse.map(tr.mapping.invert().map(pos));
        const previous = old.doc.nodeAt(origin);
        // A pasted group's caption shows the number it was copied with, not the one of a panel.
        if (node.firstChild.type.name === 'carveFigureGroup') node.lastChild.descendants(child => {
            if (child.attrs.carve?.type === 'caption_number' && child.attrs.carve.n) numbers.set(child, child.attrs.carve.n);
        });
        const now = new Mapping();
        now.appendMapping(mapping);
        now.appendMapping(tr.mapping);
        const caption = pos + 1 + node.firstChild.nodeSize;
        const blocks = replacement(node, previous, state.schema, numbers,
            () => movedInto(old.doc, now, origin, origin + previous.nodeSize, caption, caption + node.lastChild.nodeSize),
            () => reachedInto(transactions, origin + 1 + previous.firstChild.nodeSize + 2));
        const { from } = tr.selection;
        // A body that stays keeps its position, so repairs computed on the edit still map onto it.
        if (blocks[0] === node.firstChild) {
            const end = pos + 1 + node.firstChild.nodeSize;
            tr.step(new ReplaceAroundStep(pos, pos + node.nodeSize, pos + 1, end, new Slice(Fragment.from(blocks.slice(1)), 0, 0), 0));
        } else tr.replaceWith(pos, pos + node.nodeSize, blocks);
        if (blocks.length && from > pos && from < pos + node.nodeSize && blocks[0].isTextblock) {
            // The caret stays before the text that followed it.
            const inBody = from < caption;
            const offset = blocks[0] === node.firstChild ? (inBody ? from - pos - 2 : blocks[0].content.size) : inBody ? 0 : liftedOffset(node.lastChild.firstChild, from - caption - 2, numbers);
            tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1 + Math.max(0, Math.min(offset, blocks[0].content.size)))));
        }
    }
    if (pasted) openNestedGroups(tr);
    return tr.docChanged ? tr : null;
}

// Carve numbers a caption once, outside any mark. A number anywhere else (pasted,
// dropped or lifted out of its caption) becomes the number it showed.
export function repairNumbers(transactions, old, state) {
    if (!transactions.some(tr => tr.docChanged)) return null;
    const tr = state.tr;
    const own = new Map();
    // The number the editor showed before the edit, when the node was there.
    let shown = null;
    const shownNumber = (node) => {
        shown ??= displayedCaptionNumbers(old.doc);
        return shown.get(node);
    };
    // The number a caption already had stays, not a copy pasted before it.
    state.doc.descendants((node, pos, parent) => {
        if (node.attrs.carve?.type !== 'caption_number' || state.doc.resolve(pos).node(-1).type.name !== 'carveCaption') return;
        if (!own.has(parent) || (shownNumber(own.get(parent).node) === undefined && shownNumber(node) !== undefined)) own.set(parent, { node, pos });
    });
    state.doc.descendants((node, pos, parent) => {
        if (node.attrs.carve?.type !== 'caption_number') return;
        const at = tr.mapping.map(pos);
        if (own.get(parent)?.pos !== pos) {
            tr.replaceWith(at, at + node.nodeSize, state.schema.text(String(shownNumber(node) ?? node.attrs.carve.n ?? '#'), node.marks));
            return;
        }
        if (node.marks.length) tr.replaceWith(at, at + node.nodeSize, node.mark([]));
    });
    // Letters or digits right behind the number sign would read as a tag.
    const glued = [];
    tr.doc.descendants((node, pos, parent, index) => {
        if (node.attrs.carve?.type !== 'caption_number') return;
        const next = parent.maybeChild(index + 1);
        if (next?.isText && next.marks.every(mark => mark.type.name === 'carveTextData') && /^[A-Za-z0-9_-]/.test(next.text)) glued.push(pos + node.nodeSize);
    });
    for (const at of glued.reverse()) tr.insertText(' ', at);
    return tr.docChanged ? tr : null;
}
