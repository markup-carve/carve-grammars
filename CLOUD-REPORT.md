# Colors of captions, quoted fences and quoted comments, and empty extension lists

Base: `origin/main` at `f4202387`. Engine: `@markup-carve/carve` 0.2.5, the newest published version. All four points reproduced on the base and are fixed. Parts of the wider class stay open in TextMate and Shiki; they are listed below.

## What changed

| Point | Cause | Fix |
|---|---|---|
| 1 | highlight.js and Prism took every `::: figure` as a host for a caption. A figure with a title or label is a plain div, and figures do not nest (C2-B-127). | The block scan knows both rules. Prism also reads a caret line behind quote marks or in a div as text where no block takes it. |
| 1, TextMate and Shiki | The grammar colored a caret line below a blank line, a break, `::x[a]` or a snippet line as a caption, and a list marker below it as a bullet. | New rules read that line and the lines below it as a paragraph (C2-B-149). |
| 2 | Prism lost a code span that runs over several lines of a quoted paragraph. | The span is found in the block scan, and all its lines are code. |
| 3 | The line block rule in the scan colored only the `%%%` lines. | The comment is one run from its first `%%%` to its last. |
| 4 | `tiptap/tree.js` deleted every empty `extensions` list. | It deletes the list only when its own entry was the last one (C2-A-161). |

Points 1 to 3 come from `146b9ea2` ("read list items, fences and headings from one block scan in highlight.js and Prism"), part of 0.2.11. The block scan stays and its own tests pass.

The task asks for one commit for the colors, and also for one commit per cause. I followed the second. There are also three small follow-up commits, because pushed history was not rewritten.

## Changelog lines

- highlight.js and Prism: a line below a `^ ` line that no block takes as its caption is text, also after a figure with a title or label.
- Prism: a list marker, quote or heading below a caret line in a div or a quote is text where the engine reads a paragraph.
- Prism: a code span over several lines of a quoted paragraph is colored from its opening fence to its closing one.
- highlight.js and Prism: a comment block in a line block inside a quote is colored from its first `%%%` to its last.
- TextMate and Shiki: a `^ ` line below a blank line, a break, a leaf extension or a snippet line is text, and so are the lines below it.
- Tiptap kit: an empty `extensions` list of a supplied tree is kept.

## Repro

`node t1.mjs main .` prints the tokens of the ticket's three documents (a scratch script, not in the repository). Shortened output:

```
main 1 hljs   "::: figure [label]"<keyword> "\nhi\n" ":::"<keyword> "\n^ cap\n" "-"<bullet> " c\n"
now  1 hljs   "::: figure [label]"<keyword> "\nhi\n" ":::"<keyword> "\n^ cap\n- c\n"
main 1 prism  ... ":::"<div-delimiter> "\n^ cap\n" "- "<list> "c\n"
now  1 prism  ... ":::"<div-delimiter> "\n^ cap\n- c\n"
main 2 prism  "   - > ```"<blockquote> ">     >" " code"<blockquote> ">" "     > ```"<blockquote>
now  2 prism  "   - > "<blockquote> "```\n>     > code\n>     > ```"<blockquote code>
main 3 hljs   "%%%"<comment> ">   y"<quote> ">   "<quote> "%%%"<comment>
now  3 hljs   "%%%\n>   y\n>   %%%"<comment>
main 3 prism  "%%%"<comment> ">" "   y"<blockquote> ">" "%%%"<comment>
now  3 prism  "%%%\n>   y\n>   %%%"<comment>
```

Point 4, a tree with `"extensions": []` through `treeToProseMirror` and back:

```
main {"type":"document","astVersion":"3.0","children":[...]}
now  {"type":"document","astVersion":"3.0","extensions":[],"children":[...]}
```

## What did not match the task

