/** Localized labels for the NodeJS inspector bottom panel and command. */
/** English labels checked against the bottom-panel dictionary. */
export const en = {
  title: 'NodeJS inspector',
  toggle: 'Toggle NodeJS inspector',
  collapsePanel: 'Collapse',
  resize: 'Resize NodeJS inspector panel',
  frameTitle: 'NodeJS inspector',
  frameLoading: 'Loading Chrome DevTools',
  frameLoadFailed: 'Chrome DevTools could not load.',
  retryFrame: 'Retry',
}

declare module '@alakai-harness/alakai-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Shared Inspector frontend copy. */
    inspectorPanel: keyof typeof en
  }
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  title: 'NodeJS инспектор',
  toggle: 'Переключить инспектор NodeJS',
  collapsePanel: 'Свернуть',
  resize: 'Изменение размера панели инспектора NodeJS',
  frameTitle: 'NodeJS инспектор',
  frameLoading: 'Загрузка Chrome DevTools',
  frameLoadFailed: 'Не удалось загрузить Chrome DevTools.',
  retryFrame: 'Повторить',
} satisfies Record<keyof typeof en, string>
