/** Real Slot/Factory rendering seats for standalone reasoning component tests. */
import { useState, type ReactNode } from 'react'
import { act, type RenderResult } from '@testing-library/react'
import { onTestFinished } from 'vitest'
import { SlotTestRuntime } from '@alakai-harness/alakai-client-test-runtime'
import { LocaleRuntime } from '@alakai-harness/alakai-client-locale/client'
import { en as commonEn } from '@alakai-harness/alakai-client-locale/src/locales/en.ts'
import { ru as commonRu } from '@alakai-harness/alakai-client-locale/src/locales/ru.ts'
import { createSnapshotStore } from '@alakai-harness/alakai-client-store'
import { SessionId } from '@alakai-harness/alakai-session/types'
import type { PropsRenderFactories, PropsRenderSlots } from '@alakai-harness/alakai-client-ui-slots'
import { en, NS, ru } from '../src/client/locale.ts'
import { derivePresentationPolicy, type CollapseTiming, type FoldedReplies } from '../src/client/presentation-policy.ts'
import { registerChatNodeRenderers } from '../src/client/chat/register-node-renderers.ts'
import type { PerformanceUsageMode, TranscriptViewMode } from '../src/chat-settings.ts'

type RenderSeats = PropsRenderSlots<'conversation.chat.reasoning.body'> & PropsRenderFactories

/**
 * Bind the shipped default Body and Content Factory through the production renderer.
 * @param language - active locale for the official default labels.
 * @returns rendering seats and the registry for replacement/lifecycle assertions.
 */
export async function createReasoningRenderFixture(language = 'ru') {
  const runtime = await SlotTestRuntime.create()
  onTestFinished(() => runtime.dispose())
  const locale = new LocaleRuntime(runtime.ctx)
  runtime.ctx.provide('locale', locale)
  locale.register('common', { en: commonEn, ru: commonRu })
  locale.register(NS, { en, ru })
  locale.setLocale(language)
  runtime.slots.installLocale(locale)
  const captured: { seats?: RenderSeats; setContent?: (content: ReactNode) => void } = {}
  await runtime.root.declare({
    'conversation.chat.reasoning.body': { kind: 'single', scope: 'session' },
  }, function TestRoot(props) {
    const [content, setContent] = useState<ReactNode>(null)
    captured.seats = props
    captured.setContent = setContent
    return content
  })
  const owner = await runtime.mount({
    inject: ['slots'],
    apply: (ctx) => {
      registerChatNodeRenderers(ctx,
        createSnapshotStore<PerformanceUsageMode>('detailed'),
        derivePresentationPolicy(
          createSnapshotStore<TranscriptViewMode>('detailed'),
          createSnapshotStore<CollapseTiming>('completion'),
          createSnapshotStore<FoldedReplies>('all'),
        ))
    },
  })
  await runtime.sessions.add({ id: 'reasoning-fixture' })
  const session = runtime.sessions.retainFor(runtime.ctx, SessionId('reasoning-fixture'))
  const view = runtime.renderRoot()
  const { seats, setContent } = captured
  if (seats === undefined || setContent === undefined) throw new Error('reasoning fixture root did not render')
  const { SessionProvider } = seats
  const renderSlot: RenderSeats['renderSlot'] = (key, props, options) => (
    <SessionProvider session={session}>{seats.renderSlot(key, props, options)}</SessionProvider>
  )
  const update = (content: ReactNode): void => { act(() => { setContent(content) }) }
  const render = (content: ReactNode): RenderResult => {
    update(content)
    return { ...view, rerender: update }
  }
  return { runtime, owner, locale, render, renderSlot, renderFactorySlot: seats.renderFactorySlot }
}
