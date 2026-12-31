TEXTMATE: 9 REGRESSIONS

Main is c16968d5. Its TextMate files have the same bytes as those in the published 0.2.10, so every result for 0.2.10 is also the result for main. All nine came in between 0.2.9 and 0.2.10.

## Counts

- 330,289 distinct inputs: 26,315 from the carve repository at b95d5dd (11,927 from the spec, its fixtures and the docs, 14,388 from the replay sets) and 303,974 generated.
- Inputs with every judged character right: 195,643 in 0.2.9, and 212,431 in 0.2.10 and main.
- 5,280 inputs have a range that 0.2.9 colors right and main wrong. In 135 of them 0.2.9 is right in the whole input. Only 4 come from the carve repository.
- They shrink to 686 distinct minimal inputs in 9 shapes. All 686 are in `SWEEP-TEXTMATE.md`. The shapes are a manual grouping by symptom, so two of them can share a cause.
- carve-js 0.2.5 parsed every input. The accepted false marker before a multi-line code span did not come up, so nothing was skipped.

## Regressions

Each repro shows the input, then the range as line:columns.

**Q1. Task box behind a quoted ordered or attributed marker loses `markup.quote.carve`** (4,198 inputs). `> - [x] a` is fine. 0.2.9 kept the quote scope but did not color this box as a task box. Main does, so this is a side effect of a fix.

```
> 1. [x] a
```

1:6-8 `[x]`: expected in the quote, main has no quote scope.

**Q2. Attributes in front of a quoted task box lose `markup.quote.carve`** (476 inputs).

```
> -{.x} [x] a
```

1:4-7 `{.x}`: expected in the quote, main has no quote scope.

**B1. A second box behind a task box is colored as a task box** (84 inputs). It is text.

```
> - [x] [ ] x
```

1:9-11 `[ ]`: expected text in the quote, main has a task box without the quote scope. Also without a quote: `a.{.x} - [x] [ ] x`.

**B2. A box in a line that is paragraph text is colored as a task box** (496 inputs). Both versions already color the `>` and `1.` of this line wrongly. The wrong box is new.

```
- x
> 1. [x] y
```

2:6-8 `[x]`: expected text, main has a task box.

**N1. Nested `A.{.x}` or `I.{.x}` with two spaces loses the box and what is behind it** (128 inputs).

```
- A.{.x}  [x] a
```

1:11-13 `[x]`: expected a task box, main has text. A heading, quote or fence behind the box loses its scopes too, for example ``- A.{.x}  [x] ``` ``.

**F1. Text behind a closed fence is colored as code** (564 inputs). It needs a nested item with a wide gap and a box. The box and the opener are text here, and main takes the closing fence for an opener.

````
- *  [ ] ```
   ```
  after
````

3:3-7 `after`: expected text, main has code.

**H1. A lazy line with `#` is colored as a heading** (25 inputs). It needs a wide gap and a box in the item above.

```
-  [ ] a
  # h
```

2:3-5 `# h`: expected text, main has a heading.

**F2. Text color on a line that is code** (1 input). The fence is in a footnote and its first closing line is indented.

````
[^1]: q
 ```
c
  ```
after
````

5:1-5 `after`: expected code, main has text. carve-js reads line 4 as the opener of an unclosed fence.

**Q3. A lone `>` is colored as a quote** (8 inputs). It stands below an item behind an indented closing fence. In 0.2.9 the whole tail was wrongly code, so only the missing quote scope was right there.

````
```
 ```
a. x
>
````

4:1 `>`: expected text outside a quote, main has a quote mark.

## Seen, but not counted

The sweep judges block structure only. A comparison of the other scope differences was read through by hand and not judged one by one. It showed one more loss: cell attributes with an escaped pipe.

```
|{#c data-x="a\|b"} t |
```

carve-js reads these attributes, 0.2.9 colors them, and main does not.

## Not affected

- A list item directly below a footnote that starts with a list (`[^1]: - a`, then `- x`) has the same block colors in 0.2.9 and main.
- The shapes that hold a fence, a note or a footnote directly behind one marker (80,518 inputs) have no regression.

## What ran

- The full sweep, in four processes, about 14 minutes. The scripts are in `scripts/textmate-sweep`.
- `npm run syntax-palette:check` and six test files passed: `textmate-snippet`, `textmate-oniguruma-compile`, `textmate-continuation-columns`, `textmate-differential-gaps`, `textmate-list-marker-time` and `package-exports`.

## Limits and what did not run

- The full `npm test` did not run. The repository has no lint or type check script; the sweep scripts only had a syntax check.
- The compact grammar did not get a full sweep. A stopped sample of about 4 percent showed the shapes Q1, B1 or B2, F1 and H1 there as well.
- Embedded languages were not loaded, so code is judged as code and not by its inner colors.
- Lines and ranges that the parser does not place (reference definitions, table marks) are not judged.
- `resources/compat/01-assertions` holds hashes and not sources, so it is not part of the sweep.

DONE
