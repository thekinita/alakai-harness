/** Source checks for the changed-files and explicit-delivery layout. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../src/client/${name}`, import.meta.url)), 'utf8')

describe('deliverables layout', () => {
  it('keeps the first file-section offset and removes the second', () => {
    expect(read('ChangedFiles.module.css')).toMatch(/\.card\s*\{[^}]*margin-top:\s*4px/s)
    const deliveries = read('Deliverables.module.css')
    expect(deliveries).toMatch(/\.root\s*\{[^}]*margin-top:\s*4px/s)
    expect(deliveries).toMatch(/\.root\[data-after-changes='true'\]\s*\{\s*margin-top:\s*0;\s*\}/)
    expect(deliveries).toMatch(/\.file\s*\{[^}]*min-height:\s*60px;[^}]*padding:\s*var\(--gl-spacing-scale-3\)/s)
    expect(deliveries).toMatch(/\.fileIcon\s*\{[^}]*box-sizing:\s*border-box;[^}]*width:\s*40px;[^}]*height:\s*40px/s)
    expect(deliveries).toMatch(/\.fileIcon\s*\{[^}]*border:\s*0\.5px solid var\(--gl-border-color-default\)/s)
    expect(read('PresentedFileCard.tsx')).toMatch(/<FileTypeIcon path=\{file\.path\} size=\{20\} \/>/)
    expect(deliveries).toMatch(/\.fileName\s*\{[^}]*overflow-wrap:\s*anywhere/s)
    expect(deliveries).toMatch(/\.description\s*\{[^}]*font-size:\s*var\(--gl-font-size-sm\);[^}]*overflow-wrap:\s*anywhere/s)
    expect(deliveries).toMatch(/\.presented\s*\{[^}]*gap:\s*var\(--gl-spacing-scale-3\)/s)
    expect(deliveries).not.toMatch(/\.description\s*\{[^}]*(?:white-space:\s*nowrap|text-overflow:\s*ellipsis)/s)
  })

})
