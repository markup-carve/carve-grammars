# Cloud report: color regressions, third round

Branch `cloud/b10-gr-colors3`, based on `origin/cloud/b9-gr-colors2`. All six findings are fixed, one commit each. The comparison with `origin/main` turned up more faults of the same kind; those are fixed too. `textmate/`, `tiptap/`, their tests and `CHANGELOG.md` are untouched. No existing expectation, fixture or snapshot changed.

## What changed

The six findings:

1. Prism: a `[meta]` table in TOML frontmatter keeps its color. The Carve row rules no longer reach the embedded metadata languages.
2. Both: a `>` that is paragraph text no longer makes the `%%` behind it a comment line (C2-B-024). In Prism this concerns code in a multi-line heading.
3. highlight.js: a backtick in an editorial comment of a cell is text (C2-I-025). A pipe in code still ends no cell.
4. Both: span marks are read per head, body and foot (C2-B-172, C2-B-173), also with `body-rows` and `body-header-rows`.
5. Prism: a row behind `- [>]` or `-{title=">"}` gets its table color.
6. Both: a valid attribute block in a label wins over an editorial comment (C2-I-043).

Found by the comparison:

7. Prism: links and autolinks in cells on a marker line have their color again. Refused autolinks, images, code, footnote openers and comments are kept apart from links. Comments and attributes inside a link text keep their color.
8. Prism: a `| b |` in a description that is paragraph text is no table row (C2-B-069).
9. highlight.js: `- > -{} *{} a*` colors the strong text again.
10. Both: a braced comment ends with its paragraph, so a table below it keeps its color.
11. highlight.js: a backtick in a comment or behind an escape opens no code over the next quoted line.

## Changelog lines

- Prism: keep the color of table names in TOML frontmatter.
- Prism and highlight.js: read a literal `>` in a paragraph as text in front of `%%`.
- highlight.js: read a backtick in an editorial comment of a table cell as text.
- Prism and highlight.js: color `^` and `<` span marks per table head, body and foot.
- Prism: color a table row behind a task box or an attribute that holds `>`.
- Prism and highlight.js: read an attribute block in a label ahead of an editorial comment.
- Prism: color links in table cells on list marker lines, with the comments and attributes in their text.
- Prism: color no table row in a description that is paragraph text.
- highlight.js: keep a span open behind a second quote where no marker stands.
- Prism and highlight.js: end a braced comment with its paragraph.
- highlight.js: open no code span over quoted lines from a comment or an escaped backtick.

## Tests

New file `tests/color-regressions-test.js`, registered in `scripts/run-tests.mjs`: 158 checks pass. Each row also checks the HTML of the engine.

To confirm the fixes one by one, I ran the 134 checks that existed before the last two commits against each earlier state of the branch: 48 fail on the state before the first fix, and the count falls to 0, with each fix turning its own checks green. One step goes up for a moment (12 to 15): the commit that colors links in cells needed the commit right after it. The checks for the last two commits also failed before their fix (10 failures).

All on the final code:

| What | Result |
| --- | --- |
| Test files without timing checks, without Tiptap | 63 of 63 pass |
| Test files with timing checks, without Tiptap | 43 of 43 pass |
| `npm run syntax-palette:check` | passes |
| Type check (`tests/types-test.js`, one of the 63) | passes |

Not run: the Tiptap test files, and `npm test` as one command. The repository has no lint script, so no lint ran.

## Comparison with origin/main

The engine is carve-js 0.2.5. A script judged each difference against the engine's reading.

| Input | Count | Inputs that differ, Prism | highlight.js | Text lost | Flagged by the script |
| --- | --- | --- | --- | --- | --- |
| Fixtures, documents of the spec, strings of the tests | 46,779 | 627 | 270 | 0 | 40 |
| Generated documents | 20,000 | 3,028 | 2,084 | 0 | 575 |
| Frontmatter (YAML, TOML, JSON) and code in ten languages, each in both grammars | 16,000 comparisons | 0 | 0 | 0 | 0 |

- "Flagged" means that the script found a scope lost or wrong. I did not read all of these one by one. I grouped them by cause and shrunk samples of each group. The samples were right on `origin/main` by luck, a limit of the script, or an open point below.
- Generated tables with spans, footers and attributes, compared with the engine: 5,000 tables, 0 mismatches in both grammars.
- Speed: the 25 line shapes I timed against `origin/main` before the last three commits grow as they do there. For those three commits I timed 14 more shapes. Long quoted lines with many backtick runs grow faster than linear in highlight.js. They do so on `origin/main` as well, with the same times (190 ms there, 193 ms here for 32,000 characters).

## Repro

Save the script as `repro.cjs`, then run `npm ci && node repro.cjs` in the root. `main` is `origin/main`, `before` is the base of this branch. `[name:text]` is a scope.

