/** Opt-in owner controls shown by the built Web profile. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import type {} from '../../../packages/experimental/liveshare/src/index.ts'
import { identityRelayWith, writeOwnerState } from '../../../packages/experimental/liveshare/tests/owner-identity-fixture.ts'
import { launchWebScaffold, seedSession } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, RU_BROWSER_LOCALE } from './support.ts'

const picker = fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url))
const controls = fileURLToPath(new URL('./fixtures/p10-mod-controls.patch.yml', import.meta.url))
const mods = fileURLToPath(new URL('../../../packages/experimental/claude-code-mods/package.json', import.meta.url))
const modClient = fileURLToPath(new URL('../../../packages/experimental/client-ui-claude-code-mods/package.json', import.meta.url))
const liveshare = fileURLToPath(new URL('../../../packages/experimental/liveshare', import.meta.url))
const recording = new URL('../../../snapshots/web/fresh-round-trip/session.v4.jsonl', import.meta.url)

async function capture(page: Page, filename: string): Promise<void> {
  const directory = process.env.ALAKAI_P10_CAPTURE_DIR
  if (directory !== undefined) await page.screenshot({ path: join(directory, filename), animations: 'disabled' })
}

it('renders optional Claude Code controls, redraws after a throwing action, and displays an injected RPC refusal', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: [picker, controls], extraInstallAnchors: [mods, modClient] })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  await page.goto(scaffold.authenticatedUrl)
  await connectFreshWorkspace(page, scaffold.workspaceCwd)
  await page.setViewportSize({ width: 390, height: 844 })
  const band = page.getByRole('group', { name: 'Claude Code mods', exact: true })
  await band.getByText('Fixture ready', { exact: true }).waitFor()
  await band.getByRole('button', { name: 'Update fixture', exact: true }).press('Enter')
  await band.getByText('Fixture action received', { exact: true }).waitFor()
  await page.route('**/api/claudeCodeMods/pressBand', async route => {
    const { rpcId } = route.request().postDataJSON() as { rpcId: string }
    await route.fulfill({ json: {
      type: 'server-response', rpcId,
      result: { ok: false, error: { code: 'gateway/internal', message: 'Synthetic mod refusal', details: {} } },
    } })
  }, { times: 1 })
  await band.getByRole('button', { name: 'Refuse fixture', exact: true }).click()
  await band.getByRole('status').filter({ hasText: 'Synthetic mod refusal' }).waitFor()
  expect(await page.locator('html').evaluate(node => node.scrollWidth)).toBe(390)
  await capture(page, 'claude-controls-en-390-light.png')
  await band.getByRole('button', { name: 'Refuse fixture', exact: true }).click()
  await band.getByText('Fixture redrawn after refusal', { exact: true }).waitFor()
  const entry = [...scaffold.ctx.loader.entries()].find(row => row.options.id === 'client-ui-claude-code-mods')!
  await entry.update({ disabled: true })
  await band.waitFor({ state: 'detached' })
  await page.locator('[data-composer-input]').waitFor()
}, 120_000)

