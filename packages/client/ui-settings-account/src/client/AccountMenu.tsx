/** Account menu content and authorization feedback for the Web header and Desktop launcher. */
import { useEffect, useRef, useState } from 'react'
import {
  Toast, Menu, MenuItemButton, IconEllipsisOutlineMedium, IconPaperPlaneOutlineMedium, IconSettingsOutlineMedium, IconUserOutlineMedium,
} from '@alakai-harness/alakai-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@alakai-harness/alakai-client-ui-slots'
import type { AccountSectionInjected, AccountSnapshot } from './AccountSection.tsx'
import { SignOutDialog } from './SignOutDialog.tsx'
import { SignInDialog } from './SignInDialog.tsx'
import { LogoutIcon } from './LogoutIcon.tsx'
import { AccountAvatar } from './AccountAvatar.tsx'
import { AccountNoticeStack } from './AccountNotice.tsx'
import css from './AccountMenu.module.css'

/** Settings onboarding entry that edits the official DeepSeek API key. */
export const API_KEY_EDITOR_ID = 'deepseek-official'

/** Desktop account launcher composed by the settings shell. */
export type AccountMenuProps = PropsRuntime<'settings.launcher'> & PropsLocale<'settings.account'> & InjectFace<AccountSectionInjected>

type AccountTaskImpact = boolean | 'unknown'
type SignOutRequest = { phase: 'checking' } | { phase: 'confirmation'; impact: AccountTaskImpact }

/** Web authorization state that stays available across account-menu placements. */
export interface HeaderAccountSnapshot extends AccountSnapshot {
  signOutRequest: SignOutRequest | undefined
  apiKeyEditorAvailable: boolean
}

/** Account-owned callbacks and state for the Web header and overlay entries. */
export interface HeaderAccountInjected extends AccountSectionInjected {
  hooks: Omit<AccountSectionInjected['hooks'], 'account'> & { account: HostObservable<HeaderAccountSnapshot> }
  /** @returns after the current task check is ready to confirm or its account is withdrawn. */
  requestSignOut(): Promise<void>
  /** Clear the pending confirmation. */
  closeSignOut(): void
  /** Open the registered account onboarding editor. */
  openApiKeyEditor(): void
}

function useRefreshOnSettingsEntry(settingsOpen: boolean, refreshAccount: AccountSectionInjected['refreshAccount']): void {
  const settingsWasOpen = useRef(false)
  useEffect(() => {
    if (settingsOpen && !settingsWasOpen.current) void refreshAccount()
    settingsWasOpen.current = settingsOpen
  }, [refreshAccount, settingsOpen])
}

function startSignIn(start: AccountSectionInjected['start']): void {
  // The account operation reports start failures in the dialog.
  void start().catch((_error) => {})
}

type AccountActivityProps = Pick<AccountMenuProps,
  'useTheme' | 'subscribeModelSignInRequired' | 'subscribeSessionExpired' | 'showLogin' | 'start' | 'cancel' | 'signOut' | 't'> & {
  account: AccountSnapshot
  signOutImpact: AccountTaskImpact | undefined
  closeSignOut: () => void
  openApiKeyEditor: (() => void) | undefined
}

function AccountActivity({
  account, useTheme, subscribeModelSignInRequired, subscribeSessionExpired, showLogin, start, cancel, signOut, t,
  signOutImpact, closeSignOut, openApiKeyEditor,
}: AccountActivityProps) {
  const colorScheme = useTheme(snapshot => snapshot.active.colorScheme)
  const [signInNotice, setSignInNotice] = useState(0)
  useEffect(() => subscribeModelSignInRequired?.(() => { setSignInNotice(value => value + 1) }), [subscribeModelSignInRequired])
  const [expiryNotice, setExpiryNotice] = useState(false)
  useEffect(() => subscribeSessionExpired?.(() => { setExpiryNotice(true) }), [subscribeSessionExpired])
  return <>
    {signInNotice > 0 && <Toast key={signInNotice} text={t('modelSignInRequired')} onDone={() => { setSignInNotice(0) }} />}
    {expiryNotice && <Toast text={t('sessionExpired')} onDone={() => { setExpiryNotice(false) }} />}
    {account.loginVisible && !account.onboarding && <SignInDialog account={account} colorScheme={colorScheme}
      start={start} cancel={cancel} t={t} close={() => { showLogin(false) }}
      useApiKey={openApiKeyEditor && (() => { showLogin(false); openApiKeyEditor() })} />}
    {account.view?.status === 'credential-stored' && signOutImpact !== undefined
      && <SignOutDialog running={signOutImpact} signOut={signOut} close={closeSignOut} t={t} />}
  </>
}

