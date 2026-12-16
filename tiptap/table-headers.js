/** A valid count disappears from attrs on parse. Look only above the first row, skipping quoted values. */
/** Whether a table was written as CSV or TSV, where the spaces at the edge of a cell count. */
export function isDataTable(table, lines) {
    if (!table.pos) return false;
    return lines.slice(table.pos.startLine - 1, table.pos.endLine).some((line) => /^[^|]*`{3,}[ \t]*[ct]sv\b/.test(line));
}

export function explicitHeader(table, lines) {
    const first = table.children.find((group) => group.type !== 'comment' && group.pos)?.pos?.startLine;
    if (!table.pos || table.attrs?.keyValues?.some(([key]) => key === 'header-rows')) return false;
    const start = table.pos.startLine - 1;
    let end = first ? first - 1 : start;
    // Delimited tables have no group positions. Stop before the opening fence.
    if (!first) while (end < table.pos.endLine && lines[end]?.trimEnd().endsWith('}')) end++;
    const prefix = lines.slice(start, end).join('\n');
    return /(?:^|[\s{])header-rows(?=[\s}=])/.test(prefix.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, ''));
}

function headCount(table) {
    const head = table.children.find((group) => group.type === 'table_head');
    return head?.children.filter((row) => row.type === 'table_row').length ?? 0;
}

/**
 * Have the writer place an attribute in its own container, including the continuation indent.
 * A temporary key avoids colliding with the engine's own generated header-rows. Only the
 * fresh save tree is annotated, never the editor document or its shared attribute arrays.
 */
export function restoreHeaders(source, tree, explicit, write) {
    if (tree.children.length === 1 && explicit.has(tree.children[0]) && source.startsWith('|')) {
        return `{header-rows=${headCount(tree.children[0])}}\n${source}`;
    }
    let key = 'carve-kit-head';
    for (const [used] of source.matchAll(/carve-kit-headx*/g)) {
        if (used.length >= key.length) key = used + 'x';
    }
    const original = new Map();
    for (const table of explicit) {
        original.set(table, table.attrs);
        const keys = table.attrs?.keyValues ?? [];
        table.attrs = { ...table.attrs, keyValues: [...keys, [key, String(headCount(table))]] };
    }
    // Generated table keys follow user attributes. Leave an existing count in its writer position.
    const marker = new RegExp(`${key}=\\d+ (?=(?:[^}\\n]* )?header-rows=)|${key}=`, 'g');
    try {
        return write().replace(marker, (match) => match.endsWith(' ') ? '' : 'header-rows=');
    } finally {
        for (const [table, attrs] of original) {
            if (attrs === undefined) delete table.attrs;
            else table.attrs = attrs;
        }
    }
}

/** Assign editable rows to their saved table sections, including an inferred leading head. */
export function placeTableRows(pmRows, sections, explicit) {
    let lead = 0;
    if (!explicit && !sections.some((section) => section.type === 'table_head')) {
        while (lead < pmRows.length && pmRows[lead].carve.$th !== true && headerRow(pmRows[lead].cells)) lead++;
    }
    let shift = 0;
    if (lead > 0) {
        const first = sections.findIndex((section) => section.$node === undefined);
        sections.splice(Math.max(first, 0), 0, { type: 'table_head' });
        shift = Math.max(first, 0);
    }
    const head = sections.findIndex((section) => section.type === 'table_head');
    let added = -1;
    if (head >= 0 && !sections.some((section, index) => index > head && section.type === 'table_body')) {
        sections.splice(head + 1, 0, { type: 'table_body' });
        added = head + 1;
    }
    const sectionOf = (index) => {
        let at = lead > 0 && index >= shift ? index + 1 : index;
        if (added >= 0 && at >= added) at++;
        return at;
    };
    const body = sections.findIndex((section) => section.type === 'table_body');
    let current = body;
    if (current < 0) current = sections.findIndex((section) => section.$node === undefined);
    let pastHead = false;
    return pmRows.map((row, index) => {
        const previous = current;
        if (index < lead) {
            current = head;
        } else if (Number.isInteger(row.carve.$section) && sections[sectionOf(row.carve.$section)] !== undefined) {
            current = sectionOf(row.carve.$section);
        } else if (sections[current]?.type === 'table_head' && !headerRow(row.cells)) {
            current = sections.findIndex((section, at) => at > current && section.type === 'table_body');
        }
        // A head can only be a prefix. A moved head row must not jump back over a body row.
        if (pastHead && current === head && head >= 0) current = previous;
        if (current !== head) pastHead = true;
        return { ...row, section: current };
    });
}

function headerRow(cells) {
    return cells.length > 0 && cells.every((cell) => cell.type === 'tableHeader');
}
