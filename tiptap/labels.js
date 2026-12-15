/** Complete messages so each panel action can use its own word order and inflection. */
export const DEFAULT_CARVE_LABELS = Object.freeze({
    frontmatter: 'Document metadata',
    untitled: 'Untitled',
    tabs: Object.freeze({
        rename: 'Rename tab',
        renameHint: 'Double-click to rename this tab',
        moveLeft: 'Move this tab left',
        moveRight: 'Move this tab right',
        add: 'Add a tab',
        remove: 'Remove this tab',
    }),
    codeBlocks: Object.freeze({
        rename: 'Rename code block',
        renameHint: 'Double-click to rename this code block',
        moveLeft: 'Move this code block left',
        moveRight: 'Move this code block right',
        add: 'Add a code block',
        remove: 'Remove this code block',
    }),
});
