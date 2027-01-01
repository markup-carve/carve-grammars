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
// Rules with the same content are written once; merging two can make the rules that include them equal.
const mergeEqualRules = (grammar) => {
    const kept = new Map();
    const alias = new Map();
    for (const [name, rule] of Object.entries(grammar.repository)) {
        const key = JSON.stringify(rule);
        if (kept.has(key)) alias.set(`#${name}`, `#${kept.get(key)}`);
        else kept.set(key, name);
    }
    if (!alias.size) return grammar;
    for (const name of alias.keys()) delete grammar.repository[name.slice(1)];
    return mergeEqualRules(JSON.parse(JSON.stringify(grammar, (key, value) => key === 'include' ? alias.get(value) ?? value : value)));
};
// No host shows the names of the rules, and they are repeated in every include. The most used one gets the shortest name.
const shortenRuleNames = (grammar) => {
    const uses = new Map(Object.keys(grammar.repository).map((name) => [`#${name}`, 0]));
    JSON.stringify(grammar, (key, value) => {
        if (key === 'include' && uses.has(value)) uses.set(value, uses.get(value) + 1);
        return value;
    });
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    const shortName = (index) => (index < 26 ? '' : shortName(Math.floor(index / 26) - 1)) + letters[index % 26];
    const short = new Map([...uses].sort((a, b) => b[1] - a[1]).map(([name], index) => [name, `#${shortName(index)}`]));
    const renamed = JSON.parse(JSON.stringify(grammar, (key, value) => key === 'include' ? short.get(value) ?? value : value));
    renamed.repository = Object.fromEntries(Object.entries(renamed.repository).map(([name, rule]) => [short.get(`#${name}`).slice(1), rule]));
    return renamed;
};
const merged = shortenRuleNames(mergeEqualRules(withoutComments(reduced)));
const compact = `${JSON.stringify(merged)}\n`;
if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8') !== compact) throw new Error(`${target} is stale`);
} else {
    writeFileSync(target, compact);
}
console.log(`${target}: ${Buffer.byteLength(compact)} bytes, ${Object.keys(merged.repository).length} rules`);
