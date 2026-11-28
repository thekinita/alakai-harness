// @vitest-environment jsdom
/** Browser sign-in keeps codes write-only and cancels its own physical stream. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AuthorizationUpdate, AuthorizationView } from '@alakai-harness/alakai-api-remotes/client'
import { ProviderAuthorization } from '../src/client/ProviderAuthorization.tsx'
import type { ModelsOperations, ProviderAuthorizationStream } from '../src/client/operations.ts'
import { en, ru } from '../src/client/locales.ts'

afterEach(cleanup)

function streamFixture() {
  const queue: AuthorizationUpdate[] = []
  let reader: PromiseWithResolvers<IteratorResult<AuthorizationUpdate>> | undefined
  let ended = false
  const send = vi.fn()
  const dispose = vi.fn(() => { ended = true; reader?.resolve({ done: true, value: undefined }) })
  const stream: ProviderAuthorizationStream = {
    send, dispose, end: vi.fn(),
    [Symbol.asyncIterator]: () => ({
      next: () => {
        const value = queue.shift()
        if (value !== undefined) return Promise.resolve({ done: false, value })
        if (ended) return Promise.resolve({ done: true, value: undefined })
        reader = Promise.withResolvers<IteratorResult<AuthorizationUpdate>>()
        return reader.promise
      },
      return: () => { dispose(); return Promise.resolve({ done: true, value: undefined }) },
    }),
  }
  return { stream, send, dispose, emit(update: AuthorizationUpdate): void {
    if (reader !== undefined) { const current = reader; reader = undefined; current.resolve({ done: false, value: update }) }
    else queue.push(update)
  }, finish(): void { ended = true; reader?.resolve({ done: true, value: undefined }) } }
}

function mount(locale = en, configured = false) {
  const stream = streamFixture()
  const authorize = vi.fn<ModelsOperations['authorize']>(() => stream.stream)
  const operations: ModelsOperations = {
    authorize, storeCredential: vi.fn(), removeCredential: vi.fn(), writeSettings: vi.fn(), discoverModels: vi.fn(),
  }
  const authorization: AuthorizationView = {
    key: 'llm-pi-ai/openai-codex' as AuthorizationView['key'], label: 'OpenAI Codex',
    methods: [{ id: 'oauth', label: 'ChatGPT' }], inFlight: false, configured,
  }
  const onChanged = vi.fn()
  const view = render(<ProviderAuthorization scope="llm-pi-ai" provider="openai-codex" authorization={authorization}
    operations={operations} onChanged={onChanged} t={key => locale[key]} />)
  return { ...stream, ...view, authorize, onChanged, operations }
}

it('offers ChatGPT sign-in and presents the browser link without navigating automatically', async () => {
  const f = mount()
  fireEvent.click(screen.getByRole('button', { name: en.signInChatGPT }))
  expect(f.authorize).toHaveBeenCalledWith('llm-pi-ai', 'openai-codex', 'oauth', expect.any(AbortSignal))
  expect(screen.getByRole('dialog', { name: en.signInChatGPT })).toBeTruthy()
  await act(async () => { f.emit({ kind: 'notice', notice: { message: 'Continue in the browser', url: 'https://example.test/oauth', code: 'DISPLAY-CODE' } }) })
  const link = screen.getByRole('link', { name: en.authorizationOpenBrowser })
  expect(link.getAttribute('href')).toBe('https://example.test/oauth')
  expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  expect(screen.getByRole('dialog').textContent).toMatchInlineSnapshot('"Sign in with ChatGPTContinue in the browserOpen sign-in pageDISPLAY-CODECancel"')
  fireEvent.click(screen.getByRole('button', { name: en.cancel }))
  expect(f.authorize.mock.calls[0]?.[3].aborted).toBe(true)
  await act(async () => { f.finish() })
  await waitFor(() => { expect(f.dispose).toHaveBeenCalled() })
})

it('masks and clears a secret answer before reporting a committed sign-in', async () => {
  const f = mount()
  fireEvent.click(screen.getByRole('button', { name: en.signInChatGPT }))
  await act(async () => { f.emit({ kind: 'prompt', sequence: 1, question: { kind: 'secret', message: 'Verification code' } }) })
  const field = screen.getByLabelText('Verification code')
  expect(field.getAttribute('type')).toBe('password')
  fireEvent.change(field, { target: { value: 'private-code' } })
  fireEvent.click(screen.getByRole('button', { name: en.authorizationContinue }))
  expect(f.send).toHaveBeenCalledWith({ sequence: 1, value: 'private-code' })
  expect(screen.queryByDisplayValue('private-code')).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: en.cancel }))
  await act(async () => { f.emit({ kind: 'settled', status: 'authorized' }); f.finish() })
  expect(screen.getByRole('status').textContent).toBe(en.authorizationSucceeded)
  expect(screen.getByRole('dialog').textContent).not.toContain('private-code')
  expect(f.operations.writeSettings).not.toHaveBeenCalled()
  expect(f.operations.storeCredential).not.toHaveBeenCalled()
  await waitFor(() => { expect(f.onChanged).toHaveBeenCalled() })
})

it('disposes a terminal failure without waiting for a trailing stream close before retry', async () => {
  const f = mount()
  fireEvent.click(screen.getByRole('button', { name: en.signInChatGPT }))
  await act(async () => { f.emit({ kind: 'failed', reason: 'failed' }) })
  await waitFor(() => { expect(f.dispose).toHaveBeenCalled() })
  expect(screen.getByRole('alert').textContent).toBe(en.authorizationFailed)
  fireEvent.click(screen.getByRole('button', { name: en.retry }))
  expect(f.authorize).toHaveBeenCalledTimes(2)
})

it('closes a declined authorization without storing a provider or credential from the dialog', async () => {
  const f = mount()
  fireEvent.click(screen.getByRole('button', { name: en.signInChatGPT }))
  await act(async () => { f.emit({ kind: 'settled', status: 'cancelled' }) })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(f.operations.writeSettings).not.toHaveBeenCalled()
  expect(f.operations.storeCredential).not.toHaveBeenCalled()
  await waitFor(() => { expect(f.onChanged).toHaveBeenCalledTimes(1) })
})

it('removes a withdrawn prompt and closes only its own stream on unmount', async () => {
  const f = mount()
  fireEvent.click(screen.getByRole('button', { name: en.signInChatGPT }))
  await act(async () => { f.emit({ kind: 'prompt', sequence: 1, question: { kind: 'text', message: 'Paste callback URL' } }) })
  expect(screen.getByLabelText('Paste callback URL')).toBeTruthy()
  await act(async () => { f.emit({ kind: 'withdrawn', sequence: 1 }) })
  expect(screen.queryByLabelText('Paste callback URL')).toBeNull()
  f.unmount()
  expect(f.authorize.mock.calls[0]?.[3].aborted).toBe(true)
  await act(async () => { f.finish() })
})

it('reports failures in Russian and allows a new attempt without showing diagnostics', async () => {
  const f = mount(ru)
  fireEvent.click(screen.getByRole('button', { name: ru.signInChatGPT }))
  await act(async () => { f.emit({ kind: 'failed', reason: 'failed' }); f.finish() })
  expect(screen.getByRole('alert').textContent).toBe(ru.authorizationFailed)
  expect(screen.getByRole('dialog').textContent).toMatchInlineSnapshot('"Войти через ChatGPTНе удалось войти. Повторите попытку.ЗакрытьПовторить"')
  await waitFor(() => { expect(f.onChanged).toHaveBeenCalledTimes(1) })
  fireEvent.click(screen.getByRole('button', { name: ru.retry }))
  await waitFor(() => { expect(f.authorize).toHaveBeenCalledTimes(2) })
})

it('hides sign-in when the provider already has a stored credential', () => {
  mount(en, true)
  expect(screen.queryByRole('button', { name: en.signInChatGPT })).toBeNull()
})

it('submits the selected browser or device-code method on the same stream', async () => {
  const f = mount()
  fireEvent.click(screen.getByRole('button', { name: en.signInChatGPT }))
  await act(async () => { f.emit({ kind: 'prompt', sequence: 1, question: {
    kind: 'select', message: 'Sign-in method', options: [{ id: 'browser', label: 'Browser' }, { id: 'device', label: 'Device code' }],
  } }) })
  fireEvent.change(screen.getByRole('combobox', { name: 'Sign-in method' }), { target: { value: 'device' } })
  fireEvent.click(screen.getByRole('button', { name: en.authorizationContinue }))
  expect(f.send).toHaveBeenCalledWith({ sequence: 1, value: 'device' })
  fireEvent.click(screen.getByRole('button', { name: en.cancel }))
  await act(async () => { f.finish() })
})
