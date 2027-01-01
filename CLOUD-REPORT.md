# Limit a cell to 1,000 columns in a live Tiptap editor (issue 1238, option A)

Base: `main` at 7b5fc210. The bug was there.

## What changed

- `tiptap/table-columns.js`: `limitRows` gives each cell of a table at most 1,000 columns, or the columns of its loaded `<` cells if there are more. The loaded count stays in the cell as `carve.$colspan: { count, shown }`. `loadedColspan` gives it back on save while `colspan` still equals `shown`.
- `tiptap/migrate.js`: `migrateProseMirrorJson` applies the limit. The kit already calls it for every command that takes JSON.
- `tiptap/tree.js`: `treeToProseMirror` applies the limit, and the save puts the loaded count back into the tree.
- In a table with such a cell, short rows are filled with the kit's padding cells, and a cell that would run into a row span from above shows fewer columns (its count is kept the same way). Without this, the editor adds cells or cuts counts for good.
- Docs: `docs/tiptap.md`, type comment in `tiptap/index.d.ts`.

## Where JSON or a tree reaches a live editor

| Entry | Result |
|---|---|
| initial `content`, `setContent`, `setCarveContent`, `insertContent`, `insertContentAt` | limited, tested with and without `editingRules` |
| `treeToProseMirror`, `carveToProseMirror` | limited |
| pasted HTML, HTML given to `setContent` | was limited already. The kit's own HTML keeps the loaded count through `data-carve` |
| collaboration | the kit has no such path. The docs tell hosts to call `migrateProseMirrorJson` for a shared document; that now limits too (tested with a direct transaction, not with Yjs) |

`proseMirrorToTree` and `serializeToCarve` on JSON that never was in an editor keep the count, as before.

## How the user sees the cut

The package has no warning list on load. Its existing report is the engine's writer: the save has the full count, so `serializeToCarve` throws the `CarveWriteError` with `field-unspellable` at the `colspan`, as before. I added no second report. The cell also has both numbers in `carve.$colspan`.

## rowspan

No such cost, so not limited. The editor reads a row span only to the last row of the table.

| Table with 500 rows, `setContent` | Time | Memory |
|---|---|---|
| `rowspan` 1 | 157 ms | 120 MB |
| `rowspan` 500 | 108 ms | 116 MB |
| `rowspan` 100,000,000 | 116 ms | 117 MB |

## Repro

`node --max-old-space-size=1024 repro.mjs colspan <n>`: a script outside the repository that makes an `Editor` with `CarveKit` in happy-dom and calls `setContent` with a table of one wide cell and a second row with one cell.

Before:

```
setContent colspan 1000 -> 1000 null 163 ms 124 MB rss
setContent colspan 10000 -> 10000 null 766 ms 347 MB rss
colspan 100000: FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory
colspan 400000: FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory
```

After:

```
setContent colspan 1000 -> 1000 null 160 ms 126 MB rss
setContent colspan 100000 -> 1000 {"$colspan":{"count":100000,"shown":1000}} 180 ms 133 MB rss
setContent colspan 400000 -> 1000 {"$colspan":{"count":400000,"shown":1000}} 175 ms 128 MB rss
setContent colspan 100000000 -> 1000 {"$colspan":{"count":100000000,"shown":1000}} 183 ms 129 MB rss
```

## Tests

- New: `tests/tiptap-live-colspan-test.js`, in `npm test` and in the Tiptap 2 run. It ran out of memory before the fix.
- Changed: `tests/tiptap-colspan-limit-test.js`, as the issue names it. A loaded cell has 1,000 columns and the count beside it. A short row now has only single padding cells, since no shown count is above the limit. The old cell with the rest of the columns is still tested as stored JSON.
- Tiptap 3 (Node 22): 42 of 42 test files pass: all `tests/tiptap-*.js`, both files in `tiptap/tests`, the type check (`tests/types-test.js`) and `tests/package-exports-test.js`.
- Tiptap 2.27.3: all 13 files of `scripts/run-tiptap-2-tests.mjs` pass, run in a copy of the repository.
- `npm run syntax-palette:check` and `npm pack --dry-run` pass.
- Not run: the full `npm test` (the Prism, highlight.js, TextMate and Shiki tests; no file of those changed) and the Node 26 job.

## Time on 128 KB

Median of 41 runs each, two rounds, in ms, base and then new:

| Input | `migrateProseMirrorJson` | `treeToProseMirror` | `proseMirrorToTree` |
|---|---|---|---|
| table, 131,080 bytes | 2.7 to 3.8, then 1.6 | 56 to 57, then 55 | 173, then 175 |
| table with spans, 125,400 bytes | 2.8 to 3.3, then 1.7 to 1.9 | 68 to 70, then 68 | 187 to 188, then 187 to 188 |

The save differs by about 1 percent on the first table. An earlier round with the same save code had 173 before and 170 to 171 after, so this is noise.

The first version made `migrateProseMirrorJson` about 0.2 to 0.5 ms slower on a table. It now returns unchanged JSON as the same object instead of a copy.

## Changelog line

- Tiptap kit: editor JSON or a tree with a very large `colspan` no longer runs a live editor out of memory. The editor shows at most 1,000 columns, and a save keeps the loaded count until the span is edited. (#1238)

## Points of the task that did not match

- The issue has 9.7 s and 950 MB for `colspan` 100,000. Here that count already runs out of memory with a 1 GB heap. My table has a second row.
- The repository has no lint script and no build step. I ran the type check, the palette check and the pack instead.

## Still open

- The limit is per cell. Many cells of 1,000 columns in one row still add up: 50 of them take 0.75 s and 508 MB. The issue covers only the single span.
- Not limited: a ProseMirror `Node` or `Fragment` that a host builds itself and passes to a command, a host's own transaction (also from a Yjs document with an old count), and `setCellAttribute('colspan', ...)` with a huge number.
- An edit that changes the span and later brings it back to exactly the shown count counts as no edit, so the loaded count is saved again and reported.
- Code outside this package that reads editor JSON (carve-php, carve-rs, carve-grammars 0.2.11 and earlier) does not know `$colspan`. It should save 1,000 columns without a report. I did not check those readers.

DONE
