/** Copy for the More menu rows: navigation actions, and Creator draft prompts per region. */
export const en = {
  'pinTooltip': 'Pin to left sidebar',
  'pin': 'Pin {name} to sidebar',
  install: 'Browse other plugins',
  create: 'Create your plugin',
  'createPrompt.sidebar': 'Create a ALAKAI plugin with a left sidebar entry.',
  'createPrompt.conversation': 'Create a ALAKAI conversation view plugin.',
  'createPrompt.rightbar': 'Create a ALAKAI plugin with a right sidebar entry.',
} as const

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'pinTooltip': 'Закрепить на левой боковой панели',
  'pin': 'Закрепить {name} на боковой панели',
  install: 'Просмотрите другие плагины',
  create: 'Создайте свой плагин',
  'createPrompt.sidebar': 'Создайте плагин ALAKAI с записью на левой боковой панели.',
  'createPrompt.conversation': 'Создайте плагин просмотра диалога ALAKAI.',
  'createPrompt.rightbar': 'Создайте плагин ALAKAI с записью на правой боковой панели.',
} satisfies Record<keyof typeof en, string>
