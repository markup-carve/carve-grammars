/** Writes the table: SWEEP_WORK=dir node report.mjs <output.md> <results folder> <reduced folder> <spec commit> */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [output, results, reduced, commit] = process.argv.slice(2);
const read = (folder) => readdirSync(folder).flatMap((name) => readFileSync(join(folder, name), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)));

const SHAPES = {
    Q1: ['Task box behind a quoted ordered or attributed marker loses `markup.quote.carve`', '> 1. [x] a\n'],
    Q2: ['Attributes in front of a quoted task box lose `markup.quote.carve`', '> -{.x} [x] a\n'],
    B1: ['A second box behind a task box is colored as a task box, but it is text', '> - [x] [ ] x\n'],
    B2: ['A box in a line that is paragraph text is colored as a task box', '- x\n> 1. [x] y\n'],
    N1: ['Nested `A.{.x}` or `I.{.x}` with two spaces: the task box and the heading, quote or fence behind it lose their scopes', '- A.{.x}  [x] a\n'],
    F1: ['Text behind a closed fence in a nested item with a wide gap and a box is colored as code', '- *  [ ] ```\n   ```\n  after\n'],
    H1: ['A lazy line with `#` below an item with a wide gap and a box is colored as a heading', '-  [ ] a\n  # h\n'],
    F2: ['Footnote: the line behind an indented closing fence is code, but is colored as text', '[^1]: q\n ```\nc\n  ```\nafter\n'],
    Q3: ['A lone `>` below an item behind an indented closing fence is colored as a quote, but it is text', '```\n ```\na. x\n>\n'],
};

/** The shape of one reduced regression. An unknown one stops the report. */
function shapeOf({ kind, input, ranges }) {
    const boxes = (input.match(/\[[ x]\]/g) ?? []).length;
    const upper = /^(?:\S+ +)+?[AI]\.\{\.x\} {2}\[[ x]\] /.test(input) && !input.startsWith('>');
    if (kind === 'block|text|code') return 'F1';
    if (upper) return 'N1';
    if (kind === 'quote|in quote|unquoted' && boxes) return ranges.some(({ text }) => text.startsWith('{')) ? 'Q2' : 'Q1';
    if (kind === 'block|text|task') return /\[[ x]\] +\[[ x]\]/.test(input) ? 'B1' : 'B2';
    if (kind === 'block|text|heading' || kind === 'block|text|heading-mark') return 'H1';
    if (kind === 'block|code|text' && input.startsWith('[^')) return 'F2';
    if (kind === 'quote|not in quote|quoted') return 'Q3';
    throw new Error(`No shape for ${kind} ${JSON.stringify(input)}`);
}

const totals = {};
for (const { totals: part } of read(results)) for (const [shape, value] of Object.entries(part ?? {})) {
    const total = totals[shape] ??= { cases: 0, failed: 0, right: { '0.2.9': 0, '0.2.10': 0, main: 0 }, regressed: 0, strict: 0 };
    total.cases += value.cases;
    total.failed += value.failed;
    for (const name of Object.keys(total.right)) total.right[name] += value.right[name];
}
const entries = read(reduced);
const rows = new Map();
const inputs = Object.fromEntries(Object.keys(SHAPES).map((shape) => [shape, new Set()]));
const kept = Object.fromEntries(Object.keys(SHAPES).map((shape) => [shape, new Set()]));
for (const entry of entries) {
    totals[entry.shape].regressed++;
    if (entry.right['0.2.9']) totals[entry.shape].strict++;
    for (const minimal of entry.minimal) {
        const shape = shapeOf(minimal);
        // A quoted line can lose the scope on its attributes and on its box; both count.
        const shapes = shape === 'Q2' && minimal.ranges.some(({ text }) => text.startsWith('[')) ? ['Q1', 'Q2'] : [shape];
        for (const name of shapes) { inputs[name].add(entry.input); if (entry.right['0.2.9']) kept[name].add(entry.input); }
        const key = `${shape}\n${minimal.input}`;
        const row = rows.get(key) ?? { shape, input: minimal.input, right: minimal.right, ranges: new Map(), from: new Set() };
        for (const range of minimal.ranges) row.ranges.set(JSON.stringify(range), range);
        row.from.add(entry.input);
        rows.set(key, row);
    }
}

