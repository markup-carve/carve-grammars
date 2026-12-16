import { Extension } from '@tiptap/core';
import * as History from '@tiptap/pm/history';
import { Plugin } from '@tiptap/pm/state';
import { enterLine, lineDepth, pasteLine, transformPasted, validLine } from './one-line.js';
import { besideFigure, figureDepth, invalidMedia, pasteFigure, repairFigures } from './figure-edits.js';
import { hidesText, separateText } from './hidden-blocks.js';

// Tiptap 2 also supports prosemirror-history before the public predicate.
const isHistoryTransaction = Reflect.get(History, 'isHistoryTransaction') ?? (tr => Boolean(tr.getMeta('history$')));

function staysInContext(tr, state) {
    const { $from, $to } = state.selection;
    // A block insertion can split a title into a shorter title and a body
    // without violating the schema. Keep edits inside the original line.
    if (['carveTitle', 'carveDefinitionTerm'].includes($from.parent.type.name) && $from.sameParent($to)) {
        // Panel reordering deletes and reinserts the whole title's owner.
        if (tr.mapping.mapResult($from.before()).deletedAcross) return true;
        const mapped = tr.doc.resolve(tr.mapping.map($from.start(), -1));
        if (mapped.depth !== $from.depth || mapped.parent.type !== $from.parent.type) return false;
        if (!mapped.sameParent(tr.doc.resolve(tr.mapping.map($from.end(), 1)))) return false;
    }
    if (figureDepth($from) && $from.sameParent($to)) {
        const left = tr.doc.resolve(tr.mapping.map($from.start(), -1));
        const right = tr.doc.resolve(tr.mapping.map($from.end(), 1));
        if (figureDepth(left) && !left.sameParent(right)) return false;
        const owner = tr.doc.nodeAt(tr.mapping.map($from.before(figureDepth($from))));
        if (owner?.type.name === 'carveCaptioned' && owner.firstChild.type.name !== 'paragraph') return false;
    }
    return true;
}

function allowed(tr, state) {
    if (!tr.docChanged || isHistoryTransaction(tr)) return true;
    const start = tr.before.content.findDiffStart(tr.doc.content);
    if (start === null) return true;
    const end = tr.before.content.findDiffEnd(tr.doc.content);
    // A document replacement (setContent) is independent of the old cursor.
    if (tr.getMeta('carveSetContent')) return true;
    if (tr.getMeta('preventUpdate') !== undefined && tr.steps[0]?.from === 0 && tr.steps[0].to === tr.before.content.size) return true;
    if (!staysInContext(tr, state) || hidesText(tr, state)) return false;
    const back = tr.mapping.invert();
    let valid = true;
    tr.doc.nodesBetween(start, Math.max(start, end.b), (node, pos) => {
        const previous = tr.before.nodeAt(back.map(pos));
        if (!validLine(node, previous) || invalidMedia(node, previous)) valid = false;
        return valid && !node.isTextblock;
    });
    return valid;
}

export const CarveEditingRules = Extension.create({
    name: 'carveEditingRules',
    priority: 1100,
    addKeyboardShortcuts() {
        const guarded = () => {
            const { $from } = this.editor.state.selection;
            return Boolean(lineDepth($from) || figureDepth($from));
        };
        return {
            'Shift-Enter': guarded,
            'Mod-Enter': guarded,
            Enter: () => {
                const depth = lineDepth(this.editor.state.selection.$from);
                return depth ? enterLine(this.editor, depth) : besideFigure(this.editor.view, '');
            },
        };
    },
    addProseMirrorPlugins() {
        return [new Plugin({
            filterTransaction: allowed,
            appendTransaction: (transactions, before, after) => (transactions.some(isHistoryTransaction) ? null : separateText(transactions, before, after))
                ?? repairFigures(transactions, before, after),
            props: {
                transformPasted,
                handlePaste: (view, event, slice) => pasteLine(view, slice) || pasteFigure(view, slice),
                handleTextInput(view, from, to, text) {
                    if (from === to && besideFigure(view, text)) return true;
                    if (!lineDepth(view.state.doc.resolve(from)) || !/^\s$/.test(text)) return false;
                    view.dispatch(view.state.tr.insertText(text, from, to));
                    return true;
                },
            },
        })];
    },
});
