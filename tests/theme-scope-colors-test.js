// Every scope the web grammars emit has a style in the stock theme plus carve-code.css, or a reason to be plain.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import { clauseCases } from './lib/clause-cases.js';
import { engines } from './lib/scopes.js';

const PLAIN = {
    prism: {
        'the text inside a block; its marks have their own tokens': [
            'blockquote', 'lazy-line', 'definition-list', 'table', 'table-continuation', 'div', 'line-block', 'figure-group', 'front-matter',
            'code-block', 'code-block-in-container', 'code-block-on-marker-line', 'code-block-unclosed', 'code-block-unclosed-indented',
            'metadata-block', 'div-delimiter', 'snippet-definition', 'snippet-value', 'snippet-use-blocks',
        ],
        'text that only looks like a mark': ['attributes-unattached', 'invalid-metadata', 'operator-text', 'escaped-operator-text', 'escaped-bracket-literal', 'escape', 'glued-delimiter'],
        'the alias of a token above': ['error'],
    },
    highlightjs: {},
};
const extra = [
    '![a](a.png "T")\n', '[a][r]\n\n[r]: /u "T"\n', '::youtube[x]\n', ':kbd[x]\n', ':: t\n: d\n', 'a. x\nb. y\n', 'A)  x\n', '`a` {_u_} {^s^} {,s,} {~s~}\n',
    '*:kbd[x] [a](b)*\n', '> :kbd[x] `c` {_u_}\n', '| `a` | {_u_} | [a](b) |\n',
];
const sources = [...new Set([...extra, ...clauseCases.map(({ input }) => input)])].filter((source) => typeof source === 'string' && source.length < 600);
const css = (path) => [...readFileSync(path, 'utf8').replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /(?:^|[;\s])(?:color|background(?:-color)?|font-weight|font-style|text-decoration)\s*:/.test(body))
    .map(([, selector]) => selector.trim()).filter((selector) => /\.(?:token|hljs-)/.test(selector));
const own = [...css('shiki/table-tokens.css'), ...css('themes/carve-code.css')];
const themes = {
    highlightjs: ['highlight.js/styles/github.css', 'highlight.js/styles/github-dark.css'],
    prism: ['prismjs/themes/prism.css', 'prismjs/themes/prism-tomorrow.css'],
};
const classes = {
    prism: (scope) => `token ${scope}`,
    highlightjs: (scope) => scope.startsWith('language:') ? scope.replace(':', '-')
        : scope.split('.').map((part, index) => index ? part + '_'.repeat(index) : `hljs-${part}`).join(' '),
};
const document = new Window().document;
for (const [engine, files] of Object.entries(themes)) {
    const seen = new Map();
    for (const source of sources) {
        engines[engine](source).forEach((scope, index) => {
            if (scope && /\S/.test(source[index]) && !seen.has(scope)) seen.set(scope, source);
        });
    }
    assert.ok(seen.size > 40, `${engine}: ${seen.size} scopes`);
    const allowed = new Set(Object.values(PLAIN[engine]).flat());
    for (const file of files) {
        const selectors = [...css(`node_modules/${file}`), ...own];
        const plain = [];
        for (const [scope, source] of seen) {
            const parts = scope.split(' ');
            document.body.innerHTML = '<pre class="language-carve"><code class="language-carve hljs"></code></pre>';
            let parent = document.querySelector('code');
            let styled = parts.every((part) => allowed.has(part)) || parts.some((part) => part.startsWith('language:'));
            for (const part of parts) {
                const element = document.createElement('span');
                element.className = classes[engine](part);
                parent.append(element);
                parent = element;
                styled ||= selectors.some((selector) => element.matches(selector));
            }
            if (!styled) plain.push(`${scope} in ${JSON.stringify(source.slice(0, 80))}`);
        }
        assert.deepEqual(plain, [], `${file} leaves scopes plain`);
    }
}
console.log('theme scope colors: every emitted scope has a style');
process.exit();
