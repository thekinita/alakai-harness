/** Agent teamwork Web dictionaries. */

/** Locale namespace owned by the Agent teamwork Web UI. */
export const NS = 'agent-team'

/** Agent teamwork locale key union. */
export type TeamKey = keyof typeof en

/** English dictionary defining the translation keys. */
export const en = {
  'progress.completed': '{count} completed',
  'progress.active': '{count} in progress',
  'progress.pending': '{count} pending',
  'command.title': 'Agent teamwork',
  'command.running': 'Running',
  'command.done': 'Completed',
  'command.failed': 'Failed',
  'command.failedReason': 'Failed: {reason}',
  trigger: 'Task board',
  'mode.label': 'Enable agent teamwork',
  'mode.infoLabel': 'About agent teamwork',
  'mode.description': 'Coordinate work and progress across agents with a shared task board for better results on complex tasks, with correspondingly higher token costs.',
  'mode.failed': 'Could not confirm the agent teamwork setting was saved. Try again: {message}',
  'disable.title': 'Disable agent teamwork?',
  'disable.description': 'Disabling agent teamwork during a conversation stops the use of shared task tools and team coordination instructions.',
  'disable.warning': 'Disabling it may affect cache reuse, increase subsequent token usage and costs, and affect collaboration on the current task.',
  'disable.cancel': 'Cancel',
  'disable.confirm': 'Disable',
  'disable.close': 'Close',
  loading: 'Loading task board…',
  unavailable: 'Task board is unavailable',
  failure: 'Invalid persisted task record: {message}',
  empty: 'No shared tasks yet. Create them through the conversation.',
  tasks: 'Shared tasks',
  owner: 'Owner',
  unowned: 'Unowned',
  blocked: 'Blocked by dependencies',
  'status.pending': 'Pending',
  'status.in_progress': 'In progress',
  'status.completed': 'Completed',
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'progress.completed': '{count} завершено',
  'progress.active': '{count} в процессе',
  'progress.pending': '{count} в ожидании',
  'command.title': 'Совместная работа агентов',
  'command.running': 'Выполняется',
  'command.done': 'Завершено',
  'command.failed': 'Ошибка',
  'command.failedReason': 'Ошибка: {reason}',
  'mode.label': 'Включить совместную работу агентов',
  'mode.infoLabel': 'О совместной работе агентов',
  'mode.description': 'Координируйте распределение работы и прогресс нескольких агентов с помощью общей доски задач: лучшие результаты в сложных задачах при соответственно более высоких затратах на токены.',
  'mode.failed': 'Не удалось подтвердить сохранение настройки совместной работы агентов. Повторите попытку: {message}',
  'disable.title': 'Отключить совместную работу агентов?',
  'disable.description': 'Отключение совместной работы агентов во время разговора прекращает использование инструментов общих задач и инструкций по координации команды.',
  'disable.warning': 'Отключение может повлиять на повторное использование кэша, увеличить последующий расход токенов и затраты, а также повлиять на совместную работу над текущей задачей.',
  'disable.cancel': 'Отмена',
  'disable.confirm': 'Подтвердить отключение',
  'disable.close': 'Закрыть',
  trigger: 'Доска задач',
  loading: 'Загрузка доски задач…',
  unavailable: 'Доска задач недоступна',
  failure: 'Недопустимая сохранённая запись задачи: {message}',
  empty: 'Общие задачи пока отсутствуют. Создайте их посредством разговора.',
  tasks: 'Общие задачи',
  owner: 'Владелец',
  unowned: 'Невладеющий',
  blocked: 'Заблокировано зависимостями',
  'status.pending': 'Ожидается',
  'status.in_progress': 'В процессе',
  'status.completed': 'Завершено',
} satisfies Record<keyof typeof en, string>
