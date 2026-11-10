/** Real Web composition and Codex device login; only the issuer's HTTP responses are replaced. */
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium, type Browser, type Locator, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed, vi } from 'vitest'
import { credentialKey } from '@alakai-harness/alakai-credentials'
import { compareOrRefreshGolden, launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold } from './scaffold.ts'
import { openSettings } from './support.ts'

const KEY = credentialKey('llm-pi-ai', 'openai-codex')
const SHOTS = resolve('.ui-review/provider-authorization')
const EXPECTED = resolve('apps/web/tests/expected/provider-authorization')

describe('provider OAuth in the assembled Models page', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let restoreFetch: (() => void) | undefined
  let requestedSignal: AbortSignal | undefined
  let reply: ((response: Response) => void) | undefined
  let calls = 0

  beforeAll(async () => {
    const originalFetch = globalThis.fetch
    const requests = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = new URL(input instanceof Request ? input.url : input.toString())
      if (url.origin !== 'https://auth.openai.com') return originalFetch(input, init)
      if (url.pathname === '/api/accounts/deviceauth/usercode') {
        calls++
        return Promise.resolve(Response.json({ device_auth_id: `fixture-${calls}`, user_code: 'DISPLAY-CODE', interval: 1 }))
      }
      if (url.pathname === '/api/accounts/deviceauth/token') {
        const signal = init?.signal
        if (signal === undefined || signal === null) throw new Error('Device polling must be cancellable')
        requestedSignal = signal
        const pending = Promise.withResolvers<Response>()
        reply = pending.resolve
        const abort = (): void => { pending.reject(new DOMException('Issuer request cancelled', 'AbortError')) }
        signal.addEventListener('abort', abort, { once: true })
        return pending.promise.finally(() => {
          signal.removeEventListener('abort', abort)
          if (reply === pending.resolve) reply = undefined
        })
      }
      if (url.pathname === '/oauth/token') {
        const payload = Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'fixture-account' } })).toString('base64')
        return Promise.resolve(Response.json({ access_token: `private-access-token.${payload}.signature`,
          refresh_token: 'private-refresh-token', expires_in: 3600 }))
      }
      throw new Error('Unexpected issuer endpoint')
    })
    restoreFetch = () => { requests.mockRestore() }
    scaffold = await launchWebScaffold({})
    await scaffold.ctx.settings.update('llm-pi-ai', { providers: { 'openai-codex': {} } })
    await vi.waitFor(() => {
      expect(scaffold.ctx.llm.listProviders().some(provider => provider.id === 'openai-codex')).toBe(true)
    }, { timeout: 15_000 })
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { width: 1100, height: 850 }, locale: 'en-US' })
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await openSettings(page, 'en')
    await page.getByRole('button', { name: 'Models', exact: true }).click()
    await page.getByRole('button', { name: 'Sign in with ChatGPT', exact: true }).waitFor()
    await Promise.all([mkdir(SHOTS, { recursive: true }), mkdir(EXPECTED, { recursive: true })])
  }, 120_000)

  afterAll(async () => {
    try { await browser?.close() } finally {
      try { await scaffold?.close() } finally { restoreFetch?.() }
    }
  })

  async function assertFooter(dialog: Locator, labels: string[]) {
    const geometry = await Promise.all(labels.map(label => dialog.getByRole('button', { name: label, exact: true }).last()
      .evaluate((element) => {
        const button = element.getBoundingClientRect()
        const group = element.parentElement!.getBoundingClientRect()
        return { left: button.left, right: button.right, top: button.top, width: button.width,
          groupLeft: group.left, groupRight: group.right }
      })))
    const first = geometry[0]!
    expect(Math.abs(first.left - first.groupLeft)).toBeLessThan(1)
    expect(Math.abs(geometry.at(-1)!.right - first.groupRight)).toBeLessThan(1)
    for (const button of geometry) {
      expect(Math.abs(button.width - first.width)).toBeLessThan(1)
      expect(Math.abs(button.top - first.top)).toBeLessThan(1)
    }
  }

  async function begin(capture = false) {
    await page.getByRole('button', { name: 'Sign in with ChatGPT', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Sign in with ChatGPT', exact: true })
    const method = dialog.getByRole('combobox', { name: 'Select OpenAI Codex login method:' })
    await method.waitFor()
    if (capture) {
      await assertFooter(dialog, ['Cancel', 'Continue'])
      await compareOrRefreshGolden(resolve(EXPECTED, 'method.expected.md'), await dialog.ariaSnapshot(), webSnapshotMode())
      await method.focus()
      await page.screenshot({ path: resolve(SHOTS, 'method-wide.png') })
      await page.setViewportSize({ width: 390, height: 844 })
      await assertFooter(dialog, ['Cancel', 'Continue'])
      expect(await method.evaluate(element => element === document.activeElement)).toBe(true)
      await page.screenshot({ path: resolve(SHOTS, 'method-narrow.png') })
      await page.setViewportSize({ width: 1100, height: 850 })
    }
    await method.selectOption('device_code')
    await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
    await dialog.getByRole('link', { name: 'Open sign-in page' }).waitFor()
    return dialog
  }

  it('opens, cancels, retries and commits sign-in without a model request or a secret in the page', async () => {
    onTestFailed(async () => { await page.screenshot({ path: resolve(SHOTS, 'failed-test.png') }) })
    const consoleErrors = watchConsole(page)
    let dialog = await begin(true)
    expect(await dialog.getByRole('link').getAttribute('href')).toBe('https://auth.openai.com/codex/device')
    await expect.poll(() => reply !== undefined).toBe(true)
    await compareOrRefreshGolden(resolve(EXPECTED, 'waiting.expected.md'), await dialog.ariaSnapshot(), webSnapshotMode())
    await page.screenshot({ path: resolve(SHOTS, 'waiting-wide.png') })
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: resolve(SHOTS, 'waiting-narrow.png') })
    await page.keyboard.press('Escape')
    await expect.poll(() => requestedSignal?.aborted).toBe(true)
    await expect.poll(() => scaffold.ctx.authorization.describe(KEY)?.inFlight).toBe(false)
    expect((await scaffold.ctx.credentials.describeRecord(KEY)).configured).toBe(false)
    await expect.poll(() => page.getByRole('button', { name: 'Sign in with ChatGPT', exact: true })
      .evaluate(element => element === document.activeElement)).toBe(true)

    await page.setViewportSize({ width: 1100, height: 850 })
    await page.getByRole('button', { name: 'General', exact: true }).click()
    await page.getByRole('button', { name: 'Dark', exact: true }).click()
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(true)
    await page.getByRole('button', { name: 'Models', exact: true }).click()
    dialog = await begin()
    await page.screenshot({ path: resolve(SHOTS, 'waiting-dark.png') })
    await expect.poll(() => reply !== undefined).toBe(true)
    reply?.(new Response('private-provider-diagnostic', { status: 500 }))
    await dialog.getByRole('alert').waitFor()
    await assertFooter(dialog, ['Close', 'Retry'])
    await page.screenshot({ path: resolve(SHOTS, 'failed-dark.png') })
    await page.setViewportSize({ width: 390, height: 844 })
    await assertFooter(dialog, ['Close', 'Retry'])
    await page.screenshot({ path: resolve(SHOTS, 'failed-narrow-dark.png') })
    await page.setViewportSize({ width: 1100, height: 850 })
    expect(await dialog.textContent()).not.toContain('private-provider-diagnostic')
    await compareOrRefreshGolden(resolve(EXPECTED, 'failed.expected.md'), await dialog.ariaSnapshot(), webSnapshotMode())
    await dialog.getByRole('button', { name: 'Retry', exact: true }).click()
    await dialog.getByRole('combobox', { name: 'Select OpenAI Codex login method:' }).selectOption('device_code')
    await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect.poll(() => reply !== undefined).toBe(true)
    reply?.(Response.json({ authorization_code: 'approved', code_verifier: 'fixture-verifier' }))
    await dialog.getByRole('status').waitFor()
    await assertFooter(dialog, ['Close'])
    await compareOrRefreshGolden(resolve(EXPECTED, 'succeeded.expected.md'), await dialog.ariaSnapshot(), webSnapshotMode())
    await page.screenshot({ path: resolve(SHOTS, 'succeeded-wide.png') })
    expect((await scaffold.ctx.credentials.describeRecord(KEY)).configured).toBe(true)
    expect(await page.locator('body').textContent()).not.toMatch(/private-access-token|private-refresh-token/)
    expect(calls).toBe(3)
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
    await page.getByText('Signed in', { exact: true }).waitFor()
    expect(await page.getByRole('button', { name: 'Sign in with ChatGPT', exact: true }).count()).toBe(0)
    await page.setViewportSize({ width: 390, height: 844 })
    const row = page.getByRole('listitem').filter({ has: page.getByText('openai-codex', { exact: true }) })
    await compareOrRefreshGolden(resolve(EXPECTED, 'signed-in.expected.md'), await row.ariaSnapshot(), webSnapshotMode())
    expect(await row.evaluate((element) => {
      const bounds = element.getBoundingClientRect()
      return [...element.querySelectorAll('button')].every((button) => {
        const rect = button.getBoundingClientRect()
        return rect.left >= bounds.left && rect.right <= bounds.right && button.scrollHeight <= button.clientHeight
      })
    })).toBe(true)
    await page.screenshot({ path: resolve(SHOTS, 'signed-in-narrow-dark.png') })
    expect(consoleErrors.pageErrors).toEqual([])
    expect(consoleErrors.warnings).toEqual([])
  })
})
