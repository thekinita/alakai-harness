// @vitest-environment jsdom
/** Viewer-owned lineage markers alongside the shared Session menu. */
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@alakai-harness/alakai-client-locale/client'
import { SlotRegistry } from '@alakai-harness/alakai-client-ui-renderer/client'
import type { SessionId } from '@alakai-harness/alakai-session/types'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { apply, inject } from '../src/client/viewer-session-row.tsx'
import { en, NS, ru } from '../src/client/locales.ts'

const SHARED = 'shared' as SessionId
const contexts: Context[] = []

afterEach(async () => {
  cleanup()
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
})

/** Mount the viewer's lineage contribution under the sidebar's declared slots. */
async function bench() {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.get('slots') as SlotRegistry
  slots.register({ name: 'root', children: {
    'sidebar.workspaces.session.menu.item': { kind: 'list', scope: 'root' },
    'sidebar.session.row.leading': { kind: 'list', scope: 'root' },
  } } as never, () => null)
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('ru')
  ctx.provide('locale', locale)
  locale.register(NS, { ru, en })
  await ctx.plugin({ inject: [...inject], apply }).await()
  const entry = slots.entriesOfSlot('sidebar.session.row.leading')[0]!
  const View = entry.component as (props: Record<string, unknown>) => ReactNode
  const marker = (projectionValues?: unknown, sourceTitle?: string) => render(<View
    sessionId={SHARED} t={locale.bind('liveshare')}
    useSessions={(selector: (value: unknown) => unknown) => selector({ byId: {
      [SHARED]: { id: SHARED, projectionValues },
      'fx-source': { id: 'fx-source', title: sourceTitle },
    } })}
  />)
  return { slots, marker }
}

describe('viewer Session lineage', () => {
  it('contributes no duplicate Session menu actions', async () => {
    const page = await bench()
    expect(page.slots.entriesOfSlot('sidebar.workspaces.session.menu.item')).toEqual([])
  })

  it.each([undefined, {}, { forkLineage: null }, { forkLineage: [] },
    { forkLineage: { origin: 'root' } }, { forkLineage: { origin: 'fork', workspaceReadOnly: false } },
  ])('leaves a non-viewer lineage unmarked (%j)', async (projectionValues) => {
    const page = await bench()
    expect(page.marker(projectionValues).container.textContent).toBe('')
  })

  it.each([undefined, 'missing-source'])('uses the branch label without a known source title (%s)', async (sourceSessionId) => {
    const page = await bench()
    const view = page.marker({ forkLineage: { origin: 'fork', workspaceReadOnly: true, sourceSessionId } })
    const marker = view.getByRole('img', { name: ru['viewer.row.fork'] })
    expect(marker.tabIndex).toBe(0)
    fireEvent.focus(marker)
    expect(screen.getByRole('tooltip').textContent).toContain(ru['viewer.row.fork'])
  })

  it('marks a branch with the title its source Session carries', async () => {
    const page = await bench()
    const view = page.marker({ forkLineage: {
      origin: 'fork', workspaceReadOnly: true, sourceSessionId: 'fx-source',
    } }, '上游会话')
    const label = ru['viewer.row.forkSource'].replace('{title}', '上游会话')
    const marker = view.getByRole('img', { name: label })
    fireEvent.focus(marker)
    expect(screen.getByRole('tooltip').textContent).toContain(label)
    expect(view.container.querySelector('[role="tooltip"]')).toBeNull()
  })
})
