/**
 * Shrinks every regression to a minimal input: SWEEP_WORK=dir node reduce.mjs <index> <count> <output.jsonl> <results.jsonl...>
 * A step is kept while the grammar of main is wrong in the same way on a range that 0.2.9 has right.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { compare } from './engine.mjs';

const [index, count, output, ...files] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4], ...process.argv.slice(5)];
const regressed = (range) => range.old === '' && range.main !== '';
const signature = (range) => `${range.axis}|${range.want}|${range.main}`;
const cache = new Map();
const found = (input) => {
    if (!cache.has(input)) {
        let result;
        try {
            const { ranges, right } = compare(input);
            result = { ranges: ranges.filter(regressed), right };
        } catch { result = { ranges: [], right: {} }; }
        cache.set(input, result);
    }
    return cache.get(input);
};

/** All inputs that are one deletion shorter: whole lines first, then runs of one kind, then the indent of all lines below the first. */
function* shorter(input) {
    const lines = input.replace(/\n$/, '').split('\n');
    const join = (list) => `${list.join('\n')}\n`;
    if (lines.length > 1) for (let i = lines.length - 1; i >= 0; i--) yield join(lines.toSpliced(i, 1));
    for (let i = 0; i < lines.length; i++) {
        for (const part of lines[i].matchAll(/\{[^}]*\}|\[[^\]]*\]:?|[-+*.>|]|[`~:#]+|[A-Za-z0-9]+[.)]?|[ \t]+|./g)) {
            const rest = lines[i].slice(0, part.index) + lines[i].slice(part.index + part[0].length);
            yield join(lines.with(i, rest));
            // Also a marker together with its space.
            const wide = part[0].trim() && /^[ \t]/.test(lines[i].slice(part.index + part[0].length));
            if (wide) yield join(lines.with(i, lines[i].slice(0, part.index) + lines[i].slice(part.index + part[0].length + 1)));
            if (/^[ \t]{2,}$/.test(part[0])) yield join(lines.with(i, lines[i].slice(0, part.index) + lines[i].slice(part.index + 1)));
        }
    }
    for (const width of [4, 3, 2, 1]) {
        const cut = lines.map((line, i) => (i && line.startsWith(' '.repeat(width)) ? line.slice(width) : line));
        if (lines.length > 2 && cut.join() !== lines.join()) yield join(cut);
    }
}

const entries = [...new Set(files)].flatMap((file) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)))
    .filter(({ ranges }) => ranges?.some(regressed));
const out = [];
entries.forEach((entry, number) => {
    if (number % count !== index) return;
    const kinds = new Set(entry.ranges.filter(regressed).map(signature));
    const minimal = [...kinds].map((kind) => {
        let current = entry.input;
        const holds = (input) => input.trim() && found(input).ranges.some((range) => signature(range) === kind);
        for (let again = true; again;) {
            again = false;
            for (const candidate of shorter(current)) if (holds(candidate)) { current = candidate; again = true; break; }
        }
        const { ranges, right } = found(current);
        return { kind, input: current, right, ranges: ranges.filter((range) => signature(range) === kind) };
    });
    out.push({ shape: entry.shape, id: entry.id, input: entry.input, right: entry.right, ranges: entry.ranges.filter(regressed), minimal });
});
writeFileSync(output, out.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
