/** Account settings registration and reconnecting Remote subscription. */
import type {} from '@alakai-harness/alakai-client-product-analytics/client'
import type { TranscriptViewMode } from '@alakai-harness/alakai-client-ui-chat/client'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@alakai-harness/alakai-client-locale/client'
import type {} from '@alakai-harness/alakai-client-ui-settings/client'
import type {} from '@alakai-harness/alakai-client-ui-renderer/client'
import type {} from '@alakai-harness/alakai-client-ui-theme/client'
import type {} from '@alakai-harness/alakai-client-ui-chat/client'
import type {} from '@alakai-harness/alakai-client-ui-layout/client'
import type {} from '@alakai-harness/alakai-api-remote-access/client'
import type {} from '@alakai-harness/alakai-api-remotes/client'
import type { AccountView, AccountDetails } from '@alakai-harness/alakai-deepseek-account/types'
import type { OnboardingChange } from './onboarding-contract.ts'
import type { PlatformBridge } from './PlatformOverlay.tsx'
import { ContactConfig, CONTACT_CONFIG_GLOBAL } from '../contact-config.ts'
import { contactUrl } from './contact-url.ts'
import { authorizeUrlWithTheme } from './authorize-url.ts'
import { BrowserLogin } from './browser-login.ts'
import { AccountOnboarding } from './AccountOnboarding.tsx'
import { AccountPlatformHost, type AccountPlatformHostInjected } from './AccountPlatformHost.tsx'
import {
  AccountMenu, AccountSettingsBridge, HeaderAccountActions, HeaderAccountAvatar, HeaderAccountOverlay, HeaderAccountProfile, API_KEY_EDITOR_ID,
  type HeaderAccountInjected, type HeaderAccountSnapshot,
} from './AccountMenu.tsx'
import { createPlatformPages, type PlatformPages } from './platform-pages.ts'
import { AccountSection, type AccountSectionInjected } from './AccountSection.tsx'
import { createBonusNoticeController } from './bonus-notices.ts'
import { accountClientMetadata } from './client-metadata.ts'
import { en, ru, type AccountKey } from './locales.ts'
import { AccountQuotaNotice, type AccountQuotaNoticeInjected } from './AccountQuotaNotice.tsx'
import { DESKTOP_ONBOARDING_NAMESPACE, type OnboardingSettings } from '../onboarding-settings.ts'
import { DesktopOnboardingController } from './onboarding-state.ts'
import { DesktopOnboardingEntry, type DesktopOnboardingInjected } from './DesktopOnboardingEntry.tsx'
import { readOnboardingApiKeyPresence } from './onboarding-credentials.ts'
import { refreshAfterReturn } from './account-refresh.ts'
import { AccountAvatarLoader } from './account-avatar.ts'
export type { AccountSectionInjected, AccountSectionProps } from './AccountSection.tsx'
export type { AccountMenuProps } from './AccountMenu.tsx'
export type { AccountSnapshot } from './AccountSection.tsx'
export type { AccountKey } from './locales.ts'

declare module '@alakai-harness/alakai-client-ui-slots' {
  interface LocaleNamespaceMap { 'settings.account': AccountKey }
}

