import { BrandWordmark } from '@alakai-harness/alakai-client-ui-primitives'
import type { SidebarBrandMarkOwnerProps } from '@alakai-harness/alakai-client-ui-sidebar/client'
import type { HeroBrandMarkOwnerProps } from '@alakai-harness/alakai-client-ui-conversation/client'
import logo from './assets/alakai.png'

/**
 * Render the official mark with the presentation requested by its host surface.
 * @param props - Host-supplied mark presentation.
 * @returns the official whale mark.
 */
export function OfficialBrandMark({ size }: SidebarBrandMarkOwnerProps) {
  return <img src={logo} width={size} height={size} style={{ objectFit: 'contain' }} alt="" />
}

/** Render the mark in the conversation hero. @param props - Host size and class. @returns the decorative mark. */
export function HeroBrandMark({ size, className }: HeroBrandMarkOwnerProps) {
  return <img src={logo} width={size} height={size} className={className} style={{ objectFit: 'contain' }} alt="" />
}

/**
 * Render the official name artwork without its independently slotted mark.
 * @returns the official name wordmark.
 */
export function OfficialBrandName() {
  return <BrandWordmark includeMark={false} />
}
