# TextMate: nine rare shapes that 0.2.9 colored right

Base: `cloud/base-gr` (cf925be5). Changed: `textmate/carve.tmLanguage.json`, the generated compact file, one new test and its line in `scripts/run-tests.mjs`.

**Result:** Q1, Q2, N1 and the cell attributes are fixed. B1 is fixed except for one input that is really B2. B2 and Q3 are fixed in part. F1, H1 and F2 are open. The goal "no input where 0.2.9 is right and the new version is wrong" is **not** met: see "Trade-off" below.

## Shapes

The 686 minimal inputs of `SWEEP-TEXTMATE.md` against carve-js 0.2.5. "Lost" counts inputs with a range that 0.2.9 has right and this branch has wrong. The full and the compact grammar give the same table.

| Shape | Inputs | Lost before | Lost now | State |
| --- | ---: | ---: | ---: | --- |
| Q1 quoted box behind `1.` | 133 | 133 | 0 | fixed |
| Q2 quoted attributes | 20 | 20 | 0 | fixed |
| B1 second box | 21 | 21 | 1 | fixed; the last one is a B2 case |
| B2 box in a lazy `>` line | 430 | 430 | 200 | fixed below plain item text |
| N1 `- A.{.x}  [x] a` | 32 | 32 | 0 | fixed |
| F1 text behind a closed fence | 36 | 36 | 32 | open; four came with N1 |
| H1 lazy `#` line | 5 | 5 | 5 | open |
| F2 fence in a footnote | 1 | 1 | 1 | open |
| Q3 lone `>` | 8 | 8 | 2 | fixed below plain item text |
| Cell attributes with `\|` | 1 | 1 | 0 | fixed |

## What changed

- The captures for the attributes and the box of a quoted marker carry `markup.quote.carve`.
- A box is a task box only directly behind a marker or its attributes, not behind another box.
- A nested upper case marker with attributes takes its two blanks and the box along.
- The check for a tag in a cell reads over an escaped pipe.
- A `>` line right below the plain text of a list item is text (C2-B-024, C2-B-012), and so are the `>` lines below it. The rule for that text takes the line end along. `\G` then holds at the start of the next line, and only there do the list rules keep a `>` line.
- `[^n]: ` with nothing behind it opens no note (C2-B-082).

There are two commits for the one issue. The second holds only the last two points, so it can be dropped alone if the trade-off is not wanted.

## Trade-off of the second commit

A sample of the sweep (32 of 512 shards, 20,640 inputs, spread evenly; the full sweep did not run):

| | Before | Now |
| --- | ---: | ---: |
| Every judged character right | 13,258 | 13,479 |
| With a range that only 0.2.9 has right | 408 | 106 |

536 inputs got better in some range and 53 got worse. In 52 of the 53, 0.2.9 is right in the lost range. For the compact grammar (10,320 inputs): 6,590 to 6,703 right, 204 to 51, 279 better, 23 worse.

I read the reduced form of the 57 worse inputs of an almost equal earlier build. Most have one form: the engine reads the marker line as text of the quote above it, the grammar reads it as a list. The `>` line below is then a quote, and now gets text color:

```
> 1.
- x
> q
```

A line grammar does not see this. The rest are single random inputs, for example a `> ` line with nothing behind it.

## Still open

