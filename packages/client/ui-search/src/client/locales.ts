/** Search interface messages. */
import type {} from '@alakai-harness/alakai-client-ui-slots'

declare module '@alakai-harness/alakai-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Header search labels. */
    search: keyof typeof en
  }
}

/** Namespace for header search labels. */
export const NS = 'search'
/** English messages. */
export const en = {
  search: 'Search', placeholder: 'Search', instruction: 'Enter a search term', clear: 'Clear', close: 'Close',
  unselected: 'Select a workspace to search', loading: 'Loading workspace…', error: 'Workspace unavailable',
  denied: 'Access denied', disconnected: 'Disconnected', pending: 'Searching…', sourceError: 'Search failed',
  openError: 'Could not open result', empty: 'No results', noSources: 'No search sources available', more: 'More results available',
  partial: 'Chat content is unavailable. Showing matches from chat details.', retry: 'Retry',
}
/** Russian messages. */
export const ru: Record<keyof typeof en, string> = {
  search: 'Поиск', placeholder: 'Поиск', instruction: 'Введите поисковый запрос', clear: 'Очистить', close: 'Закрыть',
  unselected: 'Выберите рабочую область для поиска', loading: 'Загрузка рабочей области…', error: 'Рабочая область недоступна',
  denied: 'Нет доступа', disconnected: 'Нет соединения', pending: 'Поиск…', sourceError: 'Ошибка поиска',
  openError: 'Не удалось открыть результат', empty: 'Ничего не найдено', noSources: 'Нет доступных источников поиска', more: 'Есть другие результаты',
  partial: 'Содержимое чатов недоступно. Показаны совпадения по данным чатов.', retry: 'Повторить',
}
