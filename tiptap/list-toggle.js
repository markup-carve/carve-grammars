import { findParentNode, isList } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { AllSelection, Selection, TextSelection } from '@tiptap/pm/state';
import { canJoin } from '@tiptap/pm/transform';
import { coversData } from './block-commands.js';

/*
 * List toggles that keep the document's structure. Stock `toggleList` clears a range that mixes a list with
 * other blocks to paragraphs first, which flattens nested items and turns headings into list text. Here each
 * list converts in place, each paragraph becomes an item, and any other block stays and splits the list.
 */

function carveOf(node) {
    const carve = node.attrs.carve;
    return carve !== null && typeof carve === 'object' ? carve : {};
}

const DEFAULT_MARKERS = { ordered: { kind: 'ordered', style: '1', delimiter: '.' }, bullet: { kind: 'bullet', char: '-' } };

/** The marker a list saves with: its own when it is of the list's kind, else the default (tree.js `defaultMarker`). */
function markerKey(list) {
    const kind = list.type.name === 'orderedList' ? 'ordered' : 'bullet';
    const { start, ...marker } = carveOf(list).marker?.kind === kind ? carveOf(list).marker : DEFAULT_MARKERS[kind];
    return JSON.stringify(Object.keys(marker).sort().map((key) => [key, marker[key]]));
}

/** `carve` of a node converted to `type`: an item that stops being a task drops its task mark. */
function convertedCarve(carve, type) {
    if (carve === null || typeof carve !== 'object' || type.name === 'taskItem' || carve.task === undefined) return carve;
    const { task, ...rest } = carve;
    return Object.keys(rest).length > 0 ? rest : null;
}

function carry(type, attrs) {
    const out = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (key in type.attrs) out[key] = key === 'carve' ? convertedCarve(value, type) : value;
    }
    return out;
}

/** The list rebuilt as `listType`, or null when an item's content does not fit. */
function convertedList(list, listType, itemType, editingRules) {
    const items = [];
    list.forEach((item) => items.push(item));
    if (!items.every((item) => itemType.validContent(item.content))) return null;
    return listType.create(
        carry(listType, list.attrs),
        items.map(item => {
            const attrs = carry(itemType, item.attrs);
            if (editingRules && itemType.name === 'taskItem' && attrs.checked === undefined) {
                attrs.checked = /^[xX]$/.test(attrs.carve?.task?.mark);
            }
            return itemType.create(attrs, item.content, item.marks);
        }),
        list.marks,
    );
}

/** Whether `after` numbers on from `before`: an ordered list that starts elsewhere keeps its own numbers. */
function continues(before, after) {
    const start = after.attrs.start ?? 1;
    return start === 1 || start === (before.attrs.start ?? 1) + before.childCount;
}

/** Join the two `listType` lists meeting at `pos` when they save with the same marker, as stock `toggleList` joins. */
function joinListsAt(tr, pos, listType) {
    const $pos = tr.doc.resolve(pos);
    const [before, after] = [$pos.nodeBefore, $pos.nodeAfter];
    if (before?.type === listType && after?.type === listType && markerKey(before) === markerKey(after) &&
        continues(before, after) && canJoin(tr.doc, pos)) {
        tr.join(pos);
    }
}

function swapListType(tr, pos, list, listType, itemType, editingRules) {
    const swapped = convertedList(list, listType, itemType, editingRules);
    if (!swapped) return false;
    if (!tr) return true;
    const selection = tr.selection.toJSON();
    tr.replaceWith(pos, pos + list.nodeSize, swapped);
    tr.setSelection(Selection.fromJSON(tr.doc, selection));
    joinListsAt(tr, pos + swapped.nodeSize, listType);
    joinListsAt(tr, pos, listType);
    return true;
}

const emptyTextblock = (node) => node.isTextblock && node.content.size === 0;

/**
 * The innermost list around the selection, or the one list a selection covers from outside, flagged
 * `around`. Empty textblocks do not count, so select-all over a list and a trailing empty paragraph finds it.
 */
