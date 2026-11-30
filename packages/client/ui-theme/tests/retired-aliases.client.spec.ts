/** Stylesheets must use the current theme names in declarations and references. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { packageStylesheets, parseRules, varReferences } from './stylesheet-scan.ts'

const retiredAliases = new Set([
  '--dsw-alias-bg-mask-2',
  '--dsw-alias-bg-mask-3',
  '--dsw-alias-bg-mask-photo',
  '--dsw-alias-bg-multi-select',
  '--dsw-alias-border-inverted2',
  '--dsw-alias-brand-primary-invert',
  '--dsw-alias-brand-text',
  '--dsw-alias-button-ghost-active-hover',
  '--dsw-alias-button-tool-bar-fill',
  '--dsw-alias-button-tool-bar-fill-invisible',
  '--dsw-alias-button-tool-bar-hover',
  '--dsw-alias-code-diff-added',
  '--dsw-alias-code-diff-deleted',
  '--dsw-alias-markdown-code-block-banner',
  '--dsw-alias-markdown-code-segment-selected',
  '--dsw-alias-markdown-code-segment-unselected',
  '--dsw-alias-markdown-inline-code',
  '--dsw-alias-markdown-placeholder',
  '--dsw-alias-markdown-tag',
  '--dsw-alias-menu-group-header-fill',
  '--dsw-specific-login-input',
  '--dsw-specific-tip',
])

/** Find retired aliases declared or read anywhere in a stylesheet. */
function retiredUses(css: string): string[] {
  return parseRules(css).flatMap(rule => rule.declarations.flatMap(([property, value]) =>
    [property, ...varReferences(value)].filter(name => retiredAliases.has(name))))
}

describe('retired styling aliases', () => {
  it('rejects a definition, a direct reference and a fallback reference', () => {
    expect(retiredUses(':root { --dsw-specific-tip: red; }')).toEqual(['--dsw-specific-tip'])
    expect(retiredUses('.menu { background: var(--dsw-alias-menu-group-header-fill); }'))
      .toEqual(['--dsw-alias-menu-group-header-fill'])
    expect(retiredUses('.mask { color: var(--local-color, var(--dsw-alias-bg-mask-photo)); }'))
      .toEqual(['--dsw-alias-bg-mask-photo'])
    expect(retiredUses('.menu { background: var(--gl-dropdown-background-color); } /* --dsw-specific-tip: red; */'))
      .toEqual([])
  })

  it('keeps package stylesheets clear of retired aliases', () => {
    const files = packageStylesheets()
    expect(files.some(file => file.endsWith('/ui-theme/src/styles/design-platform.css'))).toBe(true)
    expect(files.flatMap(file => retiredUses(readFileSync(file, 'utf8')).map(name => `${file}: ${name}`)))
      .toEqual([])
  })
})
