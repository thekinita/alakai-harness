/** Adapt the authorization seam to one cancellation-owned duplex Remote call. */

import { AuthorizationDeclinedError, AuthorizationError } from '@alakai-harness/alakai-authorization'
import type { AuthorizationService } from '@alakai-harness/alakai-authorization'
import type { CredentialKey } from '@alakai-harness/alakai-credentials/types'
import type { RemoteStream } from '@alakai-harness/alakai-typert-protocol'
import type { AuthorizationAnswer, AuthorizationUpdate } from './authorization-types.ts'

/**
 * Run one sign-in; stream closure withdraws prompts and stops accepting answers.
 * @param authorization - registry and credential-commit owner.
 * @param key - registered credential record.
 * @param method - selected method from that flow.
 * @param input - this call's decoded uplink; its return wakes pending reads.
 * @param signal - carrier cancellation, including connection loss.
 * @returns display-safe notices, questions and the committed or cancelled result.
 */
export async function* authorizationStream(
  authorization: AuthorizationService,
  key: CredentialKey,
  method: string,
  input: AsyncIterable<AuthorizationAnswer>,
  signal: AbortSignal,
): RemoteStream<AuthorizationUpdate, AuthorizationAnswer> {
  const lifetime = new AbortController()
  const combined = AbortSignal.any([signal, lifetime.signal])
  const uplink = input[Symbol.asyncIterator]()
  const updates: AuthorizationUpdate[] = []
  let wake: (() => void) | undefined
  let finished = false
  let inputFailed = false
  let sequence = 0
  let pending: { sequence: number; answer: PromiseWithResolvers<string>; choices?: readonly string[] } | undefined
  const publish = (update: AuthorizationUpdate): void => { updates.push(update); wake?.() }
  const cancel = (): void => { pending?.answer.reject(new AuthorizationDeclinedError()); wake?.() }
  combined.addEventListener('abort', cancel, { once: true })

  const receiving = (async () => {
    try {
      for (;;) {
        const next = await uplink.next()
        if (next.done || combined.aborted) break
        const current = pending
        if (current === undefined || current.sequence !== next.value.sequence
          || (current.choices !== undefined && !current.choices.includes(next.value.value))) {
          throw new Error('Unexpected authorization answer')
        }
        pending = undefined
        current.answer.resolve(next.value.value)
      }
    } catch {
      // Uplink parsing and transport errors withdraw this attempt without reflecting user input.
      inputFailed = true
      lifetime.abort()
    } finally {
      // The authorization task can finish while the uplink read is suspended.
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (!finished) lifetime.abort()
    }
  })()

  const running = authorization.begin({
    key, method, signal: combined,
    interaction: {
      notify: (notice) =>{  publish({ kind: 'notice', notice: {
        message: notice.message,
        ...notice.url === undefined ? {} : { url: notice.url },
        ...notice.code === undefined ? {} : { code: notice.code },
      } }) },
      prompt: async (prompt) => {
        if (combined.aborted) throw new AuthorizationDeclinedError()
        if (prompt.signal?.aborted === true) throw new DOMException('Authorization question withdrawn', 'AbortError')
        if (pending !== undefined) throw new Error('Concurrent authorization questions are unsupported')
        const current = { sequence: ++sequence, answer: Promise.withResolvers<string>(),
          ...prompt.kind === 'select' ? { choices: prompt.options.map(option => option.id) } : {} }
        pending = current
        const withdraw = (): void => {
          if (pending !== current) return
          pending = undefined
          // A browser callback withdrawing its losing prompt is not a refusal of the sign-in.
          current.answer.reject(new DOMException('Authorization question withdrawn', 'AbortError'))
          publish({ kind: 'withdrawn', sequence: current.sequence })
        }
        prompt.signal?.addEventListener('abort', withdraw, { once: true })
        const question = prompt.kind === 'select'
          ? { kind: prompt.kind, message: prompt.message, options: prompt.options.map(option => ({
            id: option.id, label: option.label,
            ...option.description === undefined ? {} : { description: option.description },
          })) }
          : { kind: prompt.kind, message: prompt.message, ...prompt.placeholder === undefined ? {} : { placeholder: prompt.placeholder } }
        publish({ kind: 'prompt', sequence: current.sequence, question })
        try { return await current.answer.promise } finally {
          prompt.signal?.removeEventListener('abort', withdraw)
          if (pending === current) pending = undefined
        }
      },
    },
  }).then((outcome) =>{  publish(inputFailed ? { kind: 'failed', reason: 'failed' } : { kind: 'settled', status: outcome.status }) }, (error: unknown) => {
    const reason = error instanceof AuthorizationError && error.code === 'ALREADY_IN_FLIGHT'
      ? 'busy' : error instanceof AuthorizationError && error.code === 'NO_FLOW' ? 'unavailable' : 'failed'
    publish({ kind: 'failed', reason })
  }).finally(() => { finished = true; wake?.() })

  try {
    // Authorization completion changes finished while this generator is suspended.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    while (!finished || updates.length > 0) {
      if (signal.aborted) break
      const update = updates.shift()
      if (update !== undefined) yield update
      else await new Promise<void>((resolve) => { wake = resolve })
    }
  } finally {
    lifetime.abort()
    combined.removeEventListener('abort', cancel)
    await uplink.return?.()
    await Promise.all([receiving, running])
  }
}
