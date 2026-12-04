# Carve Grammars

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
- [Tiptap kit](docs/tiptap.md)
- [0.2 migration guide](docs/migration-0.2.md)
- [Development](docs/development.md)

## License

[MIT](LICENSE)
