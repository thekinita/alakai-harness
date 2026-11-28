/** Settings carrier geometry is independent of contributed launcher markup. */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const css = readFileSync(new URL('../src/client/SettingsRoot.module.css', import.meta.url), 'utf8')

it('keeps the indicator carrier full-width without inspecting account state', () => {
  expect(css).toMatch(/\.triggerRow\s*\{[^}]*width: 100%;[^}]*margin: 4px 0;/)
  expect(css).not.toContain('data-signed-out')
  expect(css).toMatch(/\.triggerRow\.railRow\s*\{[^}]*width: 36px;/)
})

it('lays out the main page without modal overlays and scrolls narrow navigation', () => {
  expect(css).not.toMatch(/\.overlay\s*\{/)
  expect(css).not.toMatch(/\.mask\s*\{/)
  expect(css).toMatch(/\.panel\s*\{[^}]*height: 100%;/)
  expect(css).toMatch(/@media \(max-width: 767px\)[\s\S]*?\.navList\s*\{[^}]*overflow-x: auto;/)
})
