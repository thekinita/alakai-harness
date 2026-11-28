// @vitest-environment jsdom
/** The switch follows accepted Host state, including refused and delayed saves. */
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { bindSnapshotSelector } from '@alakai-harness/alakai-client-test-runtime'
import { createSnapshotStore } from '@alakai-harness/alakai-client-store'
import type { ConfigForm, ConfigFormSnapshot } from '@alakai-harness/alakai-client-ui-settings/client'
import type { ComponentProps } from 'react'
import { UploadRow, UploadToast } from '../src/client/UploadRow.tsx'
import { UploadPreference, type UploadSettings } from '../src/client/upload-preference.ts'
import { en, ru } from '../src/client/locales.ts'

afterEach(cleanup)

function fixture(writable = true) {
  const formState = createSnapshotStore<ConfigFormSnapshot<UploadSettings>>({
    status: 'ready', value: { enabled: true }, base: {}, user: {}, revision: 0, writable,
  })
  const set = vi.fn(async (_field: string, enabled: unknown) => {
    formState.update((state) => { state.value = { enabled: enabled === true } })
    return true
  })
  const form: ConfigForm<UploadSettings> = {
    getSnapshot: () => formState.getSnapshot(), subscribe: listener => formState.subscribe(listener),
    set, unset: vi.fn(), mutate: vi.fn(),
  }
  const preference = new UploadPreference(form)
  const props = {
    useUpload: bindSnapshotSelector(formState), useMutation: bindSnapshotSelector(preference.state),
    setEnabled: (enabled: boolean) => preference.setEnabled(enabled), dismiss: () => { preference.dismiss() },
    t: (key: keyof typeof en) => en[key],
  } as ComponentProps<typeof UploadRow>
  return { formState, set, preference, props }
}

it('shows a saved preference and keeps its notice after the row unmounts', async () => {
  const { props, set } = fixture()
  const row = render(<UploadRow {...props} />)
  render(<UploadToast {...props} />)
  expect(screen.getByRole('group', { name: en.title, description: en.description })).toBeTruthy()
  fireEvent.click(screen.getByRole('switch', { name: en.title }))
  await waitFor(() => { expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false') })
  expect(set).toHaveBeenCalledWith('enabled', false)
  row.unmount()
  expect(screen.getByText(en.saved)).toBeTruthy()
  render(<UploadRow {...props} />)
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
})

it.each(['refused', 'rejected'] as const)('retains accepted state after a %s write', async (failure) => {
  const { props, set } = fixture()
  if (failure === 'refused') set.mockResolvedValueOnce(false)
  else set.mockRejectedValueOnce(new Error('Disconnected'))
  const row = render(<UploadRow {...props} />)
  render(<UploadToast {...props} />)
  fireEvent.click(screen.getByRole('switch'))
  expect((await screen.findByRole('alert')).textContent).toBe(en.failed)
  expect(screen.getByRole('group', { description: `${en.description} ${en.failedRetry}` })).toBeTruthy()
  row.unmount()
  render(<UploadRow {...props} />)
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
  expect(screen.getByText(en.failedRetry)).toBeTruthy()
  fireEvent.click(screen.getByRole('switch'))
  await screen.findByText(en.saved)
  expect(set.mock.calls).toEqual([['enabled', false], ['enabled', false]])
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
  expect(screen.queryByText(en.failedRetry)).toBeNull()
})

it('disables input until a pending write settles', async () => {
  const { props, set, preference } = fixture()
  const pending = Promise.withResolvers<boolean>()
  set.mockReturnValue(pending.promise)
  render(<UploadRow {...props} />)
  fireEvent.click(screen.getByRole('switch'))
  expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('group', { description: `${en.description} ${en.saving}` })).toBeTruthy()
  await preference.setEnabled(true)
  expect(set).toHaveBeenCalledTimes(1)
  pending.resolve(false)
  await waitFor(() => { expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(false) })
})

it.each(['loading', 'unavailable'] as const)('explains the disabled switch while %s', (status) => {
  const { formState, props, set } = fixture()
  formState.update((state) => { state.status = status; state.value = undefined })
  render(<UploadRow {...props} />)
  expect(screen.getByRole('group', { description: `${en.description} ${en[status]}` })).toBeTruthy()
  const toggle = screen.getByRole('switch', { name: en.title })
  expect(toggle.hasAttribute('disabled')).toBe(true)
  fireEvent.click(toggle)
  expect(set).not.toHaveBeenCalled()
})

it('shows a failed save without offering a retry when access becomes read-only', async () => {
  const { formState, props, set } = fixture()
  set.mockImplementationOnce(async () => {
    formState.update((state) => { state.writable = false })
    return false
  })
  render(<UploadRow {...props} />)
  fireEvent.click(screen.getByRole('switch'))
  await screen.findByText(en.failed)
  expect(screen.getByRole('group', { description: `${en.description} ${en.readOnly} ${en.failed}` })).toBeTruthy()
  expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(true)
})

it('shows the Russian label and cannot edit read-only settings', async () => {
  const { props, set } = fixture(false)
  const translated: Record<string, string> = ru
  const { container } = render(<UploadRow {...props} t={key => translated[key] ?? key} />)
  await expect(container.textContent + '\n').toMatchFileSnapshot('./expected/upload-row.ru.txt')
  expect(screen.getByRole('group', { name: ru.title, description: `${ru.description} ${ru.readOnly}` })).toBeTruthy()
  expect(screen.getByRole('switch', { name: ru.title }).hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
  fireEvent.click(screen.getByRole('switch'))
  expect(set).not.toHaveBeenCalled()
})
