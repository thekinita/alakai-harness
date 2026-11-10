/** Web dictionaries for the chrome around a mod's band; the mods' own content is theirs. */

/** Locale namespace owned by the mods band. */
export const NS = 'claude-code-mods'

/** Mods band locale key union. */
export type ModsBandKey = keyof typeof en

/** English dictionary defining the translation keys. */
export const en = {
  band: 'Claude Code mods',
  pressing: 'Working…',
  'press.failed': 'The button failed: {message}',
  'press.stale': 'That button belonged to an earlier drawing; the band has refreshed',
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  band: 'Claude Code моды',
  pressing: 'Работаю…',
  'press.failed': 'Кнопка не удалась: {message}',
  'press.stale': 'Эта кнопка принадлежала более раннему рисунку; группа обновилась',
} satisfies Record<keyof typeof en, string>