/** The Desktop signed-in label stays empty while the profile loads.
 * @param props - sidebar geometry, settings navigation and account operations.
 * @returns the Desktop account launcher.
 */
export function AccountMenu({
  wide, settingsShortcut, openSettings, openOnboarding, settingsOpen, useAccount, hasRunningAccountTasks,
  refreshAccount, bonusNoticeShown, bonusNoticeDismissed, contactUs, avatarFailed, ...activity
}: AccountMenuProps) {
  const { t, start } = activity
  const anchor = useRef<HTMLDivElement>(null)
  useRefreshOnSettingsEntry(settingsOpen, refreshAccount)
  const account = useAccount(state => state)
  const signedIn = account.view?.status === 'credential-stored'
  const profile = account.details?.profile
  const label = profile === undefined ? null : profile.status === 'ready'
    ? profile.value.name ?? profile.value.contact ?? t('signedIn') : t('signedIn')
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [signOutImpact, setSignOutImpact] = useState<AccountTaskImpact>()
  const requestSignOut = async () => {
    setBusy(true)
    try { setSignOutImpact(await hasRunningAccountTasks()); setOpen(false) }
    catch (_error) { setSignOutImpact('unknown'); setOpen(false) }
    finally { setBusy(false) }
  }
  return <div ref={anchor} className={css.root} data-inset={signedIn && wide}>
    {signedIn && !account.desktopOnboardingVisible && !account.onboarding && account.notices && <AccountNoticeStack
      notices={account.notices}
      anchor={anchor} title={t('bonusNoticeTitle')} closeLabel={t('close')}
      onShown={bonusNoticeShown} onDismiss={bonusNoticeDismissed} />}
    <Menu open={open} side="top" portal autoFocus className={css.anchor} listClassName={signedIn ? undefined : css.signedOutMenu}
      anchor={<button ref={trigger} type="button" className={css.trigger} data-collapsed={!wide} data-signed-out={!signedIn} aria-label={t('menu')}
        aria-haspopup="menu" aria-expanded={open} onClick={() => { setOpen(value => !value) }}>
        {signedIn
          ? <span className={css.avatar} data-avatar-status={account.avatar?.status}>
            <AccountAvatar avatar={account.avatar} avatarFailed={avatarFailed} />
          </span>
          : <IconEllipsisOutlineMedium size={14} />}
        {wide && <span className={css.label}>{signedIn ? label : t('more')}</span>}
      </button>}
      items={[
        { id: 'settings', label: t('settings'), icon: <IconSettingsOutlineMedium size={16} />,
          ...(settingsShortcut === undefined ? {} : { shortcut: settingsShortcut }) },
        { id: 'contact', label: t('contactUs'), icon: <IconPaperPlaneOutlineMedium size={16} /> },
        ...(signedIn ? [{ id: 'signout', label: t('signOut'), icon: <LogoutIcon />, disabled: busy }]
          : [{ id: 'signin', label: t('signIn'), icon: <IconUserOutlineMedium size={16} /> }]),
      ]}
      onClose={() => { setOpen(false) }}
      onSelect={(id) => {
        if (id === 'settings') { setOpen(false); trigger.current?.focus(); openSettings() }
        else if (id === 'contact') { setOpen(false); contactUs() }
        else if (id === 'signin') { setOpen(false); startSignIn(start) }
        else void requestSignOut()
      }} />
    <AccountActivity {...activity} account={account} signOutImpact={signOutImpact}
      closeSignOut={() => { setSignOutImpact(undefined) }} openApiKeyEditor={() => { openOnboarding(API_KEY_EDITOR_ID) }} />
  </div>
}

/** Read the Settings owner's entry and onboarding actions without rendering sidebar chrome.
 * @param props - Settings entry state, refresh, and editor registration.
 * @returns no visible content.
 */
export function AccountSettingsBridge({ settingsOpen, openOnboarding, refreshAccount, bindApiKeyEditor }:
  Pick<AccountMenuProps, 'settingsOpen' | 'openOnboarding' | 'refreshAccount'> & {
    bindApiKeyEditor(open: () => void): () => void
  }) {
  const latest = useRef(openOnboarding)
  useRefreshOnSettingsEntry(settingsOpen, refreshAccount)
  useEffect(() => { latest.current = openOnboarding }, [openOnboarding])
  useEffect(() => bindApiKeyEditor(() => { latest.current(API_KEY_EDITOR_ID) }), [bindApiKeyEditor])
  return null
}

