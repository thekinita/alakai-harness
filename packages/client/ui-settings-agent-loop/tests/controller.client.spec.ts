import { describe, expect, it, vi } from 'vitest'
import type { SettingsPathOpView } from '@alakai-harness/alakai-api-remotes/client'
import { stubConfigForm, type StubConfigForm } from '@alakai-harness/alakai-client-test-runtime'
import { AgentLoopCardController, type AgentLoopSettings } from '../src/client/agent-loop-card-controller.ts'

/** Make the stub behave like a Host that accepts every write. */
function acceptWrites<T>(host: StubConfigForm<T>): void {
  const section = (): Record<string, unknown> => ({ ...host.scope.getSnapshot().value as object })
  const layer = (): Record<string, unknown> => ({ ...host.scope.getSnapshot().user as object })
  host.set.mockImplementation((field: string, value: unknown) => {
    host.publish({ value: { ...section(), [field]: value } as T, user: { ...layer(), [field]: value } })
  })
  host.mutate.mockImplementation((ops: readonly SettingsPathOpView[]) => {
    const value = { ...section() }
    const user = { ...layer() }
    for (const op of ops) {
      const field = op.path[0]!
      if (op.op === 'set') {
        value[field] = op.value
        user[field] = op.value
      } else {
        Reflect.deleteProperty(user, field)
        value[field] = (host.scope.getSnapshot().base as Record<string, unknown> | undefined)?.[field]
      }
    }
    host.publish({ value: value as T, user })
    return Promise.resolve(true)
  })
  host.unset.mockImplementation((field: string) => {
    const user = Object.fromEntries(Object.entries(layer()).filter(([key]) => key !== field))
    const base = host.scope.getSnapshot().base as Record<string, unknown> | undefined
    host.publish({ value: { ...section(), [field]: base?.[field] } as T, user })
  })
}

/** The card plugin's context, scripted down to the namespaces a card reaches. */
describe('AgentLoopCardController', () => {
  it('reopens with the saved override and restores the deployment default after saving a reset', async () => {
    const host = stubConfigForm<AgentLoopSettings>()
    acceptWrites(host)
    const controller = new AgentLoopCardController(host.scope)
    host.publish({
      status: 'ready',
      writable: true,
      value: { maxParallelToolCalls: 10 },
      base: { maxParallelToolCalls: 10 },
      user: {},
    })
    const face = controller.inject()
    expect(face.hooks.agentLoopCard.getSnapshot().maxParallelToolCalls).toEqual({
      text: '10', overridden: false, invalid: false,
    })

    face.edit('maxParallelToolCalls', '4')
    face.save()
    await vi.waitFor(() => {
      expect(face.hooks.agentLoopCard.getSnapshot()).toMatchObject({
        dirty: false, saving: false, maxParallelToolCalls: { text: '4', overridden: true },
      })
    })
    expect(host.mutate).toHaveBeenCalledWith([{ op: 'set', path: ['maxParallelToolCalls'], value: 4 }], undefined)

    face.edit('maxParallelToolCalls', '7')
    face.discard()
    controller.dispose()
    const reopened = new AgentLoopCardController(host.scope)
    const reopenedFace = reopened.inject()
    expect(reopenedFace.hooks.agentLoopCard.getSnapshot()).toMatchObject({
      dirty: false,
      maxParallelToolCalls: { text: '4', overridden: true },
    })
    expect(host.mutate).toHaveBeenCalledTimes(1)

    reopenedFace.resetField('maxParallelToolCalls')
    expect(reopenedFace.hooks.agentLoopCard.getSnapshot()).toMatchObject({
      dirty: true,
      maxParallelToolCalls: { text: '10', overridden: false },
    })
    expect(host.scope.getSnapshot().user).toEqual({ maxParallelToolCalls: 4 })
    reopenedFace.save()
    await vi.waitFor(() => {
      expect(reopenedFace.hooks.agentLoopCard.getSnapshot()).toMatchObject({ dirty: false, saving: false })
    })
    expect(host.mutate).toHaveBeenLastCalledWith([{ op: 'unset', path: ['maxParallelToolCalls'] }], undefined)
    expect(host.scope.getSnapshot().value).toEqual({ maxParallelToolCalls: 10 })
    expect(host.scope.getSnapshot().user).toEqual({})
    reopened.dispose()
  })

  it('reports a read-only document so the card can disable its controls', () => {
    const host = stubConfigForm<AgentLoopSettings>()
    const controller = new AgentLoopCardController(host.scope)

    host.publish({ status: 'ready', writable: false, value: { maxParallelToolCalls: 10 } })

    expect(controller.inject().hooks.agentLoopCard.getSnapshot().writable).toBe(false)
  })
})
