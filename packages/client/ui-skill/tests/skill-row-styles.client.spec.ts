import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/SkillRow.module.css', import.meta.url)), 'utf8')
const declarationText = css.replace(/\/\*[\s\S]*?\*\//g, ' ')

function declarations(selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const rule = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^{}]*)\\}`).exec(declarationText)
  if (rule === null) throw new Error(`SkillRow.module.css has no \`${selector}\` rule`)
  return (rule[1] ?? '').split(';').map(part => part.trim()).filter(Boolean)
}

describe('SkillRow.module.css summary line', () => {
  it('uses the shared ToolCall secondary font-size axis', () => {
    for (const selector of ['.title', '.summary']) {
      expect(declarations(selector)).toEqual(expect.arrayContaining([
        'font-size: var(--alakai-content-font-size-secondary, 13px)',
        'line-height: calc(24px + var(--alakai-content-font-delta, 0px))',
      ]))
    }
  })

  it('scales the collapsed row and business glyph with the global font delta', () => {
    expect(declarations('.row')).toEqual(expect.arrayContaining([
      'min-height: calc(24px + var(--alakai-content-font-delta, 0px))',
    ]))
    expect(declarations('.leading')).toEqual(expect.arrayContaining([
      'width: calc(16px + var(--alakai-content-font-delta, 0px))',
      'height: calc(16px + var(--alakai-content-font-delta, 0px))',
    ]))
    expect(declarations('.leading svg')).toEqual(expect.arrayContaining([
      'width: calc(14px + var(--alakai-content-font-delta, 0px))',
      'height: calc(14px + var(--alakai-content-font-delta, 0px))',
    ]))
  })

  it('wraps names and errors without clipping the keyboard focus indicator', () => {
    expect(declarations('.summary')).toEqual(expect.arrayContaining([
      'overflow-wrap: anywhere',
      'white-space: pre-wrap',
    ]))
    expect(declarations('.summary')).not.toContain('text-overflow: ellipsis')
    expect(declarations('.row')).not.toContain('overflow: hidden')
    for (const selector of ['.row:focus-visible', '.instructions:focus-visible']) {
      expect(declarations(selector)).toContain('outline-offset: -2px')
    }
    expect(declarations('.inspectButton')).not.toContain('opacity: 0')
  })
})