```js
// Run in the repository root after `npm ci`.
const { execSync } = require('child_process');
const req = require('module').createRequire(process.cwd() + '/x.js');
const read = (ref, file) => execSync(`git show ${ref}:${file}`, { maxBuffer: 1e8 }).toString();
function load(ref) {
    const run = file => { const m = { exports: {} }; new Function('module', 'exports', 'require', read(ref, file))(m, m.exports, req); return m.exports; };
    for (const key of Object.keys(req.cache)) if (/prismjs|highlight\.js/.test(key)) delete req.cache[key];
    const Prism = globalThis.Prism = req('prismjs');
    req('prismjs/components/prism-toml');
    run('prism/carve.js');
    const hljs = req('highlight.js');
    const grammar = run('highlightjs/carve.js');
    hljs.registerLanguage('carve', grammar.default ?? grammar);
    return { prism: s => Prism.highlight(s, Prism.languages.carve, 'carve'), hljs: s => hljs.highlight(s, { language: 'carve' }).value };
}
const short = html => html.replace(/<span class="(?:token |hljs-)?([^"]*)">/g, '[$1:').replace(/<\/span>/g, ']').replace(/\n/g, '\\n');
const texts = [['prism', '---toml\n[meta]\n---'], ['hljs', 'x {% a\n> %% note\nb %}'], ['prism', '# a `b\n  > %% note\n  c` d'], ['hljs', '| {# stray ` #} and `code` |'],
    ['prism', '{footer-rows=1}\n| a | b |\n| ^ | < |'], ['hljs', '{footer-rows=1}\n| a | b |\n| ^ | < |'], ['prism', '- [>] | a |'], ['prism', '-{title=">"} | a |'],
    ['prism', '![{#id}](dest "#}")\n^ cap\n# h'], ['hljs', '![{#id}](dest "#}")\n^ cap\n# h'], ['prism', '- | <https://x.y> |'], ['hljs', '- > -{} *{} a*']];
const refs = [['main', 'origin/main'], ['before', 'origin/cloud/b9-gr-colors2'], ['after', 'HEAD']].map(([name, ref]) => [name, load(ref)]);
for (const [engine, text] of texts) {
    console.log(`${engine} ${JSON.stringify(text)}`);
    for (const [name, g] of refs) console.log(`  ${name.padEnd(6)} ${short(g[engine](text))}`);
}
```

Output:

```text
prism "---toml\n[meta]\n---"
  main   [front-matter:[frontmatter-delimiter punctuation:---toml]\n[punctuation:[][table class-name:meta][punctuation:]]\n[frontmatter-delimiter punctuation:---]]
  before [front-matter:[frontmatter-delimiter punctuation:---toml]\n[punctuation:[]meta[punctuation:]]\n[frontmatter-delimiter punctuation:---]]
  after  [front-matter:[frontmatter-delimiter punctuation:---toml]\n[punctuation:[][table class-name:meta][punctuation:]]\n[frontmatter-delimiter punctuation:---]]
hljs "x {% a\n> %% note\nb %}"
  main   x [comment:{% a\n&gt; %% note\nb %}]
  before x {% a\n&gt; [comment:%% note]\nb %}
  after  x [comment:{% a\n&gt; %% note\nb %}]
