// @vitest-environment jsdom

import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ToolResultNode } from '@alakai-harness/alakai-client-ui-chat/client'
import { makeTranslate } from '@alakai-harness/alakai-client-test-runtime'
import type { CordisDynamicPackageId, CordisDynamicPluginId, CordisDynamicPluginRunId, SessionId } from '@alakai-harness/alakai-api-remotes/client'
import { PartialArguments } from '@alakai-harness/alakai-util-values'
import { CordisActionRow } from '../src/client/CordisActionRow.tsx'
import { CordisDefineRow } from '../src/client/CordisDefineRow.tsx'
import { CordisRunRow } from '../src/client/CordisRunRow.tsx'
import { CordisPanel } from '../src/client/CordisPanel.tsx'
import { ru } from '../src/client/locales.ts'

afterEach(cleanup)

const t = ((key: keyof typeof ru) => ru[key]) as Parameters<typeof CordisActionRow>[0]['t']

function failed(name: string): ToolResultNode {
  return {
    kind: 'tool-result', seq: 2, time: 2, callId: `call-${name}`,
    name, args: PartialArguments.fromText('{}'),
    call: { name, argsRaw: '{}' }, callTime: 1,
    content: [{ type: 'text', text: 'failed' }], isError: true, subCalls: [],
  }
}

const useValue = <T,>(value: T) => <Selected,>(selector: (snapshot: T) => Selected): Selected => selector(value)
const callbacks = {
  openFile: vi.fn(), loadImage: vi.fn(),
  useDisclosure: () => ({ expanded: false, setExpanded: vi.fn(), toggle: vi.fn() }),
}

