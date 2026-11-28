// @vitest-environment jsdom
/** The body registers into the shared card registry with its copy and leaves both on unload. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@alakai-harness/alakai-client-locale/client'
import { ToolCallId } from '@alakai-harness/alakai-llm/brand'
import { SessionId } from '@alakai-harness/alakai-session/types'
import type { ActionCardDescriptor } from '@alakai-harness/alakai-client-ui-action-cards/client'
import { FoldedText } from '@alakai-harness/alakai-client-ui-action-cards/src/client/Card.tsx'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { apply, inject } from '../src/client/mount.ts'
import { apply as hostApply } from '../src/index.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => { cleanup(); localStorage.clear() })

it('registers the page body and its copy for the plugin lifetime', async () => {
  hostApply()
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  const unregister = vi.fn()
  const register = vi.fn((_descriptor: ActionCardDescriptor<'creationRecommendations'>) => unregister)
  ctx.provide('actionCards', { register })
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  const fiber = await ctx.plugin({ inject, apply })
  const descriptor = register.mock.calls[0]![0]
  expect(descriptor).toMatchObject({ action: 'create_personalized_page', locale: 'creationRecommendations' })
  expect(locale.bind('creationRecommendations')('heading')).toBe('Personalized pages')
  const t = locale.bind('creationRecommendations')
  const act = vi.fn()
  const card = (callId = 'card', sessionId = 'session') => <descriptor.Body proposal={{ callId: ToolCallId(callId), turn: 1, action: 'create_personalized_page', title: 'Counter', brief: 'Keep count.',
    details: { slot: 'page' } }} decision={undefined} sessionId={SessionId(sessionId)} summary={null} Folded={FoldedText} act={act} t={t} />
  const view = render(card())
  expect(screen.getByRole('note').textContent).toContain(en.creationCost)
  for (const [callId, sessionId] of [['next-card', 'session'], ['next-card', 'next-session']]) {
    fireEvent.click(screen.getByRole('button', { name: 'Add to: Session tab' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Write your own/ }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'A private placement draft' } })
    view.rerender(card(callId, sessionId))
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('button', { name: 'Add to: Session tab' })).toBeTruthy()
  }
  expect(act).not.toHaveBeenCalled()
  await fiber.dispose()
  expect(unregister).toHaveBeenCalledOnce()
  expect(locale.bind('creationRecommendations')('heading')).toBe('heading')
})
