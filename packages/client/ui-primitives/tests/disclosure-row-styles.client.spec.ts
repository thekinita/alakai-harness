/** Disclosure text and minimum geometry follow the Settings font-size preference. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/DisclosureRow.module.css', import.meta.url)), 'utf8')
const declarationText = css.replace(/\/\*[\s\S]*?\*\//g, ' ')

function declarations(selector: string): string[] {
  const rule = new RegExp(`(?:^|\\})\\s*${selector.replace(/[.[\]():*+^$\\]/g, '\\$&')}\\s*\\{([^{}]*)\\}`).exec(declarationText)
  if (rule === null) throw new Error(`DisclosureRow.module.css has no \`${selector}\` rule`)
  return (rule[1] ?? '').split(';').map(part => part.trim()).filter(Boolean)
}

describe('DisclosureRow.module.css font-size axis', () => {
  it('sizes the title from the secondary content tier on the shared row line', () => {
    expect(declarations('.title')).toEqual(expect.arrayContaining([
      'font-size: var(--alakai-content-font-size-secondary, 13px)',
      'line-height: calc(24px + var(--alakai-content-font-delta, 0px))',
    ]))
  })

  it('moves the minimum row height and leading box by the same delta', () => {
    expect(declarations('.row')).toEqual(expect.arrayContaining([
      'min-height: calc(24px + var(--alakai-content-font-delta, 0px))',
    ]))
    expect(declarations('.leading')).toEqual(expect.arrayContaining([
      'width: calc(16px + var(--alakai-content-font-delta, 0px))',
      'height: calc(16px + var(--alakai-content-font-delta, 0px))',
    ]))
  })

  it('scales leading glyphs via the svg edge but exempts StateDot', () => {
    // StateDot marks itself with data-state; the :not filter keeps the status
    // mark at its fixed figma size while text-furniture icons follow the text.
    expect(declarations('.leading svg:not([data-state])')).toEqual(expect.arrayContaining([
      'width: calc(14px + var(--alakai-content-font-delta, 0px))',
      'height: calc(14px + var(--alakai-content-font-delta, 0px))',
    ]))
  })
})
