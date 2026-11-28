// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StartedToolCall, ToolResultNode } from '@alakai-harness/alakai-client-ui-chat/client'
import type { ToolCallOwnerProps } from '@alakai-harness/alakai-client-ui-tool/client'
import { makeTranslate } from '@alakai-harness/alakai-client-test-runtime'
import { ru as commonRu } from '@alakai-harness/alakai-client-locale/src/locales/ru.ts'
import { PartialArguments } from '@alakai-harness/alakai-util-values'
import { SkillRow } from '../src/client/SkillRow.tsx'
import { ru } from '../src/client/locales.ts'

type SkillRowProps = Parameters<typeof SkillRow>[0]

const t: SkillRowProps['t'] = makeTranslate(ru, commonRu)

afterEach(cleanup)

function settled(over: Partial<ToolResultNode> = {}): ToolResultNode {
  const call = over.call === undefined ? { name: 'skill', argsRaw: '{"name":"alakai-manage-issues"}' } : over.call
  return {
    kind: 'tool-result',
    seq: 3,
    time: 3_000,
    callId: 'call-skill',
    name: call?.name ?? '', args: call === null ? PartialArguments.EMPTY : PartialArguments.fromText(call.argsRaw),
    call,
    callTime: 2_000,
    content: [{ type: 'text', text: 'Follow the issue workflow.\nKeep project fields in sync.' }],
    isError: false,
    subCalls: [],
    ...over,
  }
}

function running(argsRaw = '{"name":"alakai-manage-issues"}'): StartedToolCall {
  return {
    phase: 'start' as const, args: PartialArguments.fromText(argsRaw), callId: 'call-skill', name: 'skill', argsRaw, turn: 1, step: 1, time: 2_000, subCalls: [],
  }
}

function props(block: SkillRowProps['block'], inspect?: () => void): SkillRowProps {
  const owner: ToolCallOwnerProps = {
    callId: block.callId,
    toolName: 'skill',
    ...('kind' in block ? { phase: 'result' as const, block }
      : block.phase === 'preparing' ? { phase: 'preparing' as const, block } : { phase: 'start' as const, block }),
    useDisclosure: () => ({ expanded: false, setExpanded: vi.fn(), toggle: vi.fn() }),
    loadImage: vi.fn<ToolCallOwnerProps['loadImage']>(),
    openFile: vi.fn(),
    inspect,
  }
  return { ...owner, t } as SkillRowProps
}