it('signs in and manages an optional LiveShare from the owner browser', async () => {
  const relay = await identityRelayWith({ browserLogin: true })
  onTestFinished(() => relay.close())
  const root = await mkdtemp(join(tmpdir(), 'alakai-p10-liveshare-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const ownerStateFile = writeOwnerState(join(root, 'owner-shares.json'), relay.relayUrl)
  const ownerCredentialFile = join(root, 'owner-credential.json')
  const overlay = join(root, 'owner.patch.yml')
  await writeFile(overlay, [
    '- id: liveshare-share-host',
    '  config:',
    `    ownerStateFile: ${JSON.stringify(ownerStateFile)}`,
    `    ownerCredentialFile: ${JSON.stringify(ownerCredentialFile)}`,
    '    allowedSubjectIds: []',
    '',
  ].join('\n'))
  const scaffold = await launchWebScaffold({
    extraOverlayPath: overlay,
    profile: { packages: [{ dir: liveshare, enabled: true }], hmr: false },
  })
  onTestFinished(() => scaffold.close())
  const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'Sharing fixture')
  const session = await seedSession(scaffold, await readFile(recording, 'utf8'), 'p10-owner-share')
  await workspace.attachSession(session)
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  const url = new URL(scaffold.authenticatedUrl)
  url.searchParams.set('session', session)
  await page.addInitScript(workspaceId => {
    localStorage.setItem('alakai.workspace.current', JSON.stringify({ workspaceId }))
  }, workspace.id)
  await page.goto(url.href)
  const share = page.getByRole('button', { name: 'Share', exact: true })
  await share.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Share session', exact: true })
  await dialog.waitFor()
  await dialog.getByRole('textbox', { name: 'Share service address', exact: true }).waitFor()
  await capture(page, 'liveshare-owner-en-wide-light.png')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await expect.poll(() => share.evaluate(node => node === document.activeElement)).toBe(true)

  await share.press('Enter')
  const create = dialog.getByRole('button', { name: 'Create share', exact: true })
  const signIn = dialog.getByRole('button', { name: 'Sign in', exact: true })
  await expect.poll(() => signIn.isEnabled(), { timeout: 15_000 }).toBe(true)
  expect(await create.isEnabled()).toBe(false)
  expect(relay.upgrades).toHaveLength(0)
  const popupOpened = page.waitForEvent('popup')
  await signIn.click()
  const popup = await popupOpened
  await popup.getByRole('button', { name: 'Sign in as fixture owner', exact: true }).click()
  await dialog.getByText('Fixture owner', { exact: true }).waitFor()
  await dialog.getByText('Signed in; this host can publish shares.', { exact: true }).waitFor()
  expect(JSON.parse(await readFile(ownerCredentialFile, 'utf8')) as object).toMatchObject({
    relay: relay.relayUrl, subjectId: 'fixture-owner',
  })

  const readOnly = dialog.getByRole('tab', { name: 'Read only', exact: true })
  const writable = dialog.getByRole('tab', { name: 'Workspace write', exact: true })
  const fork = dialog.getByRole('switch', { name: 'Allow viewers to fork the session', exact: true })
  expect(await readOnly.getAttribute('aria-selected')).toBe('true')
  expect(await fork.getAttribute('aria-checked')).toBe('false')
  await writable.click()
  await fork.click()
  await create.click()
  const linkField = dialog.getByRole('textbox', { name: 'Share link', exact: true })
  await linkField.waitFor()
  const link = new URL(await linkField.inputValue())
  const shareId = link.searchParams.get('shareId')
  expect(link.origin).toBe(relay.relayUrl)
  if (shareId === null || shareId === '') throw new Error('Owner share link is missing its share ID')
  const latestRegistration = (): URLSearchParams | undefined =>
    relay.upgrades.findLast(upgrade => upgrade.get('shareId') === shareId)
  expect(latestRegistration()?.get('sessionMode')).toBe('write')
  expect(latestRegistration()?.get('allowsFork')).toBe('1')
  expect(await scaffold.ctx.liveshareShares.list()).toMatchObject({
    shares: [{ shareId, sessionId: session, sessionMode: 'write', allowsFork: true }],
  })

  // The owner UI can clear an existing deadline. Give it one through the real service first.
  const { expiresAt } = await scaffold.ctx.liveshareShares.updatePermissions({ shareId, ttlMinutes: 60 })
  if (expiresAt === undefined) throw new Error('Owner service did not return the share expiry')
  await expect.poll(() => latestRegistration()?.get('expiresAt'), { timeout: 15_000 }).toBe(expiresAt)
  await dialog.getByText(`Until ${expiresAt.slice(0, 10)}`, { exact: true }).waitFor()
  await capture(page, 'liveshare-owner-expiry-en-wide-light.png')
  if (process.env.ALAKAI_P10_CAPTURE_DIR !== undefined) {
    const compact = await browser.newPage({
      locale: RU_BROWSER_LOCALE, viewport: { width: 390, height: 844 }, colorScheme: 'dark', hasTouch: true,
    })
    try {
      await compact.addInitScript(workspaceId => {
        localStorage.setItem('alakai.workspace.current', JSON.stringify({ workspaceId }))
      }, workspace.id)
      await compact.goto(url.href)
      await compact.getByRole('button', { name: 'Поделиться', exact: true }).tap()
      const compactDialog = compact.getByRole('dialog', { name: 'Поделиться сеансом', exact: true })
      const compactExpiry = compactDialog.getByText(`До ${expiresAt.slice(0, 10)}`, { exact: true })
      await compactExpiry.scrollIntoViewIfNeeded()
      expect(await compactExpiry.isVisible()).toBe(true)
      expect(await compact.locator('html').evaluate(node => node.scrollWidth)).toBe(390)
      await capture(compact, 'liveshare-owner-expiry-ru-390-dark.png')
    } finally {
      await compact.close()
    }
  }

  await readOnly.click()
  await fork.click()
  await dialog.getByRole('button', { name: 'Never expires', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await dialog.getByText('Share permissions and plugin endpoints saved.', { exact: true }).waitFor()
  await dialog.getByText('Never', { exact: true }).waitFor()
  await expect.poll(() => latestRegistration()?.get('sessionMode'), { timeout: 15_000 }).toBe('view')
  expect(latestRegistration()?.get('expiresAt')).toBeNull()
  expect(latestRegistration()?.get('allowsFork')).toBeNull()
  const { shares } = await scaffold.ctx.liveshareShares.list()
  expect(shares).toMatchObject([{ shareId, sessionMode: 'view', allowsFork: false }])
  expect(shares[0]).not.toHaveProperty('expiresAt')

  await dialog.getByRole('button', { name: 'Manage shares', exact: true }).click()
  const manager = page.getByRole('dialog', { name: 'Share management', exact: true })
  const row = manager.getByRole('listitem')
  await row.getByRole('button', { name: 'Manage', exact: true }).click()
  await dialog.getByText('Never', { exact: true }).waitFor()
  expect(await linkField.inputValue()).toBe(link.href)
  expect(await readOnly.getAttribute('aria-selected')).toBe('true')
  expect(await fork.getAttribute('aria-checked')).toBe('false')

  await dialog.getByRole('button', { name: 'Manage shares', exact: true }).click()
  await row.getByRole('button', { name: 'Cancel share', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Stop sharing?', exact: true })
  const stop = confirm.getByRole('button', { name: 'Stop sharing', exact: true })
  await stop.waitFor()
  expect(await stop.isEnabled()).toBe(false)
  expect(relay.deletions).toEqual([])
  await confirm.getByRole('checkbox', { name: 'I understand the published link stops working immediately' }).check()
  await capture(page, 'liveshare-owner-revoke-en-wide-light.png')
  await stop.click()
  await manager.getByText('No shared sessions yet.', { exact: true }).waitFor()
  expect(relay.deletions).toEqual([shareId])
  expect(await scaffold.ctx.liveshareShares.list()).toEqual({ shares: [] })
  expect(JSON.parse(await readFile(ownerStateFile, 'utf8')) as object).toMatchObject({ shares: [] })
}, 120_000)
