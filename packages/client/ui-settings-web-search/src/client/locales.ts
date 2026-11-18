/** Locale bundles for the web-search provider's settings page. */

import type { SettingsFormLabels } from '@alakai-harness/alakai-client-ui-primitives'

/** Locale keys the page renders. */
export type WebSearchSettingsLocaleKey =
  | 'title' | 'description' | 'searchSection' | 'fetchSection'
  | 'providerDeepSeek' | 'providerLocal' | 'providerDeepSeekFetch' | 'providerMissing' | 'providerAuto'
  | 'providerLegacy' | 'legacyKeyHint' | 'maxUses' | 'maxUsesHint' | 'invalidMaxUses'
  | 'providersFailed' | 'retry'
  | 'pluginProviderHint' | 'searchGuide' | 'searchGuideUrl'
  | 'credential' | 'apiKeySet' | 'apiKeyUnsetApi'
  | 'baseUrl' | 'baseUrlHint'
  | 'count' | 'countHint'
  | 'overridden' | 'reset' | 'readOnly' | 'unavailable'
  | 'save' | 'saving' | 'saved' | 'retrySave' | 'saveFailed' | 'saveConflict' | 'invalidNumber' | 'invalidCount'

/** English copy. */
export const en: Record<WebSearchSettingsLocaleKey, string> = {
  title: 'Web search and fetch',
  description: 'Choose the providers web search and web fetch use.',
  searchSection: 'Web search provider',
  fetchSection: 'Web fetch provider',
  providerDeepSeek: 'DeepSeek Search API',
  providerLegacy: 'DeepSeek (legacy)',
  legacyKeyHint: 'Uses the signed-in account on account-model requests; otherwise uses this API key ({ref}), shared with Models by default.',
  maxUses: 'Maximum searches per request',
  maxUsesHint: 'Maximum server-side searches per Messages request: a positive integer, default 5.',
  invalidMaxUses: 'Enter a positive integer, or leave blank to use the default.',
  providerLocal: 'Direct fetch',
  providerDeepSeekFetch: 'DeepSeek Fetch API',
  providerMissing: '{id} (not loaded)',
  providerAuto: 'Automatic',
  providersFailed: "Couldn't load the provider list, so this menu may be incomplete.",
  retry: 'Retry',
  pluginProviderHint: 'Configure this provider in its own plugin settings.',
  credential: 'API key',
  baseUrl: 'Base URL',
  baseUrlHint: 'Include the API prefix. Leave blank to use the official address. The provider appends {path}.',
  apiKeyUnsetApi: 'No key is configured.',
  searchGuide: 'Search & Fetch guide',
  searchGuideUrl: 'https://api-docs.deepseek.com/guides/search',
  apiKeySet: 'A key is configured.',
  count: 'Results per search',
  countHint: 'Results returned per query: an integer from 1 to 50, default 10. This controls result count, not search calls. web_search keeps no more sources than its own result limit.',
  overridden: 'Overridden',
  reset: 'Reset to default',
  readOnly: 'This deployment stores settings read-only.',
  unavailable: 'This plugin is not loaded, so it cannot be configured right now.',
  save: 'Save',
  saving: 'Saving…',
  saved: 'Changes saved.',
  retrySave: 'Retry save',
  saveConflict: 'These settings changed while you were editing. Reopen this page to review the latest values.',
  saveFailed: 'Could not save your changes. Your edits are still here.',
  invalidNumber: 'Enter a number, or leave blank to use the default.',
  invalidCount: 'Enter an integer from 1 to 50, or leave blank to use the default.',
}

/**
 * The form frame's copy, read from this page's dictionary.
 * @param t - the page's locale reader.
 * @returns the labels the shared settings form renders.
 */
export function formLabels(t: (key: WebSearchSettingsLocaleKey) => string): SettingsFormLabels {
  return {
    unavailable: t('unavailable'), readOnly: t('readOnly'), saveFailed: t('saveFailed'),
    save: t('save'), saving: t('saving'), saved: t('saved'), retry: t('retrySave'), conflict: t('saveConflict'),
  }
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  title: 'Веб-поиск и загрузка',
  description: 'Выберите поставщиков для веб-поиска и загрузки веб-страниц.',
  searchSection: 'Поставщик веб-поиска',
  fetchSection: 'Поставщик загрузки веб-страниц',
  providerDeepSeek: 'DeepSeek Search API',
  providerLegacy: 'DeepSeek (прежняя версия)',
  legacyKeyHint: 'Запросы модели аккаунта используют активный аккаунт; остальные — этот ключ API ({ref}), по умолчанию общий с настройками моделей.',
  maxUses: 'Максимум поисков на запрос',
  maxUsesHint: 'Максимум серверных поисков на запрос Messages: положительное целое, по умолчанию 5.',
  invalidMaxUses: 'Введите положительное целое или оставьте пустым для значения по умолчанию.',
  providerLocal: 'Прямая загрузка',
  providerDeepSeekFetch: 'DeepSeek Fetch API',
  providerMissing: '{id} (не загружен)',
  providerAuto: 'Автоматически',
  providersFailed: 'Не удалось загрузить список поставщиков, поэтому это меню может быть неполным.',
  retry: 'Повторить',
  pluginProviderHint: 'Настройте этого поставщика в настройках его собственного плагина.',
  credential: 'Ключ API',
  baseUrl: 'Базовый URL',
  baseUrlHint: 'Включите префикс API. Оставьте пустым, чтобы использовать официальный адрес. Поставщик добавляет {path}.',
  apiKeyUnsetApi: 'Ключ не настроен.',
  searchGuide: 'Руководство по поиску и получению',
  searchGuideUrl: 'https://api-docs.deepseek.com/guides/search',
  apiKeySet: 'Ключ настроен.',
  count: 'Результаты по поиску',
  countHint: 'Результаты, возвращаемые по запросу: целое число от 1 до 50, по умолчанию 10. Это контролирует количество результатов, а не поисковые вызовы. web_search хранит не больше источников, чем его собственный лимит результатов.',
  overridden: 'Переопределено',
  reset: 'Сбросить настройки по умолчанию',
  readOnly: 'В этом развертывании параметры сохраняются только для чтения.',
  unavailable: 'Этот плагин не загружен, поэтому его невозможно настроить прямо сейчас.',
  save: 'Сохранить',
  saving: 'Сохранение…',
  saved: 'Изменения сохранены.',
  retrySave: 'Повторить сохранение',
  saveConflict: 'Настройки изменились во время редактирования. Откройте страницу заново, чтобы увидеть актуальные значения.',
  saveFailed: 'Не удалось сохранить изменения. Черновик сохранён в форме.',
  invalidNumber: 'Введите число или оставьте поле пустым, чтобы использовать значение по умолчанию.',
  invalidCount: 'Введите целое число от 1 до 50 или оставьте поле пустым, чтобы использовать значение по умолчанию.',
} satisfies Record<keyof typeof en, string>
