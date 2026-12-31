# Colors in highlight.js and Prism

Base: `origin/cloud/base-gr`. One commit per issue, in the order of the task. `textmate/` is untouched.

## What changed

| Issue | Commit | Change |
|---|---|---|
| 1262 | `4234490c` | Spans in descriptions and footnotes, `<` beside a joined `^` is text, code over the lines of a quote (highlight.js), only the bundled CSV/TSV grammar gets the header count (a `Symbol.for` key in place of the `headerRows` property) |
| 1260 | `4ecd05ef` | Comment lines end code runs, an indented region marker below `+` ends the fence, a bracket in a braced comment does not end a label, quoted option values are read only behind `@name:`. Prism: a lone carriage return in an inline note, kept matches no longer depend on the entry read last |
| 1243 | `eda98921` | Prism: a row on a list marker line has the tokens of a row at the line start |
| 1245 | `6294990f` | Emphasis over a code span with a pipe (highlight.js), markers and task box of a quote on a marker line (highlight.js), no table color on a line that is no row (both), raw inline below a comment line and a quote (Prism) |
| 1242 | `5c71f78f` | One read of a broken attribute block answers for all openers in it (both) |

The functions that must be identical in both files (`blockScanner`, `spanRowReader`, the new `brokenBlockReader`) were compared and are identical.

## Changelog lines

- 1262: highlight.js colors row spans in descriptions and footnotes, leaves a `<` beside a row span plain, and reads inline code over several quoted lines as code. A CSV or TSV grammar of the application keeps its own `headerRows`.
- 1260: Prism and highlight.js read comment lines between backtick runs, indented region markers below `+`, braced comments in image labels and option values with an apostrophe as the engine does.
- 1243: Prism colors a table on a list marker line.
- 1245: Prism and highlight.js give no table color to a line that only looks like a row. highlight.js colors emphasis over a code span with a pipe, and the markers of a quote in a list item.
- 1242: Prism and highlight.js read long lines of unclosed attribute blocks in linear time.

## Tests

New files, all in `scripts/run-tests.mjs`:

| File | Result |
|---|---|
| `tests/hljs-container-spans-test.js` | 24 checks pass |
| `tests/block-scan-shapes-test.js` | passes (prints no count) |
| `tests/prism-marker-row-test.js` | 10 rows behind 7 markers pass |
| `tests/cell-quote-comment-colors-test.js` | 67 checks pass |
| `tests/unclosed-attribute-block-time-test.js` | 52 checks pass |

Every new test was also run on the base and fails there.

- 99 of 99 files pass: every file of `scripts/run-tests.mjs` without the 36 Tiptap files. This includes all timing tests, the TextMate, Shiki and type tests, and `textmate-grammar-size-test.js` for the generated grammar.
- 36 of 36 Tiptap files pass.
- After these two runs one character class in the highlight.js rule of 1242 changed. The 78 files that do not test TextMate, Shiki, Kroki, diagrams, types, themes or Tiptap were run again: 78 of 78 pass. The other files were not run again.
- `npm run syntax-palette:check` passes. The repository has no lint script and no separate type check; `tests/types-test.js` is the type check.
- `npm test` itself was not run as one command. Its files ran in the groups above.

One existing expectation changed, in `tests/first-column-span-mark-test.js`: `| a | b |` above `| ^ | < |` now has one span in Prism and highlight.js. Rule C2-B-172: a `<` whose left cell is covered by a row span from above joins nothing. TextMate keeps the old number, since its grammar belongs to the other session.

## Repro of 1242

```js
const line = '|' + '{a='.repeat(count) + ' |\n'
hljs.highlight(line, { language: 'carve' })
```

One run each, in ms, for about 2,000 / 4,000 / 8,000 / 16,000 / 131,072 characters. The first number holds the warm-up.

```
base
hljs  {a=  201 / 14 / 40 / 147 / 10773
prism {a=   83 / 15 / 48 / 194 / 11738
now
hljs  {a=  232 /  9 / 15 /  17 /   127
prism {a=   81 /  4 /  3 /   4 /    25
```

## Time on 128 KB

Best of several runs in ms, base and now, two rounds each:

| Text | Prism base | Prism now | highlight.js base | highlight.js now |
|---|---|---|---|---|
| prose | 124, 99 | 125, 111 | 37, 35 | 37, 32 |
| lists | 206, 218 | 223, 182 | 47, 46 | 48, 48 |
| tables | 387, 398 | 357, 344 | 130, 111 | 124, 113 |
| quotes | 291, 294 | 302, 314 | 57, 58 | 47, 54 |
| descriptions with tables | 281, 256 | 283, 303 | 94, 94 | 108, 102 |
| mixed | 196, 232 | 232, 243 | 168, 136 | 152, 140 |
| one long table | 325, 269 | 309, 340 | 89, 80 | 84, 84 |
| one long line | 175, 198 | 163, 171 | 93, 107 | 92, 98 |
| **only tables on marker lines** | 209, 203 | **360, 344** | 125, 126 | 111, 116 |

The last row is slower in Prism: these rows were plain text and are tables now. They take as long as the same amount of ordinary table rows. The other differences are within the spread of the runs.

## Changed tokens

26,405 inputs were compared before and after: 6,405 from the clause cases, the spec, the docs and the test strings, and 20,000 generated ones. No text was lost. Prism changed 170 inputs, highlight.js 62.

Of the 6,405 inputs these 28 changed:

- Prism, a row on a marker line is a table now (1243): `- | a | b |{rowspan=2}`, `- | a |{a="x|y"}`, `- [ ] | a |\n\n  after\n`, `- | a | b |\n---yaml\nk: v\n---\n`, `- |{.c} b |`, `-{k="}"} |{> a="x|y"} b |`, ``-{k="}"} |{> a="`x|y`"} b |``, `- | #tag |`, `- | a |\n> q`, `- | a |`, `text\n\n- | a |`, `- | a |\ntext\n- | b |`, `- | a |\n>`, `- | a |\n> x`, `- | a |\n`, `- | ^ |`, `- | a |\n  | ^ |`, `- | a |\n| ^ |`, `- | a |\n- | ^ |`, `- [ ] | a |\n  | ^ |`
- Both, no row by C2-B-166 (1245): `| a |{a=x|y}`
- Both, a comment line ends the code or the braced comment (1260): `` `a\n%% b\nc` ``, `{% a\n%% b\n%}c`, `{% [x][k\n%% b]\n%} ^[hi]\n`
- highlight.js, the same reason: `^[see [^a %% b] {% ]\n> %% remark\n> c %}\n`, `- > {% ![x\n> %% foo\n%} %% ][\n%% b]\n`
- highlight.js, code runs over the lines of a quote (1262): ``> `\n> >`*[\n> |*[^\n> {]|``, ``> a `b\n> <b>`{=html}``

The changed generated inputs have the same reasons. Those that were looked at one by one match the HTML of the engine; not all of them were.

For 1242, another 50,000 generated inputs full of braces have the same tokens before and after.

## Points that did not match the task

- 1243, heading marks below quoted text: already right on the base in both grammars. Only tests were added.
- 1245, the code span that runs from one item into the next: already right on the base. Only a test was added.
- 1245, the code span over a comment line: fixed by the commit for 1260, where the same rule is.
- 1260, the region marker: the example with an empty line below `+` was already right. The bug needs the marker directly below `+`.
- 1262, cases 1 and 2 were wrong in Prism too and are fixed there.
- 1242: `{=` was already linear in highlight.js on the base. `{.a b=` and `{_a=` were quadratic too; Prism is linear for both now, highlight.js for the first.

## Still open

- highlight.js: a long line of `{_a=` or `{#i b=` is quadratic outside a table cell (about 120 and 170 ms for 16,000 characters). Such a brace may also open an underline or a comment, so the new rule leaves it out.
- Prism: a long line of `{*a` is quadratic (about 1.1 s for 16,000 characters), as before. This is the bold rule, not the attribute rule.
- Prism: `*b*` in inline code over two quoted lines in a description stays bold (1262 names highlight.js only).
- Prism: rows on a quoted marker line (`> - | a |`) and the first row of a table in a description stay plain. highlight.js leaves the first row in a description or footnote plain too.
- Prism: the comment behind a row on an `A.  ` marker line has no color.
- Both: markers behind a second quote on one line (`- > - > 1. a`) stay plain.
- highlight.js: `{=html}` is colored behind a backtick that closes no code (second example of 1245). The code color itself is gone.
- The TextMate points of 1245, and the `<` beside a row span there, belong to the other session.

DONE
