/** Copy for the API Session-log upload preference. */
export const en = {
  title: 'Upload Session Log when using the official model API',
  description: 'Help improve DeepSeek models and products.',
  loading: 'Loading upload preference…',
  unavailable: 'The upload preference is unavailable.',
  readOnly: 'The upload preference is read-only.',
  saving: 'Saving upload preference…',
  saved: 'Preference saved',
  failed: 'Could not save preference',
  failedRetry: 'Could not save the upload preference. Use the switch to try again.',
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  title: 'Загрузить журнал сеансов при использовании официальной модели API',
  description: 'Помогите улучшить модели и продукты DeepSeek.',
  loading: 'Загрузка настройки отправки журнала…',
  unavailable: 'Настройка отправки журнала недоступна.',
  readOnly: 'Настройка отправки журнала доступна только для чтения.',
  saving: 'Сохранение настройки отправки журнала…',
  saved: 'Предпочтение сохранено.',
  failed: 'Не удалось сохранить предпочтения.',
  failedRetry: 'Не удалось сохранить настройку отправки журнала. Используйте переключатель, чтобы повторить попытку.',
} satisfies Record<keyof typeof en, string>
