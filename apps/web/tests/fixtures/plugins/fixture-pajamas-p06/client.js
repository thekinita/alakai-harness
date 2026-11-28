/** Synthetic header entries and human search sources for the real Web composition. */
window.__ModuleLoader__.load({
  id: '@fixture/pajamas-p06',
  factory(require) {
    const React = require('react')
    const { Button } = require('@alakai-harness/alakai-client-ui-primitives')
    const h = React.createElement

    function Avatar() {
      return h('span', { 'data-p06-account': '', 'aria-hidden': 'true', style: {
        display: 'grid', placeItems: 'center', width: 24, height: 24, borderRadius: '50%',
        background: 'var(--gl-background-color-subtle)', color: 'var(--gl-text-color-strong)',
      } }, 'A')
    }

    function AccountAction({ t }) { return h(Button, { size: 'sm', role: 'menuitem' }, t('account')) }

    function Contribution({ placement, t, label, controlled }) {
      const [count, setCount] = React.useState(0)
      const [pending, setPending] = React.useState(false)
      const [access, setAccess] = React.useState(true)
      React.useEffect(() => {
        if (!controlled) return
        function updateAccess(event) {
          setAccess(event.detail)
          if (!event.detail) setPending(false)
        }
        document.addEventListener('p06-contribution-access', updateAccess)
        return () => document.removeEventListener('p06-contribution-access', updateAccess)
      }, [controlled])
      if (!access) return null
      return h(Button, {
        type: 'button',
        size: 'sm',
        style: { whiteSpace: 'nowrap' },
        role: placement === 'menu' ? 'menuitem' : undefined,
        'data-p06-contribution': label,
        'data-p06-placement': placement,
        'data-p06-pending': pending || undefined,
        onClick: () => {
          if (controlled) setPending(true)
          else setCount(previous => previous + 1)
        },
      }, `${t(label)} ${count}`)
    }

    const en = {
      account: 'Test account',
      first: 'Bookmarks',
      second: 'Activity',
      documents: 'Documents',
      notes: 'Notes',
    }
    const ru = {
      account: 'Тестовый аккаунт',
      first: 'Закладки',
      second: 'Активность',
      documents: 'Документы',
      notes: 'Заметки',
    }

    function setup(ctx) {
      const listeners = new Set()
      let context = { kind: 'confirmed', workspaceId: 'fixture-a' }
      const scope = {
        getSnapshot: () => context,
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
      }
      function changeContext(event) {
        context = event.detail
        for (const listener of listeners) listener()
      }
      document.addEventListener('p06-search-context', changeContext)
      const off = ctx.uiSearch.registerContext(scope)
      return () => {
        document.removeEventListener('p06-search-context', changeContext)
        off()
      }
    }

    return {
      inject: ['slots', 'locale', 'uiSearch', 'remote', 'remote.workspace'],
      apply(ctx) {
        const headerOnly = window.sessionStorage.getItem('p06-fixture') === 'header'
        ctx.effect(() => ctx.locale.register('fixtureP06', { en, ru }))
        for (const [id, label] of [['fixture-b', 'second'], ['fixture-a', 'first']]) {
          ctx.slots.inject('shell.header.contributions', () => ctx.slots.register({
            name: 'shell.header.contributions', id, order: 10, locale: 'fixtureP06',
            inject: () => ({ label, controlled: headerOnly && label === 'first' }),
          }, Contribution))
        }
        if (headerOnly) return
        const stale = new Set()
        const releaseStale = () => {
          for (const release of stale) release()
          stale.clear()
        }
        ctx.effect(() => setup(ctx))
        ctx.effect(() => {
          document.addEventListener('p06-release-stale', releaseStale)
          return () => {
            document.removeEventListener('p06-release-stale', releaseStale)
            releaseStale()
          }
        })
        ctx.effect(() => {
          async function registerProject(event) {
            const request = event.detail
            const added = await ctx.remote.workspace.addProject(request)
            const inspected = added.ok ? await ctx.remote.workspace.inspectScope({
              kind: 'project', workspaceId: request.workspaceId, projectId: added.value.project.id,
            }) : undefined
            document.documentElement.dataset.p06Project = JSON.stringify({ added, inspected })
          }
          document.addEventListener('p06-register-project', registerProject)
          return () => document.removeEventListener('p06-register-project', registerProject)
        })
        ctx.slots.inject('shell.header.account', () => ctx.slots.register({
          name: 'shell.header.account',
        }, Avatar))
        ctx.slots.inject('shell.header.accountActions', () => ctx.slots.register({
          name: 'shell.header.accountActions', id: 'fixture-account', locale: 'fixtureP06',
        }, AccountAction))
        for (const [id, priority, title] of [['fixture-notes', 20, 'notes'], ['fixture-documents', 10, 'documents']]) {
          const t = ctx.locale.bind('fixtureP06')
          ctx.effect(() => ctx.uiSearch.registerSource({
            id,
            priority,
            title: () => t(title),
            async search({ query, workspaceId, signal }) {
              const root = document.documentElement
              root.dataset.p06SearchCalls = String(Number(root.dataset.p06SearchCalls ?? 0) + 1)
              if (query === 'obsolete' && workspaceId === 'fixture-a') {
                await new Promise(resolve => stale.add(resolve))
                if (signal.aborted) root.dataset.p06SearchAborted = workspaceId
              }
              if (query === 'fault' && id === 'fixture-notes') throw new Error('synthetic source failure')
              if (query === 'missing') return { results: [], hasMore: false }
              const suffix = workspaceId === 'fixture-a' ? 'A' : 'B'
              return {
                results: Array.from({ length: query === 'overflow' ? 20 : 2 }, (_, index) => index + 1).map(number => ({
                  id: String(number),
                  title: `${t(title)} ${suffix}${number}`,
                  subtitle: `Synthetic ${suffix}`,
                  snippet: `${query} · explicit synthetic search fixture`,
                })),
                hasMore: false,
              }
            },
            async open({ workspaceId, resultId, signal }) {
              if (signal.aborted) return
              document.documentElement.dataset.p06Opened = `${workspaceId}:${id}:${resultId}`
            },
          }))
        }
      },
    }
  },
})
