/** Prints the expected class and the class of each grammar per run: SWEEP_WORK=dir node try.mjs '<JSON string or text>' */
import { classOf, compare, linesOf } from './engine.mjs';

const source = process.argv[2].startsWith('"') ? JSON.parse(process.argv[2]) : process.argv[2];
const { expected, scope, right, verdict } = compare(source);
for (const { start, text } of linesOf(source)) {
    console.log(JSON.stringify(text));
    const row = (i) => [expected.kinds[i] + (expected.quoted[i] ? '+quoted' : ''), ...Object.keys(scope).map((name) => {
        const got = classOf(scope[name][i]);
        return `${name}: ${got.kind}${got.quoted}${verdict[name].block[i] || verdict[name].quote[i] ? ' WRONG' : ''}`;
    })].join('  ');
    for (let i = 0; i < text.length;) {
        let end = i + 1;
        while (end < text.length && row(start + end) === row(start + i)) end++;
        if (text.slice(i, end).trim()) console.log(`   ${i + 1}-${end}  ${row(start + i)}`);
        i = end;
    }
}
console.log(right);
