# Report: leftovers in highlight.js and Prism

Branch `cloud/b9-gr-colors2`, based on `origin/cloud/b8-gr-colors`. Seven fixes, one commit each. One point is left open (Prism bold in quoted code). `textmate/`, `tiptap/`, their tests and `CHANGELOG.md` are untouched. No existing expectation, fixture or snapshot changed.

## What changed

1. highlight.js: a long line of unclosed `{_a=` or `{#i b=` is read in linear time. One search per paragraph for `_}` or `#}` answers for all openers in front of it.
2. Prism: a long line of unclosed `{*a` is read in linear time. The same holds for `{/a`, which had the same fault.
3. Prism: table rows get their color on a quoted marker line (`> - | a |`) and on the first line of a description (`: | a |`).
4. Prism: the comment behind an upper-case letter marker (`A.  | a | %% c`) gets its color.
5. highlight.js: `{=html}` gets its color only directly behind a code span (C2-I-021).
6. highlight.js: the first table row of a description and of a footnote gets its color.
7. Both: markers behind a second quote on one line (`- > - > 1. a`) get their color.

## Changelog lines

- highlight.js: long lines of unclosed `{_a=` or `{#i b=` no longer take quadratic time.
- Prism: long lines of unclosed `{*a` or `{/a` no longer take quadratic time.
- Prism: color table rows on quoted list marker lines and on the first line of a description.
- Prism: color a comment behind an upper-case letter list marker.
- highlight.js: color a raw format such as `{=html}` only behind a code span.
- highlight.js: color the first table row of a description and of a footnote.
- Prism and highlight.js: color list markers behind a second quote on one line.

## Tests

New or extended, each fails on the base and passes now:

| File | Checks |
| --- | --- |
| `tests/unclosed-attribute-block-time-test.js` (extended) | 78 |
| `tests/bare-opener-line-time-test.js` | 22 |
| `tests/prism-container-row-test.js` | 202 |
| `tests/prism-letter-marker-comment-test.js` | 29 |
| `tests/hljs-raw-format-test.js` | 23 |
| `tests/hljs-container-row-test.js` | 206 |
| `tests/second-quote-markers-test.js` | 28 |

- Run on the final code: 105 of 105 files pass (66 other files, 39 timing files). That is every file in `scripts/run-tests.mjs` except the Tiptap files.
- `tests/types-test.js` (the type check) and `npm run syntax-palette:check` pass.
- Not run: the Tiptap files, and `npm test` as one command. The repository has no lint script.
- Setup: `npm ci`, and the `spec` submodule checked out over https. The tracked pointer did not change.

## Repro

Run in the repository root after `npm ci`:

```sh
cat > /tmp/repro.cjs <<'JS'
const { execSync } = require('child_process');
const req = require('module').createRequire(process.cwd() + '/x.js');
const read = (ref, file) => execSync(`git show ${ref}:${file}`, { maxBuffer: 1e8 }).toString();
function load(ref) {
    const run = file => { const m = { exports: {} }; new Function('module', 'exports', 'require', read(ref, file))(m, m.exports, req); return m.exports; };
    for (const key of Object.keys(req.cache)) if (/prismjs|highlight\.js/.test(key)) delete req.cache[key];
    const Prism = globalThis.Prism = req('prismjs');
    run('prism/carve.js');
    const hljs = req('highlight.js');
    const grammar = run('highlightjs/carve.js');
    hljs.registerLanguage('carve', grammar.default ?? grammar);
    return { prism: s => Prism.highlight(s, Prism.languages.carve, 'carve'), hljs: s => hljs.highlight(s, { language: 'carve' }).value };
}
const short = html => html.replace(/<span class="(?:token |hljs-)?([^"]*)">/g, '[$1:').replace(/<\/span>/g, ']').replace(/\n/g, '\\n');
const lines = [['hljs', 'x ', '{_a='], ['hljs', '', '{#i b='], ['prism', '', '{*a'], ['prism', '', '{/a']];
const texts = [['prism', '> - | a |'], ['prism', ':: t\n: | a |'], ['prism', 'A.  | a | %% c'], ['prism', '- > - > 1. a'], ['hljs', '- > - > 1. a'],
    ['hljs', ':: t\n: | a |'], ['hljs', '[^a]: | a |'], ['hljs', '`a{=html}'], ['hljs', '`a`{=html}']];
