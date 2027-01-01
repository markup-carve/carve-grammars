# TextMate: a bold opener in a label no longer takes the rest of the document

Base: `cloud/b8-gr-tm`. Changed: `textmate/carve.tmLanguage.json`, the generated compact file, `scripts/build-compact-textmate.mjs`, one new test and its line in `scripts/run-tests.mjs`. highlight.js and Prism are untouched.

**Result:** fixed for link labels, footnotes and extensions, in both grammars, with Oniguruma and with the JavaScript engine.

## What changed

**Commit 1, bytes only.** The compact build gives its rules short names (`a`, `b`, ...). 979,882 bytes became 938,993.

- The full grammar is byte for byte the same in this commit.
- Compact grammar: 224,808 inputs, 0 with other tokens. They are the strings of `tests/carve-spec-cases.json` (62), all string literals and data files below `tests/` and `tiptap/tests/` (8,763), and the JSON, Carve and Markdown files of the spec repository at b95d5dd (215,983). Inputs of 20,000 characters or more are left out.

**Commit 2, the fix.** The look-ahead of the bold rule is unchanged. The `end` of the region that it opens is new, in all five copies: paragraph, title, link label, footnote body, extension body.

- Before, the region waited for a `}`. Now it also ends when the bold run in it has ended and no attribute block follows. The run already stopped at the `]` of its label, so no second reading of brackets, escapes or code was needed, and no new search over the line.
- The region no longer ends at its own start when a `}` stands in front of it.
- An unclosed `{%` behind the run stays in the region. An existing test (`*a {*{.x}*}*{%*e* z`) asks for this, and carve-js reads it that way.

The compact file is now 939,248 bytes, 40,752 below the limit. The limit is unchanged.

Two more shapes lost the heading below them through the same region and are fixed with it: `*a [x](u*{.x}) b` and `{%c%}*a*{.x} b`. Both are in the new test.

## Repro

`[*a b](url) z*{.x}`, a blank line, `= End`. Text and scopes, without `source.carve`:

```
Before
  "["        punctuation.definition.link
  "*"        string.other.link.title punctuation.definition.bold
  "a b"      string.other.link.title markup.bold
  "](url) z*" string.other.link.title
  "{.x}"     string.other.link.title meta.attributes
  "= End"    string.other.link.title
Now
  "["        punctuation.definition.link
  "*"        string.other.link.title punctuation.definition.bold
  "a b"      string.other.link.title markup.bold
  "]" "("    punctuation.definition.link
  "url"      markup.underline.link
  ")"        punctuation.definition.link
  " z*"      (none)
  "{.x}"     (none)
  "= End"    markup.heading
```

To run it: `node tests/textmate-bold-in-label-test.js`. It fails with the grammars of the base at exactly this input, and prints `TextMate bold openers end with their label` now.

## Label shapes

314 inputs: 22 label texts in 15 kinds of label, with ` z*{.x}` and a heading behind them. The texts cover the issue, nested brackets (one and two levels), an escaped bracket, a code span with `]` and with `](`, attribute values with a bracket, and labels over two lines. On the base 59 lose the heading or its scope. Now 0 do. This count looks at the heading only.

A stricter comparison with carve-js 0.2.5 (destination, attribute block and heading; 15 kinds of inline run) gave no input where the base was right and the new grammar is wrong.

## Other inline runs

The regions for italic, underline, strike, highlight, links, images and spans also wait for a `}`. Their look-aheads check the run itself, and the copies for a label stop at its end. I found no input where their region outlives its label because of an attribute block, so I left them alone.

## Changed fixtures

5 of the 224,808 inputs changed, the same in both grammars, all because the region no longer hangs.

| Input | Reason |
| --- | --- |
| `tests/textmate-unclosed-bold-time-test.js`: `*a {*{.x}*}*{%*e* z` | Only token borders. The scope of every character is the same. |
| `tests/upgrade-replay/pack/roundtrip-01.json#2161` | Only token borders. |
| `tests/upgrade-replay/pack/roundtrip-01.json#663` | `*{#a*{k=b#}` in a div. The `:::` below closes the div and `[r][]` is a reference outside of it, as in the engine for the div. The engine keeps `[r][]` as text, because that label has no definition; no line grammar here checks that. |
| `tests/upgrade-replay/pack/roundtrip-01.json#175` | The same line in a list. The lines behind it are code for the engine. They were plain div text before and are read as div lines now. Wrong before and after. |
| `tests/upgrade-replay/examples/edge-cases/0780-...md` | The same line in a `carve` fence. The bold run takes the closing fence line, before and after. The blocks behind it used to pair up again by chance and are now nested in that fence. See "Still open". |

