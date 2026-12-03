# Development

The `main` branch is the Carve 0.2 release source; Carve 0.1 stays on the `0.1` branch. Run `npm ci`, `npm run syntax-palette:check`, and `npm test` to check the three public grammars and their Shiki integration. The golden cases live in `tests/carve-spec-cases.json`; their token snapshot is `tests/snapshots/carve.json`.

The TextMate JSON is the checked-in grammar. `scripts/build-syntax-palette.mjs` generates the shared CSS and palette from `themes/palette.json`.

## TextMate div depth

The TextMate grammar highlights at most 64 open div frames. Beyond that depth, another `:::` opener is scoped as literal text until a frame closes. This is a TextMate highlighting limit, not a Carve document limit. It also applies when a div is reached through a list, quote, or figure group. Clause case CC-1565 exercises the limit; its scopes past depth 64 differ from the unbounded grammar.

`vscode-textmate` walks its entire open rule stack on every line, so unbounded div nesting makes repeated unclosed openers quadratic. An injection bounds that stack: its selector matches once 64 div scopes are open, and its patterns then read an opener as text. To change the limit, edit `limit` in `scripts/cap-textmate-divs.mjs` and run the script; `--check` verifies that the grammar is current. The cap can be removed when the tokenizer no longer walks the full stack per line.

A bare colon line can open or close a div, so its opener sits behind an unnamed frame (`bare_admonition` and its variants). A rule body that nests divs must include that frame before the plain opener rule.

## TextMate code fences

`fenced_code_language_bodies` lists each embedded language once, and every fence context includes it. Add a language there and to `fenced_code_diff_bodies`. `tests/textmate-grammar-size-test.js` fails when the grammar grows past 1.6 MB; editors parse the whole file before the first highlight.