- Point 1 names only highlight.js. Prism colored the same `- ` as a list marker, in 0.2.10, in 0.2.11 and on `main`. TextMate and Shiki were right for this document.
- Point 2: the closing fence had the code color in 0.2.10 and lost it in 0.2.11, but the opening one never had it. The engine reads the three lines as one code span, so now all three are code.
- Point 4 is the same in 0.2.10 and 0.2.11. It is not a regression.
- One stored expectation changed: `tests/snapshots/carve.json`, case U-063, TextMate part only. The source is a table, a blank line and `^ Caption`. C2-B-149 says that a caption line after a blank line is text, and the engine writes `<p>^ Caption</p>`. The highlight.js and Prism parts of that case still hold the caption color (see "Still open").
- The repository has no lint or type-check script, and it writes no HTML, formatted source or reports. So only colors and trees could be compared.

## The wider class: lines below a caret line that is text

I put 13 kinds of line (lists, quotes, headings, fences, tables and so on) below a caret line with about 50 hosts, in 7 containers, and compared each with the engine.

| Grammar | Checks | Wrong on main | Wrong now |
|---|---|---|---|
| highlight.js | 2,170 | 179 | 4 |
| Prism | 2,232 | 294 | 1 |
| TextMate and Shiki | 1,426 | 586 | 538 |

- **highlight.js** was wrong below a figure with a label, a title or an empty label, and below a figure in a figure. It was wrong in every container.
- **Prism** was wrong in the same places, and below nearly every caret line in a div or a quoted div.
- **TextMate and Shiki** share one grammar. They were wrong below a blank line, `***`, `::x[a]`, `{$a}: b` and `{{ $a }}`, which is fixed, and in the places under "Still open".

## Comparison with main

12,869 documents: the spec corpus (2,869 documents: all .md and .crv files, and the sources in the conformance JSON) and 10,000 generated ones. Two corpus files above 200,000 characters were left out. Each changed character was compared with what the engine parses.

| Grammar | Differ | Engine confirms the new color | More right than before | No block color changed | Even | Engine confirms main |
|---|---|---|---|---|---|---|
| highlight.js | 905 | 873 | 6 | 22 | 2 | 2 |
| Prism | 1,056 | 977 | 5 | 63 | 4 | 7 |
| TextMate | 494 | 454 | 20 | 11 | 2 | 7 |

Generated documents are counted and not listed one by one. Every corpus document that differs is here:

- highlight.js, edge cases 0867, 0943 and 0941 (Markdown files): each holds a `carve` example with a comment in a line block, and the comment is now colored whole. The comparison counts the first two for main, because to the engine the example is code in a Markdown file. The color inside the example is the right one.
- Prism: none.
- TextMate, 13 documents, all with a caret line below a blank line or another line that takes no caption: `docs/blocks-and-attributes.md`, `docs/upgrade-0-2/tables.md`, `spec/0.2/syntax-blocks.md`, edge cases 0209, 0282, 0318, 0404, 0554, 0870, 0871 and 0926, and one source each in `examples.json` and `lint-pairs.json`. Two are confirmed fixes; in the others no block color changed.

Generated documents where the engine confirms main:

- Prism gen5280, gen6775, gen7463: in an indented fragment below a lazy caret line, a `%%%` line in a quote starts a comment color too early.
- Prism gen6383, gen9861: `- %% c` below text in a div. The `-` is now text, which is right, but the comment lost its color.
- Prism gen4488: a comment in an item of a footnote inside nested containers lost its color. I did not reduce it further.
- Prism gen5398 is an error of the comparison: the engine reads a definition term there.
- TextMate gen9960, gen3253, gen9724: reported at a caret line. In gen9960 and gen3253 it is below an empty quote, which does take a caption (U-138), so the new color is right. In gen9724 an unclosed quoted fence below a caret line is also colored as code.
- TextMate gen4045, gen7934: a fence inside an item below a caret line is a code span, and is now plain.
- TextMate gen5011, gen4831: a comment in a nested container below a caret line.

## Time

Best of several runs, in ms, on 128 KB unless noted, main and now.

