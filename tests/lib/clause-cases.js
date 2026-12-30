import { existsSync, readdirSync, readFileSync } from 'node:fs';

const single = new URL('../../spec/spec/0.2/conformance/clause-cases.json', import.meta.url);
const folder = new URL('../../spec/spec/0.2/conformance/clause-cases/', import.meta.url);

// carve 0.2.4 split the one file into one per lead clause; both shapes are read.
const files = existsSync(single) ? [single] : readdirSync(folder).sort().map((name) => new URL(name, folder));

/** The clause cases of the spec submodule. */
export const clauseCases = files.flatMap((file) => JSON.parse(readFileSync(file, 'utf8')).cases);
