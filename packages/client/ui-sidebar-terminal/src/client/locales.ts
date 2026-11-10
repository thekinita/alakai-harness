/** Copy owned by the sidebar terminal feature. */
import type {} from '@alakai-harness/alakai-client-ui-slots'

declare module '@alakai-harness/alakai-client-ui-slots' {
  interface LocaleNamespaceMap {
    sidebarTerminal: keyof typeof en
  }
}

/** English terminal copy. */
export const en = {
  'shortcut.noSession': 'Select a session first',
  recoveryFailed: 'Terminal recovery failed: {message}', retryRecovery: 'Retry terminal recovery',
  shell: 'Choose shell', shellLoading: 'Loading shells…', shellEmpty: 'No shells available', description: 'Run commands in the Session workspace',
  title: 'Terminal', new: 'New terminal', loading: 'Reading terminal environment…', creating: 'Starting…',
  connecting: 'Connecting…', disconnected: 'Disconnected.', reconnect: 'Reconnect',
  readonly: 'This view is read-only.', control: 'Take control',
  closed: 'Terminal closed.', exited: 'Process exited ({code})', failed: 'Terminal error: {message}',
  rename: 'Terminal name', unavailable: 'Unavailable', retry: 'Retry',
  cleanupFailed: 'Terminal “{title}” could not be ended: {message}',
  missingTerminal: 'This terminal no longer exists. Open a new terminal.',
  inputFull: 'The input buffer is full. Reconnect and try again.',
  attachmentEnded: 'The terminal connection ended. Reconnect to continue.',
  invalidOutput: 'The terminal screen could not be received. Reconnect to recover it.',
  terminalLimit: 'The terminal limit has been reached. Close unused terminals and try again. Exited terminals also count toward the limit.',
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'shortcut.noSession': 'Сначала выберите сеанс',
  recoveryFailed: 'Восстановление терминала не удалось: {message}', retryRecovery: 'Повторить попытку восстановления терминала',
  shell: 'Выбрать оболочку', shellLoading: 'Загрузка снарядов…', shellEmpty: 'Нет доступных ракушек', description: 'Запуск команд в рабочей области сеанса',
  title: 'Терминал', new: 'Новый терминал', loading: 'Чтение среды терминала…', creating: 'Начало…',
  connecting: 'Подключение…', disconnected: 'Отключено.', reconnect: 'Восстановить соединение',
  readonly: 'Это представление доступно только для чтения.', control: 'Возьмите под свой контроль',
  closed: 'Терминал закрыт.', exited: 'Процесс завершен ({code})', failed: 'Ошибка терминала: {message}',
  rename: 'Имя терминала', unavailable: 'Недоступно', retry: 'Повторить',
  cleanupFailed: 'Терминал «{title}» не удалось завершить: {message}',
  missingTerminal: 'Этого терминала больше не существует. Откройте новый терминал.',
  inputFull: 'Входной буфер заполнен. Подключитесь и повторите попытку.',
  attachmentEnded: 'Терминальное соединение завершилось. Подключитесь повторно, чтобы продолжить.',
  invalidOutput: 'Не удалось получить экран терминала. Повторно подключитесь, чтобы восстановить его.',
  terminalLimit: 'Достигнут лимит терминала. Закройте неиспользуемые терминалы и повторите попытку. Вышедшие терминалы также учитываются в лимите.',
} satisfies Record<keyof typeof en, string>
