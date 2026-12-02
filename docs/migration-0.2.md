# Migrate highlighters to Carve 0.2

Carve 0.2 replaces the 0.1 grammars. Use the final `carve` language name for code fences and registration. `crv` remains the extension alias.

| Old 0.2 path | Final path |
|---|---|
| `prism/carve2.js` | `prism/carve.js` |
| `highlightjs/carve2.mjs` | `highlightjs/carve.mjs` or `highlightjs/carve.js` |
| `textmate/carve2.tmLanguage.json` | `textmate/carve.tmLanguage.json` |
| `scripts/build-carve2-textmate.mjs` | Removed; TextMate JSON is the source |
| `tests/carve2-grammar-test.js` | `tests/carve-grammar-test.js` |
| `tests/carve2-spec-cases.json` | `tests/carve-spec-cases.json` |
| `tests/snapshots/carve2.json` | `tests/snapshots/carve.json` |

Prism registers `Prism.languages.carve` and `Prism.languages.crv`. highlight.js registers `carve` with `crv` as an alias. TextMate now uses `source.carve`. Shiki's `carveGrammar` and `carveMarkdown()` load that grammar under `carve` and `crv`.

The 0.1 Tiptap editor kit (`tiptap/*`, `tiptap/editor.css`, `tiptap/schema-map.json`, `editor`), its serializer and the old grammar tests are gone. Those surfaces map the 0.1 document tree. `tiptap` is now the 0.2 kit: `CarveKit`, `carveToProseMirror` and `serializeToCarve` keep their names, and the loader and serializer take the carve-js engine as `{ engine }` (see [the Tiptap kit guide](tiptap.md)). The other 0.1 names have no 0.2 counterpart:

| Removed 0.1 surface | 0.2 replacement |
|---|---|
| `./editor` web component: `CarveEditorElement`, `defineCarveEditor` (`tiptap/carve-editor.js`) | No replacement in 0.2. |
| `CarveKeymap` (`tiptap/extensions/carve-keymap.js`) | No replacement in 0.2. |
| `escapeCarve` (`tiptap/serializer.js`) | No replacement in 0.2. The 0.2 serializer delegates writing to the carve-js engine. |
| `CarveAbbreviation` (`tiptap/extensions/carve-abbreviation.js`) | No replacement in 0.2. |
| `CarveAbbreviationDefinition` (`tiptap/extensions/carve-abbreviation-definition.js`) | No replacement in 0.2. |
| `CarveMention` (`tiptap/extensions/carve-mention.js`) | No replacement in 0.2. |
| `CarveTag` (`tiptap/extensions/carve-mention.js`) | No replacement in 0.2. |
| `CarveCriticComment` (`tiptap/extensions/carve-critic-comment.js`) | No replacement in 0.2. |

These surfaces do not depend on the grammar version and stay at their paths: `diagrams` (and `diagrams/kroki`, `diagrams/graphviz`, `diagrams/d2`, `diagrams/*`), `diff`, `diff/carve-diff.css`, `shiki/diff` (also re-exported from `shiki`), `fence-languages.json`, `textmate/tsv.tmLanguage.json`, and the `prism/*` and `highlightjs/*` wildcards. The `carve` row of `fence-languages.json` now names `source.carve`.

## Stored 0.1 source in the 0.2 kit

The 0.2 kit reads and writes with the 0.2 engine, so stored 0.1 source can load as different content, and the saved source can differ byte for byte. These changes are intended. Each item names the rule that decides it. Rows of the [Carve 0.2 upgrade guide](https://markup-carve.github.io/carve/0.2/upgrade-0-2) are linked, not repeated.

### Reading

**A bare span whose content holds its own delimiter (C2-I-053).** Pasted into the 0.1 editor, `/usr/local/ x` marked `usr/local` italic, followed by plain ` x`. In 0.2 a bare span does not form when its content holds its delimiter between word characters: `carveToProseMirror` gives one plain text node `/usr/local/ x`, and `serializeToCarve` writes `/usr/local/ x`.

**An unclosed backtick run (C2-I-017, [U-258](https://markup-carve.github.io/carve/0.2/upgrade-0-2/code)).** In 0.1 a backtick run without a closing run was code to the end of the enclosing mark or paragraph: `` {~` ~} `` rendered `<p>{~<code> ~}</code></p>`. In 0.2 the run is text, and the strike forms around it: `` <p><s>` </s></p> ``. Close the span where the old code ended to keep the 0.1 reading.

**Table span marks that cannot join (C2-B-173, C2-B-174, [U-259, U-269, U-369](https://markup-carve.github.io/carve/0.2/upgrade-0-2/tables)).** 0.1 had `carveToProseMirrorWithReport()`, whose `degraded` map reported a merged mark's own alignment, attributes or header flag. The 0.2 kit has no such call. A blocked mark keeps its authored alignment in the cell's `attrs.carve.align` and `attrs.carve.valign`, and the engine's `lint` reports the cases: `table-span-marker-blocked` for a mark that cannot join, `table-span-marker-attribute` for an attribute block on a mark that joins.

### Saving

`serializeToCarve(json, { engine })` without `{ source }` writes canonical 0.2 source. Pass `{ source }` to keep the original layout of unedited parts (see [Loading and saving](tiptap.md#loading-and-saving)).

**A final line feed (C2-W-022).** The output always ends with one line feed. The 0.1 serializer returned `/usr/local/ x` for input without one; 0.2 returns `/usr/local/ x` followed by a line feed.

**Narrower escaping next to a mark (C2-W-008, C2-W-088).** Text `x *`, a bold `a`, then ` y`: 0.1 wrote `x \*{*a*} y`, 0.2 writes `x *{*a*} y`. Text `a/`, an underlined `b`, then ` c`: 0.1 wrote `a\/{_b_} c`, 0.2 writes `a/{_b_} c`. Both read back to the same tree and render the same HTML.

**List marker spacing and the decimal marker (C2-W-025, C2-W-044).** One space follows a list marker, except after an uppercase dotted marker: `a.  alpha` saves as `a. alpha`, and `i.  one` as `i. one`. Without `{ source }`, a decimal list saves with the bare dot, so `1. x` saves as `. x`. The tree is the same in each case.
