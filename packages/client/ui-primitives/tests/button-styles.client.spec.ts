/** Preserve the complete outline when a button lands between device pixels. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/Button.module.css', import.meta.url)), 'utf8')

function declarations(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const rule = new RegExp(`\\.${escaped}\\s*\\{([^}]*)\\}`).exec(css)
  if (rule === null) throw new Error(`Button.module.css has no .${selector} rule`)
  return rule[1] ?? ''
}

describe('Button styles', () => {
  it('retains a transparent layout border and paints the DPR-aware stroke inside it', () => {
    const outline = declarations('outline')
    expect(outline).toContain('border: 0.5px solid transparent;')
    expect(outline).toContain('box-shadow: inset 0 0 0 var(--alakai-hairline-width, 0.5px)')
    expect(outline).toContain('var(--alakai-button-outline-color, var(--button-stroke))')
    expect(outline).toContain('--button-stroke: var(--gl-button-default-primary-border-color-default);')
  })

  it('limits the inset stroke to outlined buttons', () => {
    for (const selector of ['button', 'primary', 'toolbar']) {
      expect(declarations(selector)).not.toContain('box-shadow')
    }
  })
})
