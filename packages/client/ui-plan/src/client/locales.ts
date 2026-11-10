/** `plan` namespace dictionaries (the composer plan chip's copy). */
/** The plan namespace key union. */
export type PlanKey = keyof typeof en

/** English dictionary and translation key set. */
export const en = {
  'chip.label': 'Plan',
  'preview.title': 'Plan',
  'preview.document': 'Plan · Markdown',
  'preview.action': 'Open',
  'preview.open': 'Open plan in sidebar',
  'preview.full': 'View full plan',
  'preview.openNamed': 'Open plan: {title}',
  'preview.loading': 'Loading plan…',
  'preview.failed': 'Could not load plan',
  'preview.invalidAddress': 'Invalid plan address',
  'preview.notFound': 'This plan was not found',
  'preview.unavailable': 'Plan preview is unavailable',
  'preview.expired': 'This temporary plan preview has expired. Reopen it from the pending review card.',
  'chip.on.aria': 'Plan mode on, press to turn off',
  'chip.on.title': 'Plan mode on — click to turn off (/plan off)',
  'chip.exitFailed': 'Failed to exit plan mode',
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'chip.label': 'План',
  'preview.title': 'План',
  'preview.document': 'План · Markdown',
  'preview.action': 'Открыть',
  'preview.open': 'Открытая планировка в боковой панели',
  'preview.full': 'Посмотреть полный план',
  'preview.openNamed': 'Открытая планировка: {title}',
  'preview.loading': 'План загрузки…',
  'preview.failed': 'Не удалось загрузить план',
  'preview.invalidAddress': 'Неверный адрес плана',
  'preview.notFound': 'Этот план не найден',
  'preview.unavailable': 'Предварительный просмотр плана недоступен.',
  'preview.expired': 'Срок действия этой временной предварительной версии плана истек. Откройте его снова из карточки ожидающего рассмотрения.',
  'chip.on.aria': 'Режим планирования включен. Нажмите, чтобы выключить.',
  'chip.on.title': 'Режим планирования включен — нажмите, чтобы выключить (/plan off)',
  'chip.exitFailed': 'Не удалось выйти из режима планирования.',
} satisfies Record<keyof typeof en, string>