| Input | highlight.js | Prism | TextMate |
|---|---|---|---|
| ordinary document | 59 / 57 | 81 / 77 | 409 / 388 |
| plain prose | 3 / 3 | 9 / 9 | 104 / 104 |
| input of point 1 repeated | 73 / 63 | 261 / 261 | 221 / 211 (1) |
| input of point 2 repeated | 75 / 79 | 133 / 90 | 248 / 264 (1) |
| input of point 3 repeated | 145 / 102 | 171 / 114 | 467 / 478 (1) |
| caret lines | 89 / 86 | 7 / 7 | 121 / 120 |
| blank lines | 26 / 26 | 9 / 9 | 131 / 131 |
| quoted divs, nothing else | 125 / 126 | **238 / 395** | 373 / 379 (1) |
| run of `^` | 128 / 130 | 6 / 6 | 47 / 49 (1) |
| run of `:` | 5 / 5 | 2 / 2 | 18 / 20 (1) |
| run of `%` | 1 / 1 | 1 / 1 | 3 / 5 (1) |
| run of `` ` `` | 3 / 3 | 2 / 2 | 379 / 411 (8 KB) |
| run of `>` | 45 / 44 | 2 / 2 | 34 / 34 (8 KB) |
| run of `*` | 0 / 0 | 1 / 1 | 0 / 1 (8 KB) |
| run of `[` | 169 / 167 | 10 / 10 | 34 / 34 (8 KB) |

(1) Measured before the last TextMate change, which made the blank-line rule smaller and nothing else.

One input is slower: Prism on a document of nothing but quoted divs. It grows in step with the length (64 KB 106 / 179, 128 KB 238 / 395, 256 KB 489 / 734). TextMate runs of `` ` ``, `>`, `*` and `[` were measured on 8 KB because 128 KB did not finish within the time limit of the script.

Tiptap, tree to editor and back, 128 KB: ordinary 174 / 176, a tree with an empty list 133 / 130.

## Tests

- The full list of `scripts/run-tests.mjs`: 149 files, 0 failed (37 Tiptap files and 112 others, run in two parts, several at a time). Main has 145 files.
- New: `tests/caret-line-as-text-test.js` (1,085 checks), `tests/line-block-comment-in-quote-test.js` (19), `tests/prism-quoted-code-lines-test.js` (6), `tests/textmate-caret-line-as-text-test.js` (226, both TextMate files, with vscode-textmate and Oniguruma), and 5 cases in `tests/tiptap-identity-test.js`. Each failed before its fix.
- `npm run syntax-palette:check`, `npm pack --dry-run` and `node scripts/run-tiptap-2-tests.mjs`: passed.
- `tests/tiptap-astral-word-test.js` and `tests/tiptap-edit-edges-test.js` on Node 26.15.1: passed.
- `run-tiptap-2-tests.mjs` leaves Tiptap 2 in `node_modules`. A full run right after it failed in 4 files: 3 Tiptap files and `tests/textmate-unclosed-bold-time-test.js`. After `npm ci` all of them passed, the time test three times alone on this branch and three times on main. I did not look into why the time test failed in that state.
- Not run: VS Code itself, and the CI workflow.

## Still open

All of this is the same on `main`, except the Prism and TextMate cases named above.

- **TextMate and Shiki, lines below a caret line.** Bullets, quotes and headings are still colored where the engine reads text below a raw block, two images, math with text, an include, a definition list, a comment, a footnote, link or abbreviation definition, and a figure in a figure. The reverse also exists: in quotes, items and divs, and below `::: figure x` and `::: > [l]`, blocks below a real caption get no color. The grammar reads line by line and cannot look back at the host, so each host needs its own rule.
- **The color of the caret line itself.** Of 434 checks, highlight.js is wrong in 124 and Prism in 140, both as on main. TextMate is wrong in 232 (237 on main). Examples: a caption below `::: figure x` has no color, and a caret line below a raw block or, in highlight.js and Prism, a blank line has one. The ticket does not name this.
- **Prism**: a `>` below text in a div keeps the quote color, and fences in quoted divs have no code color.
- **highlight.js**: an unclosed comment in a quoted line block colors only its `%%%`.

DONE
