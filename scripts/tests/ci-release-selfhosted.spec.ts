/** CUA helper packaging, source selection, and retained-artifact reuse. */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { load } from 'js-yaml'
import { expect, it, onTestFinished } from 'vitest'

const root = resolve(import.meta.dirname, '../..')
interface Step {
  env?: Record<string, string>
  name?: string
  uses?: string
  run?: string
  if?: string
  with?: Record<string, unknown>
}
interface Workflow {
  on: Record<string, unknown>
  permissions: Record<string, string>
  concurrency?: Record<string, unknown>
  jobs: Record<string, {
    name: string
    'runs-on': string
    steps: Step[]
    uses?: string
    if?: string
    with?: Record<string, unknown>
    needs?: string
    permissions?: Record<string, string>
    outputs?: Record<string, string>
    env?: Record<string, string>
  }>
}

function workflow(file: string): Workflow {
  return load(readFileSync(resolve(root, '.github/workflows', file), 'utf8')) as Workflow
}

// This canonical-case corpus has matching Actions/JavaScript comparison results.
// This is not an Actions interpreter: string case-folding and general coercion differ.
// Missing context properties use the Actions empty-string value.
function evaluate(expression: string, context: Record<string, string | boolean>): unknown {
  const source = expression.trim().replace(/^\$\{\{|\}\}$/g, '')
    .replace(/\b(?:github|vars|runner|inputs|needs|steps)(?:\.[a-zA-Z_][a-zA-Z_0-9-]*)+/g,
      key => JSON.stringify(context[key] ?? ''))
  return runInNewContext(source, {
    fromJSON: JSON.parse, startsWith: (value: string, prefix: string) => value.startsWith(prefix),
    cancelled: () => context['cancelled'] ?? false,
  }, { timeout: 1000 })
}

it('skips installation and signing on a helper match and exports the original producer identifiers', () => {
  const helper = workflow('cua-helper-package.yml')
  expect(helper.permissions).toEqual({ contents: 'read', actions: 'read' })
  const job = helper.jobs['package']!
  const select = job.steps.find(step => step.name === 'Find reusable CUA helper')!
  expect(select.run).toBe('node scripts/cua-helper/select-artifact.ts')
  expect(Boolean(evaluate(select.if!, {}))).toBe(false)
  expect(evaluate(select.if!, { 'inputs.reuse': true })).toBe(true)
  expect(select.env?.['CUA_BUILD_KEY']).toBe('${{ steps.build-inputs.outputs.build-key }}')
  const inputs = job.steps.find(step => step.name === 'Record CUA helper build inputs')!
  expect(inputs.run).toBe('node scripts/cua-helper/build-inputs.ts')
  expect(inputs.if).toBeUndefined()
  expect(job.steps.indexOf(inputs)).toBeLessThan(job.steps.indexOf(select))
  const expensive = job.steps.filter(step => step.uses === 'pnpm/action-setup@v5.0.0'
    || step.name === 'Install locked dependencies' || step.name === 'Build and verify notarized applications'
    || step.uses === 'actions/upload-artifact@v7.0.1')
  expect(expensive).toHaveLength(4)
  expect(job.steps.find(step => step.name === 'Install locked dependencies')?.run)
    .toBe('pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile')
  const build = job.steps.find(step => step.name === 'Build and verify notarized applications')!
  expect(build.run).toContain('node --import tsx/esm scripts/cua-helper/package.ts --out dist/cua-helper')
  expect(build.run).not.toContain('pnpm exec')
  for (const step of expensive) {
    expect(job.steps.indexOf(select)).toBeLessThan(job.steps.indexOf(step))
    expect(evaluate(step.if!, { 'steps.retained.outputs.artifact-id': '456' })).toBe(false)
    expect(evaluate(step.if!, { 'steps.retained.outputs.artifact-id': '' })).toBe(true)
  }
  expect(job.outputs).toMatchObject({
    'artifact-id': '${{ steps.retained.outputs.artifact-id || steps.upload.outputs.artifact-id }}',
    'run-id': '${{ steps.retained.outputs.run-id || github.run_id }}',
    'build-key': '${{ steps.build-inputs.outputs.build-key }}',
  })
})

it.each([
  ['refs/heads/release-candidate', 'test', true, ''],
  ['refs/tags/alakai-v1.2.3', 'production', true, ''],
  ['refs/tags/alakai-v1.2.4', 'production', false, 'Release tag must match product version'],
  ['refs/heads/master', 'invalid', false, 'Invalid preset'],
  ['refs/pull/42/merge', 'test', false, 'Select a trusted repository branch or release tag'],
  ['', 'test', false, 'Select a trusted repository branch or release tag'],
] as const)('validates the run ref %s and preset %s before dependency installation', (ref, preset, accepted, diagnostic) => {
  const directory = mkdtempSync(join(tmpdir(), 'cua-workflow-ref-'))
  onTestFinished(() => { rmSync(directory, { recursive: true, force: true }) })
  writeFileSync(join(directory, 'package.json'), JSON.stringify({ version: '1.2.3' }))
  const job = workflow('cua-helper-package.yml').jobs['package']!
  const validation = job.steps.find(step => step.name === 'Validate run ref and preset')!
  const source = /^node -e '([\s\S]+)'$/u.exec(validation.run!.trim())?.[1]
  expect(source).toBeDefined()
  const result = spawnSync(process.execPath, ['-e', source!], {
    cwd: directory, encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, GITHUB_REF: ref, ALAKAI_PACKAGING_PRESET: preset, PACKAGE_SOURCE_REF: 'refs/tags/alakai-v0.0.0' },
  })
  expect(result.error).toBeUndefined()
  expect(result.signal).toBeNull()
  expect(result.status, result.stderr).toBe(accepted ? 0 : 1)
  if (!accepted) expect(result.stderr).toContain(diagnostic)
  expect(job.steps.indexOf(validation)).toBeLessThan(job.steps.findIndex(step => step.name === 'Record CUA helper build inputs'))
})

it.each([
  [false, '', true],
  [true, '', true],
  [true, '456', false],
] as const)('builds for reuse=%s and selected artifact=%s only when required', (reuse, artifactId, build) => {
  const steps = workflow('cua-helper-package.yml').jobs['package']!.steps
  const selection = steps.find(step => step.name === 'Find reusable CUA helper')!
  expect(Boolean(evaluate(selection.if!, reuse ? { 'inputs.reuse': true } : {}))).toBe(reuse)
  for (const step of steps.filter(step => step.uses === 'pnpm/action-setup@v5.0.0'
    || step.name === 'Install locked dependencies' || step.name === 'Build and verify notarized applications'
    || step.uses === 'actions/upload-artifact@v7.0.1')) {
    expect(evaluate(step.if!, { 'steps.retained.outputs.artifact-id': artifactId })).toBe(build)
  }
})
