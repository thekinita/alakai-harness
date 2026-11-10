/** Metadata coverage checks the shipped English/Russian resources through the CI checker. */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { localeMetadataProblems } from './verify-locale-metadata.ts'
import { SHIPPED_LOCALE_IDS } from './shipped-locales.ts'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function fixture(ru: unknown = { meta: { title: 'Название {name}', description: 'Описание.' } }): string {
  const root = mkdtempSync(join(tmpdir(), 'alakai-locale-meta-'))
  roots.push(root)
  const directory = join(root, 'packages/demo/plugin/locale')
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'en.json'), JSON.stringify({ meta: { title: 'Name {name}', description: 'Description.' } }))
  writeFileSync(join(directory, 'ru.json'), JSON.stringify(ru))
  return root
}

it('ships only English and Russian, with English owning the metadata fields', () => {
  expect(SHIPPED_LOCALE_IDS).toEqual(['en', 'ru'])
  expect(localeMetadataProblems(fixture())).toEqual([])
})
it.each(['zh', 'ja', 'es', 'fr', 'de', 'pt', 'zh-Hans'])('rejects retired %s language resources instead of silently ignoring them', (language) => {
  const root = fixture()
  writeFileSync(join(root, `packages/demo/plugin/locale/${language}.json`), JSON.stringify({ meta: { title: 'Retired language' } }))
  expect(localeMetadataProblems(root).join('\n')).toContain(`${language}.json: unsupported shipped UI language`)
})
it('preserves optional Russian metadata when the English resource supplies only a title', () => {
  const root = fixture()
  writeFileSync(join(root, 'packages/demo/plugin/locale/en.json'), JSON.stringify({ meta: { title: 'Name {name}' } }))
  expect(localeMetadataProblems(root)).toEqual([])
})
it('rejects missing Russian metadata', () => {
  const root = fixture()
  rmSync(join(root, 'packages/demo/plugin/locale/ru.json'))
  expect(localeMetadataProblems(root).join('\n')).toContain('ru.json')
})
it.each([
  [{ meta: { title: 'Название {name}' } }, 'missing meta.description'],
  [{ meta: { title: 'Название {other}', description: 'Описание.' } }, 'changes placeholders'],
  [{ meta: { title: '', description: 'Описание.' } }, 'expected non-empty text'],
  [{ meta: { title: 'Название {name}', description: 'Описание.', extra: 'Лишнее' } }, 'unexpected meta.extra'],
  [{ meta: { title: 'Название {name}', description: 'Description.' } }, 'untranslated source text'],
])('rejects incomplete or inconsistent Russian metadata', (ru, diagnostic) => {
  expect(localeMetadataProblems(fixture(ru)).join('\n')).toContain(diagnostic)
})
it('checks package-relative detail documents', () => {
  const root = fixture()
  const directory = join(root, 'packages/demo/plugin/locale')
  for (const language of SHIPPED_LOCALE_IDS) writeFileSync(join(directory, `${language}.json`), JSON.stringify({ meta: { title: 'Name {name}', detail: 'docs/DETAIL.md' } }))
  expect(localeMetadataProblems(root).join('\n')).toContain('missing detail resource')
  mkdirSync(join(directory, '../docs'))
  writeFileSync(join(directory, '../docs/DETAIL.md'), '# Detail\n')
  expect(localeMetadataProblems(root)).toEqual([])
})
it('does not mistake package.json in the locale service package for a translation', () => {
  const root = fixture()
  const directory = join(root, 'packages/client/locale')
  mkdirSync(join(directory, 'src'), { recursive: true })
  writeFileSync(join(directory, 'package.json'), '{"name":"locale"}')
  writeFileSync(join(directory, 'src/index.ts'), 'export {}')
  expect(localeMetadataProblems(root)).toEqual([])
})
it('rejects empty discovery and loadable plugins without any locale directory', () => {
  const empty = mkdtempSync(join(tmpdir(), 'alakai-locale-empty-'))
  roots.push(empty)
  expect(localeMetadataProblems(empty)).toEqual(['no package locale metadata found'])
  const root = fixture()
  const directory = join(root, 'packages/demo/new-plugin')
  mkdirSync(join(directory, 'src'), { recursive: true })
  writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: '@alakai-harness/alakai-new-plugin' }))
  writeFileSync(join(directory, 'src/index.ts'), 'export function apply() {}')
  expect(localeMetadataProblems(root).join('\n')).toContain('new-plugin/locale')
})
it('checks nested subpath locale resources', () => {
  const root = fixture()
  const directory = join(root, 'packages/demo/plugin/locale/tools')
  mkdirSync(directory)
  writeFileSync(join(directory, 'en.json'), JSON.stringify({ meta: { title: 'Tools' } }))
  expect(localeMetadataProblems(root).join('\n')).toContain('locale/tools')
  expect(localeMetadataProblems(root).join('\n')).toContain('ru.json')
  writeFileSync(join(directory, 'ru.json'), JSON.stringify({ meta: { title: 'Инструменты' } }))
  expect(localeMetadataProblems(root)).toEqual([])
})
it.each(['../../other/README.md', 'docs\\DETAIL.md', 'docs/DETAIL.txt', '/README.md'])('rejects runtime-invalid detail path %s', (detail) => {
  expect(localeMetadataProblems(fixture({ meta: { title: 'Название {name}', description: 'Описание.', detail } })).join('\n')).toMatch(/must (?:be a relative path|name a Markdown file)/u)
})
it('requires sentence punctuation for English descriptions', () => {
  const root = fixture()
  writeFileSync(join(root, 'packages/demo/plugin/locale/en.json'), JSON.stringify({ meta: { title: 'Name {name}', description: 'Description' } }))
  expect(localeMetadataProblems(root).join('\n')).toContain('sentence punctuation')
})
it('excludes packages formally classified as test helpers', () => {
  const root = fixture()
  const directory = join(root, 'packages/test-support/llm-replay')
  mkdirSync(join(directory, 'src'), { recursive: true })
  writeFileSync(join(directory, 'src/index.ts'), 'export function apply() {}')
  writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: '@alakai-harness/alakai-llm-replay' }))
  expect(localeMetadataProblems(root)).toEqual([])
})
it.each(['\u200b', '\ufeff', String.raw`\u200b`, String.raw`\ufeff`])('rejects invisible characters in JSON resources', (character) => {
  const root = fixture()
  const file = join(root, 'packages/demo/plugin/locale/ru.json')
  writeFileSync(file, readFileSync(file, 'utf8').replace('Описание.', `Описание${character}.`))
  expect(localeMetadataProblems(root).join('\n')).toContain('invisible locale character')
})