prism "# a `b\n  > %% note\n  c` d"
  main   [title important:[punctuation:#] a [code:`b\n  > %% note\n  c`] d]
  before [title important:[punctuation:#] a `b\n  > %% note\n  c` d]
  after  [title important:[punctuation:#] a [code:`b\n  > %% note\n  c`] d]
hljs "| {# stray ` #} and `code` |"
  main   [table-boundary:|] [comment:{# stray ` #}] and [code:`code`] [table-boundary:|]
  before [table-boundary:|] {# stray [code:` #} and `]code` [table-boundary:|]
  after  [table-boundary:|] [comment:{# stray ` #}] and [code:`code`] [table-boundary:|]
prism "{footer-rows=1}\n| a | b |\n| ^ | < |"
  main   [attributes attr-value:[punctuation:{][attr-name:footer-rows][punctuation:=]1[punctuation:}]]\n[table:[table-boundary:|] a [table-boundary:|] b [table-boundary:|]]\n[table:[table-boundary:|][table-span: ^] [table-boundary:|][table-span: &lt;] [table-boundary:|]]
  before [attributes attr-value:[punctuation:{][attr-name:footer-rows][punctuation:=]1[punctuation:}]]\n[table:[table-boundary:|] a [table-boundary:|] b [table-boundary:|]]\n[table:[table-boundary:|][table-span: ^] [table-boundary:|] &lt; [table-boundary:|]]
  after  [attributes attr-value:[punctuation:{][attr-name:footer-rows][punctuation:=]1[punctuation:}]]\n[table:[table-boundary:|] a [table-boundary:|] b [table-boundary:|]]\n[table:[table-boundary:|] ^ [table-boundary:|][table-span: &lt;] [table-boundary:|]]
hljs "{footer-rows=1}\n| a | b |\n| ^ | < |"
  main   [attr:{footer-rows=1}]\n[table-boundary:|] a [table-boundary:|] b [table-boundary:|]\n[table-boundary:|][table-span: ^] [table-boundary:|][table-span: &lt;] [table-boundary:|]
  before [attr:{footer-rows=1}]\n[table-boundary:|] a [table-boundary:|] b [table-boundary:|]\n[table-boundary:|][table-span: ^] [table-boundary:|] &lt; [table-boundary:|]
  after  [attr:{footer-rows=1}]\n[table-boundary:|] a [table-boundary:|] b [table-boundary:|]\n[table-boundary:|] ^ [table-boundary:|][table-span: &lt;] [table-boundary:|]
prism "- [>] | a |"
  main   [list punctuation:- [constant:[>]] ]| a |
  before [list punctuation:- [constant:[>]] ]| a |
  after  [list punctuation:- [constant:[>]] ][table:[table-boundary:|] a [table-boundary:|]]
prism "-{title=\">\"} | a |"
  main   [list punctuation:-[attributes attr-value:[punctuation:{][attr-name:title][punctuation:=][string:">"][punctuation:}]] ]| a |
  before [list punctuation:-[attributes attr-value:[punctuation:{][attr-name:title][punctuation:=][string:">"][punctuation:}]] ]| a |
  after  [list punctuation:-[attributes attr-value:[punctuation:{][attr-name:title][punctuation:=][string:">"][punctuation:}]] ][table:[table-boundary:|] a [table-boundary:|]]
prism "![{#id}](dest \"#}\")\n^ cap\n# h"
  main   [image url:[punctuation:![]{#id}[punctuation:](]dest [string:"#}"][punctuation:)]]\n[caption title:[punctuation:^] cap]\n[title important:[punctuation:#] h]
  before [image url:[punctuation:![]{#id}[punctuation:](]dest [string:"#}"][punctuation:)]]\n[caption title:[punctuation:^] cap]\n# h
  after  [image url:[punctuation:![]{#id}[punctuation:](]dest [string:"#}"][punctuation:)]]\n[caption title:[punctuation:^] cap]\n[title important:[punctuation:#] h]
hljs "![{#id}](dest \"#}\")\n^ cap\n# h"
  main   [link:![{#id}](dest &quot;#}&quot;)]\n[title caption_:[punctuation caption-marker_:^] cap]\n[section:# h]
  before [link:![{#id}](dest &quot;#}&quot;)]\n[title caption_:[punctuation caption-marker_:^] cap]\n# h
  after  [link:![{#id}](dest &quot;#}&quot;)]\n[title caption_:[punctuation caption-marker_:^] cap]\n[section:# h]
prism "- | <https://x.y> |"
  main   [list punctuation:- ]| [url:&lt;https://x.y>] |
  before [list punctuation:- ][table:[table-boundary:|] &lt;https://x.y> [table-boundary:|]]
  after  [list punctuation:- ][table:[table-boundary:|] [url:&lt;https://x.y>] [table-boundary:|]]
hljs "- > -{} *{} a*"
  main   [bullet:-] [quote:&gt; -{} [strong:*{} a*]]
  before [bullet:-] [quote:&gt; -{} *{} a*]
  after  [bullet:-] [quote:&gt; -{} [strong:*{} a*]]
```

## Points that did not match the task

- All six findings reproduced. The line numbers had moved.
- Finding 2 in Prism only shows when the lines of the heading are indented. A `> %% note` at the start of the line ends the heading.
- The tests for items 8, 9, 10 and a part of 7 were written together with the fixes and sit in the commit of item 10. They were checked against the old code afterward.
- The fix for the start of an editorial comment in a cell was committed together with its test, without running that test first. It was also checked afterward.
- It took much longer than 45 minutes.

## Still open

- Code that hides a bracket: ``^[`]` `` and ``[`]()` `` are read as a note and a link. `origin/main` does the same. It shows in one more place now: where `origin/main` colored a whole code span across a comment line, which the engine does not read as one. This is the largest group of lost code colors among the flagged inputs.
- highlight.js: `` > \``a`\n>` `` leaves the code `a` without its color, as on `origin/main`.
- highlight.js: `` # a `b\n  > %% note\n  c` d `` still colors `%% note` as a comment, as on `origin/main`.
- highlight.js: in `` | {% stray ` %} and `code` | `` the cell is read wrong, as on `origin/main`.
- highlight.js: the growth on quoted lines with many backtick runs, as above.

DONE
