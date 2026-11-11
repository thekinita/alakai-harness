/** Validate the English documentation corpus and its supported Russian entry page. */

import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseMarkdown, visitMarkdown } from './markdown.ts'

/** Dependency, generated, fixture and sealed historical trees are not maintained translations. */
export const DOCUMENTATION_LANGUAGE_EXCLUDES = [
  'vendor/**', '**/node_modules/**', '**/lib/**', '**/dist/**', '**/coverage/**',
  '**/.cache/**', '**/.generated/**', '**/.dist/**', '**/.pnpm-store/**',
  '**/.sessions/**', '**/.storages/**', '**/tmp/**', '**/dist-exe/**',
  '**/__pycache__/**', '**/.pytest_cache/**', '**/.doc-typecheck-*/**', '**/.node-next-types-*/**',
  '.artifacts/**', '.agents/notes/archived/**', 'scripts/fixtures/**', 'snapshots/**',
  '**/tests/fixtures/**', '**/tests/expected/**',
  'python/sdk-runtime/src/alakai_harness_runtime/runtime/**',
]

/** One maintained source path and its complete Markdown or retired pairing record. */
export interface DocumentationLanguageSource {
  readonly path: string
  readonly content: string
}

function inspectReadme(content: string, counterpart: string): { title: boolean; backlink: boolean; prose: string } {
  const result = { title: false, backlink: false, prose: '' }
  visitMarkdown(parseMarkdown(content), (node) => {
    if (node.type === 'heading' && node.depth === 1) result.title = true
    if (node.type === 'link') {
      if (node.url === counterpart || node.url === `./${counterpart}`) result.backlink = true
      return false
    }
    if (node.type === 'text') result.prose += node.value + ' '
  })
  return result
}

/**
 * Check supported filenames, real README content, and reciprocal language links.
 * English technical pages need no translated sibling or hash sidecar.
 * @param sources - Maintained repository documents, excluding dependency and sealed trees.
 * @returns Actionable diagnostics; an empty array means the language policy is satisfied.
 */
export function documentationLanguageProblems(sources: readonly DocumentationLanguageSource[]): string[] {
  const problems: string[] = []
  for (const { path } of sources) {
    if (path.endsWith('.i18n.yaml')) problems.push(`${path}: retired translation sidecars must not exist in maintained sources`)
    if (/\.(?:zh(?:-[a-z]+)?|ja|es|fr|de|pt)\.md$/iu.test(path)) {
      problems.push(`${path}: unsupported documentation language; keep the English source`)
    }
  }
  for (const [path, counterpart, russian] of [
    ['README.md', 'README.ru.md', false], ['README.ru.md', 'README.md', true],
  ] as const) {
    const source = sources.find(source => source.path === path)
    if (source === undefined) {
      problems.push(`${path}: required ${russian ? 'Russian' : 'English'} project README is missing`)
      continue
    }
    const { title, backlink, prose } = inspectReadme(source.content, counterpart)
    if (!title) problems.push(`${path}: expected a project title heading`)
    if (!backlink) problems.push(`${path}: add a language-switch link to ${counterpart}`)
    if (russian && !/[А-Яа-яЁё]{3}/u.test(prose)) problems.push(`${path}: expected Russian prose, not an English copy or placeholder`)
    if (!russian && !/[A-Za-z]{3}/u.test(prose)) problems.push(`${path}: expected English prose`)
    if (prose.trim().length < 100) problems.push(`${path}: expected a translated project page, not an empty placeholder`)
  }
  return problems
}

/**
 * Discover and validate maintained source documentation on disk.
 * @param root - Absolute repository or isolated test-fixture root.
 * @returns Language-policy diagnostics without modifying files.
 */
export function repositoryDocumentationLanguageProblems(root: string): string[] {
  const files = [...new Set(globSync(['**/*.md', '**/*.i18n.yaml', '.agents/**/*.md', '.agents/**/*.i18n.yaml'], {
    cwd: root, exclude: DOCUMENTATION_LANGUAGE_EXCLUDES,
  }).map(file => file.replaceAll('\\', '/')))]
  return documentationLanguageProblems(files.map(path => ({ path, content: readFileSync(resolve(root, path), 'utf8') })))
}
