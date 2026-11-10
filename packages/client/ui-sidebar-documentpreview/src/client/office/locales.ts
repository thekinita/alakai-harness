/** Office preview copy and Host render configuration guidance. */
/** Office preview locale keys. */
export type OfficePreviewKey = keyof typeof en

/** English translations defining the translation keys. */
export const en = {
  title: 'Office document',
  loading: 'Rendering document...',
  retry: 'Retry',
  viewMissingFonts: 'Missing fonts: {count}. Click to view.',
  missingFontsTitle: 'Missing fonts',
  missingFontsDescription: 'These fonts are unavailable for this preview. Text and layout may differ from the original document.',
  missingFontsCount: 'Fonts: {count}',
  closeDetails: 'Close font details',
  unavailable: 'Office previews are unavailable. Enable the document preview service on the computer running DeepSeek Harness.',
  invalid: 'This Office file cannot be previewed. It may be damaged, password protected, or have the wrong extension.',
  tooLarge: 'The Office file or converted PDF exceeds the preview size limit. Reduce the file size or adjust the preview configuration.',
  failed: 'Office conversion did not produce a usable PDF. Check the file and try again.',
  timeout: 'Office conversion timed out. Try again.',
  busy: 'Office preview is busy. Try again shortly.',
  changed: 'The file changed while being read. Reopen the preview.',
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  title: 'Офисный документ',
  loading: 'Оформление документа...',
  retry: 'Повторить',
  viewMissingFonts: 'Отсутствуют шрифты: {count}. Нажмите, чтобы просмотреть.',
  missingFontsTitle: 'Отсутствуют шрифты',
  missingFontsDescription: 'Эти шрифты недоступны для этой предварительной версии. Текст и оформление могут отличаться от исходного документа.',
  missingFontsCount: 'Шрифты: {count}',
  closeDetails: 'Закрыть сведения о шрифте',
  unavailable: 'Предварительные версии Office недоступны. Включите службу предварительного просмотра документов на компьютере под управлением DeepSeek Harness.',
  invalid: 'Этот файл Office нельзя просмотреть. Возможно, он поврежден, защищен паролем или имеет неправильное расширение.',
  tooLarge: 'Размер файла Office или преобразованного PDF-файла превышает ограничение на размер предварительного просмотра. Уменьшите размер файла или настройте конфигурацию предварительного просмотра.',
  failed: 'Преобразование Office не привело к созданию пригодного для использования PDF-файла. Проверьте файл и повторите попытку.',
  timeout: 'Время преобразования Office истекло. Попробуйте еще раз.',
  busy: 'Предварительная версия Office занята. Повторите попытку через некоторое время.',
  changed: 'Файл изменился во время чтения. Снова откройте предварительный просмотр.',
} satisfies Record<keyof typeof en, string>
