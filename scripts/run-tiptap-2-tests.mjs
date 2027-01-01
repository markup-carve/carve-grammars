// The kit supports Tiptap 2 and 3; `npm test` runs on 3. This replaces the installed
// Tiptap packages with version 2 (run `npm ci` to go back) and runs the editor tests.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const { devDependencies } = JSON.parse(readFileSync('package.json', 'utf8'));
const packages = Object.keys(devDependencies).filter((name) => name.startsWith('@tiptap/')).map((name) => `${name}@^2`);
execFileSync('npm', ['install', '--no-save', '--no-package-lock', '--legacy-peer-deps', '--no-audit', '--no-fund', ...packages], { stdio: 'inherit' });

for (const file of [
    'tests/tiptap-kit-test.js',
    'tests/tiptap-migrate-json-test.js',
    'tests/tiptap-edited-block-test.js',
    'tests/tiptap-editing-commands-test.js',
    'tests/tiptap-wrapper-rules-test.js',
    'tests/tiptap-html-cycle-test.js',
    'tests/tiptap-html-colspan-test.js',
    'tests/tiptap-live-colspan-test.js',
    'tests/tiptap-panel-bar-test.js',
    'tests/tiptap-cell-line-break-key-test.js',
    'tests/tiptap-cell-paste-breaks-test.js',
    'tests/tiptap-frontmatter-fields-test.js',
    'tiptap/tests/editing-rules.test.js',
    'tiptap/tests/random-edits.test.js',
]) {
    const { status } = spawnSync(process.execPath, [file], { stdio: 'inherit' });
    if (status !== 0) process.exit(status ?? 1);
}
