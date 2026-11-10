/**
 * `command` namespace dictionaries: the composer menu's section headings,
 * the client face (title, description, claim token) of the built-in Host
 * commands whose catalog descriptors carry English text only, and the
 * popupSelect shell's copy.
 */

import { builtinCommandTokens } from '@alakai-harness/alakai-commands/builtin'

/** The command namespace key union. */
export type CommandKey = keyof typeof en

/** English dictionary and translation key set. */
export const en = {
  'section.add': 'Add',
  'section.commands': 'Commands',
  'label.goal': 'Goal',
  'label.plan': 'Plan',
  'label.feedback': 'Feedback',
  'label.compact': 'Compact',
  'label.permission': 'Permission',
  'label.export': 'Export',
  'description.goal': 'Set or view the goal for a long-running task',
  'description.plan': 'Enter or leave plan mode',
  'description.feedback': 'Record feedback about this session',
  'description.compact': 'Compact older conversation history',
  'description.permission': 'Switch the permission preset (sandbox mode + approval policy)',
  'description.export': 'Download this Session log as a ZIP archive',
  'token.goal': builtinCommandTokens.en.goal,
  'token.plan': builtinCommandTokens.en.plan,
  'token.feedback': builtinCommandTokens.en.feedback,
  'token.compact': builtinCommandTokens.en.compact,
  'token.permission': builtinCommandTokens.en.permission,
  'token.export': builtinCommandTokens.en.export,
  'search.placeholder': 'Search…',
  'search.aria': 'Filter options',
  'status.loading': 'Loading options…',
  'status.applying': 'Applying…',
  'status.empty': 'No options',
  'overlay.aria': '/{command} options',
  'listbox.aria': '/{command} matches',
  'notice.attachmentsUnsupported': '/{command} does not accept attachments; remove them first',
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'section.add': 'Добавить',
  'section.commands': 'Команды',
  'label.goal': 'Цель',
  'label.plan': 'План',
  'label.feedback': 'Обратная связь',
  'label.compact': 'Компактный',
  'label.permission': 'Разрешение',
  'label.export': 'Экспорт',
  'description.goal': 'Установите или просмотрите цель для долгосрочной задачи',
  'description.plan': 'Войти в режим плана или выйти из него',
  'description.feedback': 'Запишите отзыв об этом сеансе',
  'description.compact': 'Сжать старую историю разговоров',
  'description.permission': 'Переключение настроек разрешений (режим песочницы + политика утверждения)',
  'description.export': 'Загрузите этот журнал сеанса в виде ZIP-архива.',
  'token.goal': builtinCommandTokens.en.goal,
  'token.plan': builtinCommandTokens.en.plan,
  'token.feedback': builtinCommandTokens.en.feedback,
  'token.compact': builtinCommandTokens.en.compact,
  'token.permission': builtinCommandTokens.en.permission,
  'token.export': builtinCommandTokens.en.export,
  'search.placeholder': 'Искать…',
  'search.aria': 'Параметры фильтра',
  'status.loading': 'Загрузка параметров…',
  'status.applying': 'Применение…',
  'status.empty': 'Нет вариантов',
  'overlay.aria': 'Опции /{command}',
  'listbox.aria': '/{command} совпадений',
  'notice.attachmentsUnsupported': '/{command} не принимает вложения; сначала удали их',
} satisfies Record<keyof typeof en, string>
