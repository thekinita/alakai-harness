/**
 * `schedule.catalog` namespace dictionaries: the Session header catalog and the
 * Sidebar row mark with its hover-card task section.
 */
import { frequencyEn, frequencyRu } from './frequency-locales.ts'

/** Dictionary namespace owned by this plugin. */
export const NS = 'schedule.catalog'

/** English dictionary, defining the translation keys of truth. */
export const en = {
  'trigger.label': 'Automation tasks',
  'list.loading': 'Loading automation tasks…',
  'list.error': 'Could not load automation tasks.',
  'list.retry': 'Retry',
  'delete.action': 'Delete',
  'delete.pending': 'Deleting…',
  'delete.label': 'Delete automation task: {title}',
  'list.open': 'Open automation task details: {title}',
  'trigger.one': '{count} automation task',
  'trigger.other': '{count} automation tasks',
  'list.aria': 'Enabled automation tasks',
  'list.nextRun': 'Next run',
  'frequency.once': 'Once',
  'frequency.every': 'Every {value} {unit}',
  ...frequencyEn,
  'mark.aria': '{count} automation tasks',
  'hover.more': '{count} more',
}

/** Key domain of the Schedule catalog namespace. */
export type ScheduleCatalogKey = keyof typeof en

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'trigger.label': 'Задачи автоматизации',
  'list.loading': 'Загрузка задач автоматизации…',
  'list.error': 'Не удалось загрузить задачи автоматизации.',
  'list.retry': 'Повторить',
  'delete.action': 'Удалить',
  'delete.pending': 'Удаление…',
  'delete.label': 'Удалить задачу автоматизации: {title}',
  'list.open': 'Открыть сведения о задаче автоматизации: {title}',
  'trigger.one': '{count} задача автоматизации',
  'trigger.other': '{count} задачи автоматизации',
  'list.aria': 'Включённые задачи автоматизации',
  'list.nextRun': 'Следующий запуск',
  'frequency.once': 'Однажды',
  'frequency.every': 'Каждый {value} {unit}',
  ...frequencyRu,
  'mark.aria': '{count} задачи автоматизации',
  'hover.more': '{count} подробнее',
} satisfies Record<keyof typeof en, string>
