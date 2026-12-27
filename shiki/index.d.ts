import type { LanguageInput, LanguageRegistration, ShikiTransformer, ThemeRegistrationAny } from '@shikijs/types'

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
    light?: ThemeRegistrationAny
    /** Base dark theme. Default: github-dark. */
    dark?: ThemeRegistrationAny
    /** More grammars to register. */
    languages?: LanguageInput[]
}

/** What the `markdown` option of a VitePress config needs: `markdown: { ...carveMarkdown() }`. */
export function carveMarkdown(options?: CarveMarkdownOptions): {
    languages: LanguageInput[]
    theme: { light: ThemeRegistrationAny, dark: ThemeRegistrationAny }
    codeTransformers: ShikiTransformer[]
}
