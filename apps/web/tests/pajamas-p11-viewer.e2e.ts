/** View and write seats in the separate LiveShare browser entry served through a local Relay. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import type {} from '../../../packages/experimental/liveshare/src/index.ts'
import { writeOwnerCredential, writeOwnerState } from '../../../packages/experimental/liveshare/tests/owner-identity-fixture.ts'
import { captureP11 } from './p11-evidence.ts'
import { P11_VIEWER_ACTOR, startP11ViewerRelay } from './p11-liveshare-relay.ts'
import { launchWebScaffold, seedSession, watchConsole } from './scaffold.ts'
import { revealNavigationDrawer } from './support.ts'

const liveshare = fileURLToPath(new URL('../../../packages/experimental/liveshare', import.meta.url))
const recording = new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url)

function viewerRecording(jsonl: string): string {
  return jsonl.split('\n').map(line => {
    if (line === '') return line
    const row = JSON.parse(line) as { type: string; data?: { source?: Record<string, unknown> } }
    if (row.type !== 'user/message' || row.data?.source?.kind !== 'user') return line
    row.data.source.principal = { kind: 'share-viewer', shareId: 'retained-fixture-share', actor: P11_VIEWER_ACTOR }
    return JSON.stringify(row)
  }).join('\n')
}

it('opens the authorized viewer on its Relay origin and states the share tier and connection outcomes', async () => {
  const relay = await startP11ViewerRelay()
  const resources: { scaffold?: Awaited<ReturnType<typeof launchWebScaffold>>; browser?: Awaited<ReturnType<typeof chromium.launch>>; root?: string } = {}
  onTestFinished(async () => {
    try { await resources.browser?.close() } finally {
      try { await resources.scaffold?.close() } finally {
        try { await relay.close() } finally {
          if (resources.root !== undefined) await rm(resources.root, { recursive: true, force: true })
        }
      }
    }
  })
  const root = await mkdtemp(join(tmpdir(), 'alakai-p11-viewer-'))
  resources.root = root
  const ownerStateFile = writeOwnerState(join(root, 'owner-shares.json'), relay.origin)
  const ownerCredentialFile = writeOwnerCredential(ownerStateFile, relay.origin)
  const overlay = join(root, 'owner.patch.yml')
  await writeFile(overlay, JSON.stringify([{ id: 'liveshare-share-host', config: { ownerStateFile, ownerCredentialFile, allowedSubjectIds: [] } }]))
  const scaffold = await launchWebScaffold({
    extraOverlayPath: overlay,
    profile: { packages: [{ dir: liveshare, enabled: true }], hmr: false },
  })
  resources.scaffold = scaffold
  const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'Viewer fixture workspace')
  const fixture = viewerRecording(await readFile(recording, 'utf8'))
  const browser = await chromium.launch()
  resources.browser = browser

  for (const mode of ['view', 'write'] as const) {
    const source = await seedSession(scaffold, fixture, `p11-viewer-${mode}`)
    await workspace.attachSession(source)
    const share = await scaffold.ctx.liveshareShares.create({ sessionId: source, sessionMode: mode, allowsFork: mode === 'write' })
    expect(new URL(share.link).origin).toBe(relay.origin)
    expect(new URL(scaffold.authenticatedUrl).origin).not.toBe(relay.origin)
    const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 }, colorScheme: 'light' })
    try {
      const log = watchConsole(page)
      const response = await page.goto(share.link)
      expect(response?.status()).toBe(200)
      await page.getByText('LiveShare', { exact: true }).waitFor()
      await page.getByText(/Fixture owner/).first().waitFor()
      await page.locator(`[data-row-key=${JSON.stringify(`session:${source}`)}]`).waitFor()
      expect(await page.getByRole('button', { name: 'Add workspace', exact: true }).count()).toBe(0)
      expect(await page.getByRole('button', { name: 'Cordis plugins', exact: true }).count()).toBe(0)
      const permission = page.locator('[data-liveshare-viewer-seat="permission"]')
      await permission.getByText(mode === 'view' ? 'Read only' : 'Workspace write', { exact: true }).waitFor()
      expect(await permission.getAttribute('aria-disabled')).toBe('true')
      await page.locator('[data-liveshare-viewer-seat="model"]').waitFor()
      await page.locator('[data-liveshare-origin="viewer"]').filter({ hasText: 'From a shared session [Fixture viewer]' }).waitFor()
      await captureP11(page, `liveshare-viewer-${mode}-en-wide-light.png`)
      expect(log.pageErrors).toEqual([])

      const refusal = await relay.forward(share.shareId, {
        op: 'call', path: '/api/settings/describe',
        body: { type: 'client-request', rpcId: 'p11-viewer-settings-denied', method: 'settings/describe', payload: { args: {} } },
      })
      expect(refusal.body).toMatchObject({ result: { ok: false, error: { code: 'remote-access/denied' } } })

      const branch = page.getByRole('button', { name: 'Branch into a new conversation', exact: true })
      if (mode === 'view') {
        expect(await branch.count()).toBe(0)
        continue
      }
      const attachment = 'viewer-fixture-note.txt'
      await page.locator('input[type="file"]').first().setInputFiles({
        name: attachment, mimeType: 'text/plain', buffer: Buffer.from('Viewer fixture attachment'),
      })
      await page.getByTitle(attachment, { exact: true }).waitFor()
      await captureP11(page, 'liveshare-viewer-upload-en-wide-light.png')
      const narrow = await browser.newPage({ locale: 'ru-RU', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark' })
      try {
        await narrow.goto(share.link)
        await revealNavigationDrawer(narrow, 'ru')
        await narrow.getByText('LiveShare', { exact: true }).waitFor()
        expect(await narrow.locator('html').evaluate(element => element.scrollWidth)).toBe(390)
        await captureP11(narrow, 'liveshare-viewer-ru-390-dark.png')
      } finally {
        await narrow.close()
      }

      for (const [state, message, action] of [
        ['offline', /owner is offline/i, 'Retry'],
        ['expired', /share expired/i, 'Back to shares'],
        ['stopped', /owner stopped this share/i, 'Back to shares'],
        ['login', /sign-in expired/i, 'Sign in'],
      ] as const) {
        relay.setAvailability(state)
        await page.goto(share.link)
        const status = page.getByRole('status').filter({ hasText: message })
        await status.waitFor()
        const button = status.getByRole('button', { name: action })
        await button.focus()
        expect(await button.evaluate(element => element === document.activeElement)).toBe(true)
        await captureP11(page, `liveshare-viewer-${state}-en-wide-light.png`)
        if (state === 'offline') {
          relay.setAvailability('ready')
          await button.press('Enter')
          await status.waitFor({ state: 'hidden' })
          await permission.getByText('Workspace write', { exact: true }).waitFor()
        } else if (state === 'login') {
          await button.press('Enter')
          await page.getByRole('button', { name: 'Sign in as fixture viewer' }).click()
          await permission.getByText('Workspace write', { exact: true }).waitFor()
          await status.waitFor({ state: 'hidden' })
        } else {
          await button.press('Enter')
          await page.getByRole('heading', { name: 'Shared sessions' }).waitFor()
        }
      }
      await branch.last().click()
      const lineage = page.locator('[data-liveshare-fork-marker]')
      await lineage.waitFor()
      await page.getByRole('button', { name: 'Send message', exact: true }).waitFor()
      const sourceRow = page.locator(`[data-row-key=${JSON.stringify(`session:${source}`)}]`)
      const childRow = page.locator('[role="treeitem"]').filter({ has: lineage })
      await expect.poll(() => childRow.getAttribute('aria-selected')).toBe('true')
      await captureP11(page, 'liveshare-viewer-fork-en-wide-light.png')
      await sourceRow.click()
      await expect.poll(() => sourceRow.getAttribute('aria-selected')).toBe('true')
      await childRow.click()
      await expect.poll(() => childRow.getAttribute('aria-selected')).toBe('true')
    } catch (error) {
      await captureP11(page, `liveshare-viewer-${mode}-failure.png`)
      throw error
    } finally {
      relay.setAvailability('ready')
      await page.close()
    }
  }
}, 150_000)
