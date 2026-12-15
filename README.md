# Carve Grammars

[![CI](https://img.shields.io/github/actions/workflow/status/markup-carve/carve-grammars/ci.yml?branch=main&label=CI)](https://github.com/markup-carve/carve-grammars/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@markup-carve/carve-grammars)](https://www.npmjs.com/package/@markup-carve/carve-grammars)
[![Packagist](https://img.shields.io/packagist/v/markup-carve/carve-grammars)](https://packagist.org/packages/markup-carve/carve-grammars)
[![License](https://img.shields.io/github/license/markup-carve/carve-grammars)](LICENSE)

Carve Grammars provides Carve 0.2 syntax highlighting for editors and documentation sites using Prism, highlight.js, TextMate, or Shiki, plus a Tiptap editor kit. See the [Carve documentation](https://markup-carve.github.io/carve/) for the language syntax.

## Install

```sh
npm install @markup-carve/carve-grammars prismjs
```

`prismjs` is an optional peer dependency needed for the example below.

## Usage

```js
import Prism from 'prismjs'
import '@markup-carve/carve-grammars/prism/carve.js'

const source = '# Hello\n'
const html = Prism.highlight(source, Prism.languages.carve, 'carve')
```

## Documentation

- [Carve documentation](https://markup-carve.github.io/carve/)
- [Highlighter and helper reference](docs/reference.md)
- [Tiptap kit](docs/tiptap.md) and [translated controls](docs/tiptap.md#translating-the-editor-controls), for example `CarveKit.configure({ labels: { untitled: "Ohne Titel" } })`
- [0.2 migration guide](docs/migration-0.2.md)
- [Development](docs/development.md)
