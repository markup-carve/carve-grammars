/** Per-character scopes of one source in all three grammars, so a test can state a rule once. */
import Prism from 'prismjs';
import hljs from 'highlight.js';
import carve from '../../highlightjs/carve.mjs';
import { textmateLineTokenizer } from './textmate-lines.js';

globalThis.Prism = Prism;
await import('../../prism/carve.js');
hljs.registerLanguage('carve', carve);
const textmate = {};
for (const name of ['carve', 'carve.compact']) textmate[name] = await textmateLineTokenizer(`textmate/${name}.tmLanguage.json`);

const chars = (text, scope) => Array(text.length).fill(scope);

export const engines = {
    prism(source) {
        const environment = { code: source, grammar: Prism.languages.carve, language: 'carve' };
        Prism.hooks.run('before-tokenize', environment);
        environment.tokens = Prism.tokenize(environment.code, environment.grammar);
        Prism.hooks.run('after-tokenize', environment);
        const walk = (node, scope) => typeof node === 'string' ? chars(node, scope)
            : Array.isArray(node) ? node.flatMap((child) => walk(child, scope))
                : walk(node.content, [scope, node.type, ...[node.alias ?? []].flat()].filter(Boolean).join(' '));
        return walk(environment.tokens, '');
    },
    highlightjs(source) {
        const walk = (node, scope) => typeof node === 'string' ? chars(node, scope)
            : node.children.flatMap((child) => walk(child, [scope, node.scope].filter(Boolean).join(' ')));
        return walk(hljs.highlight(source, { language: 'carve' })._emitter.rootNode, '');
    },
    textmate: (source) => textmate.carve(source).flatMap(({ scope, text }) => chars(text, scope.replace(/^\S+ ?/, ''))),
    compact: (source) => textmate['carve.compact'](source).flatMap(({ scope, text }) => chars(text, scope.replace(/^\S+ ?/, ''))),
};

/** The scope of the first character of `text`. */
export const scopeAt = (engine, source, text) => {
    const scopes = engines[engine](source);
    const at = source.indexOf(text);
    if (at < 0 || scopes.length !== source.length) throw new Error(`${engine}: ${JSON.stringify(source)} has no ${text}`);
    return scopes[at];
};

/**
 * Quadratic work gives 8 here. How often the time per character grows from `short` to a source eight times as long.
 * The grammars keep what they read of the last texts, so a `make` that puts `run` into its source times the first reading.
 */
export function growth(engine, make, size) {
    let run = 0;
    const time = (length) => {
        const source = make(length, run++);
        const start = process.cpuUsage();
        engines[engine](source);
        const { user, system } = process.cpuUsage(start);
        return (user + system) / 1000;
    };
    time(size);
    let ratio = Infinity;
    for (let retry = 0; retry < 3 && ratio >= 5; retry++) {
        const best = [size, size * 8].map((length) => Math.min(...Array.from({ length: 4 }, () => time(length))));
        ratio = best[1] / (8 * Math.max(best[0], 1));
    }
    return ratio;
}
