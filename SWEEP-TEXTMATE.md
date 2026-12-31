# TextMate sweep: 0.2.9, 0.2.10 and main

9 regression shapes, 5280 of 330289 inputs, 686 distinct minimal inputs.

A regression is a character range of a line that 0.2.9 colors like the block structure of carve-js 0.2.5 and main does not. Two things are judged on their own: the kind (code, fence, list mark, task box, quote mark, heading, rule, comment, note or div mark, text) and whether the range lies in a quote (`markup.quote.carve`).

Grammar: `textmate/carve.tmLanguage.json`, with vscode-textmate 9.4.1 and vscode-oniguruma. Corpus: markup-carve/carve at `b95d5dd`. The file on main has the same bytes as the one in 0.2.10, so both share one result.

## Shapes

"Inputs" are the swept inputs with the shape; "fully right" are those that 0.2.9 colors right in every judged character.

| Shape | What main does wrong | Minimal input | 0.2.9 right? | 0.2.10 right? | main right? | Inputs | Fully right in 0.2.9 |
| --- | --- | --- | --- | --- | --- | ---: | ---: |
| Q1 | Task box behind a quoted ordered or attributed marker loses `markup.quote.carve` | `> 1. [x] a\n` | yes | no | no | 4198 | 8 |
| Q2 | Attributes in front of a quoted task box lose `markup.quote.carve` | `> -{.x} [x] a\n` | yes | no | no | 476 | 0 |
| B1 | A second box behind a task box is colored as a task box, but it is text | `> - [x] [ ] x\n` | yes | no | no | 84 | 15 |
| B2 | A box in a line that is paragraph text is colored as a task box | `- x\n> 1. [x] y\n` | yes | no | no | 496 | 0 |
| N1 | Nested `A.{.x}` or `I.{.x}` with two spaces: the task box and the heading, quote or fence behind it lose their scopes | `- A.{.x}  [x] a\n` | yes | no | no | 128 | 120 |
| F1 | Text behind a closed fence in a nested item with a wide gap and a box is colored as code | ````- *  [ ] ```\n   ```\n  after\n```` | yes | no | no | 564 | 12 |
| H1 | A lazy line with `#` below an item with a wide gap and a box is colored as a heading | `-  [ ] a\n  # h\n` | yes | no | no | 25 | 0 |
| F2 | Footnote: the line behind an indented closing fence is code, but is colored as text | ````[^1]: q\n ```\nc\n  ```\nafter\n```` | yes | no | no | 1 | 0 |
| Q3 | A lone `>` below an item behind an indented closing fence is colored as a quote, but it is text | ```` ```\n ```\na. x\n>\n ```` | yes | no | no | 8 | 0 |

## Inputs swept

| Source | Inputs | Not parsed | Fully right 0.2.9 | Fully right 0.2.10 | Fully right main | With a regression | Of these fully right in 0.2.9 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| spec | 11927 | 0 | 11033 | 11041 | 11041 | 2 | 1 |
| bug-replay | 2485 | 0 | 1509 | 1536 | 1536 | 1 | 0 |
| upgrade-replay | 11903 | 0 | 9597 | 9644 | 9644 | 1 | 0 |
| generated 1 | 80518 | 0 | 52947 | 55971 | 55971 | 0 | 0 |
| generated 2 | 31840 | 0 | 22758 | 22758 | 22758 | 72 | 0 |
| generated 3 | 9216 | 0 | 4846 | 4846 | 4846 | 32 | 0 |
| generated own line 3 | 23040 | 0 | 17202 | 17202 | 17202 | 72 | 0 |
| generated own line 2 | 11520 | 0 | 8363 | 8363 | 8363 | 28 | 0 |
| generated below list note | 15600 | 0 | 4498 | 4498 | 4498 | 2470 | 0 |
| generated spacing | 49920 | 0 | 23326 | 30470 | 30470 | 808 | 120 |
| generated fence indent | 22372 | 0 | 10097 | 16497 | 16497 | 0 | 0 |
| generated random | 59948 | 0 | 29467 | 29605 | 29605 | 1794 | 14 |
| all | 330289 | 0 | 195643 | 212431 | 212431 | 5280 | 135 |

## Every minimal input

Every input with a regression shrinks to one or more of these rows. "Where" is line:columns of the wrong ranges. "Whole input" tells whether 0.2.9 is right in all of the minimal input, and "Inputs" how many swept inputs shrink to it.

