import type { ModelCatalog } from '@alakai-harness/alakai-api-remotes/client'
import { RemoteError } from '@alakai-harness/alakai-client-test-runtime'
import { describe, expect, it, vi } from 'vitest'
import { ModelCatalogDirectory } from '../src/client/catalog.ts'

const catalog = (model: string): ModelCatalog => ({
  default: { provider: 'fixture', model },
  routableProviders: ['fixture'],
  groups: [{ id: 'fixture', name: 'Fixture', models: [{ id: model, name: model }] }],
  failures: [],
})

function directory(models: () => Promise<unknown>): ModelCatalogDirectory {
  // The providing plugin's context, scripted down to the one method it calls.
  return new ModelCatalogDirectory({ remote: { session: { modelCatalog: models } } } as never)
}

describe('ModelCatalogDirectory', () => {
  it('keeps real effort order and defaults specific to the exact provider and model', async () => {
    const value: ModelCatalog = {
      default: { provider: 'first', model: 'shared' },
      routableProviders: ['first', 'second'], failures: [],
      groups: [
        { id: 'first', name: 'First', models: [{ id: 'shared', name: 'Shared', reasoning: {
          efforts: [{ id: 'largest', name: 'Largest' }, { id: 'smallest', name: 'Smallest' }], defaultEffort: 'smallest',
        } }] },
        { id: 'second', name: 'Second', models: [{ id: 'shared', name: 'Shared', reasoning: {
          efforts: [{ id: 'standard', name: 'Standard' }],
        } }] },
      ],
    }
    const subject = directory(async () => ({ ok: true, value }))
    await subject.load()
    expect(subject.reasoningFor({ provider: 'first', model: 'shared' })).toEqual(value.groups[0]!.models[0]!.reasoning)
    expect(subject.reasoningFor({ provider: 'second', model: 'shared' })).toEqual({ efforts: [{ id: 'standard', name: 'Standard' }] })
    expect(subject.reasoningFor({ provider: 'unknown', model: 'shared' })).toBeUndefined()
  })

  it('updates a model default from refreshed metadata and removes old Host metadata on reset', async () => {
    const value = catalog('model')
    const first = { ...value, groups: [{ ...value.groups[0]!, models: [{ id: 'model', name: 'Model', reasoning: {
      efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'low',
    } }] }] }
    const second = { ...first, groups: [{ ...first.groups[0]!, models: [{ ...first.groups[0]!.models[0]!, reasoning: {
      ...first.groups[0]!.models[0]!.reasoning, defaultEffort: 'high',
    } }] }] }
    const replacement = Promise.withResolvers<unknown>()
    const models = vi.fn().mockResolvedValueOnce({ ok: true, value: first })
      .mockResolvedValueOnce({ ok: true, value: second }).mockReturnValueOnce(replacement.promise)
    const subject = directory(models)
    const selection = { provider: 'fixture', model: 'model' }
    await subject.load()
    expect(subject.reasoningFor(selection)?.defaultEffort).toBe('low')
    subject.refresh()
    await vi.waitFor(() => { expect(subject.reasoningFor(selection)?.defaultEffort).toBe('high') })
    subject.resetGeneration()
    expect(subject.reasoningFor(selection)).toBeUndefined()
    replacement.resolve({ ok: true, value })
    await vi.waitFor(() => { expect(subject.store.getSnapshot().status).toBe('ready') })
    expect(subject.reasoningFor(selection)).toBeUndefined()
  })

  it('shares one failing request, exposes the RPC error, and permits a retry', async () => {
    const models = vi.fn()
      .mockResolvedValueOnce({
        ok: false, error: new RemoteError('gateway/internal', 'catalog offline', {}),
      })
      .mockResolvedValueOnce({ ok: true, value: catalog('recovered') })
    const subject = directory(models)

    const first = subject.load()
    expect(subject.load()).toBe(first)
    await expect(first).rejects.toThrow('gateway/internal: catalog offline')
    expect(subject.store.getSnapshot()).toMatchObject({ status: 'error', error: 'gateway/internal: catalog offline' })
    await expect(subject.load()).resolves.toEqual(catalog('recovered'))
    expect(models).toHaveBeenCalledTimes(2)
  })

  it('does not publish a successful result from an invalidated generation', async () => {
    const first = Promise.withResolvers<unknown>()
    const second = Promise.withResolvers<unknown>()
    const models = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const subject = directory(models)

    const stale = subject.load()
    subject.resetGeneration()
    first.resolve({ ok: true, value: catalog('stale') })
    await expect(stale).resolves.toEqual(catalog('stale'))
    expect(subject.store.getSnapshot()).toMatchObject({ value: null, status: 'loading' })
    second.resolve({ ok: true, value: catalog('fresh') })
    await vi.waitFor(() => {
      expect(subject.store.getSnapshot()).toMatchObject({ value: catalog('fresh'), status: 'ready' })
    })
  })

  it('does not publish a failure from an invalidated generation', async () => {
    const first = Promise.withResolvers<unknown>()
    const second = Promise.withResolvers<unknown>()
    const models = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const subject = directory(models)

    const stale = subject.load()
    subject.resetGeneration()
    first.reject(new Error('stale failure'))
    await expect(stale).rejects.toThrow('stale failure')
    expect(subject.store.getSnapshot()).toMatchObject({ value: null, status: 'loading', error: null })
    second.resolve({ ok: true, value: catalog('fresh') })
    await vi.waitFor(() => {
      expect(subject.store.getSnapshot()).toMatchObject({ value: catalog('fresh'), status: 'ready' })
    })
  })

  it('contains refresh failures while retaining old data and clears it on a failed Host reset', async () => {
    const models = vi.fn()
      .mockResolvedValueOnce({ ok: true, value: catalog('old') })
      .mockRejectedValueOnce('refresh failed')
      .mockRejectedValueOnce(new Error('reset failed'))
    const subject = directory(models)
    await subject.load()

    subject.refresh()
    await vi.waitFor(() => {
      expect(subject.store.getSnapshot()).toEqual({
        value: catalog('old'), status: 'error', error: 'refresh failed',
      })
    })

    subject.resetGeneration()
    await vi.waitFor(() => {
      expect(subject.store.getSnapshot()).toEqual({
        value: null, status: 'error', error: 'reset failed',
      })
    })
  })
})