describe('SkillRow', () => {
  it('shows preparation without arguments, instructions, or disclosure', () => {
    const view = render(<SkillRow {...props({
      phase: 'preparing', args: PartialArguments.EMPTY, callId: 'call-skill', name: 'skill', turn: 1, step: 1, time: 1, subCalls: [],
    })} />)
    expect(view.getByText('Подготовка к загрузке навыка')).toBeTruthy()
    expect(view.container.querySelector('svg')).not.toBeNull()
    expect(view.queryByRole('button')).toBeNull()
    expect(view.container.querySelector('pre')).toBeNull()
  })

  it('renders a compact summary and discloses the exact instructions', () => {
    const inspect = vi.fn()
    const view = render(<SkillRow {...props(settled(), inspect)} />)
    const row = screen.getByRole('button', { name: `${ru['row.title']}alakai-manage-issues` })
    expect(row.getAttribute('aria-expanded')).toBe('false')
    expect(view.container.querySelector('[data-tool="skill"]')?.getAttribute('data-state')).toBe('ok')
    expect(view.container.querySelector('[data-tool="skill"] svg')?.getAttribute('width')).toBe('14')
    expect(screen.queryByLabelText('Инструкции')).toBeNull()

    fireEvent.click(row)
    expect(row.getAttribute('aria-expanded')).toBe('true')
    const card = screen.getByLabelText('Инструкции')
    expect(row.getAttribute('aria-controls')).toBe(card.id)
    expect(card.textContent).toBe(`${ru['row.instructions']}Follow the issue workflow.\nKeep project fields in sync.`)
    expect(view.container.textContent).not.toContain('{"name":"alakai-manage-issues"}')
    fireEvent.click(screen.getByRole('button', { name: ru['row.inspect'] }))
    expect(inspect).toHaveBeenCalledTimes(1)

    fireEvent.click(row)
    expect(row.getAttribute('aria-expanded')).toBe('false')
    expect(row.hasAttribute('aria-controls')).toBe(false)
  })

  it('supports Enter and Space while ignoring unrelated keys', () => {
    render(<SkillRow {...props(settled())} />)
    const row = screen.getByRole('button')
    row.focus()
    fireEvent.keyDown(row, { key: 'Escape' })
    expect(row.getAttribute('aria-expanded')).toBe('false')
    fireEvent.keyDown(row, { key: 'Enter' })
    expect(row.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(row, { key: 'Enter', repeat: true })
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(row)
    fireEvent.keyDown(row, { key: ' ' })
    expect(row.getAttribute('aria-expanded')).toBe('false')
  })

  it('keeps long names and instruction text literal and exposes a keyboard scroll target', () => {
    const name = 'review-' + 'long-name-'.repeat(40)
    const output = '<script>alert("skill")</script>\n' + 'Read the exact instructions.\n'.repeat(80)
    const view = render(<SkillRow {...props(settled({
      call: { name: 'skill', argsRaw: JSON.stringify({ name }) },
      content: [{ type: 'text', text: output }],
    }))} />)
    const row = screen.getByRole('button')
    expect(row.textContent).toContain(name)
    fireEvent.click(row)
    const instructions = view.container.querySelector('pre')!
    expect(instructions.textContent).toBe(output)
    expect(view.container.querySelector('script')).toBeNull()
    expect(instructions.tabIndex).toBe(0)
    instructions.focus()
    expect(document.activeElement).toBe(instructions)
  })

  it('addresses each expanded instructions panel separately', () => {
    render(<><SkillRow {...props(settled())} /><SkillRow {...props(settled())} /></>)
    const rows = screen.getAllByRole('button')
    for (const row of rows) fireEvent.click(row)
    const panels = screen.getAllByLabelText('Инструкции')
    expect(panels[0]!.id).not.toBe(panels[1]!.id)
    expect(rows.map(row => row.getAttribute('aria-controls'))).toEqual(panels.map(panel => panel.id))
  })

  it('keeps a running call compact and announces its state', () => {
    const view = render(<SkillRow {...props(running())} />)
    const row = view.container.querySelector('[data-tool="skill"] > div')!
    expect(row.getAttribute('role')).toBeNull()
    expect(view.container.textContent).toContain(ru['row.running'])
    expect(view.container.textContent).toContain('alakai-manage-issues')
    expect(view.container.querySelector('svg[data-icon="dsw-icon-skill-outline-regular"]')).not.toBeNull()
  })

  it('uses the first failure line in the summary and exposes the full error', () => {
    const view = render(<SkillRow {...props(settled({
      content: [{ type: 'text', text: 'SkillError: missing resource\nCheck SKILL.md.' }],
      isError: true,
      error: { name: 'SkillError', code: 'missing' },
    }))} />)
    const row = screen.getByRole('button', { name: `${ru['row.failed']}${ru['row.title']}SkillError: missing resource` })
    expect(view.container.querySelector('[data-tool="skill"]')?.getAttribute('data-state')).toBe('error')
    expect(view.container.querySelector('[data-tool="skill"] [role="button"] svg')).not.toBeNull()
    expect(view.container.querySelector('[data-tool="skill"] [data-state]')).toBeNull()
    expect(row.textContent).not.toContain('Check SKILL.md.')
    fireEvent.click(row)
    const output = view.container.querySelector('pre')!
    expect(output.textContent).toBe('SkillError: missing resource\nCheck SKILL.md.')
    expect(output.getAttribute('data-error')).toBe('true')
  })

  it('renders stopped, structured, and structured-error durable outcomes', () => {
    const stoppedView = render(<SkillRow {...props(settled({
      error: { name: 'InterruptedError', code: 'interrupted' },
    }))} />)
    const stoppedSummary = stoppedView.getByText(ru['row.stopped'])
    expect(stoppedSummary.parentElement?.className).toContain('stoppedSummary')
    expect(stoppedView.container.querySelector('[data-tool="skill"] [role="button"] svg')).not.toBeNull()
    expect(stoppedView.container.querySelector('[data-tool="skill"] [data-state]')).toBeNull()
    cleanup()

    const structuredView = render(<SkillRow {...props(settled({
      content: [{ type: 'reasoning', text: 'structured instruction note' }],
    }))} />)
    fireEvent.click(screen.getByRole('button'))
    expect(structuredView.container.textContent).toContain('"type": "reasoning"')
    cleanup()

    render(<SkillRow {...props(settled({
      content: [],
      isError: true,
      error: { name: 'SkillError', code: 'missing' },
    }))} />)
    const errorRow = screen.getByRole('button', { name: `${ru['row.failed']}${ru['row.title']}SkillError: missing` })
    fireEvent.click(errorRow)
    expect(screen.getAllByText('SkillError: missing')).toHaveLength(2)
  })

  it('falls back to durable args or call id when the skill name is unavailable', () => {
    const invalid = render(<SkillRow {...props(running('{"name":\n'))} />)
    expect(invalid.container.textContent).toContain('{"name":')
    cleanup()

    const scalar = render(<SkillRow {...props(running('"raw-name"'))} />)
    expect(scalar.container.textContent).toContain('"raw-name"')
    cleanup()

    const emptyName = render(<SkillRow {...props(running('{"name":""}'))} />)
    expect(emptyName.container.textContent).toContain('{"name":""}')
    cleanup()

    const blank = render(<SkillRow {...props(settled({ call: null, content: [] }))} />)
    expect(blank.container.textContent).toContain('call-skill')
    expect(blank.container.querySelector('[role="button"]')).toBeNull()
    expect(blank.container.textContent).not.toContain(ru['row.running'])
  })
})
