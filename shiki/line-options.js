import { parseHighlight, lineStart } from '../diff/line-options.js'

/** Create a fresh Shiki transformer for one Carve code block. */
export function lineOptionsTransformer(attrs) {
  const numbered = attrs?.classes?.includes('line-numbers') ?? false
  const values = new Map((attrs?.keyValues ?? []).map(([key, value]) => [key.toLowerCase(), value]))
  const highlight = values.get('data-highlight')
  const start = lineStart(values.get('data-line-start'))
  let selected = new Set()
  let count = Infinity
  return {
    name: 'carve:line-options',
    preprocess(code, options) {
      count = code.split('\n').length
      // Shiki shows an empty line behind the last line end; the blank-line transformer may have filled it.
      if (code.endsWith('\n') || (count > 1 && options?.carveBlankLines?.includes(count - 1))) count--
      selected = parseHighlight(highlight, count)
    },
    pre(node) {
      if (numbered || highlight !== undefined) this.addClassToHast(node, 'has-line-options')
      if (numbered) this.addClassToHast(node, 'has-line-numbers')
    },
    line(node, line) {
      if (numbered && line <= count) node.properties.dataLineNumber = String(start + BigInt(line - 1))
      if (selected.has(line)) this.addClassToHast(node, 'highlighted-line')
    },
  }
}
