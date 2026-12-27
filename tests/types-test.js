// The documented TypeScript usage passes strict checking against the supported engine.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

const example = /```js\n(const \{ tree, pointers \}[\s\S]*?)```/.exec(readFileSync('docs/tiptap.md', 'utf8'))?.[1];
assert.ok(example, 'docs/tiptap.md has the example for the pointers');
const source = `
import type { Editor } from '@tiptap/core'
import * as carve from '@markup-carve/carve'
import type { ThemeRegistrationAny } from '@shikijs/types'
import { carveLightTheme, carveMarkdown, diffCodeTransformer, extendTheme } from '@markup-carve/carve-grammars'
import light from '@shikijs/themes/github-light'
import javascript from '@shikijs/langs/javascript'
import { carveGrammar } from '@markup-carve/carve-grammars/shiki'
import { proseMirrorPointer, proseMirrorToTree, proseMirrorToTreeWithOrigins, serializeToCarve } from '@markup-carve/carve-grammars/tiptap'
declare const editor: Editor
export const markdown = { ...carveMarkdown({ light, languages: [carveGrammar, javascript] }) }
markdown.codeTransformers.push(diffCodeTransformer())
export const names = carveMarkdown().languages.map(({ name }) => name)
carveMarkdown({ light: extendTheme(carveMarkdown().theme.light, []), dark: extendTheme(light, []) })
export const extended: ThemeRegistrationAny = extendTheme(carveLightTheme, [])
// The added rules can have several scopes, also where the given ones have one each.
// @ts-expect-error
extendTheme({ name: 'own', tokenColors: [{ scope: 'a', settings: {} }] }, []).tokenColors.map((rule) => rule.scope.toLowerCase())
carve.write(proseMirrorToTree(editor.getJSON()))
serializeToCarve(editor.getJSON(), { engine: carve, source: 'x' })
${example}`;

const options = { strict: true, noEmit: true, module: ts.ModuleKind.NodeNext, target: ts.ScriptTarget.ESNext, types: [] };
const file = resolve('tests/usage.ts').replaceAll('\\', '/');
const host = ts.createCompilerHost(options);
const { getSourceFile, fileExists } = host;
host.fileExists = (name) => name === file || fileExists(name);
host.getSourceFile = (name, ...rest) => (name === file ? ts.createSourceFile(name, source, options.target) : getSourceFile(name, ...rest));
const found = ts.getPreEmitDiagnostics(ts.createProgram([file], options, host)).map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, '\n'));
assert.deepEqual(found, []);

console.log('✓ The documented TypeScript usage type-checks');
