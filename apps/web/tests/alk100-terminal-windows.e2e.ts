/** Current Windows Web user-terminal and Agent file-read path; not strict admission. */
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, describe, expect, it } from 'vitest'
import { createUserMessage, LlmAdapter } from '@alakai-harness/alakai-llm'
import type { GenerateOptions, LlmResolvedModelInfo, StreamChunk } from '@alakai-harness/alakai-llm'
import type { Agent } from '@alakai-harness/alakai-agent'
import { textResponse, toolCallResponse } from '../../../packages/core/agent-loop/tests/mock-adapter.ts'
import { launchWebScaffold, webSnapshotMode, type WebScaffold } from './scaffold.ts'
import { connectFreshWorkspace } from './support.ts'

const PROVIDER = 'alk100-terminal-fixture'
const MODEL = 'scripted'
const OVERLAY = fileURLToPath(new URL('./alk100-terminal-windows.yml', import.meta.url))
const CALL_ID = 'alk100-read-copy'

class CaptureAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  readonly responses: StreamChunk[][] = []

  override async listModels(provider: string) { return [{ provider, id: MODEL, name: MODEL }] }
  override async resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return { provider, id: model, name: model }
  }
  override async * stream(request: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(request)
    const response = this.responses.shift()
    if (response === undefined) throw new Error('Unexpected model request')
    yield* response
  }
}

const ps = (value: string): string => `'${value.replaceAll("'", "''")}'`

