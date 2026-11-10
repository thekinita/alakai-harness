import { zoomEn, zoomRu } from '../zoom/locales.ts'

/** PDF translation keys shared by both dictionaries. */
export type PdfLocaleKey = keyof typeof en

/** English PDF-renderer dictionary. */
export const en = {
  ...zoomEn,
  title: 'PDF',
  pageImage: 'PDF page {page}',
  loading: 'Rendering document...',
  rendering: 'Rendering page…',
  failed: 'Cannot display PDF: {message}',
  password: 'This PDF requires a password; password-protected previews are not supported.',
  workerFailed: 'The PDF rendering process could not continue. Please retry.',
  unsupported: 'PDF preview requires the complete file contents.',
  retry: 'Retry',
}

declare module '@alakai-harness/alakai-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** PDF page, loading, and failure messages. */
    sidebarPdf: PdfLocaleKey
  }
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  ...zoomRu,
  title: 'PDF',
  pageImage: 'PDF-страница {page}',
  loading: 'Оформление документа...',
  rendering: 'Отображение страницы…',
  failed: 'Невозможно отобразить PDF: {message}',
  password: 'Для этого PDF-файла требуется пароль; предварительный просмотр, защищенный паролем, не поддерживается.',
  workerFailed: 'Процесс рендеринга PDF не может быть продолжен. Пожалуйста, повторите попытку.',
  unsupported: 'Для предварительного просмотра PDF требуется полное содержимое файла.',
  retry: 'Повторить',
} satisfies Record<keyof typeof en, string>
