/** Locale namespace owned by Session export browser feedback. */
export const NS = 'session-log-download'

/** English Session export strings. */
export const en = {
  'menu.copyMarkdown': 'Copy Session as Markdown',
  'menu.download': 'Download session log',
  'menu.feedback': 'Feedback',
  'toast.copied': 'Session copied as Markdown.',
  'toast.preparationFailed': 'Could not read the Session for copying. Try again.',
  'toast.clipboardFailed': 'Could not write to the clipboard. Check clipboard permission and try again.',
  'dialog.session': 'Session: {sessionId}',
  'dialog.preparingTitle': 'Exporting session',
  'dialog.preparingDescription': 'Preparing a ZIP containing the selected Session, its sub-Sessions, and attachments.',
  'dialog.successTitle': 'Session download started',
  'dialog.successDescription': 'The browser is downloading the Session ZIP.',
  'dialog.errorTitle': 'Session export failed',
  'dialog.close': 'Close',
  'dialog.cancel': 'Cancel download',
  'dialog.retry': 'Try again',
  'dialog.commandFailed': 'Could not prepare the session download. Try again.',
}

/** Stable locale keys consumed by the shared modal. */
export type SessionLogDownloadKey = keyof typeof en

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'menu.copyMarkdown': 'Скопировать сеанс как Markdown',
  'menu.download': 'Скачать журнал сеанса',
  'menu.feedback': 'Обратная связь',
  'toast.copied': 'Сессия скопирована как Markdown.',
  'toast.preparationFailed': 'Не удалось прочитать сеанс для копирования. Попробуйте еще раз.',
  'toast.clipboardFailed': 'Не удалось записать в буфер обмена. Проверьте разрешение буфера обмена и повторите попытку.',
  'dialog.session': 'Сеанс: {sessionId}',
  'dialog.preparingTitle': 'Экспорт сеанса',
  'dialog.preparingDescription': 'Подготовка ZIP-файла, содержащего выбранный сеанс, его подсеансы и вложения.',
  'dialog.successTitle': 'Загрузка сеанса началась',
  'dialog.successDescription': 'Браузер загружает ZIP-файл сеанса.',
  'dialog.errorTitle': 'Экспорт сеанса не удался',
  'dialog.close': 'Закрыть',
  'dialog.cancel': 'Отменить скачивание',
  'dialog.retry': 'Повторить',
  'dialog.commandFailed': 'Не удалось подготовить скачивание сеанса. Попробуйте ещё раз.',
} satisfies Record<keyof typeof en, string>
