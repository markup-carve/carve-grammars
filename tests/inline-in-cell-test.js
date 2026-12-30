// C2-B-169: a cell ends at its pipe, so an inline form whose closer stands in another cell is text.
import assert from 'node:assert/strict';
import { render } from '@markup-carve/carve';
import { engines, growth } from './lib/scopes.js';

const forms = [
    ['{*', '*}'], ['{/', '/}'], ['{_', '_}'], ['{~', '~}'], ['{=', '=}'], ['{^', '^}'], ['{,', ',}'], ['{+', '+}'], ['{-', '-}'],
    ['*', '*'], ['/', '/'], ['[', '](d)'], ['![', '](d)'], ['[', ']{.x}'], [':x[', ']'],
];
const rows = [
    (cells) => cells, (cells) => `| h | h |\n${cells}`, (cells) => `|= h |= h |\n${cells}`, (cells) => cells.replace(/^\|/, '|=').replace(' | ', ' |= '),
    (cells) => `- a\n\n  ${cells}`, (cells) => `> ${cells}`, (cells) => `| x | y |\n${cells.replace(/^\|/, '+')}`,
];
for (const [open, close] of forms) {
    for (const row of rows) {
        const crossing = row(`| ${open}aa | bb${close} |`);
        const plain = row(`| ${open.replace(/[^]/g, 'z')}aa | bb${close.replace(/[^]/g, 'z')} |`);
        assert.ok(!/<(?:strong|em|u|del|mark|su[bp]|ins|a|img|span)[ >]/.test(render(crossing)), `engine: ${crossing}`);
        const closed = row(`| ${open}aa${close} | bb |`);
        for (const [name, scopes] of Object.entries(engines)) {
            const [actual, text, inner] = [crossing, plain, closed].map(scopes);
            for (const part of ['aa', ' | ', 'bb']) {
                const from = crossing.lastIndexOf(part);
                assert.deepEqual(actual.slice(from, from + part.length), text.slice(from, from + part.length), `${name}: ${part} in ${JSON.stringify(crossing)}`);
            }
            assert.notEqual(inner[closed.indexOf('aa')], text[plain.indexOf('aa')], `${name}: closed form in ${JSON.stringify(closed)}`);
        }
    }
}
for (const source of ['| {^`a|b`^} | c |', '| {*a \\| b*} | c |', '| {/a `|` b/} | c |', '| [``a|b``](d) | c |', '| *a \\``x|y` b* | c |', `| *${'a'.repeat(1025)}b* | c |`, '| [`` ` | ` b``](d) | c |']) {
    for (const [name, scopes] of Object.entries(engines)) {
        // highlight.js ends a cell at the first pipe when it looks for the closer of emphasis.
        if (name === 'highlightjs' && /^\| \{?[*/].*`\|`|x\|y/.test(source)) continue;
        const actual = scopes(source);
        assert.notEqual(actual[source.indexOf('b')], actual[source.lastIndexOf('c')], `${name}: a pipe that is content in ${source}`);
    }
}

for (const name of ['prism', 'highlightjs', 'textmate']) {
    for (const [open, count] of [['{^', 200], ['[', 200], ['{^`', 150], ['| {^a ', 100], ['| `a ', 100], ['| [a ', 100]]) {
        const ratio = growth(name, (size) => `| ${open.repeat(size)} | b |`, count);
        assert.ok(ratio < 5, `${name}: ${open} grows ${ratio.toFixed(1)} times faster than the line`);
    }
}
console.log('inline forms in cells: crossing forms are text in every grammar');
