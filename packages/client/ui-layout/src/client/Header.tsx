/** Global header seats and retained contribution presentation. */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { IconUserOutlineRegular, MenuSurface } from '@alakai-harness/alakai-client-ui-primitives'
import type { PropsRenderSlots } from '@alakai-harness/alakai-client-ui-slots'
import css from './Header.module.css'

type HeaderProps = PropsRenderSlots<'shell.header.search' | 'shell.header.account' | 'shell.header.accountActions' | 'shell.header.contributions'> & {
  narrow: boolean
  label: string
  inert: boolean
  menuAvailable: boolean
}

const FOCUSABLE = 'button:not(:disabled), a[href], [tabindex="0"], [role="menuitem"][tabindex="-1"]'

function available(element: Element | null): element is HTMLElement {
  return element instanceof HTMLElement && element.isConnected
    && element.closest('[hidden], [inert], [aria-hidden="true"], [aria-disabled="true"], :disabled') === null
}

/**
 * Render header seats and retain contribution instances across placements.
 * @param props - Root slots, responsive placement, and the account trigger label.
 * @returns Header controls and their current menu placement.
 */
export function Header({ renderSlot, narrow, label, inert, menuAvailable }: HeaderProps) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const trigger = useRef<HTMLButtonElement | null>(null)
  const detachedTriggerHadFocus = useRef(false)
  const attachTrigger = useCallback((button: HTMLButtonElement | null) => {
    if (button === null && trigger.current === document.activeElement) detachedTriggerHadFocus.current = true
    trigger.current = button
  }, [])
  const contributions = useRef<HTMLDivElement>(null)
  const accountMenu = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLElement>(null)
  const previousNarrow = useRef(narrow)
  const focusedContribution = useRef<Element | null>(null)
  const focusedDesktopAccount = useRef<Element | null>(null)
  const returnToContribution = useRef<HTMLElement | null>(null)
  const focusFallback = useCallback(() => {
    trigger.current?.focus()
    if (document.activeElement !== trigger.current) header.current?.querySelector<HTMLElement>(`.${css.search} button`)?.focus()
  }, [])
  const dismiss = useCallback(() => {
    setOpen(false)
    focusFallback()
  }, [focusFallback])

  useLayoutEffect(() => {
    if (previousNarrow.current === narrow) {
      if (!menuAvailable && (open || detachedTriggerHadFocus.current)) {
        detachedTriggerHadFocus.current = false
        setOpen(false)
        focusFallback()
        return
      }
      if (!open) return
      const menu = narrow ? contributions.current : accountMenu.current
      const preferred = returnToContribution.current
      if (narrow && available(preferred)) preferred.focus()
      else Array.from(menu?.querySelectorAll(FOCUSABLE) ?? []).find(available)?.focus()
      returnToContribution.current = null
      return
    }
    previousNarrow.current = narrow
    const focused = focusedContribution.current
    if (narrow) {
      if (focused instanceof HTMLElement) {
        returnToContribution.current = focused
        trigger.current?.focus()
      } else if (focusedDesktopAccount.current) {
        focusFallback()
      }
      focusedDesktopAccount.current = null
    } else if (document.activeElement === trigger.current || detachedTriggerHadFocus.current || focused !== null) {
      const restore = focused ?? returnToContribution.current
      if (available(restore)) restore.focus()
      else focusFallback()
      returnToContribution.current = null
      detachedTriggerHadFocus.current = false
    }
    setOpen(false)
  }, [focusFallback, menuAvailable, narrow, open])

  useEffect(() => {
    const menu = accountMenu.current
    if (menu === null || !open) return
    const observer = new MutationObserver(() => {
      const focused = focusedDesktopAccount.current
      if (focused === null || available(focused)) return
      focusedDesktopAccount.current = null
      dismiss()
    })
    observer.observe(menu, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['disabled', 'hidden', 'aria-disabled', 'aria-hidden'] })
    return () => { observer.disconnect() }
  }, [dismiss, narrow, open])

  useEffect(() => {
    const container = contributions.current
    if (container === null) return
    const onFocus = (event: FocusEvent) => {
      focusedContribution.current = event.target instanceof Element ? event.target : null
    }
    const onBlur = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && !container.contains(event.relatedTarget)) focusedContribution.current = null
    }
    const observer = new MutationObserver(() => {
      const focused = focusedContribution.current
      if (focused === null || available(focused)) return
      focusedContribution.current = null
      setOpen(false)
      focusFallback()
    })
    container.addEventListener('focusin', onFocus)
    container.addEventListener('focusout', onBlur)
    observer.observe(container, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['disabled', 'hidden', 'aria-disabled', 'aria-hidden'] })
    return () => {
      container.removeEventListener('focusin', onFocus)
      container.removeEventListener('focusout', onBlur)
      observer.disconnect()
    }
  }, [focusFallback, narrow])

  useEffect(() => {
    if (!open) return
    const menu = narrow ? contributions.current : accountMenu.current
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key !== 'Escape') {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
        const items = Array.from(menu?.querySelectorAll(FOCUSABLE) ?? []).filter(available)
        if (items.length === 0) return
        const current = items.findIndex(item => item === document.activeElement)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
          : event.key === 'ArrowDown' ? (current + 1) % items.length : (Math.max(current, 0) - 1 + items.length) % items.length
        event.preventDefault()
        items[next]?.focus()
        return
      }
      event.preventDefault()
      dismiss()
    }
    const dismissOutside = (event: Event) => {
      if (!(event.target instanceof Node) || trigger.current?.contains(event.target) || menu?.contains(event.target)) return
      setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('focusin', dismissOutside)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('focusin', dismissOutside)
    }
  }, [open, narrow, dismiss])

  const accountItems = <div className={css.accountItems}>{renderSlot('shell.header.accountActions', { dismiss })}</div>
  return <header ref={header} className={css.header} data-shell-header data-narrow={narrow || undefined} data-window-drag
    {...{ inert: inert ? '' : undefined }}>
    <div className={css.search}>{renderSlot('shell.header.search', {})}</div>
    <div className={css.actions}>
      <MenuSurface ref={contributions} id={narrow ? menuId : undefined} className={css.contributions} paint={narrow && open}
        data-narrow={narrow || undefined} role={narrow && open ? 'menu' : undefined}
        aria-label={narrow && open ? label : undefined}
        style={{ visibility: narrow && !open ? 'hidden' : undefined }}
        {...{ inert: narrow && !open ? '' : undefined }}>
        <div className={css.contributionContent}>
          {renderSlot('shell.header.contributions', { placement: narrow ? 'menu' : 'desktop' })}
        </div>
        {narrow && accountItems}
      </MenuSurface>
      {!narrow && <MenuSurface ref={accountMenu} id={menuId} className={css.accountMenu} paint={open}
        role={open ? 'menu' : undefined} aria-label={open ? label : undefined}
        onFocusCapture={(event) => { focusedDesktopAccount.current = event.target }}
        onBlurCapture={(event) => {
          if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
            focusedDesktopAccount.current = null
          }
        }}
        style={{ visibility: open ? undefined : 'hidden' }} {...{ inert: open ? undefined : '' }}>
        {accountItems}
      </MenuSurface>}
      {menuAvailable && <button ref={attachTrigger} type="button" className={css.trigger} aria-label={label} aria-haspopup="menu" data-header-account
        aria-controls={open ? menuId : undefined} aria-expanded={open} onClick={() => { setOpen(value => !value) }}>
        {renderSlot('shell.header.account', {}, { fallback: <IconUserOutlineRegular size={16} /> })}
      </button>}
      <span className={css.accountPlaceholder} aria-hidden="true"><IconUserOutlineRegular size={16} /></span>
    </div>
  </header>
}
