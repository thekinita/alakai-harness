/** Language-policy fixtures reject retired source translations while preserving sealed evidence. */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { documentationLanguageProblems, repositoryDocumentationLanguageProblems } from './documentation-language-policy.ts'

const english = '# Project\n\n[Русский](README.ru.md)\n\nThis project provides a configurable local application with installation instructions and a complete project overview for contributors.\n'
const russian = '# Проект\n\n[English](README.md)\n\nЭтот проект предоставляет настраиваемое локальное приложение. Здесь приведены инструкции по установке и обзор возможностей для пользователей и разработчиков.\n'
const pair = [{ path: 'README.md', content: english }, { path: 'README.ru.md', content: russian }]
const temporary: string[] = []
afterEach(() => { for (const root of temporary.splice(0)) rmSync(root, { recursive: true, force: true }) })

describe('documentation language policy', () => {
  it('accepts English references without translations and a Russian README with independent line layout', () => {
    expect(documentationLanguageProblems([...pair, { path: 'docs/reference.md', content: '# Reference\n' }])).toEqual([])
  })
  it.each(['docs/reference.zh.md', 'packages/example/README.ja.md', 'docs/reference.i18n.yaml'])('rejects unsupported maintained artifact %s', (path) => {
    expect(documentationLanguageProblems([...pair, { path, content: '' }])).not.toEqual([])
  })
  it('requires a real Russian README and reciprocal language links', () => {
    expect(documentationLanguageProblems(pair.slice(0, 1)).join('\n')).toContain('Russian project README is missing')
    expect(documentationLanguageProblems([{ path: 'README.md', content: english }, { path: 'README.ru.md', content: english.replace('[Русский](README.ru.md)', '[English](README.md)') }]).join('\n')).toContain('expected Russian prose')
    expect(documentationLanguageProblems(pair.map(source => ({ ...source, content: source.content.replace(/\[[^\]]+\]\([^)]*\)/u, '') }))).join('\n')).toContain('language-switch link')
    expect(documentationLanguageProblems([{ path: 'README.md', content: english.replace('# Project', 'Project') }, pair[1]!]).join('\n')).toContain('expected a project title heading')
  })
  it('discovers future source paths but excludes dependencies, build outputs, fixtures and sealed archives', () => {
    const root = mkdtempSync(join(tmpdir(), 'alakai-doc-language-'))
    temporary.push(root)
    const write = (path: string, content: string): void => {
      const absolute = join(root, path)
      mkdirSync(join(absolute, '..'), { recursive: true })
      writeFileSync(absolute, content)
    }
    for (const source of pair) write(source.path, source.content)
    for (const path of ['vendor/example/README.zh.md', 'node_modules/example/README.zh.md', '.agents/notes/archived/process/note.zh.md', 'website/.generated/page.zh.md', 'scripts/fixtures/example.zh.md']) write(path, '')
    expect(repositoryDocumentationLanguageProblems(root)).toEqual([])
    write('future/docs/README.zh.md', '# 不支持\n')
    expect(repositoryDocumentationLanguageProblems(root).join('\n')).toContain('future/docs/README.zh.md: unsupported')
  })
})
