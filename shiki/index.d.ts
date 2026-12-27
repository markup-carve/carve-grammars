import type { LanguageRegistration, ShikiTransformer, ThemeRegistrationRaw } from '@shikijs/types'

export {
    carveLightExtras,
    carveDarkExtras,
    extendTheme,
    carveLightTheme,
    carveDarkTheme,
    carvePalette,
    carveStylingTransformer,
    carveBlankLineTransformer,
    sourceForShiki,
} from './themes.js'
export type { CarvePaletteColors, CarveThemeRule } from './themes.js'
export { diffCodeTransformer } from './diff.js'
export { lineOptionsTransformer } from './line-options.js'
export type { CodeLineAttrs } from './line-options.js'

/** The Carve TextMate grammar, for Shiki's `languages` or `langs`. */
export const carveGrammar: LanguageRegistration
export const carveCsvGrammar: LanguageRegistration
export const carveTsvGrammar: LanguageRegistration

export interface CarveMarkdownOptions {
    /** Base light theme. Default: github-light. */
    light?: ThemeRegistrationRaw
    /** Base dark theme. Default: github-dark. */
    dark?: ThemeRegistrationRaw
    /** More grammars to register. */
    languages?: LanguageRegistration[]
}

/** What the `markdown` option of a VitePress config needs: `markdown: { ...carveMarkdown() }`. */
export function carveMarkdown(options?: CarveMarkdownOptions): {
    languages: LanguageRegistration[]
    theme: { light: ThemeRegistrationRaw, dark: ThemeRegistrationRaw }
    codeTransformers: ShikiTransformer[]
}
