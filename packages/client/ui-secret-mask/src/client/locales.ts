/** `secretMask` dictionaries for the per-credential reveal control. */

import type {} from '@alakai-harness/alakai-client-ui-slots'

/** Dictionary namespace owned by this plugin. */
export const NS = 'secretMask'

/** The secretMask namespace key union. */
export type SecretMaskKey = keyof typeof en

declare module '@alakai-harness/alakai-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Accessible names of the control that reveals one masked credential. */
    secretMask: SecretMaskKey
  }
}

/** English dictionary and translation key set. */
export const en = {
  'secret.reveal': 'Show secret',
  'secret.hide': 'Hide secret',
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'secret.reveal': 'Показать секрет',
  'secret.hide': 'Скрыть секрет',
} satisfies Record<keyof typeof en, string>
