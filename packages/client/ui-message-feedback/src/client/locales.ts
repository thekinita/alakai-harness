/** `feedback` namespace dictionaries. */
/** The feedback namespace key union. */
export type MessageFeedbackKey = keyof typeof en

declare module '@alakai-harness/alakai-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The feedback surface's copy: the message controls, the dialog, and the acknowledgement. */
    feedback: MessageFeedbackKey
  }
}

/** English dictionary and translation key set. */
export const en = {
  'action.like': 'Good response',
  'action.likeActive': 'Remove rating',
  'action.dislike': 'Bad response',
  'action.dislikeActive': 'Remove rating',
  'dialog.title': 'Submit feedback',
  'dialog.categories': 'Feedback category',
  'dialog.detail': 'Feedback details',
  'dialog.hint': 'Add details to help us improve. Your submission will include the current conversation log.',
  'category.task-result': 'Task result',
  'category.instruction-following': 'Instruction understanding and following',
  'category.product-interaction': 'Product features and interaction',
  'category.service-stability': 'Stability and speed',
  'category.resource-cost': 'Resource usage and cost',
  'category.security-privacy-permission': 'Security, privacy, and permissions',
  'category.other': 'Other',
  'toast.recorded': 'Thanks for your feedback',
  'error.conflict': 'Feedback changed elsewhere. Review the current rating.',
  'error.load': 'Could not load feedback',
  'error.generic': 'Could not save feedback',
  'error.retract': 'Could not remove the rating',
  'error.noteTooLarge': 'The description is too long. Shorten it and submit again.',
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'action.like': 'Хороший ответ',
  'action.likeActive': 'Удалить оценку',
  'action.dislike': 'Плохой ответ',
  'action.dislikeActive': 'Удалить оценку',
  'dialog.title': 'Отправить отзыв',
  'dialog.categories': 'Категория обратной связи',
  'dialog.detail': 'Подробности обратной связи',
  'dialog.hint': 'Добавьте детали, чтобы помочь нам стать лучше. Ваше сообщение будет включать текущий журнал разговоров.',
  'category.task-result': 'Результат задачи',
  'category.instruction-following': 'Понимание и следование инструкциям',
  'category.product-interaction': 'Особенности продукта и взаимодействие',
  'category.service-stability': 'Стабильность и скорость',
  'category.resource-cost': 'Использование ресурсов и стоимость',
  'category.security-privacy-permission': 'Безопасность, конфиденциальность и разрешения',
  'category.other': 'Другое',
  'toast.recorded': 'Спасибо за ваш отзыв',
  'error.conflict': 'Отзыв изменился в другом месте. Проверьте текущую оценку.',
  'error.load': 'Не удалось загрузить отзывы',
  'error.generic': 'Не удалось сохранить отзыв',
  'error.retract': 'Не удалось удалить оценку',
  'error.noteTooLarge': 'Описание слишком длинное. Сократите его и отправьте снова.',
} satisfies Record<keyof typeof en, string>
