import { existsSync, readdirSync, readFileSync } from 'node:fs';

const single = new URL('../../spec/spec/0.2/conformance/clause-cases.json', import.meta.url);
const folder = new URL('../../spec/spec/0.2/conformance/clause-cases/', import.meta.url);

// Up to carve 0.2.3 one file holds all cases, later one file per lead clause, read in the order of the case numbers.
const files = existsSync(folder)
    ? readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => new URL(name, folder))
    : [single];
const number = ({ id }) => Number(id.replace(/\D+/g, ''));

/** The clause cases of the spec submodule. */
export const clauseCases = files.flatMap((file) => JSON.parse(readFileSync(file, 'utf8')).cases)
    .sort((a, b) => number(a) - number(b));