for (const [name, ref] of [['before', 'origin/cloud/b8-gr-colors'], ['after', 'HEAD']]) {
    const g = load(ref);
    console.log(`== ${name}`);
    for (const [engine, start, unit] of lines) {
        g[engine](start + unit.repeat(200));
        const ms = [8000, 16000, 32000].map(n => { const t = performance.now(); g[engine](start + unit.repeat(n / unit.length)); return Math.round(performance.now() - t); });
        console.log(`${engine} ${unit} 8k/16k/32k characters: ${ms.join(' / ')} ms`);
    }
    for (const [engine, text] of texts) console.log(`${engine} ${JSON.stringify(text)} -> ${short(g[engine](text))}`);
}
JS
node /tmp/repro.cjs
```

Output here:

```text
== before
hljs {_a= 8k/16k/32k characters: 36 / 126 / 722 ms
hljs {#i b= 8k/16k/32k characters: 92 / 220 / 642 ms
prism {*a 8k/16k/32k characters: 139 / 233 / 589 ms
prism {/a 8k/16k/32k characters: 80 / 212 / 493 ms
prism "> - | a |" -> [blockquote:[punctuation:>][list punctuation: - ]| a |]
prism ":: t\n: | a |" -> [definition-list:[definition-term title:[punctuation:::] t]\n[punctuation:: ]| a |]
prism "A.  | a | %% c" -> [letter-list-marker bullet:A.]  [table:[table-boundary:|] a [table-boundary:|]] %% c
prism "- > - > 1. a" -> [list punctuation:- ][blockquote:[punctuation:>][list punctuation: - ][quote-on-marker-line punctuation:>] 1. a]
hljs "- > - > 1. a" -> [bullet:-] [quote:&gt; [bullet:-] &gt; 1. a]
hljs ":: t\n: | a |" -> [title::: t]\n[punctuation::] | a |
hljs "[^a]: | a |" -> [symbol:[^a]:] | a |
hljs "`a{=html}" -> `a[meta:{=html}]
hljs "`a`{=html}" -> [code:`a`][meta:{=html}]
== after
hljs {_a= 8k/16k/32k characters: 13 / 18 / 41 ms
hljs {#i b= 8k/16k/32k characters: 46 / 77 / 145 ms
prism {*a 8k/16k/32k characters: 6 / 11 / 20 ms
prism {/a 8k/16k/32k characters: 6 / 11 / 20 ms
prism "> - | a |" -> [blockquote:[punctuation:>][list punctuation: - ][table:[table-boundary:|] a [table-boundary:|]]]
prism ":: t\n: | a |" -> [definition-list:[definition-term title:[punctuation:::] t]\n[punctuation:: ][table:[table-boundary:|] a [table-boundary:|]]]
prism "A.  | a | %% c" -> [letter-list-marker bullet:A.]  [table:[table-boundary:|] a [table-boundary:|]] [comment:%% c]
prism "- > - > 1. a" -> [list punctuation:- ][blockquote:[punctuation:>][list punctuation: - ][quote-on-marker-line punctuation:>] [item-marker list punctuation:1.] a]
hljs "- > - > 1. a" -> [bullet:-] [quote:&gt; [bullet:-] &gt; [bullet:1.] a]
hljs ":: t\n: | a |" -> [title::: t]\n[punctuation::] [table-boundary:|] a [table-boundary:|]
hljs "[^a]: | a |" -> [symbol:[^a]:] [table-boundary:|] a [table-boundary:|]
hljs "`a{=html}" -> `a{=html}
hljs "`a`{=html}" -> [code:`a`][meta:{=html}]
```

## Speed of ordinary text

128 KB of each kind, best of 5, in ms, base and now:

| Text | Prism | highlight.js |
| --- | --- | --- |
| Prose | 149, 152 | 47, 48 |
| Lists | 337, 307 | 131, 125 |
| Tables | 450, 484 | 253, 247 |
| Quotes | 376, 384 | 189, 122 |
| Quoted tables | 622, 587 | 192, 179 |
| Descriptions | 440, 430 | 184, 174 |
| One long line | 179, 180 | 91, 104 |
| Only `> - \| a \| b \|` | 357, 462 | 180, 172 |
| Only `: \| a \| b \|` | 306, 481 | 80, 192 |

The last two kinds cost more because their rows were plain before and are now read as tables. The other differences are small; I did not measure the noise separately.

## Token comparison with the base

47,055 inputs: 27,055 fixtures (spec cases, snapshots, clause cases, docs, strings in the tests) and 20,000 generated. Inputs over 6,000 characters were left out and docs were cut at 5,000. No text was lost.

- Generated: 2,554 changed in highlight.js, 300 in Prism. I looked at samples, not at all of them. Most in highlight.js are `{=html}` behind no code.
- Fixtures: 45 changed in highlight.js, 14 in Prism, all listed here. "test" strings also include pieces of test source that the collector picked up.

`{=html}` stands behind no code span, so it is text (C2-I-021):

- highlight.js, clause: `` "<p>x{=html}</p>" ``
- highlight.js, clause: `` "{=html}" ``
- highlight.js, clause: `` "!`x`{=html}" ``
- highlight.js, clause: `` "`a\n\nb`{=html} \\*x* \\[c](d)\n" ``
- highlight.js, test: `` "`a{=html} b" ``
- highlight.js, test: `` "`a` {=html}" ``
- highlight.js, test: `` "a\\`b`{=html}" ``
- highlight.js, test: `` "{=html} for a break and " ``
- highlight.js, test: `` "{=html} c', '| " ``
- highlight.js, test: `` "{=html}', 'raw span takes its own closer');\n{\n    const line = '" ``
- highlight.js, test: `` "> a `b`` c{=html}" ``
- highlight.js, test: `` "`a`{.c}{=html}" ``
- highlight.js, test: `` ");\n    assert.equal(/meta/.test(scopeAt('highlightjs', source, '{=html}')), raw, source);\n    che…" ``
- highlight.js, test: `` "{=html} for a rule.', ...sources, page]) {\n        for (const engine of ['highlightjs', 'prism']) …" ``
- highlight.js, test: `` "{=html} |', '# " ``
- highlight.js, test: `` "<b>`{=html} c" ``
- highlight.js, clause: `` "{=html} *y*" ``
- highlight.js, clause: `` "<p><sup><code>&lt;b&gt;</code>{=html}</sup></p>" ``
- highlight.js, clause: `` "<p><del><code>&lt;b&gt;</code>{=html}</del></p>" ``
- highlight.js, test: `` "a `b\n\nc`{=html}" ``
- highlight.js, test: `` "$`a`{=html}" ``
- highlight.js, test: `` "{=html} c', 'a " ``
- highlight.js, test: `` "{=html}']) {\n    has('prism', source, 'code', /(?:^| )code/);\n    assert.doesNotMatch(scopeAt('pr…" ``
- highlight.js, clause: `` "<p><code>a</code><code>&lt;script&gt;x&lt;/script&gt;</code>{=html}</p>" ``
- highlight.js, test: `` "x `a{=html}" ``
- highlight.js, test: `` "a{=html}" ``
- highlight.js, test: `` "!`a`{=html}" ``
- highlight.js, test: `` "{=html}', 'markup.other.raw.inline.carve'), '" ``

The engine reads a table here, so the first row now has its color:

- highlight.js, clause: `` "a[^n]\n\n[^n]: | \\`x\\` | ` |\n  | %% zt | w |\n" ``
- highlight.js, test: `` "- :: term\n  : | a | b |\n    | ^ | < |" ``
- Prism, test: `` ":: term\n: | a | b |\n  | ^ | ^ |" ``
- highlight.js, test: `` ":: term\n: | a | b |\n  | ^ | ^ |" ``
- highlight.js, test: `` "[^a]: | a | b |\n  | ^ | ^ |\n\nx[^a]" ``
- Prism, test: `` ":: term\n: | a | b |\n  %% note\n  | ^ | ^ |" ``
- highlight.js, test: `` ":: term\n: | a | b |\n  %% note\n  | ^ | ^ |" ``
- Prism, test: `` "> :: term\n> : | a | b |\n>   | ^ | c |" ``
- highlight.js, test: `` "> :: term\n> : | a | b |\n>   | ^ | c |" ``
- Prism, test: `` "> - | a |\n>   | ^ |" ``

The engine reads a list here, so its marker now has its color:

- Prism, test: `` "> - > * a" ``
- highlight.js, test: `` "> - > * a" ``
- Prism, test: `` "- > - > 1. - a - b" ``
- highlight.js, test: `` "- > - > 1. - a - b" ``
- Prism, test: `` "1. > - > - [x] a" ``
- highlight.js, test: `` "1. > - > - [x] a" ``
- Prism, clause: `` "> - {%\n>            a%}\\`/[\n. {\n `/" ``
- Prism, test: `` "> - > - > A.  a" ``
- highlight.js, test: `` "> - > - > A.  a" ``
- Prism, clause: `` "> - `\n>   `\n>   \\- \\>\n" ``
- Prism, clause: `` "> 3) {%\n>     %}\\`/[\n. {\n `/\n" ``
- Prism, clause: `` "> - {%\n>   a%}\\`/[\n. {\n `/\n" ``
- Prism, test: `` "- > - > 1. a" ``
- highlight.js, test: `` "- > - > 1. a" ``
- Prism, test: `` "- > - > -{.c} a" ``
- highlight.js, test: `` "- > - > -{.c} a" ``

Docs, highlight.js only, the changed lines:

- "A container whose table ends on a continuation row": `:  > | a |` and `:  | a |` are rows.
- "A closer or caption at a note marker-line item's content column is the item's": `[^f]: - | a |` is a row.
- "A line below the column after a note-hosted description leaves the note": `: | a |` in a footnote is a row.
- "An accepted plus needs a follower that reaches its host": `: > 1. {%%}` has a list marker.
- "A line block in a description item takes a lazy line after a definition-shaped payload": `: > - ::: |` has a list marker.

## Points that did not match the task

- `{*a` took about 200 ms for 16,000 characters here, not 1.1 s. It was quadratic all the same.
- The comment behind `A.  ` was missing behind any text, not only behind a row.
- `{=html}` was colored behind any text, not only behind a backtick that closes no code.

## Still open

- Prism: `*b*` in inline code over two quoted lines in a description stays bold. The entry rule ends at its line, so the entry, code and quote rules would all have to change. I judged that to be over the limit of about 60 lines and did not try it.
- Prism: a line of `{*a` with a real closer at its end takes about 0.6 to 0.8 s for 16,000 characters, about as before.
- Prism: the row in `- :: t\n  : | a |` stays plain, and `: > | a |` is not read as a quote.
- Prism: a `: ` line below plain text that Prism wrongly takes for a description now also gets row color. This is a new wrong color; it showed in 1 generated input.
- highlight.js: `{=html}` behind code inside cells of ordinary rows, bold, links and notes has no color, as before.
- highlight.js: the bullet in `: - a` stays plain. Code over quoted lines in a later line of a description quote is not read as code.
- highlight.js: `#tag` is plain in an ordinary table row but colored in a row behind a marker. The newly colored rows follow the second form.
- The TextMate points belong to the other session.

DONE
