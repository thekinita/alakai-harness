/** `approval` namespace dictionaries. */
/** Approval dictionary key union. */
export type ApprovalKey = keyof typeof en

/** English dictionary, defining the translation keys. */
export const en = {
  waiting: 'Waiting for approval',
  submitting: 'Sending response…',
  submitted: 'Response sent',
  failed: 'Response unconfirmed. Review the request and try again.',
  unavailable: 'Response unconfirmed. This request no longer accepts answers.',
  onceScope: 'Allow once applies to this request only.',
  'detail.aria': 'Approval details',
  escalation: 'Tool {toolName} requests privileged execution',
  reject: 'Reject',
  allow: 'Allow',
  allowOnce: 'Allow once',
  allowAlways: 'Always allow',
}

/** Russian dictionary, checked against the English keys. */
export const ru = {
  waiting: 'Ожидание одобрения',
  submitting: 'Отправка ответа…',
  submitted: 'Ответ отправлен',
  failed: 'Ответ не подтверждён. Проверьте запрос и попробуйте снова.',
  unavailable: 'Ответ не подтверждён. Этот запрос больше не принимает ответы.',
  onceScope: 'Разрешение действует только для этого запроса.',
  'detail.aria': 'Сведения о запросе',
  escalation: 'Инструмент {toolName} запрашивает привилегированное выполнение',
  reject: 'Отклонить',
  allow: 'Разрешить',
  allowOnce: 'Разрешить один раз',
  allowAlways: 'Всегда разрешать',
} satisfies Record<keyof typeof en, string>
