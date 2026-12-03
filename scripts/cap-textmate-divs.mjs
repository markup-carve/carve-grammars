/**
 * Write the injection that caps open TextMate div frames.
 *
 * The selector counts the div scopes on the stack, so the limit is the number
 * of times it repeats them. Change `limit` and run this script again.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const path = 'textmate/carve.tmLanguage.json';
const limit = 64;
const original = readFileSync(path, 'utf8');
const grammar = JSON.parse(original);
const div = 'meta.admonition.carve';
// Groups do not nest, so at most one open frame carries this scope.
const group = 'meta.figure-group.carve';
const times = (count) => Array(count).fill(div).join(' ');
const selector = `L:${times(limit)}, L:(${group}) (${times(limit - 1)})`;

grammar.injections = Object.fromEntries(Object.entries(grammar.injections)
    .map(([key, rule]) => [key.startsWith(`L:${div} ${div}`) ? selector : key, rule]));
if (!grammar.injections[selector]) throw new Error(`${path} has no div cap injection`);

const generated = `${JSON.stringify(grammar, null, 2)}\n`;
if (process.argv.includes('--check')) {
    if (generated !== original) throw new Error(`${path} is not current; run node scripts/cap-textmate-divs.mjs`);
} else {
    writeFileSync(path, generated);
}
console.log(`TextMate div cap: ${limit} open frames`);