function selectedList(state, lists) {
    const { selection } = state;
    const parent = findParentNode((node) => isList(node.type.name, lists))(selection);
    if (parent) return parent;
    const range = selection.$from.blockRange(selection.$to);
    if (!range) return null;
    const covered = [];
    for (let index = range.startIndex, pos = range.start; index < range.endIndex; index++) {
        const node = range.parent.child(index);
        if (!emptyTextblock(node)) covered.push({ node, pos });
        pos += node.nodeSize;
    }
    const [only] = covered;
    return covered.length === 1 && isList(only.node.type.name, lists) ? { ...only, depth: range.depth, around: true } : null;
}

/** A selection inside one list of another type: that list converts in place, keeping its nesting. */
function convertListType(listName, itemName, editingRules) {
    return ({ state, tr, dispatch, editor }) => {
        const { selection, schema } = state;
        const parent = selectedList(state, editor.extensionManager.extensions);
        const range = selection.$from.blockRange(selection.$to);
        const listType = schema.nodes[listName];
        const itemType = schema.nodes[itemName];
        // A selection reaching past this list is left to the other commands.
        if (!parent || !range || range.depth < parent.depth || range.depth - parent.depth > 1 ||
            parent.node.type === listType || !listType || !itemType) {
            return false;
        }
        return swapListType(dispatch ? tr : null, parent.pos, parent.node, listType, itemType, editingRules);
    };
}

function rangeBlocks(range) {
    const blocks = [];
    for (let index = range.startIndex, pos = range.start; index < range.endIndex; index++) {
        const node = range.parent.child(index);
        blocks.push({ node, pos, index });
        pos += node.nodeSize;
    }
    while (blocks.length && emptyTextblock(blocks[0].node)) blocks.shift();
    while (blocks.length && emptyTextblock(blocks[blocks.length - 1].node)) blocks.pop();
    return blocks;
}

/** Stock toggles would turn a data block into an item, and a footnote into its content. */
function keepsBlocks(state) {
    const range = state.selection.$from.blockRange(state.selection.$to);
    if (!range || range.endIndex - range.startIndex < 2) return false;
    return coversData(state) || rangeBlocks(range).some(({ node }) => node.type.name === 'carveFootnote');
}

function holdsList(node, lists) {
    let found = isList(node.type.name, lists);
    node.descendants((child) => {
        found ||= isList(child.type.name, lists);
        return !found;
    });
    return found;
}

/** The blocks of a range with every list of `listType` unwrapped one level. */
function unwrapped(blocks, listType, paragraph, keep, at) {
    const nodes = [];
    for (const { node, pos } of blocks) {
        if (node.type !== listType) {
            keep(pos, node.nodeSize, 0);
            nodes.push(node);
            at.value += node.nodeSize;
            continue;
        }
        node.forEach((item, offset) => {
            const start = pos + 1 + offset + 1;
            if (item.childCount) {
                keep(start, item.content.size, 0);
                item.forEach((child) => nodes.push(child));
                at.value += item.content.size;
            } else {
                keep(start, 0, 1);
                nodes.push(paragraph.create());
                at.value += 2;
            }
        });
    }
    return nodes;
}

/** The blocks of a range as `listType`: lists converted, paragraphs wrapped, other blocks kept. Null when an item does not fit. */
function wrapped(blocks, types, lists, keep, at) {
    const { listType, itemType, paragraph } = types;
    const nodes = [];
    for (const { node, pos } of blocks) {
        const list = isList(node.type.name, lists);
        const wraps = !list && node.type === paragraph;
        let converted = node;
        if (list && node.type !== listType) converted = convertedList(node, listType, itemType, types.editingRules);
        else if (wraps) converted = itemType.validContent(Fragment.from(node)) && listType.create(null, itemType.create(null, node));
        if (!converted) return null;
        keep(pos, node.nodeSize, wraps ? 2 : 0);
        nodes.push(converted);
        at.value += converted.nodeSize;
    }
    return nodes;
}

function restoreSelection(tr, selection, map, from, to) {
    const [anchor, head] = [map(selection.anchor), map(selection.head)];
    if (selection instanceof AllSelection) tr.setSelection(new AllSelection(tr.doc));
    else if (selection instanceof TextSelection && anchor !== null && head !== null) tr.setSelection(TextSelection.create(tr.doc, anchor, head));
    else tr.setSelection(TextSelection.between(tr.doc.resolve(from), tr.doc.resolve(to)));
}

/**
 * A range mixing lists with other blocks: each list converts in place and each paragraph becomes an item;
 * where nothing is left to convert, the lists unwrap one level. Null means the range is not this command's.
 */