| Shape | Input | Where | Expected | main has | 0.2.9 right? | 0.2.10 right? | main right? | Whole input right in 0.2.9 | Inputs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| Q1 | `> 1. [x] a\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 145 |
| Q1 | `> . [x] a\n` | 1:5-7 | in quote | unquoted | yes | no | no | no | 130 |
| Q1 | `> 1) [x] a\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 130 |
| Q1 | `> i) [x] a\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 130 |
| Q1 | `> a. [x] a\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 130 |
| Q1 | `> A) [x] a\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 130 |
| Q1 | `> a) [x] a\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 130 |
| Q1 | `> I) [x] a\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 130 |
| Q1 | `> i. [x] a\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 130 |
| Q1 | `> 10. [x] a\n` | 1:7-9 | in quote | unquoted | yes | no | no | no | 130 |
| Q1 | `> iv. [x] a\n` | 1:7-9 | in quote | unquoted | yes | no | no | no | 130 |
| Q1 | `> 10) [x] a\n` | 1:7-9 | in quote | unquoted | yes | no | no | no | 130 |
| Q1 | `> 1. [ ] text\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 96 |
| Q1 | `> - [x] :::\n` | 1:5-7 | in quote | unquoted | yes | no | no | no | 79 |
| Q1 | `> 1. [ ] a\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 70 |
| Q1 | `> 1. [x] x\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 66 |
| Q1 | `> . [ ] a\n` | 1:5-5, 1:7-7 | in quote | unquoted | yes | no | no | no | 65 |
| Q1 | `> A) [ ] a\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 65 |
| Q1 | `> i. [ ] a\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 65 |
| Q1 | `> 1) [ ] a\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 65 |
| Q1 | `> i) [ ] a\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 65 |
| Q1 | `> a) [ ] a\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 65 |
| Q1 | `> I) [ ] a\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 65 |
| Q1 | `> a. [ ] a\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 65 |
| Q1 | `> 10. [ ] a\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 65 |
| Q1 | `> iv. [ ] a\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 65 |
| Q1 | `> 10) [ ] a\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 65 |
| Q1 | `> - [x] {.a}\n` | 1:5-7 | in quote | unquoted | yes | no | no | no | 63 |
| Q1 | `> 1. [x] *\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 44 |
| Q1 | `> 1. [x] {.a}\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 44 |
| Q1 | ````> 1. [x] ```\n```` | 1:6-8 | in quote | unquoted | yes | no | no | no | 38 |
| Q1 | `> - [x] [ ] x\n` | 1:9-9, 1:11-11 | in quote | unquoted | yes | no | no | yes | 38 |
| Q1 | `> 1. [ ] x\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 36 |
| Q1 | `> 1. [x] c\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 35 |
| Q1 | `> - [ ] :::\n` | 1:5-5, 1:7-7 | in quote | unquoted | yes | no | no | no | 32 |
| Q1 | `> - [x] {.k}\n` | 1:5-7 | in quote | unquoted | yes | no | no | no | 32 |
| Q1 | `> - [x] \|\n` | 1:5-7 | in quote | unquoted | yes | no | no | no | 30 |
| Q1 | `> - [x] %%\n` | 1:5-7 | in quote | unquoted | yes | no | no | no | 30 |
| Q1 | `> A.  [ ] a\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 30 |
| Q1 | `> I.  [ ] a\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 30 |
| Q1 | `> - [x] [^1]:\n` | 1:5-7 | in quote | unquoted | yes | no | no | no | 28 |
| Q1 | `> 1. [x] \|\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 25 |
| Q1 | `> 1. [x] {.k}\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 23 |
| Q1 | `> 1. [x] %\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 22 |
| Q1 | ``> 1. [x] `\n`` | 1:6-8 | in quote | unquoted | yes | no | no | no | 22 |
| Q1 | `> 1. [x] :::\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 22 |
| Q1 | ````> 1. [ ] ```\n```` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 22 |
| Q1 | `> - [ ] {.a}\n` | 1:5-5, 1:7-7 | in quote | unquoted | yes | no | no | no | 22 |
| Q1 | `> - [x] [^2]:\n` | 1:5-7 | in quote | unquoted | yes | no | no | no | 22 |
| Q1 | `> 1. [x] ~~~\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 20 |
| Q1 | `````> 1. [x] ````\n````` | 1:6-8 | in quote | unquoted | yes | no | no | no | 20 |
| Q1 | `> a. [ ] x\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 18 |
| Q1 | `> 1. [x] +\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 18 |
| Q1 | `> - [ ] {.k}\n` | 1:5-5, 1:7-7 | in quote | unquoted | yes | no | no | no | 18 |
| Q1 | `> 1. [x] js\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 17 |
| Q1 | `> 1. [x] note\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 17 |
| Q1 | `> - [ ] [ ] x\n` | 1:9-9, 1:11-11 | in quote | unquoted | yes | no | no | yes | 16 |
| Q1 | `> 1) [ ] x\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 15 |
| Q1 | `> - [ ] \|\n` | 1:5-5, 1:7-7 | in quote | unquoted | yes | no | no | no | 14 |
| Q1 | `> - [ ] %%\n` | 1:5-5, 1:7-7 | in quote | unquoted | yes | no | no | no | 14 |
| Q1 | `> 1. [x] t\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 14 |
| Q1 | `> - [x] : \n` | 1:5-7 | in quote | unquoted | yes | no | no | no | 13 |
| Q1 | `> 1. [ ] note\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 13 |
| Q1 | `> . [ ] x\n` | 1:5-5, 1:7-7 | in quote | unquoted | yes | no | no | no | 12 |
| Q1 | `> I.  [x] a\n` | 1:7-9 | in quote | unquoted | yes | no | no | no | 10 |
| Q1 | `> A.  [x] a\n` | 1:7-9 | in quote | unquoted | yes | no | no | no | 10 |
| Q1 | `> - [ ] [^2]:\n` | 1:5-5, 1:7-7 | in quote | unquoted | yes | no | no | no | 10 |
| Q1 | `> 1. [ ] {.a}\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 10 |
| Q1 | `> i. [ ] x\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 9 |
| Q1 | `> 1. [ ] {.a #b}\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 8 |
| Q1 | ````> - [x] [x] ```\n```` | 1:9-11 | in quote | unquoted | yes | no | no | yes | 7 |
| Q1 | `> - [ ] : \n` | 1:5-5, 1:7-7 | in quote | unquoted | yes | no | no | no | 6 |
| Q1 | `> - - [ ] x\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 6 |
| Q1 | ````> A.  [ ] ```\n```` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 6 |
| Q1 | ````> I.  [ ] ```\n```` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 6 |
| Q1 | `> - [ ] [^1]:\n` | 1:5-5, 1:7-7 | in quote | unquoted | yes | no | no | no | 5 |
| Q1 | `> - [x] [x] c\n` | 1:9-11 | in quote | unquoted | yes | no | no | yes | 5 |
| Q1 | `> 1. [x] q\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 4 |
| Q1 | `> 1. [ ] ~~~\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 4 |
| Q1 | ````> - - [x] ```\n```` | 1:7-9 | in quote | unquoted | yes | no | no | no | 4 |
| Q1 | `> - - [x] text\n` | 1:7-9 | in quote | unquoted | yes | no | no | no | 4 |
| Q1 | `> - [x] {.a #b}\n` | 1:5-7 | in quote | unquoted | yes | no | no | no | 4 |
| Q1 | `> 1. [x] h\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 3 |
| Q1 | `> - - [x] +\n` | 1:7-9 | in quote | unquoted | yes | no | no | no | 3 |
| Q1 | `> - - [ ] *\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 3 |
| Q1 | ``> - [x] [x] `\n`` | 1:9-11 | in quote | unquoted | yes | no | no | yes | 3 |
| Q1 | `> 1. [ ] *\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 2 |
| Q1 | `> I.  [ ] h\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 2 |
| Q1 | `> * - [ ] x\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 2 |
| Q1 | `> A.  [ ] q\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 2 |
| Q1 | `> 1. [x] a.\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 2 |
| Q1 | `> I.  [ ] q\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 2 |
| Q1 | `> - - [x] c\n` | 1:7-9 | in quote | unquoted | yes | no | no | no | 2 |
| Q1 | `> A.  [ ] h\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 2 |
| Q1 | ````> - - [ ] ```\n```` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 2 |
| Q1 | `> - [x] [x] x\n` | 1:9-11 | in quote | unquoted | yes | no | no | yes | 2 |
| Q1 | ````> A.  [x] ```\n```` | 1:7-9 | in quote | unquoted | yes | no | no | no | 2 |
| Q1 | ````> I.  [x] ```\n```` | 1:7-9 | in quote | unquoted | yes | no | no | no | 2 |
| Q1 | `> - [x] [x] *\n` | 1:9-11 | in quote | unquoted | yes | no | no | yes | 2 |
| Q1 | `> 1. [ ] {.k}\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 2 |
| Q1 | `> - [x] [x] js\n` | 1:9-11 | in quote | unquoted | yes | no | no | yes | 2 |
| Q1 | `> 1. [ ] %\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> 1. [ ] +\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> 1. [ ] c\n` | 1:6-6, 1:8-8 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> * - [ ] *\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> - * [ ] x\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> - - [x] x\n` | 1:7-9 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> - - [ ] +\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> - - [ ] c\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> 1. [x] I.\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | ``> * - [ ] `\n`` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> 1. [x] [x]\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> - [x] {.x}\n` | 1:5-7 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> . [x] done\n` | 1:5-7 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | ````> * - [x] ```\n```` | 1:7-9 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> - [x] [ ] c\n` | 1:9-9, 1:11-11 | in quote | unquoted | yes | no | no | yes | 1 |
| Q1 | `> - [x] [x] a\n` | 1:9-11 | in quote | unquoted | yes | no | no | yes | 1 |
| Q1 | ````> * - [ ] ```\n```` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> - [x] [x] t\n` | 1:9-11 | in quote | unquoted | yes | no | no | yes | 1 |
| Q1 | `> - [x] [ ] w\n` | 1:9-9, 1:11-11 | in quote | unquoted | yes | no | no | yes | 1 |
| Q1 | `> - [ ] [x] a\n` | 1:9-11 | in quote | unquoted | yes | no | no | yes | 1 |
| Q1 | `> - - [ ] ~~~\n` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> - [x] [ ] *\n` | 1:9-9, 1:11-11 | in quote | unquoted | yes | no | no | yes | 1 |
| Q1 | `> - [x] [ ] h\n` | 1:9-9, 1:11-11 | in quote | unquoted | yes | no | no | yes | 1 |
| Q1 | `> 1. [x] [^1]:\n` | 1:6-8 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `````> - - [x] ````\n````` | 1:7-9 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `````> - - [ ] ````\n````` | 1:7-7, 1:9-9 | in quote | unquoted | yes | no | no | no | 1 |
| Q1 | `> - [x] [x] ~~~\n` | 1:9-11 | in quote | unquoted | yes | no | no | yes | 1 |
| Q1 | ````> - [x] [ ] ```\n```` | 1:9-9, 1:11-11 | in quote | unquoted | yes | no | no | yes | 1 |
| Q1 | `> - [x] [ ] [x]\n` | 1:9-9, 1:11-11 | in quote | unquoted | yes | no | no | yes | 1 |
| Q1 | `````> - [x] [x] ````\n````` | 1:9-11 | in quote | unquoted | yes | no | no | yes | 1 |
| Q1 | `````> - [x] [ ] ````\n````` | 1:9-9, 1:11-11 | in quote | unquoted | yes | no | no | yes | 1 |
| Q1 | `````> ```\n> ````\n> - [x] :::\n````` | 3:5-7 | in quote | unquoted | yes | no | no | no | 1 |
| Q2 | `> -{.x} [x] a\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 80 |
| Q2 | `> -{.x} [x] x\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 79 |
| Q2 | `> *{.x} [x] a\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 65 |
| Q2 | `> -{.x} [x] *\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 49 |
| Q2 | ````> -{.x} [x] ```\n```` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 39 |
| Q2 | `> -{.x} [x] c\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 30 |
| Q2 | `````> -{.x} [x] ````\n````` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 23 |
| Q2 | `> -{.x} [x] js\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 20 |
| Q2 | `> -{.x} [x] ~~~\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 20 |
| Q2 | ``> -{.x} [x] `\n`` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 18 |
| Q2 | `> -{.x} [x] +\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 16 |
| Q2 | `> -{.x} [ ] x\n` | 1:4-7, 1:9-9, 1:11-11 | in quote | unquoted | yes | no | no | no | 14 |
| Q2 | `> -{.x} [x] t\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 12 |
| Q2 | `> -{.x} [x] q\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 3 |
| Q2 | `> -{.x} [x] h\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 2 |
| Q2 | `> -{.x} [x] [x]\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 2 |
| Q2 | `> -{.x} [x] a.\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 1 |
| Q2 | `> -{.x} [x] 1)\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 1 |
| Q2 | `> -{.x} [x] [ ]\n` | 1:4-7, 1:9-11 | in quote | unquoted | yes | no | no | no | 1 |
| Q2 | ````` ```\n```\n> -{.x} [x] ````\n ````` | 3:4-7, 3:9-11 | in quote | unquoted | yes | no | no | no | 1 |
| B1 | `> - [x] [ ] x\n` | 1:9-9, 1:11-11 | text | task | yes | no | no | yes | 28 |
| B1 | `> - [ ] [ ] x\n` | 1:9-9, 1:11-11 | text | task | yes | no | no | yes | 19 |
| B1 | `a.{.x} - [x] [ ] x\n` | 1:14-14, 1:16-16 | text | task | yes | no | no | yes | 7 |
| B1 | `a.{.x} 1. [x] [ ] x\n` | 1:15-15, 1:17-17 | text | task | yes | no | no | yes | 6 |
| B1 | `> - [x] [x] c\n` | 1:9-11 | text | task | yes | no | no | yes | 4 |
| B1 | `> - [x] [x] x\n` | 1:9-11 | text | task | yes | no | no | yes | 2 |
| B1 | `> - [x] [x] *\n` | 1:9-11 | text | task | yes | no | no | yes | 2 |
| B1 | ````> - [x] [x] ```\n```` | 1:9-11 | text | task | yes | no | no | yes | 2 |
| B1 | `> - [x] [x] :::\n` | 1:9-11 | text | task | yes | no | no | yes | 2 |
| B1 | `> - [x] [x] +\n` | 1:9-11 | text | task | yes | no | no | yes | 1 |
| B1 | `> - [ ] [x] c\n` | 1:9-11 | text | task | yes | no | no | yes | 1 |
| B1 | `> - [x] [x] h\n` | 1:9-11 | text | task | yes | no | no | yes | 1 |
| B1 | `> - [x] [ ] w\n` | 1:9-9, 1:11-11 | text | task | yes | no | no | yes | 1 |
| B1 | `> - [ ] [x] \|\n` | 1:9-11 | text | task | yes | no | no | yes | 1 |
| B1 | `> - [ ] [x] x\n` | 1:9-11 | text | task | yes | no | no | yes | 1 |
| B1 | ``> - [x] [x] `\n`` | 1:9-11 | text | task | yes | no | no | yes | 1 |
| B1 | `> - [x] [x] js\n` | 1:9-11 | text | task | yes | no | no | yes | 1 |
| B1 | ````> - [x] [ ] ```\n```` | 1:9-9, 1:11-11 | text | task | yes | no | no | yes | 1 |
| B1 | `> - [x] [x] {.a}\n` | 1:9-11 | text | task | yes | no | no | yes | 1 |
| B1 | `a.{.x} - [ ] [ ] x\n` | 1:14-14, 1:16-16 | text | task | yes | no | no | yes | 1 |
| B1 | `a. %\n> -{.x} [x] [ ]\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `1. x\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 5 |
| B2 | `- x\n> - [x] :::\n` | 2:5-7 | text | task | yes | no | no | no | 4 |
| B2 | `* x\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 4 |
| B2 | `b. x\n> -{.x} [x] *\n` | 2:9-11 | text | task | yes | no | no | no | 4 |
| B2 | `1. x\n> 1. [x] *\n` | 2:6-8 | text | task | yes | no | no | no | 3 |
| B2 | `- x\n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 3 |
| B2 | `> >x\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 3 |
| B2 | `* x\n> -{.x} [x] a\n` | 2:9-11 | text | task | yes | no | no | no | 3 |
| B2 | `1. x\n> 1. [x] {.k}\n` | 2:6-8 | text | task | yes | no | no | no | 3 |
| B2 | `[^2]: \n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 3 |
| B2 | `* x\n> - [x] \|\n` | 2:5-7 | text | task | yes | no | no | no | 2 |
| B2 | `- x\n> 1. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 2 |
| B2 | `- c\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `- *\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `* x\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `- q\n> 1. [x] \|\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `- x\n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | ``- x\n> 1. [x] `\n`` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `b. x\n> 1. [x] \|\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `a. c\n> 1. [x] *\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `> : \n> 1. [x] \|\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `b. x\n> i. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 2 |
| B2 | `1. x\n> 1) [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 2 |
| B2 | `- c\n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 2 |
| B2 | ````- x\n> 1. [x] ```\n```` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `b. x\n> - [x] :::\n` | 2:5-7 | text | task | yes | no | no | no | 2 |
| B2 | `> *\na.{.x} [ ] x\n` | 2:8-8, 2:10-10 | text | task | yes | no | no | no | 2 |
| B2 | `1. x\n> - [ ] :::\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 2 |
| B2 | `[^2]: \n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `[^2]: \n> a. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 2 |
| B2 | `- x\n> -{.x} [x] +\n` | 2:9-11 | text | task | yes | no | no | no | 2 |
| B2 | `1. x\n> - [ ] {.k}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 2 |
| B2 | `- x\n> -{.x} [x] *\n` | 2:9-11 | text | task | yes | no | no | no | 2 |
| B2 | `[^1]: \n> 1. [x] q\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `- *\n> -{.x} [x] *\n` | 2:9-11 | text | task | yes | no | no | no | 2 |
| B2 | `* x\n> 1. [x] note\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `1. x\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 2 |
| B2 | `a. x\n> - [x] [^1]:\n` | 2:5-7 | text | task | yes | no | no | no | 2 |
| B2 | `[^2]: \n> - - [ ] x\n` | 2:7-7, 2:9-9 | text | task | yes | no | no | no | 2 |
| B2 | `[^2]: \n> - [x] :::\n` | 2:5-7 | text | task | yes | no | no | no | 2 |
| B2 | `> >x\n> -{.x} [ ] x\n` | 2:9-9, 2:11-11 | text | task | yes | no | no | no | 2 |
| B2 | `- [x]\n> 1. [x] ~~~\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `b. x\n> -{.x} [x] a\n` | 2:9-11 | text | task | yes | no | no | no | 2 |
| B2 | `1. x\n> 1. [x] note\n` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `````> : \n> 1. [x] ````\n````` | 2:6-8 | text | task | yes | no | no | no | 2 |
| B2 | `[^1]: \n> - [x] :::\n` | 2:5-7 | text | task | yes | no | no | no | 2 |
| B2 | `1. x\n> - [ ] [^2]:\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 2 |
| B2 | `[^1]: \n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 2 |
| B2 | ````1. x\n> -{.x} [x] ```\n```` | 2:9-11 | text | task | yes | no | no | no | 2 |
| B2 | `[^2]: \n> -{.x} [x] c\n` | 2:9-11 | text | task | yes | no | no | no | 2 |
| B2 | `````1. x\n> -{.x} [x] ````\n````` | 2:9-11 | text | task | yes | no | no | no | 2 |
| B2 | `+\|\n> 1. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `- %\n> - [x] \|\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> - [ ] \|\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> - [x] \|\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | ``- `\n> 1. [x] `\n`` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``- `\n> a. [ ] x\n`` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `a) c\n> - [x] \|\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> 1. [x] a\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> a. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | ``- c\n> 1. [x] `\n`` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> - [x] %%\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> - [x] \|\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `- *\n> - [x] %%\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `- *\n> 1. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. c\n> . [ ] x\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | ``- *\n> 1. [x] `\n`` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- c\n> 1. [x] \|\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `. c\n> 1. [x] a\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> - [x] %%\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `- q\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``- `\n> - [x] : \n`` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> +\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``* x\n> 1. [x] `\n`` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> *\n> 1. [x] *\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``1) `\n> - [x] \|\n`` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | ``a) `\n> - [ ] \|\n`` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> 1. [x] +\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> *\n> 1) [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `* c\n> 1. [x] %\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> - [ ] \|\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `. a\n> - [x] %%\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> i. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `a. x\n> - [ ] \|\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | ``- t\n> 1. [x] `\n`` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- (\n> 1. [x] \|\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >x\n> - [x] \|\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `- c\n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. x\n> - [x] \|\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> 1. [x] %\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. q\n> - [ ] \|\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> 1. [x] t\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `i. x\n> - [ ] \|\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >c\n> - [x] \|\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> . [ ] x\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> 1. [x] t\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `* *\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``- `\n> 1. [ ] x\n`` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> i. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `> \|\n> 1. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> - [x] \|\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> >x\n> - [ ] \|\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `- c\n> a. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> +\n> 1. [x] \|\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> +\n> - [x] %%\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `. q\n> * - [ ] x\n` | 2:7-7, 2:9-9 | text | task | yes | no | no | no | 1 |
| B2 | `a. x\n> 1. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. *\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``> >q\n> 1. [x] `\n`` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1) *\n> 1. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >x\n> - [ ] %%\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `i. c\n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. x\n> - [ ] %%\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `- I.\n> - [x] : \n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> >h\n> - [x] %%\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> - [x] :::\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `i. c\n> 1. [x] *\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1) c\n> a. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `- [x]\n> - [x] \|\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `1. q\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. t\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >a\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> *\n> 1. [x] js\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >x\n> 1. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | ``- `\n> - [x] :::\n`` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> 1. [x] t\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> - - [ ] +\n` | 2:7-7, 2:9-9 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> 1. [x] +\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``> >`\n> 1) [ ] x\n`` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >c\n> 1. [x] +\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- I.\n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- a\n> - - [x] x\n` | 2:7-9 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >x\n> 1. [x] h\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `a. q\n> 1. [x] a\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `i. h\n> 1. [x] *\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `. js\n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `i. \|\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. t\n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- h\n> - [x] :::\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> +\n> - [ ] :::\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `1. x\n> 1. [x] a\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``i. `\n> a. [ ] x\n`` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `a. x\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `a. a\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``a. a\n> 1. [x] `\n`` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``a. `\n> 1. [x] *\n`` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> - [x] %%\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `- c\n> 1. [x] js\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. c\n> - [x] : \n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `1. a.\n> - [x] \|\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> - [ ] : \n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `a. js\n> - [x] \|\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `i. 1)\n> - [ ] \|\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> a. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | ``- `\n> * - [ ] `\n`` | 2:7-7, 2:9-9 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> 1) [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `i. c\n> i. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >c\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> - [x] %%\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | ``- `\n> - [x] {.a}\n`` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> -\na.{.x} [ ] x\n` | 2:8-8, 2:10-10 | text | task | yes | no | no | no | 1 |
| B2 | ``. `\n> - [ ] {.a}\n`` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `+\|\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `i. a\n> - [x] :::\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `. *\n> - [ ] {.k}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `> *\n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> - [ ] {.a}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `i. ++\n> - [x] %%\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `- a\n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> >%\n> 1. [x] js\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``:::\n`\n> 1. [x] `\n`` | 3:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- *\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | ````- *\n> 1. [x] ```\n```` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> q\n> > 1. [x] *\n` | 2:8-10 | text | task | yes | no | no | no | 1 |
| B2 | `> x\n> > 1. [x] t\n` | 2:8-10 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> 1. [x] js\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- [x]\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `:::\nh\n> 1. [x] x\n` | 3:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `:::\n*\n> 1. [x] x\n` | 3:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> *\n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `- :\n> 1. [x] ~~~\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `* :\n> 1. [x] ~~~\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> . [ ] x\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | ````- c\n> 1. [x] ```\n```` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `a) js\n> 1. [x] \|\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ````* x\n> 1. [x] ```\n```` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >x\n> - [ ] :::\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `> >c\n> - [x] :::\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | ``- `\n> - [ ] {.a}\n`` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `- *\n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. (\n> - [x] :::\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `. t\n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `:::\n+\n> - [x] %%\n` | 3:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `. \|\n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `1. x\n> 1. [x] js\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- c\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `- a\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `a. x\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> -{.x} [x] c\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `> >[x]\n> 1. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | ``- `\n> 1. [x] {.k}\n`` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ````b. x\n> 1. [x] ```\n```` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> 1. [x] ~~~\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> \|\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ````* x\n> - - [ ] ```\n```` | 2:7-7, 2:9-9 | text | task | yes | no | no | no | 1 |
| B2 | `a. q\n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1) *\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `1. h\n> - [ ] {.k}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `> +\n> -{.x} [x] *\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `> >q\n> - [ ] {.k}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> -{.x} [x] t\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `1. c\n> - [ ] {.a}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | ``> js\n> > 1. [x] `\n`` | 2:8-10 | text | task | yes | no | no | no | 1 |
| B2 | `* c\n> -{.x} [x] a\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `- js\n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. a\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `a. ~~~\n> 1. [x] *\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> - [x] [^1]:\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `i. c\n> - [ ] {.a}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `* c\n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `[^2]: \n> - [x] %%\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | ``- *\n> -{.x} [x] `\n`` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> 1. [x] {.k}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- \|\n> 1. [x] {.k}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `[^2]: \n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``- `\n> -{.x} [x] +\n`` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ``- x\n> -{.x} [x] `\n`` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ``. `\n> 1. [x] {.a}\n`` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> -{.x} [ ] x\n` | 2:9-9, 2:11-11 | text | task | yes | no | no | no | 1 |
| B2 | `a. a\n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `[^2]: \n> 1) [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | ``> >`\n> - [x] {.x}\n`` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `1. (\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >x\n> - [ ] {.k}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `> >q\n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- *\n> -{.x} [x] t\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `- A.\n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >~~~\n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `````- .\n> 1. [x] ````\n````` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. x\n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> >x\n> 1. [x] ~~~\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ````> >```\n> 1. [x] x\n```` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- a\n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ````a) *\n> 1. [x] ```\n```` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> 1. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `1) c\n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >t\n> - [ ] {.a}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `a. ~~~\n> 1. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `> *\n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> *\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> 1. [x] *\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >a\n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | ``- `\n> -{.x} [x] x\n`` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `1. c\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `1. c\n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> \|\n> - [ ] [^2]:\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `- ~~~\n> - [x] :::\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> >c\na.{.x} [ ] x\n` | 2:8-8, 2:10-10 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> - [ ] {.a}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `a. ~~~\n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- a\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `i. x\n> - [ ] {.k}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- (\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ``a. `\n> - [x] {.k}\n`` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> - [x] [^2]:\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | ``- `\n> -{.x} [x] `\n`` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `[^2]: \n> 1. [x] a\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``> `\n> > - [ ] :::\n`` | 2:7-7, 2:9-9 | text | task | yes | no | no | no | 1 |
| B2 | `* note\n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >q\n> 1. [x] ~~~\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. x\n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- *\n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- c\n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `[^2]: \n> 1. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `i. a\n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- c\n> -{.x} [x] t\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `- [^2]:\n> 1. [x] c\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. q\n> 1. [x] {.k}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `[^2]: \n> - - [x] a\n` | 2:7-9 | text | task | yes | no | no | no | 1 |
| B2 | `> >{.k}\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> 1. [x] note\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- ~~~\n> 1. [x] ~~~\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. x\n> -{.x} [x] c\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `1. I.\n> - [ ] {.a}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``> >`\n> -{.x} [x] x\n`` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ``1. x\n> -{.x} [x] `\n`` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `````> >`\n> 1. [x] ````\n````` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. *\n> 1. [x] note\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> ~~~\n> > 1. [x] t\n` | 2:8-10 | text | task | yes | no | no | no | 1 |
| B2 | `1. x\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `a. h\n> - [x] [^2]:\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> - [ ] [^1]:\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `> >q\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `> >x\n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> -{.x} [x] t\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ``> >{.a}\n> 1. [x] `\n`` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> - [ ] [^2]:\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `1. x\n> -{.x} [x] *\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `````b. x\n> 1. [x] ````\n````` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- [^2]:\n> 1. [x] *\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- ~~~\n> - [x] {.a}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> *\n> -{.x} [x] js\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `a. +\n > - [ ] {.a}\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `````i. c\n> 1. [x] ````\n````` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- js\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `a. a\n> -{.x} [x] c\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `> >q\n> 1. [x] {.k}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `i. c\n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `a. c\n> - [x] [^2]:\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `a. q\n> -{.x} [x] a\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ``> >`\n> -{.x} [x] c\n`` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ````1. +```\n> - [x] %%\n```` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> -{.x} [x] c\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `1. c\n> -{.x} [x] c\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> -{.x} [x] c\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `i. q\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `a. +\n :\n> 1. [x] x\n` | 3:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``1. `\n> -{.x} [x] x\n`` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `> +\n> -{.x} [x] js\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> -{.x} [x] *\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `> >x\n> -{.x} [x] *\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> - [ ] :::\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `a. c\n> -{.x} [x] a\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `. ~~~\n> - [ ] {.a}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> -{.x} [x] +\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> 1. [x] I.\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `- [^2]:\n> 1. [x] x\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> -{.x} [x] js\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ``> >x\n> -{.x} [x] `\n`` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `a. x\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `[^2]: \n> - [ ] :::\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `> c\n> > 1. [x] ~~~\n` | 2:8-10 | text | task | yes | no | no | no | 1 |
| B2 | `> : \n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `a. c\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `1) ~~~\n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> +\n> -{.x} [x] ~~~\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `* +{.a}\n> - [ ] :::\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `1. x\n> 1. [x] [^1]:\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ````. :```\n> - [x] {.a}\n```` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `* x\n> -{.x} [x] ~~~\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `- ~~~\n> - [x] [^2]:\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `:::\n+\n> - [x] [^2]:\n` | 3:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `> >q\n> -{.x} [x] js\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ``:::\n`\n> - [x] [^2]:\n`` | 3:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> -{.x} [x] js\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `- [^1]:\n> - [ ] :::\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `:::\nh\n> -{.x} [ ] x\n` | 3:9-9, 3:11-11 | text | task | yes | no | no | no | 1 |
| B2 | `:::\nc\n> -{.x} [x] +\n` | 3:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `- x\n> -{.x} [x] ~~~\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ````[^1]: \n> 1. [x] ```\n```` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `. ~~~\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ````[^2]: \n> 1. [x] ```\n```` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `:::\nnote\n> - [x] %%\n` | 3:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `* ~~~\n> -{.x} [x] *\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \na.{.x} [ ] x\n` | 2:8-8, 2:10-10 | text | task | yes | no | no | no | 1 |
| B2 | `> >x\n> -{.x} [x] js\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ````a. ~~~\n> 1. [x] ```\n```` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >i.\n> -{.x} [x] a\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `. note\n> - [x] {.k}\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> c\n> > -{.x} [x] t\n` | 2:11-13 | text | task | yes | no | no | no | 1 |
| B2 | `a. 1.\n> -{.x} [x] *\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `:::\n*\n> -{.x} [x] x\n` | 3:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `i. +\n > -{.x} [x] x\n` | 2:10-12 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> - [ ] {.a}\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `a. q\n> -{.x} [x] js\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ````. t\n> -{.x} [x] ```\n```` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `1. x\n> -{.x} [x] js\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `> *\n> -{.x} [x] ~~~\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `[^2]: \n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``> >`\n> -{.x} [x] ~~~\n`` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `````- :\n> -{.x} [x] ````\n````` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `````- `\n> -{.x} [x] ````\n````` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `:::\n[^1]:\n> 1. [ ] x\n` | 3:6-6, 3:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `````- x\n> -{.x} [x] ````\n````` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `[^2]: \n> -{.x} [x] q\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `1) x\n> -{.x} [x] ~~~\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `:::\n[^2]:\n> 1. [x] x\n` | 3:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `[^2]: \n> - [ ] [^2]:\n` | 2:5-5, 2:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> - [x] [^2]:\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> -{.x} [x] c\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `> A.\n> > -{.x} [x] x\n` | 2:11-13 | text | task | yes | no | no | no | 1 |
| B2 | `a. +\nh\n> - [ ] [^1]:\n` | 3:5-5, 3:7-7 | text | task | yes | no | no | no | 1 |
| B2 | `[^2]: \n> -{.x} [x] *\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `b. x\n> -{.x} [x] ~~~\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> -{.x} [x] +\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> 1. [x] {.k}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ``1. `\n> -{.x} [x] ~~~\n`` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `````a. ````\na\n> 1. [x] \|\n````` | 3:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `> >{.a}\n> 1. [x] :::\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1. [x]\n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `1) [^1]:\n> - [x] :::\n` | 2:5-7 | text | task | yes | no | no | no | 1 |
| B2 | `- note\n> -{.x} [x] t\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `> >x\n> -{.x} [x] ~~~\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> 1. [x] {.a}\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `{.x} {.a}\n> 1. [ ] *\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | `[ ]: note\n> 1. [ ] x\n` | 2:6-6, 2:8-8 | text | task | yes | no | no | no | 1 |
| B2 | ````1. {.x}```\n> 1. [x] *\n```` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ````a. A.\n> -{.x} [x] ```\n```` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `  # h\n ^ c\n> - [x] :::\n ` | 3:5-7 | text | task | yes | no | no | no | 1 |
| B2 | ````* ```\nb\n> 1. [x] {.k}\n```` | 3:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ````1) ```\nh\na.{.x} [ ] x\n```` | 3:8-8, 3:10-10 | text | task | yes | no | no | no | 1 |
| B2 | `[^1]: \n> -{.x} [x] js\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `1. +:::\n> -{.x} [x] x\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ````:::\n:```\n> -{.x} [x] c\n```` | 3:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ````[^1]: \n> -{.x} [x] ```\n```` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | ````[^2]: \n> -{.x} [x] ```\n```` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `````> x\n{.k}\n> 1. [x] ````\n````` | 3:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `:::\nnote\n> -{.x} [x] x\n` | 3:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `````[^2]: \n> -{.x} [x] ````\n````` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `- [^2]:\n> -{.x} [x] ~~~\n` | 2:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `a. {.k}\nx\n> 1. [x] {.a}\n` | 3:6-8 | text | task | yes | no | no | no | 1 |
| B2 | `{.x} {.a}\n> 1. [x] note\n` | 2:6-8 | text | task | yes | no | no | no | 1 |
| B2 | ````> x\n{.k}\n> -{.x} [x] ```\n```` | 3:9-11 | text | task | yes | no | no | no | 1 |
| B2 | `````[ ]: note\n> -{.x} [x] ````\n````` | 2:9-11 | text | task | yes | no | no | no | 1 |
| N1 | `- A.{.x}  [ ] a\n` | 1:11-11, 1:13-13 | task | text | yes | no | no | yes | 30 |
| N1 | `- I.{.x}  [ ] a\n` | 1:11-11, 1:13-13 | task | text | yes | no | no | yes | 30 |
| N1 | `- A.{.x}  [x] a\n` | 1:11-13 | task | text | yes | no | no | yes | 10 |
| N1 | `- I.{.x}  [x] a\n` | 1:11-13 | task | text | yes | no | no | yes | 10 |
| N1 | `- I.{.x}  [ ] h\n` | 1:11-11, 1:13-13 | task | text | yes | no | no | yes | 6 |
| N1 | `- A.{.x}  [ ] h\n` | 1:11-11, 1:13-13 | task | text | yes | no | no | yes | 6 |
| N1 | `- A.{.x}  [ ] q\n` | 1:11-11, 1:13-13 | task | text | yes | no | no | yes | 6 |
| N1 | `- I.{.x}  [ ] q\n` | 1:11-11, 1:13-13 | task | text | yes | no | no | yes | 6 |
| N1 | ````- I.{.x}  [ ] ```\n```` | 1:11-11, 1:13-13, 1:15-17 | task, fence | text | yes | no | no | yes | 6 |
| N1 | ````- A.{.x}  [ ] ```\n```` | 1:11-11, 1:13-13, 1:15-17 | task, fence | text | yes | no | no | yes | 6 |
| N1 | `- A.{.x}  [ ] >\n` | 1:15-15 | quote-mark, in quote | text, unquoted | yes | no | no | yes | 4 |
| N1 | `- I.{.x}  [ ] >\n` | 1:15-15 | quote-mark, in quote | text, unquoted | yes | no | no | yes | 4 |
| N1 | `- I.{.x}  [ ] # h\n` | 1:15-15, 1:17-17 | heading-mark, heading | text | yes | no | no | yes | 4 |
| N1 | `- A.{.x}  [ ] # h\n` | 1:15-15, 1:17-17 | heading-mark, heading | text | yes | no | no | yes | 4 |
| N1 | ````- I.{.x}  [ ] ```\n   no\n```` | 2:4-5 | code | text | yes | no | no | yes | 4 |
| N1 | ````- A.{.x}  [ ] ```\n   no\n```` | 2:4-5 | code | text | yes | no | no | yes | 4 |
| N1 | ````- I.{.x}  [ ] ```\n   - no\n```` | 2:4-4 | code | list-mark | yes | no | no | yes | 4 |
| N1 | ````- A.{.x}  [ ] ```\n   - no\n```` | 2:4-4 | code | list-mark | yes | no | no | yes | 4 |
| N1 | `- I.{.x}  [x] q\n` | 1:11-13 | task | text | yes | no | no | yes | 2 |
| N1 | `- I.{.x}  [x] >\n` | 1:15-15 | quote-mark, in quote | text, unquoted | yes | no | no | yes | 2 |
| N1 | `- A.{.x}  [x] h\n` | 1:11-13 | task | text | yes | no | no | yes | 2 |
| N1 | `- I.{.x}  [x] h\n` | 1:11-13 | task | text | yes | no | no | yes | 2 |
| N1 | `- A.{.x}  [x] q\n` | 1:11-13 | task | text | yes | no | no | yes | 2 |
| N1 | `- A.{.x}  [x] >\n` | 1:15-15 | quote-mark, in quote | text, unquoted | yes | no | no | yes | 2 |
| N1 | ````- I.{.x}  [x] ```\n```` | 1:11-13, 1:15-17 | task, fence | text | yes | no | no | yes | 2 |
| N1 | ````- A.{.x}  [x] ```\n```` | 1:11-13, 1:15-17 | task, fence | text | yes | no | no | yes | 2 |
| N1 | `- A.{.x}  [x] # h\n` | 1:15-15, 1:17-17 | heading-mark, heading | text | yes | no | no | yes | 2 |
| N1 | `- I.{.x}  [x] # h\n` | 1:15-15, 1:17-17 | heading-mark, heading | text | yes | no | no | yes | 2 |
| N1 | ````- I.{.x}  [x] ```\n   no\n```` | 2:4-5 | code | text | yes | no | no | yes | 2 |
| N1 | ````- A.{.x}  [x] ```\n   no\n```` | 2:4-5 | code | text | yes | no | no | yes | 2 |
| N1 | ````- I.{.x}  [x] ```\n   - no\n```` | 2:4-4 | code | list-mark | yes | no | no | yes | 2 |
| N1 | ````- A.{.x}  [x] ```\n   - no\n```` | 2:4-4 | code | list-mark | yes | no | no | yes | 2 |
| F1 | ````- -  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- .  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- *  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- 1)  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- a)  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- A)  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- i.  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- I)  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- a.  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- i)  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- 1.  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- 10)  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- iv.  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- 10.  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 24 |
| F1 | ````- A.   [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 16 |
| F1 | ````- I.   [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 16 |
| F1 | ````- .  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- -  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- *  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- a.  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- i)  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- 1.  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- A)  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- I)  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- 1)  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- i.  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- a)  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- iv.  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- 10.  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- 10)  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 12 |
| F1 | ````- I.   [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 8 |
| F1 | ````- A.   [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | no | 8 |
| F1 | ````- I.{.x}  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | yes | 4 |
| F1 | ````- A.{.x}  [ ] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | yes | 4 |
| F1 | ````- I.{.x}  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | yes | 2 |
| F1 | ````- A.{.x}  [x] ```\n   ```\n  after\n```` | 3:3-7 | text | code | yes | no | no | yes | 2 |
| H1 | `-  [ ] a\n  # h\n` | 2:3-3, 2:5-5 | text | heading-mark, heading | yes | no | no | no | 9 |
| H1 | `*  [ ] a\n  # h\n` | 2:3-3, 2:5-5 | text | heading-mark, heading | yes | no | no | no | 9 |
| H1 | `-  [x] a\n  # h\n` | 2:3-3, 2:5-5 | text | heading-mark, heading | yes | no | no | no | 3 |
| H1 | `*  [x] a\n  # h\n` | 2:3-3, 2:5-5 | text | heading-mark, heading | yes | no | no | no | 3 |
| H1 | `-  [ ] q\n  # H\n` | 2:3-3, 2:5-5 | text | heading-mark, heading | yes | no | no | no | 1 |
| F2 | ````[^1]: q\n ```\nc\n  ```\nafter\n```` | 5:1-5 | code | text | yes | no | no | no | 1 |
| Q3 | ```` ```\n ```\n- *\n>\n ```` | 4:1-1 | not in quote | quoted | yes | no | no | no | 1 |
| Q3 | ```` ```\n ```\na. `\n>\n ```` | 4:1-1 | not in quote | quoted | yes | no | no | no | 1 |
| Q3 | ````` ```\n ````\n- x\n>\n ````` | 4:1-1 | not in quote | quoted | yes | no | no | no | 1 |
| Q3 | ```` ```\n ```\nb. x\n>\n ```` | 4:1-1 | not in quote | quoted | yes | no | no | no | 1 |
| Q3 | ````` ````\n ````\n* q\n>\n ````` | 4:1-1 | not in quote | quoted | yes | no | no | no | 1 |
| Q3 | ````` ```\n ````\na. h\n>\n ````` | 4:1-1 | not in quote | quoted | yes | no | no | no | 1 |
| Q3 | ````` ```\n ````\nb. x\n>\n ````` | 4:1-1 | not in quote | quoted | yes | no | no | no | 1 |
| Q3 | ````` ```\n ````\n[^2]: \n>\n ````` | 4:1-1 | not in quote | quoted | yes | no | no | no | 1 |
