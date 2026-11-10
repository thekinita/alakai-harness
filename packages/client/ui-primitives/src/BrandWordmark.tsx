import { useId } from 'react'
import { ALAKAI_LOGO_URL, ALAKAI_WORDMARK_URL } from './brand-artwork.ts'
import type { IconProps } from './icons/props.ts'

/** Display options for the official brand wordmark. */
export interface BrandWordmarkProps extends IconProps {
  /** Whether to include the leading whale mark; defaults to true. */
  includeMark?: boolean | undefined
}

/**
 * Render the full brand wordmark.
 * @param props.size - height in px (default 24; width follows the selected artwork).
 * @param props.className - extra class for layout placement.
 * @param props.includeMark - whether to include the leading whale mark.
 * @returns the wordmark svg (aria-hidden decorative brand art).
 */
export function BrandWordmark({ size = 24, className, includeMark = true }: BrandWordmarkProps) {
  const maskId = useId()
  const width = includeMark ? 182 : 156
  return (
    <svg
      width={(size * width) / 24}
      height={size}
      className={className}
      viewBox={includeMark ? '0 0 182 24' : '26 0 156 24'}
      fill="none"
      aria-hidden="true"
    >
      {includeMark && <image href={ALAKAI_LOGO_URL} x="0" y="0" width="24" height="24" />}
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x="26" y="0" width="156" height="24">
          <image href={ALAKAI_WORDMARK_URL} x="26" y="0" width="156" height="24" />
        </mask>
      </defs>
      <rect x="26" y="0" width="156" height="24" fill="currentColor" mask={`url(#${maskId})`} />
    </svg>
  )
}
