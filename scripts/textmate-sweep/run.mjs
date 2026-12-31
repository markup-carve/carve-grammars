/**
 * Runs shards in parallel processes: SWEEP_WORK=dir node run.mjs <spec root> [first] [last] [shards] [processes]
 * Without a range all shards run. Results go to $SWEEP_WORK/out/<shard>.jsonl.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [root, first = 0, last = 31, shards = 32, processes = 4] = [process.argv[2], ...process.argv.slice(3).map(Number)];
const out = join(resolve(process.env.SWEEP_WORK ?? '.'), process.env.SWEEP_OUT ?? 'out');
mkdirSync(out, { recursive: true });
let next = first;
const start = Date.now();
const one = () => new Promise((done, fail) => {
    if (next > last) return done();
    const shard = next++;
    spawn(process.execPath, [join(import.meta.dirname, 'worker.mjs'), root, shard, shards, join(out, `${shard}.jsonl`)], { stdio: 'inherit' })
        .on('exit', (code) => (code ? fail(new Error(`shard ${shard} ended with ${code}`)) : one().then(done, fail)));
});
await Promise.all(Array.from({ length: processes }, one));
console.log(`shards ${first} to ${last} of ${shards}: ${Math.round((Date.now() - start) / 1000)} s`);
