import { readFileSync, writeFileSync } from 'node:fs';

const source = 'textmate/carve.tmLanguage.json';
const target = 'textmate/carve.compact.tmLanguage.json';
const grammar = JSON.parse(readFileSync(source, 'utf8'));
// These specialized paths are replaced by the ordinary quote and fence rules
// in compact hosts. Their descendants are then removed by reachability.
const coarsePaths = new Set(['quoted_item_context', 'fenced_code_diff_attribute']);
const dropCoarsePaths = (value) => {
    if (Array.isArray(value)) return value.filter((item) => !coarsePaths.has(item?.include?.slice(1))).map(dropCoarsePaths);
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([name, child]) => [name, dropCoarsePaths(child)]));
    }
    return value;
};
const reduced = dropCoarsePaths(grammar);
const reachable = new Set();
const visit = (value) => {
    if (!value || typeof value !== 'object') return;
    if (typeof value.include === 'string' && value.include.startsWith('#')) {
        const name = value.include.slice(1);
        if (reduced.repository[name] && !reachable.has(name)) {
            reachable.add(name);
            visit(reduced.repository[name]);
        }
    }
    for (const child of Object.values(value)) if (typeof child === 'object') visit(child);
};
for (const [name, value] of Object.entries(reduced)) if (name !== 'repository') visit(value);
for (const name of Object.keys(reduced.repository)) {
    if (!reachable.has(name)) delete reduced.repository[name];
}
const withoutComments = (value) => {
    if (Array.isArray(value)) return value.map(withoutComments);
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value)
            .filter(([name]) => name !== 'comment')
            .map(([name, child]) => [name, withoutComments(child)]));
    }
    return value;
};
const compact = `${JSON.stringify(withoutComments(reduced))}\n`;
if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8') !== compact) throw new Error(`${target} is stale`);
} else {
    writeFileSync(target, compact);
}
console.log(`${target}: ${Buffer.byteLength(compact)} bytes, ${reachable.size} reachable rules`);