## Tests

- New: `tests/textmate-bold-in-label-test.js`, both grammars, both engines. Each expected heading and each attribute block in the label loops is checked against carve-js in the test itself.
- All 134 files of `scripts/run-tests.mjs` passed: 120 run three at a time, the 14 timing tests one by one. Not run through `npm test`.
- `npm run syntax-palette:check` and `node scripts/build-compact-textmate.mjs --check` passed. The repository has no lint script. `tests/types-test.js` is the type check and passed.
- The compile check with PHP mbstring (Oniguruma 6.9.9) passed, 1,737 patterns. Phiki itself and `scripts/run-tiptap-2-tests.mjs` did not run.
- No existing test or fixture was changed.

## Timing

`tests/textmate-unclosed-bold-time-test.js`, share of the limit per line, best of three runs for base and new, full grammar. None of its timed lines holds a `*` with an attribute block, so none of them opens the changed region and the work is the same. Lines that take a few milliseconds still differ by noise: 7 of 49 measured more than 3 percent higher, others lower. The highest shares:

| Line | Base | Now |
| --- | ---: | ---: |
| `= a {* *b {% ` (Oniguruma) | 0.873 | 0.900 |
| `a {* *b {% ` (JavaScript) | 0.855 | 0.856 |
| `a {* *b {% ` (Oniguruma) | 0.784 | 0.796 |

I did not compare the shares of the other timing tests; they passed.

CPU time in ms for 128 KB (the last row: one line of 8 KB), best of three, two runs each:

| Input | Full base | Full now | Compact base | Compact now |
| --- | ---: | ---: | ---: | ---: |
| the issue, repeated (one run) | 29,960 | 680 | 36,194 | 676 |
| footnotes of the issue, repeated (one run) | 970 | 643 | 1,004 | 620 |
| labels with a closed run and block | 578, 572 | 567, 563 | 631, 642 | 630, 626 |
| prose with bold and blocks | 214, 213 | 215, 212 | 234, 235 | 230, 237 |
| plain prose | 62, 61 | 62, 61 | 62, 62 | 61, 62 |
| mixed document | 502, 484 | 512, 496 | 528, 551 | 541, 543 |
| one line of bold runs with blocks, 8 KB | 25, 24 | 25, 25 | 25, 25 | 26, 27 |

The mixed document is 2 percent slower in the full grammar, and -1 to 2 percent in the compact one. A third pair of the full grammar gave 551 now and 493 on the base, with every other row of that run slower too. I read this as noise.

## Still open

None of this is new, and the base has all of it.

- **Other runs in a footnote or an extension:** `^[/a b] z/ c` still loses the heading below it. So do `^[{*a b] z*} c` and `:kbd[{/a b] z/} c`, and with an attribute block also the other braced runs and `*/`. It happens without an attribute block, so it is another cause: these bodies use the plain rules, which do not stop at the `]`. It needs its own issue.
- **Labels over two lines:** `[a`, line break, `b](url)` is no link in the TextMate grammar, and an attribute block in the second line gets no scope.
- **An attribute value with a bracket:** `[a {k="]"} b](url)` is no link in the grammar, but one in carve-js. So `{.x}` in `[*a {k="]"} b](url) z*{.x}` still belongs to a bold run there.
- **An image text with `]` in code:** ``![*a `]` b](url)`` is colored as a link behind a `!`. It ends at its label now.
- **Unclosed bold in a `carve` fence:** the run takes the closing fence line along, also for a plain `*a b`.

## What did not match the task

- The issue blames the look-ahead. I changed the `end` of the region instead. A look-ahead that stops at the right `]` would have to read nested brackets, escapes and code spans again in each copy.
- The issue names three copies besides the paragraph. The title has a fifth one.
- Nothing had to be left undecided because of the spec.

## Changelog line

- TextMate: a `*` that nothing closes inside a link label, a footnote or an extension ends with it, also when a `*` with an attribute block follows outside. The text behind it is colored as usual again.

DONE