function toggleMixedRange(listName, itemName, editingRules) {
    return ({ state, tr, dispatch, editor }) => {
        const { selection, schema } = state;
        const lists = editor.extensionManager.extensions;
        const types = { editingRules, listType: schema.nodes[listName], itemType: schema.nodes[itemName], paragraph: schema.nodes.paragraph };
        const range = selection.$from.blockRange(selection.$to);
        if (!range || !types.listType || !types.itemType || isList(range.parent.type.name, lists)) return null;
        const blocks = rangeBlocks(range);
        if (!keepsBlocks(state) && !blocks.some(({ node }) => holdsList(node, lists))) return null;
        const changes = ({ node }) => (isList(node.type.name, lists) ? node.type !== types.listType : node.type === types.paragraph && node.content.size > 0);
        const changing = blocks.some(changes);
        if (!blocks.some(({ node }) => node.type === types.listType) && !changing) return false;

        // Each rebuilt block keeps its content, only shifted: `moved` records by how much, so a text selection keeps its endpoints.
        const moved = [];
        const at = { value: blocks[0].pos };
        const keep = (start, size, shift) => moved.push({ start, end: start + size, by: at.value + shift - start });
        const nodes = changing ? wrapped(blocks, types, lists, keep, at) : unwrapped(blocks, types.listType, types.paragraph, keep, at);
        if (nodes === null) return null;
        const first = blocks[0];
        const last = blocks[blocks.length - 1];
        if (!range.parent.canReplace(first.index, last.index + 1, Fragment.from(nodes))) return null;
        if (!dispatch) return true;

        const from = first.pos;
        const to = last.pos + last.node.nodeSize;
        const map = (pos) => {
            if (pos <= from) return pos;
            if (pos >= to) return pos + at.value - to;
            const hit = moved.find(({ start, end }) => pos >= start && pos <= end);
            return hit ? pos + hit.by : null;
        };
        tr.replaceWith(from, to, nodes);
        const boundaries = [];
        for (let index = 0, pos = from; index < nodes.length; pos += nodes[index].nodeSize, index++) boundaries.push(pos);
        restoreSelection(tr, selection, map, from, at.value);
        // Back to front, so each join leaves the earlier positions valid.
        for (const pos of [at.value, ...boundaries.reverse()]) joinListsAt(tr, pos, types.listType);
        return true;
    };
}

function liftAround(chain, parent, itemName) {
    // Stock lifting needs a selection inside the list.
    return chain().command(({ tr }) => {
        tr.setSelection(TextSelection.between(tr.doc.resolve(parent.pos + 1), tr.doc.resolve(parent.pos + parent.node.nodeSize - 1)));
        return true;
    }).liftListItem(itemName).run();
}

/** The toggle command of `listName`: `fallback` is the stock command, used where no list is in the way. */
export function toggleCarveList(listName, itemName, fallback, editingRules) {
    return (props) => {
        if (convertListType(listName, itemName, editingRules)(props)) return true;
        const { state, editor, chain } = props;
        const { selection } = state;
        const lists = editor.extensionManager.extensions;
        const parent = selectedList(state, lists);
        const range = selection.$from.blockRange(selection.$to);
        const togglingOff = parent && range && parent.node.type.name === listName && range.depth >= parent.depth;
        let touchesList = keepsBlocks(state);
        state.doc.nodesBetween(selection.from, selection.to, (node) => {
            touchesList ||= isList(node.type.name, lists);
            return !touchesList;
        });
        if (togglingOff && parent.around) return liftAround(chain, parent, itemName);
        if (togglingOff || !touchesList) return fallback(props);
        const mixed = toggleMixedRange(listName, itemName, editingRules)(props);
        if (mixed !== null) return mixed;
        return chain().clearNodes().command(fallback).run();
    };
}

/** `extension` (BulletList, OrderedList or TaskList) with its toggle command replaced by `toggleCarveList`. */
export function withCarveToggle(extension, command, editingRules) {
    return extension.extend({
        addCommands() {
            const parent = this.parent?.() ?? {};
            return {
                ...parent,
                [command]: () => toggleCarveList(this.name, this.options.itemTypeName, (props) => parent[command]()(props), editingRules),
            };
        },
    });
}
