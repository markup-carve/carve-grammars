/** A valid count disappears from attrs on parse. Look only above the first row, skipping quoted values. */
export function explicitHeader(table, lines) {
    const first = table.children.find((group) => group.type !== 'comment' && group.pos)?.pos?.startLine;
    if (!table.pos || table.attrs?.keyValues?.some(([key]) => key === 'header-rows')) return false;
    const prefix = lines.slice(table.pos.startLine - 1, (first ?? table.pos.startLine + 1) - 1).join('\n');
    return /(?:^|[\s{])header-rows(?=[\s}=])/.test(prefix.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, ''));
}

function tables(node, out = []) {
    if (node.type === 'table') out.push(node);
    else for (const child of node.children ?? []) tables(child, out);
    if (node.caption) tables(node.caption, out);
    return out;
}

function headCount(table) {
    const head = table.children.find((group) => group.type === 'table_head');
    return head?.children.filter((row) => row.type === 'table_row').length ?? 0;
}

/** The engine omits a count implied by the cells. Restore an explicit choice at the written table's position. */
export function restoreHeaders(source, tree, explicit, engine, parse) {
    if (!explicit.size) return source;
    // A standalone pipe table needs no second parse to locate its first row.
    if (tree.children.length === 1 && explicit.has(tree.children[0]) && source.startsWith('|')) {
        return `{header-rows=${headCount(tree.children[0])}}\n${source}`;
    }
    if (typeof engine.parse !== 'function') return source;
    const original = tables(tree);
    const written = tables(engine.parse(source, { ...parse, positions: true }));
    if (written.length !== original.length) return source;
    const lines = source.split('\n');
    for (const [at, table] of written.entries()) {
        if (!explicit.has(original[at]) || !table.pos || explicitHeader(table, lines)) continue;
        const count = headCount(original[at]);
        const index = table.pos.startLine - 1;
        const line = lines[index];
        const prefix = line.slice(0, table.pos.startColumn - 1);
        const block = line.slice(prefix.length);
        const key = `header-rows=${count}`;
        if (block.startsWith('{')) lines[index] = `${prefix}{${key} ${block.slice(1)}`;
        else if (block.startsWith('|')) {
            const indent = prefix.replace(/[^> \t]/g, ' ');
            lines[index] = `${prefix}{${key}}\n${indent}${block}`;
        }
    }
    return lines.join('\n');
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
        if (index < lead) {
            current = head;
        } else if (Number.isInteger(row.carve.$section) && sections[sectionOf(row.carve.$section)] !== undefined) {
            current = sectionOf(row.carve.$section);
        } else if (sections[current]?.type === 'table_head' && !headerRow(row.cells)) {
            current = sections.findIndex((section, at) => at > current && section.type === 'table_body');
        }
        // A head can only be a prefix. A moved head row must not jump back over a body row.
        if (pastHead && current === head && head >= 0) current = body;
        if (current !== head) pastHead = true;
        return { ...row, section: current };
    });
}

function headerRow(cells) {
    return cells.length > 0 && cells.every((cell) => cell.type === 'tableHeader');
}