describe('Cordis tool failure icons', () => {
  it.each([
    ['cordis_define', CordisDefineRow], ['cordis_run', CordisRunRow],
    ['cordis_stop', CordisActionRow], ['cordis_undefine', CordisActionRow],
  ] as const)('%s prepares without invoking its inventory or execution hooks', (toolName, Component) => {
    const unused = vi.fn(() => { throw new Error('preparation must not read execution details') })
    const props = {
      ...callbacks,
      phase: 'preparing', toolName, callId: 'call', t,
      block: { phase: 'preparing', args: PartialArguments.EMPTY, name: toolName, callId: 'call', turn: 1, step: 1, time: 1, subCalls: [] },
      useInventory: unused, useLoaded: unused, useRunCards: unused, useActiveRuns: unused, useDisclosure: unused,
    } as Parameters<typeof CordisDefineRow>[0] & Parameters<typeof CordisRunRow>[0]
    const view = render(<Component {...props} />)
    expect(view.container.querySelector('[data-state="preparing"] svg')).not.toBeNull()
    expect(view.queryByRole('button')).toBeNull()
    expect(unused).not.toHaveBeenCalled()
  })

  it('retains the code glyph for define and run failures', () => {
    const common = {
      ...callbacks,
      inspect: undefined,
      t,
      useInventory: useValue({ rows: [], removed: new Set<CordisDynamicPluginId>(), read: true }),
      useLoaded: useValue([]),
    }
    const define = render(<CordisDefineRow {...{
      ...common, callId: 'call-cordis_define', toolName: 'cordis_define', phase: 'result' as const, block: failed('cordis_define'),
    } as Parameters<typeof CordisDefineRow>[0]} />)
    expect(define.container.querySelector('[data-tool="cordis_define"] [data-disclosure-row] > :first-child svg')).not.toBeNull()
    expect(define.container.querySelector('[data-tool="cordis_define"] [data-state]')).toBeNull()
    define.unmount()

    const run = render(<CordisRunRow {...{
      ...common, callId: 'call-cordis_run', toolName: 'cordis_run', phase: 'result' as const, block: failed('cordis_run'),
      renderSlot: vi.fn(), useRunCards: useValue(new Map()), useActiveRuns: useValue(new Map()),
      onObserveRunCard: vi.fn(),
    } as Parameters<typeof CordisRunRow>[0]} />)
    expect(run.container.querySelector('[data-tool="cordis_run"] > div:first-child > span:first-child svg')).not.toBeNull()
    expect(run.container.querySelector('[data-tool="cordis_run"] [data-state]')).toBeNull()
    expect(run.getByText(ru['status.failed'])).not.toBeNull()
  })

  it('retains the code glyph for interrupted define and run calls', () => {
    const interrupted = (name: string): ToolResultNode => ({
      ...failed(name),
      error: { name: 'InterruptedError', code: 'interrupted' },
    })
    const common = {
      ...callbacks, inspect: undefined, t,
      useInventory: useValue({ rows: [], removed: new Set<CordisDynamicPluginId>(), read: true }),
      useLoaded: useValue([]),
    }
    const define = render(<CordisDefineRow {...{
      ...common, callId: 'call-cordis_define', toolName: 'cordis_define', phase: 'result', block: interrupted('cordis_define'),
    } as Parameters<typeof CordisDefineRow>[0]} />)
    expect(define.container.querySelector('[data-tool="cordis_define"] [data-disclosure-row] > :first-child svg')).not.toBeNull()
    expect(define.container.querySelector('[data-tool="cordis_define"] [data-state]')).toBeNull()
    define.unmount()

    const run = render(<CordisRunRow {...{
      ...common, callId: 'call-cordis_run', toolName: 'cordis_run', phase: 'result', block: interrupted('cordis_run'),
      renderSlot: vi.fn(), useRunCards: useValue(new Map()), useActiveRuns: useValue(new Map()),
      onObserveRunCard: vi.fn(),
    } as Parameters<typeof CordisRunRow>[0]} />)
    expect(run.container.querySelector('[data-tool="cordis_run"] > div:first-child > span:first-child svg')).not.toBeNull()
    expect(run.container.querySelector('[data-tool="cordis_run"] [data-state]')).toBeNull()
    expect(run.getByText(ru['status.interrupted'])).not.toBeNull()
  })

  it('uses the dashed code glyph when a successful run receipt later reports activation failure', () => {
    const pluginId = 'plugin-1' as CordisDynamicPluginId
    const packageId = 'package-1' as CordisDynamicPackageId
    const pluginRunId = 'run-1' as CordisDynamicPluginRunId
    const block: ToolResultNode = {
      kind: 'tool-result', seq: 3, time: 3, callId: 'call-cordis_run', callTime: 2,
      name: 'cordis_run', args: PartialArguments.fromText(JSON.stringify({ pluginId, packageId, mode: 'run' })),
      call: { name: 'cordis_run', argsRaw: JSON.stringify({ pluginId, packageId, mode: 'run' }) },
      content: [], isError: false, subCalls: [], meta: { pluginId, packageId, pluginRunId },
    }
    const view = render(<CordisRunRow {...{
      ...callbacks,
      callId: block.callId, toolName: 'cordis_run', phase: 'result', block, openFile: vi.fn(), inspect: undefined, t,
      useInventory: useValue({
        rows: [{
          pluginId, agentId: 'session-1' as SessionId, packages: [{
            packageId, name: 'Plugin', purpose: 'test', hasHostHalf: true, hasClientHalf: false,
          }],
          latestRun: {
            pluginRunId, packageId, mode: 'run', status: 'failed',
            host: { status: 'failed', waitingFor: [] }, client: { status: 'absent', waitingFor: [] },
            error: { phase: 'host-apply', message: 'boom', pluginId, packageId, pluginRunId },
          },
        }],
        removed: new Set<CordisDynamicPluginId>(), read: true,
      }),
      useLoaded: useValue([]), renderSlot: vi.fn(), useRunCards: useValue(new Map()),
      useActiveRuns: useValue(new Map()), onObserveRunCard: vi.fn(),
    } as Parameters<typeof CordisRunRow>[0]} />)
    expect(view.container.querySelector('[data-cordis-status="failed"]')).not.toBeNull()
    expect(view.container.querySelector('[data-state="ok"] svg')).not.toBeNull()
  })

  it.each(['cordis_stop', 'cordis_undefine'] as const)('%s retains its action icon on failure', (toolName) => {
    const view = render(<CordisActionRow {...{
      ...callbacks,
      callId: `call-${toolName}`, toolName, phase: 'result' as const, block: failed(toolName), inspect: undefined, t,
    } as Parameters<typeof CordisActionRow>[0]} />)
    expect(view.container.querySelector('[data-state="error"] svg')).not.toBeNull()
    expect(view.container.querySelector('[data-state="error"] [data-state]')).toBeNull()
    expect(view.getByText(ru['call.error'])).not.toBeNull()
  })

  it.each(['cordis_stop', 'cordis_undefine'] as const)('%s retains its action icon when interrupted', (toolName) => {
    const block: ToolResultNode = {
      ...failed(toolName),
      error: { name: 'InterruptedError', code: 'interrupted' },
    }
    const view = render(<CordisActionRow {...{
      ...callbacks,
      callId: `call-${toolName}`, toolName, phase: 'result', block, inspect: undefined, t,
    } as Parameters<typeof CordisActionRow>[0]} />)
    expect(view.container.querySelector('[data-state="stopped"] svg')).not.toBeNull()
    expect(view.container.querySelector('[data-state="stopped"] [data-state]')).toBeNull()
    expect(view.getByText(ru['call.stopped'])).not.toBeNull()
  })
})

