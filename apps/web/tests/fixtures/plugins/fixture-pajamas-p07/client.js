/** Synthetic Workspace selector for the P07 sidebar composition. */
window.__ModuleLoader__.load({
  id: '@fixture/pajamas-p07',
  factory(require) {
    const React = require('react')
    const { Button, IconChevronDownOutlineRegular, Menu } = require('@alakai-harness/alakai-client-ui-primitives')
    const h = React.createElement
    const en = { select: 'Select workspace', primary: 'Design system', secondary: 'Engineering', add: 'Add workspace' }
    const ru = { select: 'Выбрать рабочую область', primary: 'Дизайн-система', secondary: 'Разработка', add: 'Добавить рабочую область' }

    function Selector({ t }) {
      const [open, setOpen] = React.useState(false)
      const [workspace, setWorkspace] = React.useState('primary')
      const trigger = React.useRef(null)
      const items = [
        { id: 'add', label: t('add') },
        ...['primary', 'secondary'].map(id => ({ id, label: t(id) })),
      ]
      return h(Menu, { open, autoFocus: true, portal: true, onClose: () => setOpen(false), items,
        selectedId: workspace, minWidthFromAnchor: true, onSelect: (id) => {
          if (id === 'add') document.documentElement.dataset.p07WorkspaceAction = 'add'
          else setWorkspace(id)
          setOpen(false)
          trigger.current?.focus()
        },
        anchor: h(Button, {
          ref: trigger, size: 'sm', variant: open ? 'toolbar' : 'ghost', 'aria-label': `${t('select')}: ${t(workspace)}`,
          'aria-haspopup': 'menu', 'aria-expanded': open, 'data-p07-workspace-selector': '',
          onClick: () => setOpen(value => !value),
          style: { inlineSize: '100%', justifyContent: 'space-between' },
        }, t(workspace), h(IconChevronDownOutlineRegular, { size: 14, 'aria-hidden': 'true' })),
      })
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register('fixtureP07', { en, ru }))
        ctx.slots.inject('sidebar.workspace.selector', () => ctx.slots.register({
          name: 'sidebar.workspace.selector', locale: 'fixtureP07',
        }, Selector))
      },
    }
  },
})
