/**
 * `model` namespace dictionaries.
 *
 * `trigger.selectAria` intentionally matches `trigger.fallback` but remains a
 * separate key: the visible fallback label and the accessible name of
 * an unset trigger are free to diverge per locale, and folding it into
 * `trigger.aria` would announce the degenerate "Select model, current Select
 * model".
 */
/** The model namespace key union. */
export type ModelKey = keyof typeof en

/** English dictionary and translation key set. */
export const en = {
  'provider.account': 'DeepSeek Account',
  'command.label': 'Model',
  'command.description': 'Select the model for this conversation',
  'option.loadError': 'Catalog failed to load: {message}',
  'trigger.fallback': 'Select model',
  'trigger.loading': 'Loading models…',
  'trigger.selectAria': 'Select model',
  'trigger.aria': 'Select model, current {model}',
  'trigger.ariaEffort': 'Select model, current {model}, reasoning effort {effort}',
  'menu.aria': 'Model and reasoning effort',
  'menu.model': 'Model',
  'menu.effort': 'Effort',
  'menu.back': 'Back',
  'effort.providerDefault': 'Default',
  'effort.reset': 'Reset effort to model default',
  'effort.defaultValue': 'Default: {effort}',
  'effort.defaultUnknown': 'The provider chooses the default effort.',
  'status.loading': 'Refreshing model list…',
  'error.action': 'Model operation failed: {message}',
  'error.selection': 'The selection could not be saved. Your previous selection is unchanged. Try again.',
  'error.selectionUnknown': 'The selection could not be confirmed. Reconnect to check the saved selection, then try again.',
  'error.sessionInUse': 'This session is already in use, possibly by another running ALAKAI instance (such as alakai web or the desktop app). Quit other running ALAKAI instances and try again.',
  'action.reload': 'Reload',
  'warning.groupLoad': '{name} failed to load: {message}',
  'search.placeholder': 'Search models…',
  'search.clear': 'Clear search',
  'search.empty': 'No matching models.',
  'empty.models': 'No models available.',
  'empty.efforts': 'This model provides no reasoning effort levels.',
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'provider.account': 'DeepSeek Аккаунт',
  'command.label': 'Модель',
  'command.description': 'Выберите модель для этого разговора',
  'option.loadError': 'Не удалось загрузить каталог: {message}.',
  'trigger.fallback': 'Выберите модель',
  'trigger.loading': 'Загрузка моделей…',
  'trigger.selectAria': 'Выберите модель',
  'trigger.aria': 'Выберите модель, текущую {model}',
  'trigger.ariaEffort': 'Выберите модель, текущую версию {model}, аргументацию {effort}',
  'menu.aria': 'Модель и рассуждения',
  'menu.model': 'Модель',
  'menu.effort': 'Усилие',
  'menu.back': 'Назад',
  'effort.providerDefault': 'По умолчанию',
  'effort.reset': 'Сбросить усилие к значению модели по умолчанию',
  'effort.defaultValue': 'По умолчанию: {effort}',
  'effort.defaultUnknown': 'Усилие по умолчанию выбирает провайдер.',
  'status.loading': 'Обновление списка моделей…',
  'error.action': 'Не удалось выполнить операцию модели: {message}.',
  'error.selection': 'Не удалось сохранить выбор. Прежний выбор сохранён. Повторите попытку.',
  'error.selectionUnknown': 'Не удалось подтвердить выбор. Переподключитесь, чтобы проверить сохранённый выбор, затем повторите попытку.',
  'error.sessionInUse': 'Этот сеанс уже используется, возможно, другим работающим экземпляром ALAKAI (например, веб-сайтом alakai или настольным приложением). Закройте другие работающие экземпляры ALAKAI и повторите попытку.',
  'action.reload': 'Перезагрузить',
  'warning.groupLoad': '{name} не удалось загрузить: {message}',
  'search.placeholder': 'Поиск моделей…',
  'search.clear': 'Очистить поиск',
  'search.empty': 'Нет подходящих моделей.',
  'empty.models': 'Нет доступных моделей.',
  'empty.efforts': 'Эта модель не обеспечивает обоснования уровней усилий.',
} satisfies Record<keyof typeof en, string>