- **B2, Q3:** the line above is a quote (`> >x`), a footnote with text, a div, a task item, an attributed item with a box, or item text with markup or other punctuation (``- ` ``). The rule reads letters of any script, digits, blanks and `,;?!.`. More characters need one more rule per line, which made plain lists 16 to 36 percent slower in my measurements. Task items got 6 percent slower with it.
- **F1, H1:** the rules would need the content column of an inner item with a wide gap. `-  a` with `  # h` below is wrong without a box too, in 0.2.9 as well. No fix was tried.
- **F2:** needs the indent of the fence opener and closer in a footnote. No fix was tried.
- `A.{.x}  [x] a` at the start of a line and `> A.{.x}  [x] a` get no task color, in no version. Not part of the issue.
- The compact file has 118 bytes left below its limit of 980,000 (977,744 before, 979,882 now).

## Tests

- New: `tests/textmate-task-box-context-test.js`, for both grammars. Each of its five groups fails on the base and passes now.
- All 133 files of `scripts/run-tests.mjs` passed, run one by one or four at a time, not through `npm test`. The Prism and highlight.js timing tests ran on an earlier build of the TextMate file; their code did not change.
- `npm run syntax-palette:check` and `node scripts/build-compact-textmate.mjs --check` passed.
- The repository has no lint script. `tests/types-test.js` is the type check and passed.
- The compile check with PHP mbstring (Oniguruma 6.9.9) ran and passed, 1,737 patterns. Phiki itself did not run.

## Timing limits

- The rule "a third of the limit left" is not met by two lines of `textmate-unclosed-bold-time-test.js`, and was not met on the base either. Share of the limit used: `a {* *b {% ` in JavaScript 0.92 (base 0.92), `= a {* *b {% ` 0.89 (base 0.88), `a {* *b {% ` in Oniguruma 0.77 (base 0.86). All other lines there use 0.56 or less.
- List marker lines: 77 of 500 ms. Includes and definitions: 0.32 at most. Brackets: 1.46 of 3. Nested divs: 0.39 of 2. Closed inline: 1.00 of 3.

CPU time for 128 KB, best of three runs, in ms:

| Input | Full before | Full now | Compact before | Compact now |
| --- | ---: | ---: | ---: | ---: |
| items and boxes | 945 | 403 | 747 | 382 |
| quoted boxes | 662 | 623 | 570 | 509 |
| nested upper case | 408 | 390 | 374 | 343 |
| cells | 317 | 262 | 272 | 245 |
| long item line | 134 | 108 | 109 | 95 |
| long lazy line | 76 | 22 | 82 | 28 |
| unclosed attributes | 124 | 123 | 151 | 150 |
| unclosed cell attributes | 6 | 6 | 8 | 8 |
| spec text | 3112 | 3569 | 3377 | 3745 |

The spec text looks slower here, but the machine is that noisy: the same base file measured twice in one run gave 3,215 and 3,759 ms, with this branch at 3,430 between them. In the opposite order this branch had 3,760 and the base 3,606 and 3,892.

## Repro

`SWEEP_WORK=... node scripts/textmate-sweep/try.mjs '<input>'` from `test/tm-sweep-0211`, with the base in place of 0.2.10. "main" is this branch. Each line shows whether every judged character is right.

```
"> 1. [x] a\n"  { '0.2.9': false, '0.2.10': false, main: true }
"> -{.x} [x] a\n"  { '0.2.9': false, '0.2.10': false, main: true }
"> - [x] [ ] x\n"  { '0.2.9': true, '0.2.10': false, main: true }
"- x\n> 1. [x] y\n"  { '0.2.9': false, '0.2.10': false, main: true }
"- A.{.x}  [x] a\n"  { '0.2.9': true, '0.2.10': false, main: true }
"- *  [ ] ```\n   ```\n  after\n"  { '0.2.9': false, '0.2.10': false, main: false }
"-  [ ] a\n  # h\n"  { '0.2.9': false, '0.2.10': false, main: false }
"[^1]: q\n ```\nc\n  ```\nafter\n"  { '0.2.9': false, '0.2.10': false, main: false }
"```\n ```\na. x\n>\n"  { '0.2.9': false, '0.2.10': false, main: true }
```

## Changed fixtures

26,352 inputs from the spec repository (b95d5dd) and `tests/carve-spec-cases.json` were compared before and after. 44 changed, the same lines in both grammars. The columns show the first changed line and the line above it, and how many characters became right or wrong.

Reasons: **box** = quote scope or second box. **cell** = escaped pipe. **label** = empty footnote label. **lazy** = `>` line below item text, or a line that follows from it. **trade-off** = some characters are now wrong.

| Input | Lines | Line above | First changed line | Reason | Right | Wrong |
| --- | --- | --- | --- | --- | ---: | ---: |
| `tests/bug-replay/inputs.json#411` | 3 | ``   - x `` | `` > q `` | lazy | 3 | 0 |
| `replay/fences-01.json#506` | 3 | ``   - para text `` | `` >   ::: `` | lazy | 5 | 0 |
| `replay/fences-01.json#733` | 2 | `` - x `` | `` >   ::: `` | lazy | 5 | 0 |
| `replay/roundtrip-01.json#215` | 8 | `` - tail `` | `` >    code `` | lazy | 6 | 0 |
| `replay/ownership-01.json#544` | 2, 3 | ``     - x `` | `` > - + `` | lazy | 9 | 0 |
| `clause-cases/C2-W-016.json#5` | 1 | (start) | `` [^n]:  `` | label | 0 | 0 |
| `clause-cases/C2-W-016.json#6` | 1 | (start) | `` [^n]:  `` | label | 0 | 0 |
| `replay/notes-01.json#1068` | 2, 5 | `` - body `` | `` > + `` | lazy, trade-off | 4 | 3 |
| `replay/roundtrip-01.json#122` | 2 | `` - a `` | `` >   [^f]: t `` | lazy | 4 | 0 |
| `replay/ownership-01.json#743` | 2, 3, 4, 5, 6, 7 | `` - intro `` | `` > :::note `` | lazy, trade-off | 37 | 3 |
| `replay/fences-01.json#774` | 3, 4, 6, 7 | ``     - child `` | `` > >     %% c `` | lazy | 22 | 0 |
| `replay/fences-01.json#1064` | 2, 3 | ``    - head `` | `` > a `` | lazy | 15 | 0 |
| `replay/ownership-01.json#195` | 2, 3, 5 | ``     - x `` | `` > - ``` `` | lazy, trade-off | 14 | 5 |
| `replay/roundtrip-01.json#456` | 3, 4, 5, 6, 7 | ``    - inner `` | `` >     %%% `` | lazy | 27 | 0 |
| `replay/ownership-01.json#842` | 3, 4, 5 | ``   - inner `` | `` > > > \| a \| `` | lazy | 22 | 0 |
| `replay/ownership-01.json#780` | 2, 3 | `` \t- intro `` | `` > q `` | lazy | 4 | 0 |
| `clause-cases/C2-B-024.json#9` | 2 | `` - one `` | `` > q `` | lazy | 3 | 0 |
| `replay/ownership-01.json#426` | 2 | `` 1. x `` | `` >    %%% `` | lazy | 1 | 0 |
| `replay/fences-01.json#876` | 2, 4, 5 | `` - one `` | `` >     ::: note `` | lazy | 14 | 0 |
| `replay/ownership-01.json#296` | 2, 4 | `` - item `` | `` > > a `` | lazy | 5 | 0 |
| `replay/ownership-01.json#557` | 2 | `` - foo `` | `` >   - [ ] + `` | lazy | 6 | 0 |
| `replay/notes-01.json#18` | 5 | ``     - deep `` | `` >  `` | lazy | 2 | 0 |
| `clause-cases/C2-B-012.json#7` | 2 | `` - one `` | `` > q `` | lazy | 3 | 0 |
| `clause-cases/C2-B-082.json#1` | 1 | (start) | `` [^n]:    `` | label | 0 | 0 |
| `replay/ownership-01.json#430` | 2 | `` - aa `` | `` > b `` | lazy | 3 | 0 |
| `replay/ownership-01.json#494` | 7, 8 | ``   - b `` | `` > after `` | lazy | 12 | 0 |
| `replay/roundtrip-01.json#101` | 2, 3 | `` - a `` | `` > x `` | lazy | 6 | 0 |
| `replay/roundtrip-01.json#916` | 5 | `` - item `` | `` > ::: `` | lazy | 8 | 0 |
| `replay/attributes-01.json#810` | 2 | `` - a `` | `` >   - b `` | lazy | 4 | 0 |
| `replay/lazy-01.json#705` | 2 | ``  - para `` | `` >   [^f]: n `` | lazy | 4 | 0 |
| `replay/notes-01.json#887` | 1 | (start) | `` [^a]:  `` | label | 0 | 0 |
| `replay/ownership-01.json#74` | 4 | ``   - b `` | `` > q `` | lazy | 3 | 0 |
| `replay/lazy-01.json#483` | 3 | `` - y `` | `` > ::: `` | lazy | 8 | 0 |
| `import/gfm/tests.json#2019` | 1 | (start) | `` > - [x] [ ] w `` | box | 4 | 0 |
| `docs/html-import-contract.md#54` | 1 | (start) | `` \|{#c data-x=\"a\\\|b\"} t \| [u]{data-y=\"p\\\|q\"} \| `` | cell | 0 | 0 |
| `replay/ownership-01.json#402` | 4, 5 | ``    - li `` | `` > + `` | lazy | 10 | 0 |
| `replay/lazy-01.json#487` | 3, 4, 5 | ``    - b `` | `` > `` | lazy, trade-off | 0 | 14 |
| `replay/notes-01.json#604` | 2 | `` - body `` | `` >  `` | lazy | 2 | 0 |
| `import/gfm/tests.json#1197` | 1 | (start) | `` > . [x] done `` | box | 3 | 0 |
| `replay/lazy-01.json#553` | 2, 4 | `` - intro `` | `` >   >  [r]: /u `` | lazy | 13 | 0 |
| `replay/ownership-01.json#1085` | 2, 4 | `` 1. a `` | `` > > ::: `` | lazy, trade-off | 10 | 7 |
| `replay/fences-01.json#86` | 2, 4 | `` - one `` | `` >    ::: note `` | lazy | 12 | 0 |
| `replay/lazy-01.json#909` | 3, 4, 5 | ``    1. inner `` | `` > `` `` | lazy | 11 | 0 |
| `replay/ownership-01.json#765` | 7 | `` - c `` | `` > b `` | lazy | 3 | 0 |

- `C2-W-016.json#5` and `#6` end in a lone carriage return. carve-js keeps it as the text of the note; an editor splits the line there and sees an empty label.
- `lazy-01.json#487` is the trade-off form: `> - a`, then an indented `- b`, then `>`.
- In the other four trade-off rows, a later indented `>` line or a line below the lazy text is read as a quote or a list again.

## What did not match the task

- The issue names nine shapes and one more loss. All ten were still there on the base.
- The sweep script ran out of WebAssembly memory with three grammars in one process. I used smaller shards and a separate engine per grammar, outside the repository.
- One commit per issue: see "What changed".

## Changelog lines

- TextMate: a task box or attributes behind a quoted list marker keep the quote scope, and a second box behind a task box is text.
- TextMate: a task box behind a nested `A.{.x}` with two blanks is colored again, with the block behind it.
- TextMate: cell attributes that start with an id and hold an escaped pipe are colored again.
- TextMate: a `>` line right below the plain text of a list item is text, and a footnote label with nothing behind it opens no note.

DONE