/** Services required by account settings. */
export const inject = ['slots', 'locale', 'remote', 'remote.account', 'remote.session', 'theme', 'configForms', 'remoteAccess']
/** Register account UI in Desktop and plain Web clients. @param ctx - client plugin context. */
export function apply(ctx: Context): void {
  const desktop = 'alakaiDesktop' in globalThis
  ctx.effect(() => ctx.locale.register('settings.account', { en, ru }), 'account: dictionaries')
  const t = ctx.locale.bind('settings.account')
  const page = globalThis as Partial<Record<typeof CONTACT_CONFIG_GLOBAL, unknown>>
  const config = ContactConfig(page[CONTACT_CONFIG_GLOBAL] ?? {})
  let snapshot: HeaderAccountSnapshot = {
    view: undefined, details: undefined, avatar: undefined, failed: false, loginVisible: false, desktopOnboardingVisible: desktop,
    signOutRequest: undefined, apiKeyEditorAvailable: false,
  }
  const listeners = new Set<() => void>()
  const publish = (value: HeaderAccountSnapshot) => { snapshot = value; for (const listener of listeners) listener() }
  const accountSource = {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
  }
  const avatar = new AccountAvatarLoader((value) => { publish({ ...snapshot, avatar: value }) })
  ctx.effect(() => () => { avatar.dispose() }, 'account: profile picture lifetime')
  /** @returns the client identity for one account call, read at call time so it carries the language and zone in effect then. */
  const client = () => accountClientMetadata(ctx.locale.getSnapshot().active, process.env.ALAKAI_CLIENT_VERSION)
  // The browser half of the notice lifecycle: reads when the account becomes
  // active and on an explicit refresh, and acknowledges an order only after its
  // card reports a presented frame. The Host owns which bonus is unnotified and
  // the server owns the copy.
  const notices = createBonusNoticeController({
    ackRetryDelayMs: config.bonusAckRetryDelayMs,
    ackRetryMaxDelayMs: config.bonusAckRetryMaxDelayMs,
    read: async () => {
      const result = await ctx.remote.account.getUnnotifiedBonuses(client())
      if (!result.ok) throw new Error('account bonus read failed')
      return result.value
    },
    acknowledge: async (accountId, orderId) => {
      const result = await ctx.remote.account.ackBonusNotified(accountId, orderId, client())
      if (!result.ok) throw new Error('account bonus acknowledgement failed')
      return result.value
    },
    publish: (notices) => {
      const { notices: _replaced, ...withoutNotices } = snapshot
      publish(notices.length === 0 ? withoutNotices : { ...withoutNotices, notices })
    },
  })
  ctx.effect(() => () => { notices.end() }, 'account: bonus notice lifetime')
  let revision = 0
  let refreshing: Promise<void> | undefined
  const refresh = (): Promise<void> => {
    if (snapshot.view?.status !== 'credential-stored') return Promise.resolve()
    if (refreshing !== undefined) return refreshing
    const generation = revision
    const read = async <K extends keyof AccountDetails>(field: K,
      query: () => Promise<AccountDetails[K] | null>) => {
      let value: AccountDetails[K] | null
      try { value = await query() }
      catch { value = { status: 'failed' } }
      if (value?.status === 'failed') console.error('[deepseek-account] account read failed', { field })
      if (generation === revision && value !== null) publish({ ...snapshot, details: { ...snapshot.details, [field]: value } })
    }
    const request = Promise.all([
      read('profile', async () => {
        const result = await ctx.remote.account.getProfile(client())
        if (!result.ok) throw new Error('account profile failed')
        if (generation === revision && result.value?.status === 'ready') avatar.setUrl(result.value.value.avatarUrl)
        return result.value
      }),
      read('balance', async () => {
        const result = await ctx.remote.account.getBalance(client())
        if (!result.ok) throw new Error('account balance failed')
        return result.value
      }),
    ]).then(() => undefined)
    refreshing = request
    void request.finally(() => { if (refreshing === request) refreshing = undefined })
    return request
  }
  ctx.effect(() => () => { revision++ }, 'account: details request lifetime')
  let activeGrant: { browser: BrowserLogin } | undefined
  // The account stream, reads and pending authorization tab belong to one access grant.
  ctx.remoteAccess.whenAccess('account/watch', function* () {
    const stream = ctx.remote.$stream<AccountView>({
      name: 'account', open: signal => ctx.remote.account.watch(signal), ended: () => new Error('account stream ended'),
    })
    const grant = { browser: new BrowserLogin(url => authorizeUrlWithTheme(url, ctx.theme.getTheme().active.colorScheme)) }
    activeGrant = grant
    // Withdrawing access invalidates the reads this grant started, closes the
    // pending authorization tab, and clears the account view and the sign-in
    // dialog state, synchronously, so the next grant starts from no account
    // state. `notices.end()` disposes this generation's notice lifetime, which a
    // frame of this stream begins; the notice controller stays outside and
    // begins again under the next grant.
    yield () => {
      activeGrant = undefined
      revision++
      refreshing = undefined
      avatar.reset()
      grant.browser.dispose()
      const { loginFailed: _loginFailed, ...current } = snapshot
      publish({ ...current, view: undefined, details: undefined, avatar: undefined, failed: false, loginVisible: false,
        signOutRequest: undefined })
      notices.end()
      return stream.dispose()
    }
    void (async () => {
      for await (const frame of stream) {
        // A frame the stream delivered before the revocation is not this grant's to apply.
        if (activeGrant !== grant) return
        revision++
        refreshing = undefined
        avatar.reset()
        const initialize = frame.value.status === 'credential-stored' && frame.value.attempt?.phase === 'succeeded'
          && snapshot.view?.attempt?.phase !== 'succeeded'
        const { notices: previousNotices, ...previous } = snapshot
        publish({ ...previous, view: frame.value, details: undefined, avatar: undefined, failed: false,
          signOutRequest: frame.value.status === 'credential-stored' ? previous.signOutRequest : undefined,
          ...(frame.value.status === 'credential-stored' && previousNotices ? { notices: previousNotices } : {}) })
        grant.browser.update(frame.value)
        frame.accept()
        if (frame.value.status === 'credential-stored') notices.begin()
        else notices.end()
        if (initialize) void (async () => {
          try {
            const initialized = await ctx.remote.session.initializeDefaultModel()
            if (!initialized.ok) console.error('[deepseek-account] default model initialization failed', { reason: 'refused' })
          } catch (_error) {
            console.error('[deepseek-account] default model initialization failed', { reason: 'disconnected' })
          }
        })()
        void refresh()
      }
    })().catch(() => { if (activeGrant === grant) publish({ ...snapshot, failed: true }) })
  })
  const nativePlatform = (globalThis as typeof globalThis & { alakaiPlatform?: PlatformBridge }).alakaiPlatform
  // One request channel for the single native Platform view. It always exists
  // so every entry can observe whether a page is showing; only a native bridge
  // lets an entry request one.
  const platformPages = createPlatformPages()
  ctx.effect(() => () => { platformPages.dispose() }, 'account: platform page request')
  // One account refresh: the recharge/bonus wallet and the unnotified-bonus read,
  // whichever surface asks — a Settings entry, or returning from top-up. Both
  // reads are independent, and a concurrent refresh shares the in-flight request.
  const refreshAccount = async (): Promise<void> => {
    avatar.retry()
    await Promise.all([refresh(), notices.refresh()])
  }
  /**
   * Narrow the shared channel to one surface's post-return read: only a viewer
   * returning from top-up re-reads, so a superseded page or a plugin teardown
   * never triggers account work.
   * @param reRead - that surface's read after a returned top-up page.
   * @returns the opener that surface injects.
   */
  const platformPageOpener = (reRead: () => Promise<void>): PlatformPages['open'] =>
    (page, onClose) => platformPages.open(page, (reason) => {
      onClose(reason)
      if (reason === 'returned' && page === 'top-up') void refreshAfterReturn(refreshing, reRead)
    })
  const operations: AccountSectionInjected = {
    avatarFailed: (value) => { avatar.failed(value) },
    subscribeSessionExpired: listener => ctx.remote.$on('deepseek-account/session-expired', listener),
    subscribeModelSignInRequired: listener => ctx.remote.$on('deepseek-account/model-sign-in-required', listener),
    ...nativePlatform === undefined ? {} : { openPlatformPage: platformPageOpener(refreshAccount) },
    refreshAccount,
    contactUs() {
      // Sample the account, build and environment before awaiting native information, so
      // a profile the read outlasts cannot replace the UID this click reported.
      const profile = snapshot.details?.profile
      const context = {
        uid: profile?.status === 'ready' ? profile.value.id : null,
        version: process.env.ALAKAI_CLIENT_VERSION,
        width: window.screen.width, height: window.screen.height, pixelRatio: window.devicePixelRatio,
      }
      const openForm = (deviceInfo: string): void => {
        window.open(contactUrl(config, { ...context, deviceInfo }), '_blank', 'noopener,noreferrer')
      }
      const readDeviceInfo = (globalThis as typeof globalThis & {
        alakaiDesktop?: { deviceInfo?: () => Promise<string> }
      }).alakaiDesktop?.deviceInfo
      if (readDeviceInfo === undefined) {
        // A plain browser, or a Desktop bridge without the optional reader, reports the renderer user agent.
        openForm(navigator.userAgent)
        return
      }
      void (async () => {
        let deviceInfo = ''
        try { deviceInfo = await readDeviceInfo() }
        catch (_error) {
          // Native information is optional; the questionnaire opens without it.
        }
        openForm(deviceInfo)
      })()
    },
    showLogin(visible) { publish({ ...snapshot, loginVisible: visible }) },
    setOnboarding(active) { publish({ ...snapshot, onboarding: active }) },
    bonusNoticeShown(orderId) { notices.shown(orderId) },
    bonusNoticeDismissed(orderId) { notices.dismiss(orderId) },
    hooks: {
      account: accountSource,
      theme: {
        getSnapshot: () => ctx.theme.getTheme(),
        subscribe: listener => ctx.on('theme/change', listener),
      },
    },
    async start() {
      const grant = activeGrant
      if (grant === undefined) throw new Error('account access unavailable')
      publish({ ...snapshot, loginVisible: true, loginFailed: false })
      const transport = (globalThis as typeof globalThis & {
        __ALAKAI_TRANSPORT__?: { streamBaseUrl?: string }
      }).__ALAKAI_TRANSPORT__
      const request = async () => {
        const result = await ctx.remote.account.startSignIn(client(),
          desktop && transport?.streamBaseUrl !== undefined ? new URL(transport.streamBaseUrl).origin : window.location.origin,
          desktop ? 'desktop' : 'web')
        if (!result.ok) throw new Error('account start failed')
        return result.value
      }
      try {
        if (desktop) await request()
        else await grant.browser.start(request, () => activeGrant === grant ? snapshot.view : undefined)
      } catch (error) {
        if (activeGrant === grant) publish({ ...snapshot, loginFailed: true })
        throw error
      }
    },
    async cancel(id) {
      const grant = activeGrant
      if (grant === undefined) throw new Error('account access unavailable')
      const result = await ctx.remote.account.cancelSignIn(id)
      if (activeGrant !== grant || !result.ok) throw new Error('account cancel failed')
    },
    async hasRunningAccountTasks() {
      const result = await ctx.remote.account.hasRunningAccountTasks()
      if (!result.ok) throw new Error('account task query failed')
      return result.value
    },
    async signOut() {
      const grant = activeGrant
      if (grant === undefined) throw new Error('account access unavailable')
      const confirmation = snapshot.signOutRequest
      const result = await ctx.remote.account.signOut(client())
      if (activeGrant !== grant || (confirmation !== undefined && snapshot.signOutRequest !== confirmation)) {
        throw new Error('account sign-out confirmation expired')
      }
      if (result.ok) return
      throw result.error
    },
  }
  if (desktop) {
    const controller = new DesktopOnboardingController(
      ctx.configForms.get<OnboardingSettings>(DESKTOP_ONBOARDING_NAMESPACE),
      ctx.configForms.get<{ transcriptView?: TranscriptViewMode | null; performanceUsage: 'compact' | 'detailed' }>('ui-chat'),
      enabled => ctx.configForms.developerTools.setEnabled(enabled),
      operations.hooks.account,
      readOnboardingApiKeyPresence,
      ctx.configForms.describe(),
    )
    ctx.effect(() => () => { controller.dispose() }, 'account: desktop onboarding lifetime')
    ctx.effect(() => {
      const refreshCredentials = () => { controller.invalidateCredentials() }
      const disposers = [
        ctx.remote.$on('credentials/reference-updated', refreshCredentials),
        ctx.remote.$on('llm/adapters-updated', refreshCredentials),
        ctx.configForms.describe().subscribe(refreshCredentials),
      ]
      return () => { for (const dispose of disposers) dispose() }
    }, 'account: desktop credential readiness')
    ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay', id: 'desktop-onboarding', locale: 'settings.account',
      inject: (): DesktopOnboardingInjected => ({
        hooks: { account: operations.hooks.account, onboarding: controller.state },
        setVisible: (visible: boolean) => {
          if (snapshot.desktopOnboardingVisible !== visible) publish({ ...snapshot, desktopOnboardingVisible: visible })
        },
        // Onboarding's recharge return re-reads profile and balance only.
        ...nativePlatform === undefined ? {} : { openPlatformPage: platformPageOpener(refresh) },
        update: (change: OnboardingChange) => controller.update(change),
        complete: (reason: 'completed' | 'skipped') => controller.complete(reason),
        retry: () => controller.retry(),
        track: (name, attributes) => ctx.get('productAnalytics')?.track(name, attributes),
      }),
    }, DesktopOnboardingEntry))
  }
  ctx.remoteAccess.whenAccess('account/watch', () => ctx.slots.inject('settings.models.sign-in', () => ctx.slots.register({
    name: 'settings.models.sign-in', locale: 'settings.account', inject: () => operations,
  }, AccountOnboarding)))
  ctx.remoteAccess.whenAccess('account/watch', () => ctx.slots.inject('shell.quota-notice', () => ctx.slots.register({
    name: 'shell.quota-notice', locale: 'settings.account',
    select: owner => owner.code === 'ACCOUNT_QUOTA' ? owner : null,
    inject: (): AccountQuotaNoticeInjected => ({
      hooks: { account: operations.hooks.account, platformPage: platformPages },
      ...nativePlatform === undefined ? {} : { openPlatformPage: platformPageOpener(refreshAccount) },
    }),
  }, AccountQuotaNotice)))
  if (nativePlatform !== undefined) {
    ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay', id: 'account.platform-page', locale: 'settings.account',
      inject: (): AccountPlatformHostInjected => ({
        platform: nativePlatform, hooks: { page: platformPages },
        closePage: platformPages.close,
      }),
    }, AccountPlatformHost))
  }
  if (desktop) {
    ctx.remoteAccess.whenAccess('account/watch', () => ctx.slots.inject('settings.launcher', () => ctx.slots.register({
      name: 'settings.launcher', locale: 'settings.account', inject: () => operations,
    }, AccountMenu)))
  } else {
    let apiKeyEditor: (() => void) | undefined
    const bindApiKeyEditor = (open: () => void) => {
      apiKeyEditor = open
      const sync = () => {
        const available = ctx.slots.entries('settings.onboarding').some(entry => entry.options.id === API_KEY_EDITOR_ID)
        if (snapshot.apiKeyEditorAvailable !== available) publish({ ...snapshot, apiKeyEditorAvailable: available })
      }
      const unsubscribe = ctx.slots.subscribe('settings.onboarding', sync)
      sync()
      return () => {
        unsubscribe()
        if (apiKeyEditor !== open) return
        apiKeyEditor = undefined
        if (snapshot.apiKeyEditorAvailable) publish({ ...snapshot, apiKeyEditorAvailable: false })
      }
    }
    const header: HeaderAccountInjected = {
      ...operations,
      hooks: { ...operations.hooks, account: accountSource },
      async requestSignOut() {
        if (activeGrant === undefined || snapshot.view?.status !== 'credential-stored' || snapshot.signOutRequest !== undefined) return
        const checking = { phase: 'checking' } as const
        publish({ ...snapshot, signOutRequest: checking })
        let impact: boolean | 'unknown'
        try { impact = await operations.hasRunningAccountTasks() }
        catch { impact = 'unknown' }
        if (snapshot.signOutRequest === checking) publish({ ...snapshot, signOutRequest: { phase: 'confirmation', impact } })
      },
      closeSignOut() { publish({ ...snapshot, signOutRequest: undefined }) },
      openApiKeyEditor() { apiKeyEditor?.() },
    }
    ctx.remoteAccess.whenAccess('account/watch', function* () {
      yield ctx.slots.inject('settings.launcher', () => ctx.slots.register({
        name: 'settings.launcher', inject: () => ({ ...operations, bindApiKeyEditor }),
      }, AccountSettingsBridge))
      yield ctx.slots.inject('shell.header.account', () => ctx.slots.register({
        name: 'shell.header.account', inject: () => operations,
      }, HeaderAccountAvatar))
      yield ctx.slots.inject('shell.header.accountActions', () => ctx.slots.register({
        name: 'shell.header.accountActions', id: 'account.profile', order: -100, locale: 'settings.account', inject: () => operations,
      }, HeaderAccountProfile))
      yield ctx.slots.inject('shell.header.accountActions', () => ctx.slots.register({
        name: 'shell.header.accountActions', id: 'account.actions', order: 100, locale: 'settings.account', inject: () => header,
      }, HeaderAccountActions))
      yield ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay', id: 'account.activity', locale: 'settings.account', inject: () => header,
      }, HeaderAccountOverlay))
    })
  }
  ctx.remoteAccess.whenAccess('account/watch', () => ctx.slots.inject('settings.section', () => {
    let unregister: (() => void) | undefined
    const update = () => {
      if (snapshot.view?.status === 'credential-stored') {
        unregister ??= ctx.slots.register({
          name: 'settings.section', id: 'account', order: -10, label: () => t('nav'),
          locale: 'settings.account', inject: () => operations,
        }, AccountSection)
      } else {
        unregister?.()
        unregister = undefined
      }
    }
    listeners.add(update)
    update()
    return () => { listeners.delete(update); unregister?.() }
  }))
}
