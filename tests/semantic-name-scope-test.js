import assert from 'node:assert/strict';
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../highlightjs/carve.mjs';
import { covered, textmateLineTokenizer } from './lib/textmate-lines.js';

globalThis.Prism = Prism;
await import('../prism/carve.js');
hljs.registerLanguage('carve', carve);
const tokenize = await textmateLineTokenizer('textmate/carve.tmLanguage.json');

function prismTypes(source) {
  const types = [];
  function visit(token) {
    if (typeof token === 'string') return;
    if (Array.isArray(token)) return token.forEach(visit);
    types.push(token.type);
    visit(token.content);
  }
  visit(Prism.tokenize(source, Prism.languages.carve));
  return types;
}

for (const name of ['abbr', 'time', 'kbd', 'samp', 'var', 'cite', 'dfn']) {
  const generic = `:${name}[x]`;
  const semantic = `[x]{${name}}`;
  assert.ok(prismTypes(generic).includes('extension'), generic);
  assert.ok(!prismTypes(generic).includes('span'), generic);
  assert.match(hljs.highlight(generic, { language: 'carve' }).value, /hljs-function/);
  assert.equal(covered(tokenize, generic, 'entity.name.function.extension.carve'), name);
  assert.ok(prismTypes(semantic).includes('span'), semantic);
  assert.equal(covered(tokenize, semantic, 'punctuation.definition.span.carve'), '[]');
}
console.log('Semantic names retain generic extension scopes and attribute span scopes');