/** @param props - shared picture outcome and failure reporter. @returns the header trigger's decorative avatar. */
export function HeaderAccountAvatar({ useAccount, avatarFailed }:
  PropsRuntime<'shell.header.account'> & Pick<InjectFace<AccountSectionInjected>, 'useAccount' | 'avatarFailed'>) {
  const avatar = useAccount(account => account.view?.status === 'credential-stored' && !account.failed ? account.avatar : undefined)
  return <span className={css.avatar} data-avatar-status={avatar?.status} aria-hidden="true">
    <AccountAvatar avatar={avatar} avatarFailed={avatarFailed} />
  </span>
}

/** @param props - safe account state and localized copy. @returns the menu's noninteractive account summary. */
export function HeaderAccountProfile({ useAccount, t }:
  PropsRuntime<'shell.header.accountActions'> & PropsLocale<'settings.account'> & Pick<InjectFace<AccountSectionInjected>, 'useAccount'>) {
  const { details, view, failed } = useAccount(account => account)
  const signedIn = view?.status === 'credential-stored'
  const profile = signedIn && !failed && details?.profile?.status === 'ready' ? details.profile.value : undefined
  const name = profile?.name ?? profile?.contact ?? t(failed || view === undefined ? 'nav' : signedIn ? 'signedIn' : 'signedOut')
  const status = failed ? t('accountStatusUnavailable')
    : view === undefined || (signedIn && details?.profile === undefined) ? t('loading')
    : signedIn && details?.profile?.status === 'failed' ? t('profileUnavailable') : undefined
  const contact = profile?.contact === name ? undefined : profile?.contact
  return <>
    <div className={css.headerProfile} role="presentation">
      <span>{name}</span>
      {status !== undefined
        ? <span className={css.headerProfileDetail} role="status">{status}</span>
        : contact && <span className={css.headerProfileDetail}>{contact}</span>}
    </div>
    <div className={css.headerDivider} role="separator" />
  </>
}

/** @param props - live authorization state and menu dismissal. @returns the granted account actions. */
export function HeaderAccountActions({ dismiss, useAccount, contactUs, start, requestSignOut, t }:
  PropsRuntime<'shell.header.accountActions'> & PropsLocale<'settings.account'>
  & Pick<InjectFace<HeaderAccountInjected>, 'useAccount' | 'contactUs' | 'start' | 'requestSignOut'>) {
  const { view, signOutRequest } = useAccount(account => account)
  return <>
    <MenuItemButton icon={<IconPaperPlaneOutlineMedium size={16} />} onSelect={() => { dismiss(); contactUs() }}>{t('contactUs')}</MenuItemButton>
    {view?.status === 'credential-stored'
      ? <MenuItemButton icon={<LogoutIcon />} disabled={signOutRequest !== undefined}
        onSelect={() => { dismiss(); void requestSignOut() }}>{t('signOut')}</MenuItemButton>
      : <MenuItemButton icon={<IconUserOutlineMedium size={16} />}
        onSelect={() => { dismiss(); startSignIn(start) }}>{t('signIn')}</MenuItemButton>}
  </>
}

/** @param props - authorization state and shared notices. @returns feedback that stays mounted when the menu closes. */
export function HeaderAccountOverlay({
  useAccount, closeSignOut, openApiKeyEditor, bonusNoticeShown, bonusNoticeDismissed, ...activity
}: PropsRuntime<'shell.overlay'> & PropsLocale<'settings.account'> & InjectFace<HeaderAccountInjected>) {
  const account = useAccount(state => state)
  const { t } = activity
  return <>
    {account.view?.status === 'credential-stored' && !account.onboarding && account.notices && <AccountNoticeStack
      notices={account.notices} title={t('bonusNoticeTitle')} closeLabel={t('close')}
      onShown={bonusNoticeShown} onDismiss={bonusNoticeDismissed} />}
    <AccountActivity {...activity} account={account}
      signOutImpact={account.signOutRequest?.phase === 'confirmation' ? account.signOutRequest.impact : undefined}
      closeSignOut={closeSignOut} openApiKeyEditor={account.apiKeyEditorAvailable ? openApiKeyEditor : undefined} />
  </>
}