const code = (input) => {
    const text = JSON.stringify(input).slice(1, -1).replaceAll('\\"', '"').replaceAll('|', '\\|');
    const fence = '`'.repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length)) + 1);
    const pad = /^[ `]|[ `]$/.test(text) ? ' ' : '';
    return `${fence}${pad}${text}${pad}${fence}`;
};
const sum = (pick) => Object.values(totals).reduce((all, total) => all + pick(total), 0);
const order = Object.keys(SHAPES);
const list = [...rows.values()].sort((a, b) => order.indexOf(a.shape) - order.indexOf(b.shape) || b.from.size - a.from.size || a.input.length - b.input.length);
const lines = [
    '# TextMate sweep: 0.2.9, 0.2.10 and main', '',
    `${order.length} regression shapes, ${entries.length} of ${sum((total) => total.cases)} inputs, ${rows.size} distinct minimal inputs.`, '',
    'A regression is a character range of a line that 0.2.9 colors like the block structure of carve-js 0.2.5 and main does not. Two things are judged on their own: the kind (code, fence, list mark, task box, quote mark, heading, rule, comment, note or div mark, text) and whether the range lies in a quote (`markup.quote.carve`).', '',
    `Grammar: \`textmate/carve.tmLanguage.json\`, with vscode-textmate 9.4.1 and vscode-oniguruma. Corpus: markup-carve/carve at \`${commit}\`. The file on main has the same bytes as the one in 0.2.10, so both share one result.`, '',
    '## Shapes', '',
    '"Inputs" are the swept inputs with the shape; "fully right" are those that 0.2.9 colors right in every judged character.', '',
    '| Shape | What main does wrong | Minimal input | 0.2.9 right? | 0.2.10 right? | main right? | Inputs | Fully right in 0.2.9 |', '| --- | --- | --- | --- | --- | --- | ---: | ---: |',
    ...order.map((shape) => `| ${shape} | ${SHAPES[shape][0]} | ${code(SHAPES[shape][1])} | yes | no | no | ${inputs[shape].size} | ${kept[shape].size} |`), '',
    '## Inputs swept', '', '| Source | Inputs | Not parsed | Fully right 0.2.9 | Fully right 0.2.10 | Fully right main | With a regression | Of these fully right in 0.2.9 |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...Object.entries(totals).map(([name, t]) => `| ${name} | ${t.cases} | ${t.failed} | ${t.right['0.2.9']} | ${t.right['0.2.10']} | ${t.right.main} | ${t.regressed} | ${t.strict} |`),
    `| all | ${sum((t) => t.cases)} | ${sum((t) => t.failed)} | ${sum((t) => t.right['0.2.9'])} | ${sum((t) => t.right['0.2.10'])} | ${sum((t) => t.right.main)} | ${sum((t) => t.regressed)} | ${sum((t) => t.strict)} |`, '',
    '## Every minimal input', '',
    'Every input with a regression shrinks to one or more of these rows. "Where" is line:columns of the wrong ranges. "Whole input" tells whether 0.2.9 is right in all of the minimal input, and "Inputs" how many swept inputs shrink to it.', '',
    '| Shape | Input | Where | Expected | main has | 0.2.9 right? | 0.2.10 right? | main right? | Whole input right in 0.2.9 | Inputs |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: |',
    ...list.map(({ shape, input, right, ranges, from }) => {
        const all = [...ranges.values()];
        const join = (pick) => [...new Set(all.map(pick))].join(', ');
        return `| ${shape} | ${code(input)} | ${join(({ line, from: a, to }) => `${line}:${a}-${to}`)} | ${join(({ want }) => want)} | ${join(({ main }) => main)} | yes | ${all.every(({ mid }) => mid === '') ? 'yes' : 'no'} | no | ${right['0.2.9'] ? 'yes' : 'no'} | ${from.size} |`;
    }), '',
];
writeFileSync(output, lines.join('\n'));
console.log(lines.slice(0, 45).join('\n'));
