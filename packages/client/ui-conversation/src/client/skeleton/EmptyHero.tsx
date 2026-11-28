// The composer remains in ConversationRoot so switching out of the blank-draft
// phase does not remount its textarea.

import type { ReactNode, RefObject } from 'react'
import {
  FishLogo, IconChevronDownOutlineRegular, IconFolderCloseRegular, IconFolderOpenRegular,
} from '@alakai-harness/alakai-client-ui-primitives'
import { workspaceTitleOf } from '@alakai-harness/alakai-util-workspace-path'
import type { ConversationContentProps } from '../contract/slots.ts'
import css from './HeroShell.module.css'

/** The owner's locale seat type, passed to hero chrome as a plain prop. */
type HeroTranslate = ConversationContentProps['t']

const HAWAIIAN_HEADLINES = [
  'He aha kou manaʻo i kēia lā?',
  'E komo mai!',
  'Pehea au e kōkua ai iā ʻoe i kēia lā?',
] as const

/**
 * Basename label for the workspace chip (the shared derivation);
 * separator-only paths echo the raw cwd.
 * @param cwd - workspace directory path (non-empty).
 * @returns chip label.
 */
export function workspaceLabel(cwd: string): string {
  const base = workspaceTitleOf(cwd)
  return base !== '' ? base : cwd
}

/**
 * The workspace chip (folder + label + chevron), always interactive: before
 * the first message the workspace stays switchable — picking another one
 * moves the New Session flow to that workspace's blank session. Without a
 * label the chip renders its placeholder state: closed folder + the
 * "Choose workspace" call to action.
 * @param props.label - chip label (see {@link workspaceLabel}); omitted → placeholder.
 * @param props.menuOpen - menu expansion echo.
 * @param props.onClick - menu toggle.
 * @returns the chip button element.
 */
export function WorkspaceChip({ buttonRef, label, menuOpen = false, onClick, t }: {
  buttonRef?: RefObject<HTMLButtonElement>
  label?: string | undefined
  menuOpen?: boolean
  onClick?: () => void
  t: HeroTranslate
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={css.workspace}
      data-hero-workspace=""
      aria-label={label === undefined ? t('hero.chooseWorkspace') : `${t('hero.chooseWorkspace')} · ${label}`}
      title={label}
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      onClick={onClick}
    >
      {label === undefined
        ? <IconFolderCloseRegular className={css.folder} size={16} />
        : <IconFolderOpenRegular className={css.folder} size={16} />}
      <span className={css.workspaceLabel}>{label ?? t('hero.chooseWorkspace')}</span>
      <IconChevronDownOutlineRegular className={css.chevron} size={12} />
    </button>
  )
}

/** Hero chrome props. The workspace row rides the InputBar accessory hole, not here. */
export interface HeroShellProps {
  /** The owner's locale seat, passed down as a plain prop. */
  t: HeroTranslate
  /** Authorized renderer for the hero brand-mark slot. */
  renderSlot: ConversationContentProps['renderSlot']
  /** Served Web uses the Hawaiian catalog heading. */
  web?: boolean
  /** Accepted New chat presentation within this Web window. */
  presentation?: number | undefined
  /** Startup issue shown below the heading without changing the workspace selection. */
  problem?: 'workspaceUnavailable' | 'sessionLinkUnavailable' | undefined
  /** Overlay content after the stack (modals). */
  children?: ReactNode
}

/**
 * Render the hero chrome (headline only; no composer, no workspace row).
 * @param props - see {@link HeroShellProps}.
 * @returns the centered hero element tree.
 */
export function HeroShell({ t, renderSlot, web = false, presentation = 0, problem, children }: HeroShellProps) {
  const headline = HAWAIIAN_HEADLINES[presentation % HAWAIIAN_HEADLINES.length] ?? HAWAIIAN_HEADLINES[0]
  return (
    <div className={css.root}>
      <div className={css.stack}>
        <div className={web ? css.webHeadline : css.headline}>
          <span className={css.fishHitbox} aria-hidden="true">
            {renderSlot('conversation.hero.brand.mark', { size: 34, className: css.fish }, {
              fallback: <FishLogo size={34} className={css.fish} />,
            })}
          </span>
          {web ? <h1 lang="haw">{headline}</h1> : (
            <span className={css.titleGroup}>
              <span>{t('hero.headline')}</span>
              <span className={css.previewBadge}>{t('hero.preview')}</span>
            </span>
          )}
        </div>
        {problem !== undefined && <p className={css.startupNotice} role="alert">{t(`hero.${problem}`)}</p>}
        <div className={css.body}>
          {/* The composer remains mounted outside this component. */}
        </div>
      </div>
      {children}
    </div>
  )
}
