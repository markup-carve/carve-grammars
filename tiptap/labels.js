/** Complete messages so each panel action can use its own word order and inflection. */
export const DEFAULT_CARVE_LABELS = Object.freeze({
    frontmatter: 'Document metadata',
    untitled: 'Untitled',
    comment: 'Comment',
    rawBlock: 'Raw output',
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

// Tiptap merges explicit undefined values over defaults, including entire groups.
function panelLabels(defaults, overrides) {
    return Object.fromEntries(Object.entries(defaults).map(([key, text]) => [key, overrides?.[key] ?? text]));
}

export function resolveLabels(labels = {}) {
    return {
        frontmatter: labels.frontmatter ?? DEFAULT_CARVE_LABELS.frontmatter,
        untitled: labels.untitled ?? DEFAULT_CARVE_LABELS.untitled,
        comment: labels.comment ?? DEFAULT_CARVE_LABELS.comment,
        rawBlock: labels.rawBlock ?? DEFAULT_CARVE_LABELS.rawBlock,
        tabs: panelLabels(DEFAULT_CARVE_LABELS.tabs, labels.tabs),
        codeBlocks: panelLabels(DEFAULT_CARVE_LABELS.codeBlocks, labels.codeBlocks),
    };
}
