/** Checks every n-th case: node worker.mjs <spec root> <index> <count> <output.jsonl> */
import { appendFileSync, writeFileSync } from 'node:fs';
import { cases } from './cases.mjs';
import { compare } from './engine.mjs';

const [root, index, count, output] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4]), process.argv[5]];
writeFileSync(output, '');
const totals = {};
let number = 0;
for (const { shape, id, input } of cases(root)) {
    if (number++ % count !== index) continue;
    const total = totals[shape] ??= { cases: 0, failed: 0, right: { '0.2.9': 0, '0.2.10': 0, main: 0 }, unjudged: 0 };
    total.cases++;
    let result;
    try { result = compare(input); } catch (error) {
        total.failed++;
        appendFileSync(output, `${JSON.stringify({ shape, id, input, error: String(error).slice(0, 200) })}\n`);
        continue;
    }
    for (const name of Object.keys(result.right)) total.right[name] += result.right[name];
    if (result.unjudged) total.unjudged++;
    if (result.ranges.length || result.unjudged) {
        appendFileSync(output, `${JSON.stringify({ shape, id, input, right: result.right, ranges: result.ranges, unjudged: result.unjudged })}\n`);
    }
}
appendFileSync(output, `${JSON.stringify({ totals })}\n`);
