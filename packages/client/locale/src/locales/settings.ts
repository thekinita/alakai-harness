

/** The settings.locale namespace key union. */
export type SettingsLocaleKey = keyof typeof en

/** English dictionary and translation key set. */
export const en = {
  'language.title': 'Language',
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'language.title': 'Язык',
} satisfies Record<keyof typeof en, string>
