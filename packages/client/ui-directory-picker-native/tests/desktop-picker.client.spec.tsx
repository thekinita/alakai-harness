// @vitest-environment jsdom
/** Desktop directory flow through the Web bundle roster and production client boot. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, vi } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import type { ComponentType } from 'react'
import type { DirectoryFlowOwnerProps } from '@alakai-harness/alakai-client-ui-workspace/client'
import { ClientRoster, createClientTest, webApp } from '@alakai-harness/alakai-client-test-runtime/src/assembly/index.ts'

const manifest = JSON.parse(readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8')) as {
  name: string
  alakai: { client: { inject: string[] } }
}
// Auto mounts the native row dynamically; use that package's actual dependency declaration.
const test = createClientTest({ roster: ClientRoster.of([...webApp.rows, {
  name: manifest.name, inject: manifest.alakai.client.inject, immediately: false,
}]) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

test('the composed native flow cancels through Desktop without invoking the Host chooser', async ({ start, remote }) => {
  const pick = vi.fn<() => Promise<string | null>>().mockResolvedValue(null)
  vi.stubGlobal('__ALAKAI_DIRECTORY_PICKER__', { pick })
  const client = await start()
  const entry = client.ctx.slots.entries('sidebar.workspaces.directoryFlow')[0]!
  const injected = (entry.inject as () => { pick: () => Promise<string | null> })()
  const Component = entry.component as ComponentType<DirectoryFlowOwnerProps & typeof injected>
  const onCancel = vi.fn()
  render(<Component {...injected} open busy={false} onCancel={onCancel} onPicked={vi.fn()} onError={vi.fn()} />)
  await waitFor(() => { expect(onCancel).toHaveBeenCalledOnce() })
  expect(pick).toHaveBeenCalledOnce()
  expect(remote.directoryPicker.pick).not.toHaveBeenCalled()
}, 60_000)

test('the composed Desktop flow ignores an earlier chooser after reopening', async ({ start, remote }) => {
  let resolveOld!: (path: string | null) => void
  let resolveCurrent!: (path: string | null) => void
  const previous = new Promise<string | null>((resolve) => { resolveOld = resolve })
  const current = new Promise<string | null>((resolve) => { resolveCurrent = resolve })
  const pick = vi.fn<() => Promise<string | null>>().mockReturnValueOnce(previous).mockReturnValueOnce(current)
  vi.stubGlobal('__ALAKAI_DIRECTORY_PICKER__', { pick })
  const client = await start()
  const entry = client.ctx.slots.entries('sidebar.workspaces.directoryFlow')[0]!
  const injected = (entry.inject as () => { pick: () => Promise<string | null> })()
  const Component = entry.component as ComponentType<DirectoryFlowOwnerProps & typeof injected>
  const callbacks = { onCancel: vi.fn(), onPicked: vi.fn(), onError: vi.fn() }
  const view = render(<Component {...injected} {...callbacks} open busy={false} />)
  view.rerender(<Component {...injected} {...callbacks} open={false} busy={false} />)
  view.rerender(<Component {...injected} {...callbacks} open busy={false} />)
  expect(pick).toHaveBeenCalledTimes(2)
  await act(async () => { resolveOld(null) })
  expect(callbacks.onCancel).not.toHaveBeenCalled()
  await act(async () => { resolveCurrent('/desktop/current') })
  expect(callbacks.onPicked).toHaveBeenCalledExactlyOnceWith('/desktop/current')
  expect(callbacks.onError).not.toHaveBeenCalled()
  expect(remote.directoryPicker.pick).not.toHaveBeenCalled()
}, 60_000)