describe('Cordis source navigation', () => {
  it('moves selection and focus between available source tabs with the keyboard', () => {
    const argsRaw = JSON.stringify({ name: 'Source example', code: { client: 'const client = true', host: 'const host = true' } })
    const block: ToolResultNode = {
      ...failed('cordis_define'), isError: false, content: [],
      args: PartialArguments.fromText(argsRaw), call: { name: 'cordis_define', argsRaw },
    }
    const view = render(<CordisDefineRow {...{
      ...callbacks, callId: block.callId, toolName: 'cordis_define', phase: 'result', block, t,
      useInventory: useValue({ rows: [], removed: new Set<CordisDynamicPluginId>(), read: true }),
      useLoaded: useValue([]),
    } as Parameters<typeof CordisDefineRow>[0]} />)
    fireEvent.click(view.getByRole('button'))
    const client = view.getByRole('tab', { name: ru['body.clientCode'] })
    const host = view.getByRole('tab', { name: ru['body.hostCode'] })
    client.focus()
    fireEvent.keyDown(client, { key: 'ArrowRight' })
    expect(host.getAttribute('aria-selected')).toBe('true')
    expect(host.tabIndex).toBe(0)
    expect(client.tabIndex).toBe(-1)
    expect(document.activeElement).toBe(host)
    fireEvent.keyDown(host, { key: 'Home' })
    expect(document.activeElement).toBe(client)
    fireEvent.keyDown(client, { key: 'End' })
    expect(document.activeElement).toBe(host)
    fireEvent.keyDown(host, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(client)
    expect(view.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(client.id)
  })

  it('keeps an unavailable source outside keyboard selection', () => {
    const argsRaw = JSON.stringify({ name: 'Host source', code: { host: 'const host = true' } })
    const block: ToolResultNode = {
      ...failed('cordis_define'), isError: false, content: [],
      args: PartialArguments.fromText(argsRaw), call: { name: 'cordis_define', argsRaw },
    }
    const view = render(<CordisDefineRow {...{
      ...callbacks, callId: block.callId, toolName: 'cordis_define', phase: 'result', block, t,
      useInventory: useValue({ rows: [], removed: new Set<CordisDynamicPluginId>(), read: true }),
      useLoaded: useValue([]),
    } as Parameters<typeof CordisDefineRow>[0]} />)
    fireEvent.click(view.getByRole('button'))
    const client = view.getByRole('tab', { name: ru['body.clientCode'] }) as HTMLButtonElement
    const host = view.getByRole('tab', { name: ru['body.hostCode'] })
    expect(client.disabled).toBe(true)
    host.focus()
    fireEvent.keyDown(host, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(host)
    expect(host.getAttribute('aria-selected')).toBe('true')
  })
})

describe('Cordis operations panel', () => {
  const pluginId = 'plugin-1' as CordisDynamicPluginId
  const packageId = 'package-1' as CordisDynamicPackageId
  const agentId = 'session-1' as SessionId
  const panelProps = {
    wide: true, t: makeTranslate(ru),
    useRemoteAccess: () => true,
    useSessions: useValue({ byId: {} }),
    useInventory: useValue({ rows: [{
      pluginId, agentId, packages: [{ packageId, name: 'Example', purpose: 'Example purpose', hasHostHalf: true, hasClientHalf: false }],
      currentPackageId: packageId,
    }], removed: new Set<CordisDynamicPluginId>(), read: true }),
    useActiveRuns: useValue(new Map()), useRunErrors: useValue(new Map()),
    useLoaded: useValue([]), useRenderFailures: useValue(new Map()),
    onApprove: vi.fn(), onDecline: vi.fn(), onRun: vi.fn(), onStop: vi.fn(), onRemove: vi.fn(), onRefresh: vi.fn(),
  } as Parameters<typeof CordisPanel>[0]

  it('withholds the panel when the peer cannot read the inventory', () => {
    const view = render(<CordisPanel {...panelProps} useRemoteAccess={() => false} />)
    expect(view.queryByRole('button', { name: ru['panel.plugins.aria'] })).toBeNull()
  })

  it('opens from the keyboard and returns focus to its trigger on Escape', () => {
    const view = render(<CordisPanel {...panelProps} />)
    const trigger = view.getByRole('button', { name: ru['panel.plugins.aria'] })
    trigger.focus()
    fireEvent.click(trigger)
    expect(document.activeElement).toBe(view.getByRole('button', { name: ru['action.close'] }))
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(view.getByRole('button', { name: ru['action.close'] }), { key: 'Escape' })
    expect(document.activeElement).toBe(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(view.queryByRole('region', { name: ru['panel.title'] })).toBeNull()
  })

  it('keeps keyboard focus inside the panel while the selected action is pending', async () => {
    const action = Promise.withResolvers<void>()
    const onRun = vi.fn(() => action.promise)
    const view = render(<CordisPanel {...panelProps} onRun={onRun} />)
    const trigger = view.getByRole('button', { name: ru['panel.plugins.aria'] })
    fireEvent.click(trigger)
    const run = view.getByRole('button', { name: ru['action.run'] })
    run.focus()
    fireEvent.click(run)
    const close = view.getByRole('button', { name: ru['action.close'] })
    expect(document.activeElement).toBe(close)
    expect(onRun).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(close, { key: 'Escape' })
    expect(document.activeElement).toBe(trigger)
    await act(async () => { action.resolve() })
  })

  it('offers retry when the initial inventory read fails without rows', () => {
    const onRefresh = vi.fn()
    const view = render(<CordisPanel {...panelProps} onRefresh={onRefresh}
      useInventory={useValue({ rows: [], removed: new Set<CordisDynamicPluginId>(), read: true, error: 'offline' })} />)
    fireEvent.click(view.getByRole('button', { name: ru['panel.plugins.aria'] }))
    expect(view.getByRole('alert').textContent).toContain('offline')
    const readsBeforeRetry = onRefresh.mock.calls.length
    fireEvent.click(view.getByRole('button', { name: ru['action.retry'] }))
    expect(onRefresh).toHaveBeenCalledTimes(readsBeforeRetry + 1)
  })
})
