/** Locale bundles for the Subagent settings page. */

import type { SettingsFormLabels } from '@alakai-harness/alakai-client-ui-primitives'

/** Locale keys the page renders. */
export type SubagentSettingsLocaleKey =
  | 'overridden' | 'reset' | 'readOnly' | 'unavailable'
  | 'save' | 'saving' | 'saved' | 'retrySave' | 'saveFailed' | 'saveConflict'
  | 'subagentTitle' | 'subagentDescription' | 'subagentLimitsTitle'
  | 'subagentMaxDepth'
  | 'subagentDepthHelpLabel' | 'subagentDepthHelp'
  | 'subagentDepthZero' | 'subagentDepthOne' | 'subagentDepthOverride'
  | 'subagentMaxActive'
  | 'subagentCapacityHelpLabel' | 'subagentCapacityHelp'
  | 'subagentDepthInvalid'
  | 'subagentCapacityInvalid'
  | 'subagentModelSelectionTitle'
  | 'subagentModelSelectionToggle' | 'subagentModelSelectionChoose' | 'subagentModelSelectionAllowed'
  | 'subagentModelSelectionLoading' | 'subagentModelSelectionLoadFailed' | 'subagentModelSelectionRetry'
  | 'subagentModelSelectionPartial' | 'subagentModelSelectionUnavailable'
  | 'subagentModelSelectionUnavailableGroup' | 'subagentModelSelectionEmpty'
  | 'subagentModelSelectionRequired' | 'subagentModelSelectionConflict' | 'subagentModelSelectionOff'

/** English copy. */
export const en: Record<SubagentSettingsLocaleKey, string> = {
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
  subagentTitle: 'Subagent',
  subagentDescription: 'Set Subagent recursion depth, count, and models.',
  subagentLimitsTitle: 'Limits',
  subagentMaxDepth: 'Maximum recursion depth',
  subagentDepthHelpLabel: 'About maximum recursion depth',
  subagentDepthHelp: 'Limits how many levels of Subagents an Agent can create.',
  subagentDepthZero: 'Disable Subagents',
  subagentDepthOne: 'Only the main Agent can create Subagents',
  subagentDepthOverride: 'If a tool defines its own maximum recursion depth, that setting takes precedence.',
  subagentMaxActive: 'Subagent parallelism limit',
  subagentCapacityHelpLabel: 'About the Subagent parallelism limit',
  subagentCapacityHelp: 'Total live Subagents under the same main Agent, across all recursion levels. The main Agent is excluded. New start requests are rejected when the limit is reached.',
  subagentDepthInvalid: 'Enter a whole number of 0 or more.',
  subagentCapacityInvalid: 'Enter a whole number of 1 or more.',
  subagentModelSelectionTitle: 'Model selection',
  subagentModelSelectionToggle: 'Allow agents to choose models for Subagents',
  subagentModelSelectionChoose: 'When enabled, agents can choose a provider, model, and reasoning effort for each Subagent from the authorized models below. Applies only to new sessions.',
  subagentModelSelectionAllowed: 'Models agents may choose',
  subagentModelSelectionLoading: 'Loading models…',
  subagentModelSelectionLoadFailed: 'Models could not be loaded.',
  subagentModelSelectionRetry: 'Retry',
  subagentModelSelectionPartial: 'Some model providers could not be loaded; saved choices remain removable.',
  subagentModelSelectionUnavailable: 'Currently unavailable',
  subagentModelSelectionUnavailableGroup: 'Saved but currently unavailable',
  subagentModelSelectionEmpty: 'No model provider currently advertises a model.',
  subagentModelSelectionRequired: 'Select at least one model before saving.',
  subagentModelSelectionConflict: 'Settings changed elsewhere. Discard your draft and try again.',
  subagentModelSelectionOff: 'Subagents use configured defaults or inherit the parent agent\'s model. Saved model choices are retained.',
}

/**
 * The form frame's copy, read from this page's dictionary.
 * @param t - the page's locale reader.
 * @returns the labels the shared settings form renders.
 */
export function formLabels(t: (key: SubagentSettingsLocaleKey) => string): SettingsFormLabels {
  return {
    unavailable: t('unavailable'), readOnly: t('readOnly'), saveFailed: t('saveFailed'),
    save: t('save'), saving: t('saving'), saved: t('saved'), retry: t('retrySave'), conflict: t('saveConflict'),
  }
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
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
  subagentTitle: 'Субагент',
  subagentDescription: 'Установите глубину рекурсии субагента, количество и модели.',
  subagentLimitsTitle: 'Пределы',
  subagentMaxDepth: 'Максимальная глубина рекурсии',
  subagentDepthHelpLabel: 'О максимальной глубине рекурсии',
  subagentDepthHelp: 'Ограничивает количество уровней субагентов, которые может создать агент.',
  subagentDepthZero: 'Отключить субагенты',
  subagentDepthOne: 'Только главный агент может создавать субагентов.',
  subagentDepthOverride: 'Если инструмент определяет собственную максимальную глубину рекурсии, этот параметр имеет приоритет.',
  subagentMaxActive: 'Предел параллелизма субагентов',
  subagentCapacityHelpLabel: 'О пределе параллелизма субагентов',
  subagentCapacityHelp: 'Общее количество действующих субагентов под одним и тем же основным агентом на всех уровнях рекурсии. Главный Агент исключен. Новые запросы на запуск отклоняются при достижении предела.',
  subagentDepthInvalid: 'Введите целое число от 0 или более.',
  subagentCapacityInvalid: 'Введите целое число от 1 или более.',
  subagentModelSelectionTitle: 'Выбор модели',
  subagentModelSelectionToggle: 'Разрешить агентам выбирать модели для субагентов',
  subagentModelSelectionChoose: 'Если этот параметр включен, агенты могут выбирать поставщика, модель и усилия по обоснованию для каждого субагента из авторизованных моделей, указанных ниже. Применяется только к новым сеансам.',
  subagentModelSelectionAllowed: 'Модели агенты могут выбирать',
  subagentModelSelectionLoading: 'Загрузка моделей…',
  subagentModelSelectionLoadFailed: 'Не удалось загрузить модели.',
  subagentModelSelectionRetry: 'Повторить',
  subagentModelSelectionPartial: 'Некоторые поставщики моделей не удалось загрузить; сохраненные варианты остаются съемными.',
  subagentModelSelectionUnavailable: 'В настоящее время недоступен',
  subagentModelSelectionUnavailableGroup: 'Сохранено, но сейчас недоступно',
  subagentModelSelectionEmpty: 'Ни один поставщик моделей в настоящее время не рекламирует модель.',
  subagentModelSelectionRequired: 'Прежде чем сохранить, выберите хотя бы одну модель.',
  subagentModelSelectionConflict: 'Настройки изменены в другом месте. Отмените черновик и повторите попытку.',
  subagentModelSelectionOff: 'Субагенты используют настроенные значения по умолчанию или наследуют модель родительского агента. Сохраненные варианты моделей сохраняются.',
} satisfies Record<keyof typeof en, string>