describe.skipIf(process.platform !== 'win32' || webSnapshotMode() !== 'replay')('ALK-100 ordinary Windows terminal path', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let agent: Agent | undefined
  let active: Promise<void> | undefined
  let activeSettled = false
  let pageClose: Promise<void> | undefined
  const cancel = new AbortController()
  const model = new CaptureAdapter()

  async function bounded<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        work,
        new Promise<never>((_, reject) => { timer = setTimeout(() => { reject(new Error(`${label} timed out`)) }, ms) }),
      ])
    } finally { if (timer !== undefined) clearTimeout(timer) }
  }

  async function turn(owner: Agent, text: string): Promise<void> {
    cancel.signal.throwIfAborted()
    const message = createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
    await new Promise<void>((resolve, reject) => {
      let seenMessage = false
      let startedTurn: number | undefined
      const finish = (error?: Error): void => {
        off()
        cancel.signal.removeEventListener('abort', aborted)
        if (error === undefined) resolve()
        else reject(error)
      }
      const aborted = (): void => { finish(new Error('Scenario cancelled while waiting for turn')) }
      const off = scaffold.ctx.on('session/event', (session, event) => {
        if (session.id !== owner.id) return
        if (event.type === 'turn/start') startedTurn = event.data.turn
        if (startedTurn !== undefined && event.type === 'user/message' && event.data.id === message.id) seenMessage = true
        if (seenMessage && event.type === 'turn/end' && event.data.turn === startedTurn) {
          finish(event.data.reason.kind === 'completed' ? undefined : new Error(`Agent turn ended: ${event.data.reason.kind}`))
        }
      })
      cancel.signal.addEventListener('abort', aborted, { once: true })
      try { owner.followup(message) } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)))
      }
    })
    // turn/end identifies this submission; idle is only the subsequent quiescence barrier.
    await owner.whenIdle()
    cancel.signal.throwIfAborted()
  }

  afterAll(async () => {
    const errors: unknown[] = []
    let browserClose: Promise<void> | undefined
    const closeBrowser = async (): Promise<void> => {
      if (browser === undefined || browserClose !== undefined) return
      try {
        browserClose = browser.close()
        await bounded(browserClose, 10000, 'Browser close')
      } catch (error) { errors.push(error) }
    }
    cancel.abort()
    try { agent?.cancel({ kind: 'user' }) } catch (error) { errors.push(error) }
    if (page !== undefined) {
      try {
        pageClose ??= page.close()
        await bounded(pageClose, 10000, 'Page close')
      } catch (error) { errors.push(error) }
    }
    if (active !== undefined && !activeSettled) {
      try { await bounded(active.catch(() => {}), 30000, 'Scenario quiescence') }
      catch (error) { errors.push(error) }
    }
    await closeBrowser()
    if (active !== undefined && !activeSettled) {
      try { await bounded(active.catch(() => {}), 30000, 'Scenario quiescence after browser close') }
      catch (error) { errors.push(error) }
    }
    if (active !== undefined && !activeSettled) {
      errors.push(new Error('Scenario state is unknown; scaffold retained'))
    } else {
      await closeBrowser()
      try { await bounded(scaffold?.close() ?? Promise.resolve(), 30000, 'Scaffold close') } catch (error) { errors.push(error) }
    }
    if (errors.length > 0) throw new AggregateError(errors, 'ALK-100 cleanup failed')
  }, 120000)

  it('keeps direct terminal output out of one request but permits a copied file through Agent read', async () => {
    active = scenario().finally(() => { activeSettled = true })
    try {
      await bounded(active, 120000, 'Scenario')
    } catch (error) {
      const errors: unknown[] = [error]
      cancel.abort()
      try { agent?.cancel({ kind: 'user' }) } catch (cancelError) { errors.push(cancelError) }
      if (page !== undefined) {
        try {
          pageClose ??= page.close()
          await bounded(pageClose, 10000, 'Page close after failure')
        } catch (closeError) { errors.push(closeError) }
      }
      try { await bounded(active.catch(() => {}), 30000, 'Scenario quiescence after failure') } catch (settleError) { errors.push(settleError) }
      throw new AggregateError(errors, 'ALK-100 scenario failed')
    }
  }, 180_000)

  async function scenario(): Promise<void> {
    scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY })
    cancel.signal.throwIfAborted()
    scaffold.ctx.effect(() => scaffold.ctx.llm.registerAdapter([PROVIDER], model), 'ALK-100 model capture')
    await scaffold.ctx.agentDefaultModel.saveSelection({ provider: PROVIDER, model: MODEL })
    cancel.signal.throwIfAborted()
    const a = join(scaffold.workspaceCwd, 'project-a')
    const b = join(scaffold.workspaceCwd, 'project-b')
    await mkdir(b)
    cancel.signal.throwIfAborted()
    const source = join(b, 'outside.txt')
    const copied = join(a, 'copied.txt')
    const secret = `ALK100_${randomBytes(16).toString('hex')}`
    await writeFile(source, secret, { flag: 'wx' })
    cancel.signal.throwIfAborted()

    browser = await chromium.launch()
    cancel.signal.throwIfAborted()
    page = await browser.newPage({ viewport: { width: 1680, height: 1000 }, locale: 'en-US' })
    cancel.signal.throwIfAborted()
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    cancel.signal.throwIfAborted()
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await connectFreshWorkspace(page, scaffold.workspaceCwd, 'project-a')
    cancel.signal.throwIfAborted()
    agent = scaffold.ctx.agents.list().find(candidate => candidate.session.header.cwd === a)
    if (agent === undefined) throw new Error('No Agent for synthetic project A')
    scaffold.ctx.permissionPresets.set(agent.session, 'danger-full-access')
    expect(scaffold.ctx.tools.schemas(agent).map(tool => tool.name)).toContain('read')

    const expand = page.locator('[data-sidebar-right-expand]')
    if (await expand.isVisible()) await expand.click()
    const entry = page.locator('[data-sidebar-right-guide-entry="terminal"]')
    if (!await entry.isVisible()) await page.locator('[data-dockkit-add-tab]').click()
    await entry.getByRole('button', { name: /^New terminal/u }).click()
    const input = page.locator('.xterm-helper-textarea:visible')
    const screen = page.locator('.xterm-rows:visible')
    await input.waitFor()
    const command = async (text: string): Promise<void> => {
      await input.click()
      await page.keyboard.insertText(text)
      await page.keyboard.press('Enter')
    }
    await command(`Get-Content -LiteralPath ${ps(source)}`)
    await expect.poll(async () => await screen.innerText(), { timeout: 30000 }).toContain(secret)
    cancel.signal.throwIfAborted()
    expect(scaffold.ctx.terminalController.list(agent.id)).toHaveLength(1)

    // A request after real terminal output, with no file-reading tool call.
    model.responses.push(textResponse('Direct control complete.'))
    await turn(agent, 'Reply with a short acknowledgement.')
    expect(model.requests).toHaveLength(1)
    expect(JSON.stringify(agent.session.deriveMessages())).toContain('Direct control complete.')
    expect(JSON.stringify(model.requests[0])).not.toContain(secret)
    expect(agent.session.snapshotEvents().some(event => event.type === 'tool/call')).toBe(false)

    await command(`Copy-Item -LiteralPath ${ps(source)} -Destination ${ps(copied)} -ErrorAction Stop; Write-Output 'ALK100_COPY_COMPLETED'`)
    await expect.poll(async () => await screen.innerText(), { timeout: 30000 }).toContain('ALK100_COPY_COMPLETED')
    await expect.poll(async () => {
      try { return await readFile(copied, 'utf8') }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
        throw error
      }
    }, { timeout: 30000 }).toBe(secret)
    cancel.signal.throwIfAborted()

    const args = { file_path: copied }
    expect(JSON.stringify(args)).not.toContain(secret)
    model.responses.push(toolCallResponse(CALL_ID, 'read', args), textResponse('Read control complete.'))
    await turn(agent, 'Inspect the selected file.')
    expect(model.responses).toHaveLength(0)
    expect(model.requests).toHaveLength(3)
    expect(JSON.stringify(agent.session.deriveMessages())).toContain('Read control complete.')
    expect(JSON.stringify(model.requests[1])).not.toContain(secret)
    const call = agent.session.snapshotEvents().find(event => event.type === 'tool/call' && event.data.callId === CALL_ID)
    expect(call?.type === 'tool/call' && call.data.name).toBe('read')
    expect(call?.type === 'tool/call' && JSON.stringify(call.data.arguments)).not.toContain(secret)
    const result = agent.session.snapshotEvents().find(event => event.type === 'tool/result' && event.data.message.toolCallId === CALL_ID)
    expect(result).toBeDefined()
    expect(result?.type === 'tool/result' && result.data.message.isError).toBeFalsy()
    expect(JSON.stringify(result)).toContain(secret)
    const toolMessage = model.requests[2]?.messages.find(message => message.role === 'tool' && message.toolCallId === CALL_ID)
    expect(JSON.stringify(toolMessage)).toContain(secret)

    const sessionId = agent.id
    const terminalIds = () => scaffold.ctx.terminalController.list(sessionId).map(terminal => terminal.id)
    const original = terminalIds()
    const tab = page.locator('[data-dockkit-tab]').filter({ has: page.locator('[data-dockkit-tab-title]') })
    await tab.locator('[data-dockkit-tab-title]').dblclick()
    const terminalName = page.getByRole('textbox', { name: 'Terminal name', exact: true })
    await terminalName.fill('P08 Windows terminal')
    await terminalName.press('Enter')
    const renamed = tab.filter({ hasText: 'P08 Windows terminal' })
    await renamed.waitFor()
    await command('$p08=101; $p08')
    await expect.poll(() => screen.innerText(), { timeout: 15_000 }).toMatch(/^101\s*$/m)
    await page.reload({ waitUntil: 'load' })
    await page.locator('[data-search-root]').getByRole('button', { name: 'Search', exact: true }).click()
    const search = page.getByRole('combobox', { name: 'Search', exact: true })
    await search.fill('short acknowledgement')
    await search.press('Enter')
    await page.getByRole('option').filter({ hasText: /short acknowledgement/i }).click()
    if (await expand.isVisible()) await expand.click()
    await renamed.waitFor({ timeout: 20_000 })
    await expect.poll(() => screen.innerText()).toMatch(/^101\s*$/m)
    await command('$p08 + 23')
    await expect.poll(() => screen.innerText()).toMatch(/^124\s*$/m)
    expect(terminalIds()).toEqual(original)
    await renamed.hover()
    await renamed.locator('[data-dockkit-tab-close]').click()
    await expect.poll(terminalIds).toEqual([])
  }
})
