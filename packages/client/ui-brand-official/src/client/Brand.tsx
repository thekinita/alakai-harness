/** Official static whale mark for the sidebar and Conversation Hero. */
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

/**
 * Render the decorative mark above the Conversation Hero heading.
 * @param props - Host-supplied mark size and class.
 * @returns the static mark.
 */
export function HeroBrandMark({ size, className }: HeroBrandMarkOwnerProps) {
  return <img src={logo} width={size} height={size} className={className} style={{ objectFit: 'contain' }} alt="" />
}
