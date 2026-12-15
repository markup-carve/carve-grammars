import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { DecorationSet } from '@tiptap/pm/view';
import { labelDecorations } from './reference-labels.js';
import { tableDecorations } from './table-commands.js';

function decorations(doc) {
    const found = labelDecorations(doc);
    tableDecorations(doc, found);
    return DecorationSet.create(doc, found);
}

export const CarveDecorations = Extension.create({
    name: 'carveDecorations',
    addProseMirrorPlugins() {
        const plugin = new Plugin({
            state: {
                init: (_, state) => decorations(state.doc),
                apply: (tr, previous) => tr.docChanged ? decorations(tr.doc) : previous,
            },
            props: { decorations: (state) => plugin.getState(state) },
        });
        return [plugin];
    },
});
