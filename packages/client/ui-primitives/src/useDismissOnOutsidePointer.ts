/**
 * Outside-pointer dismissal for trigger-owned popovers (jobs list, Cordis
 * panel): while the surface is open, a pointerdown outside the root closes it.
 */
import { useEffect } from 'react'
import type { RefObject } from 'react'

/**
 * Identify a pinned tooltip linked to a control inside an overlay across a body portal.
 * @param target - pointer target that may be inside the tooltip.
 * @param owners - elements containing the tooltip's possible triggers.
 * @returns whether a linked control belongs to one of the owners.
 */
export function ownsPinnedTooltip(target: Node, ...owners: (HTMLElement | null | undefined)[]): boolean {
  const id = target instanceof Element ? target.closest('[role="tooltip"][data-pinned]')?.id : undefined
  if (!id) return false
  return owners.some(owner => [...owner?.querySelectorAll('[aria-controls], [aria-describedby]') ?? []].some(control =>
    ['aria-controls', 'aria-describedby'].some(attribute => control.getAttribute(attribute)?.split(/\s+/).includes(id))))
}

/**
 * Close an open popover when a pointerdown lands outside its root element.
 * @param root - element containing both the trigger and the open surface.
 * @param open - whether the surface is showing; false detaches the listener.
 * @param setOpen - state setter invoked with false on an outside pointerdown.
 * @param portal - surface portaled outside the root (a `document.body` dialog)
 * that also counts as inside; omit when the root contains the whole popover.
 */
export function useDismissOnOutsidePointer(
  root: RefObject<HTMLElement | null>,
  open: boolean,
  setOpen: (open: boolean) => void,
  portal?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!open) return
    const closeOutside = (event: PointerEvent): void => {
      if (event.target instanceof Node
        && root.current?.contains(event.target) !== true
        && portal?.current?.contains(event.target) !== true
        && !ownsPinnedTooltip(event.target, root.current, portal?.current)) {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => { document.removeEventListener('pointerdown', closeOutside) }
  }, [root, open, setOpen, portal])
}
