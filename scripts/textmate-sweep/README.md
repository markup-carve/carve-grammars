# TextMate sweep

Compares the TextMate scopes of 0.2.9, 0.2.10 and this checkout with the block structure that carve-js 0.2.5 parses.

```sh
export SWEEP_WORK=/tmp/sweep && mkdir -p $SWEEP_WORK/min && cd $SWEEP_WORK && echo '{"private":true}' > package.json
npm i --legacy-peer-deps vscode-textmate@9.4.1 vscode-oniguruma @markup-carve/carve@0.2.5 \
  grammars-0.2.9@npm:@markup-carve/carve-grammars@0.2.9 grammars-0.2.10@npm:@markup-carve/carve-grammars@0.2.10
git clone --depth 1 https://github.com/markup-carve/carve spec
cd - # the root of this repository
node scripts/textmate-sweep/run.mjs $SWEEP_WORK/spec 0 63 64 4   # about 14 minutes on 4 cores
node scripts/textmate-sweep/reduce.mjs 0 1 $SWEEP_WORK/min/0.jsonl $SWEEP_WORK/out/*.jsonl
node scripts/textmate-sweep/report.mjs SWEEP-TEXTMATE.md $SWEEP_WORK/out $SWEEP_WORK/min <commit of the spec>
```

`node scripts/textmate-sweep/try.mjs '"> 1. [x] a\n"'` shows one input. `SWEEP_GRAMMAR=carve.compact.tmLanguage.json` checks the compact grammar.
