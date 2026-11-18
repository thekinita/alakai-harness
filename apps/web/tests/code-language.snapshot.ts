/** Recorded read metadata and the file preview share syntax highlighting while CSV defaults to Spreadsheet. */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import {
  captureStableAria, compareOrRefreshGolden, fixtureUserPrompts, launchWebScaffold,
  recordFixture, watchConsole, webSnapshotMode,
} from './scaffold.ts'
import { connectFreshWorkspace, expandTurnProcesses, newEnglishPage } from './support.ts'

const DIR = fileURLToPath(new URL('../../../snapshots/web/code-language', import.meta.url))
const FIXTURE = join(DIR, 'session.v4.jsonl')
const MODE = webSnapshotMode()
const FILES = [
  { name: 'sample.pyi', lang: 'py', previewLang: 'python', text: 'from typing import Protocol\n\nclass Greeter(Protocol):\n    def greet(self, name: str) -> str: ...\n' },
  { name: 'deploy.ps1', lang: 'ps1', previewLang: 'powershell', text: 'param([string]$Name = "World")\nWrite-Host "Hello, $Name"\n' },
  { name: 'table.csv', lang: 'csv', previewLang: 'csv', text: 'name,count\napples,12\npears,7\n' },
] as const

it('replays highlighted Python stubs, PowerShell and CSV reads with their document previews', async () => {
  const prompt = MODE === 'record'
    ? 'Use the read tool exactly once per file to read sample.pyi, deploy.ps1 and table.csv in the current directory. Use these relative paths. Do not run commands or change files. Then reply exactly: Read all three files.'
    : fixtureUserPrompts(await readFile(FIXTURE, 'utf8'))[0]!
  const scaffold = await launchWebScaffold({
    ...(MODE === 'record' ? {} : { replayFixture: FIXTURE }),
    ...(process.platform === 'win32' ? { extraOverlayPath: fileURLToPath(new URL('./code-language-windows.overlay.yml', import.meta.url)) } : {}),
    compareReplaySession: true,
  })
  onTestFinished(() => scaffold.close())
  let browser: Browser | undefined
  try {
    const cwd = join(scaffold.workspaceCwd, 'workspace')
    await mkdir(cwd, { recursive: true })
    await Promise.all(FILES.map(file => writeFile(join(cwd, file.name), file.text)))
    browser = await chromium.launch()
    const page = await newEnglishPage(browser)
    const tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
    const settled = scaffold.whenTurnSettled()
    const input = page.locator('[data-composer-input]').first()
    await input.fill(prompt)
    await input.press('Enter')
    const sessionId = await settled
    const session = scaffold.ctx.agents.get(sessionId)?.session
    if (session === undefined) throw new Error('read turn has no Session')
    const reads = session.snapshotEvents().flatMap(event => event.type === 'tool/result' ? [event.data.meta] : [])
    expect(reads).toHaveLength(FILES.length)
    for (const file of FILES) {
      expect(reads).toContainEqual(expect.objectContaining({ path: join(cwd, file.name), lang: file.lang }))
      expect(await readFile(join(cwd, file.name), 'utf8')).toBe(file.text)
    }
    if (MODE === 'record') await recordFixture(scaffold, sessionId, FIXTURE)

    await expandTurnProcesses(page)
    await page.locator('[data-sidebar-right-expand]').click()
    await page.locator('[data-sidebar-right-guide-entry="files"]').click()
    const toggle = page.locator('[data-files-navigator-toggle]:visible')
    const preview = page.locator('[data-textpreview-url]')
    const snapshots: string[] = []
    for (const file of FILES) {
      const readSelector = `[data-tool="read"]:has-text("${file.name}")`
      const read = page.locator(readSelector)
      const disclosure = read.locator('[data-disclosure-row][role="button"]')
      await disclosure.press('Enter')
      await read.locator('[data-read]').scrollIntoViewIfNeeded()
      await expect.poll(() => read.locator('[data-read] span[style*="color:"]').count()).toBeGreaterThan(0)
      expect(await read.getByText(file.lang, { exact: true }).count()).toBe(1)
      const sprite = await disclosure.locator('svg[data-icon="dsw-icon-chevron-up-outline-regular"]').evaluate((icon) => {
        const use = icon.querySelector('use')
        if (use === null) throw new Error('The expanded read has no sprite reference')
        const bounds = use.getBBox()
        return { id: icon.getAttribute('data-icon'), decorative: icon.getAttribute('aria-hidden') === 'true',
          rendered: bounds.width > 0 && bounds.height > 0 }
      })
      snapshots.push(`## Read ${file.name}\n\n${await captureStableAria(page, readSelector, scaffold.workspaceCwd)}\nDisclosure: ${JSON.stringify(sprite)}`)
      const captureDir = process.env.ALAKAI_P04_CAPTURE_DIR
      if (captureDir && file.name === 'sample.pyi') {
        await mkdir(captureDir, { recursive: true })
        await page.screenshot({ path: join(captureDir, 'recorded-read-expanded.png'), animations: 'disabled' })
      }
      // The first file replaces the files page; later ones open from the pane's navigator.
      // The files page always shows its tree and draws no toggle.
      if (await toggle.count() > 0 && await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
      await page.locator('[data-files-navigator]:visible [data-files-entry="file"]').getByRole('button', { name: file.name, exact: true }).click()
      const viewer = preview.locator('[data-document-viewer-menu]')
      if (file.name === 'table.csv') {
        await expect.poll(() => viewer.innerText()).toBe('Spreadsheet')
        await preview.locator('[data-excel-preview] canvas').first().waitFor()
        await viewer.press('Enter')
        const menu = page.getByRole('menu').filter({ has: page.getByRole('menuitem', { name: 'Code', exact: true }) })
        await menu.waitFor()
        await page.keyboard.press('Escape')
        await menu.waitFor({ state: 'hidden' })
        await expect.poll(() => viewer.evaluate(element => element === document.activeElement)).toBe(true)
        await viewer.press('Enter')
        await page.getByRole('menuitem', { name: 'Code', exact: true }).click()
      }
      await expect.poll(() => preview.locator('[data-code-preview] .shiki span[style*="color:"]').count()).toBeGreaterThan(0)
      expect(await preview.getByText(file.previewLang, { exact: true }).count()).toBe(1)
      snapshots.push(`## Preview ${file.name}\n\n${await captureStableAria(page, '[data-code-preview]', scaffold.workspaceCwd)}`)
      await disclosure.press('Space')
    }
    if (MODE !== 'record') await compareOrRefreshGolden(join(DIR, 'ui.expected.md'), snapshots.join('\n\n'), MODE)
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  } finally {
    await browser?.close()
  }
})

it('rejects commands in the Windows read-only replay runner', async () => {
  const source = "process.stderr.write('code-language: execution disabled'); process.exit(97)"
  const overlay = await readFile(fileURLToPath(new URL('./code-language-windows.overlay.yml', import.meta.url)), 'utf8')
  expect(overlay).toContain(`- "${source}"`)
  expect(overlay).toContain(`- "${source}"\n      - --`)
  const runner = spawnSync(process.execPath, [
    '-e', source,
    '--', '--ro-bind', '/source', '/destination', '--', process.execPath, '-e', "process.stdout.write('unexpected execution')",
  ], { encoding: 'utf8' })
  expect(runner.status).toBe(97)
  expect(runner.stderr).toBe('code-language: execution disabled')
  expect(runner.stdout).toBe('')
})
