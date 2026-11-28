/** Locale-owned permission labels, descriptions, feedback and risk acknowledgements. */

/** Locale namespace shared by both current-session permission pickers. */
export const PERMISSION_ACCESS_NS = 'permission.access'

const presetsEn = {
  'preset.readOnly': 'Read only',
  'preset.workspaceWrite': 'Workspace write',
  'preset.fullAccess': 'Full access',
  'preset.readOnly.description': 'Read within the selected workspace or project; changes require approval.',
  'preset.workspaceWrite.description': 'Read and change files within the selected workspace or project; other actions may require approval.',
  'preset.fullAccess.description': 'Fewer confirmations for sensitive actions within the fixed workspace or project scope.',
  'auto.description': 'Experimental review of each native tool call and PTC inner call by the same model, without a sandbox. The workspace or project scope stays fixed.',
}

const presetsRu = {
  'preset.readOnly': 'Только чтение',
  'preset.workspaceWrite': 'Запись в рабочей области',
  'preset.fullAccess': 'Полный доступ',
  'preset.readOnly.description': 'Чтение в выбранной рабочей области или проекте; изменения требуют подтверждения.',
  'preset.workspaceWrite.description': 'Чтение и изменение файлов в выбранной рабочей области или проекте; другие действия могут требовать подтверждения.',
  'preset.fullAccess.description': 'Меньше подтверждений для чувствительных действий в неизменяемых пределах рабочей области или проекта.',
  'auto.description': 'Экспериментальная проверка каждого вызова встроенного инструмента и внутреннего вызова PTC той же моделью, без песочницы. Пределы рабочей области или проекта не меняются.',
} satisfies Record<keyof typeof presetsEn, string>

/** English dictionary and translation key set for the future-session default. */
export const en = {
  ...presetsEn,
  'title': 'Default permission',
  'description': 'Applies to new sessions only. The current session keeps its permission mode.',
  'loading': 'Loading',
  'saving': 'Saving',
  'unavailable': 'Unavailable',
  'locked': 'This Host does not allow permission default changes.',
  'failed': 'Permission settings could not be confirmed. Reload the page to read the current settings before trying again.',
  'close': 'Close',
  'confirm.title': 'Enable Full access?',
  'confirm.description': 'Full access lets new sessions perform sensitive operations, file changes and external commands with fewer confirmations. It does not expand the fixed workspace or project scope. Only use it when you trust subsequent tasks.',
  'confirm.acknowledge': 'I understand the risks and want to continue',
  'confirm.cancel': 'Cancel',
  'confirm.enable': 'Enable Full access',
}

/** The settings.permission namespace key union. */
export type PermissionSettingsKey = keyof typeof en

/** English dictionary for the current-session picker and risk gates. */
export const accessEn = {
  ...presetsEn,
  'mode': 'Access mode, current: {name}',
  'title': 'Permission',
  'scope': 'Permissions stay within the fixed workspace or project scope.',
  'scope.ordinary': 'The working directory sets the starting context. The current policy governs access outside it.',
  'loading': 'Loading permissions',
  'saving': 'Changing permission mode',
  'unavailable': 'Permissions unavailable',
  'empty': 'This Host offers no permission choices.',
  'catalogFailed': 'Could not load permission choices. Try loading them again.',
  'failed': 'Permission change was not confirmed. Check the current mode before trying again.',
  'retry': 'Reload permissions',
  'locked': 'Permission changes are locked while this session is busy.',
  'close': 'Close',
  'confirm.title': 'Enable Full access?',
  'confirm.description': 'Full access lets the agent perform sensitive operations, file changes and external commands with fewer confirmations. It does not expand the fixed workspace or project scope. Only use it when you trust the current task.',
  'confirm.description.ordinary': 'Full access lets the agent change files and run commands, including outside the working directory, with fewer confirmations. Use it when you trust the current task.',
  'confirm.acknowledge': 'I understand the risks and want to continue',
  'confirm.cancel': 'Cancel',
  'confirm.enable': 'Enable Full access',
  'auto.label': 'Auto review',
  'auto.badge': 'EXP',
  'auto.confirm.title': 'Enable Auto review (experimental)?',
  'auto.confirm.description': 'Auto review runs without a sandbox. Before every native tool call and PTC inner call, the same model as the current agent reviews whether to allow it; you approve or reject each call it denies. This feature is experimental, can falsely allow or deny actions, and uses additional tokens. It does not expand the fixed workspace or project scope.',
  'auto.confirm.acknowledge': 'I understand these risks and want to continue',
  'auto.confirm.enable': 'Enable Auto review',
} satisfies Record<string, string>

/** Current-session picker key union. */
export type PermissionAccessKey = keyof typeof accessEn

/** Russian future-session default dictionary. */
export const ru = {
  ...presetsRu,
  'title': 'Разрешения по умолчанию',
  'description': 'Применяются только к новым сеансам. Режим текущего сеанса не меняется.',
  'loading': 'Загрузка',
  'saving': 'Сохранение',
  'unavailable': 'Недоступно',
  'locked': 'Этот Host не разрешает менять разрешения по умолчанию.',
  'failed': 'Настройки разрешений не подтверждены. Обновите страницу, чтобы прочитать текущие настройки перед повторной попыткой.',
  'close': 'Закрыть',
  'confirm.title': 'Включить полный доступ?',
  'confirm.description': 'Полный доступ позволяет новым сеансам выполнять чувствительные операции, изменять файлы и запускать внешние команды с меньшим количеством подтверждений. Неизменяемые пределы рабочей области или проекта сохраняются. Используйте его, только если доверяете последующим задачам.',
  'confirm.acknowledge': 'Я понимаю риски и хочу продолжить',
  'confirm.cancel': 'Отмена',
  'confirm.enable': 'Включить полный доступ',
} satisfies Record<PermissionSettingsKey, string>

/** Russian current-session picker dictionary. */
export const accessRu = {
  ...presetsRu,
  'mode': 'Режим доступа, текущий: {name}',
  'title': 'Разрешения',
  'scope': 'Разрешения действуют в неизменяемых пределах рабочей области или проекта.',
  'scope.ordinary': 'Рабочая папка задаёт стартовый контекст. Доступ за её пределами определяет текущая политика.',
  'loading': 'Загрузка разрешений',
  'saving': 'Изменение режима разрешений',
  'unavailable': 'Разрешения недоступны',
  'empty': 'Этот Host не предлагает вариантов разрешений.',
  'catalogFailed': 'Не удалось загрузить варианты разрешений. Попробуйте загрузить их заново.',
  'failed': 'Смена разрешений не подтверждена. Проверьте текущий режим перед повторной попыткой.',
  'retry': 'Загрузить разрешения заново',
  'locked': 'Смена разрешений заблокирована, пока сеанс занят.',
  'close': 'Закрыть',
  'confirm.title': 'Включить полный доступ?',
  'confirm.description': 'Полный доступ позволяет агенту выполнять чувствительные операции, изменять файлы и запускать внешние команды с меньшим количеством подтверждений. Неизменяемые пределы рабочей области или проекта сохраняются. Используйте его, только если доверяете текущей задаче.',
  'confirm.description.ordinary': 'Полный доступ позволяет агенту менять файлы и запускать команды, в том числе за пределами рабочей папки, с меньшим количеством подтверждений. Используйте его, если доверяете текущей задаче.',
  'confirm.acknowledge': 'Я понимаю риски и хочу продолжить',
  'confirm.cancel': 'Отмена',
  'confirm.enable': 'Включить полный доступ',
  'auto.label': 'Автопроверка',
  'auto.badge': 'EXP',
  'auto.confirm.title': 'Включить автопроверку (экспериментально)?',
  'auto.confirm.description': 'Автопроверка работает без песочницы. Перед каждым вызовом встроенного инструмента и внутренним вызовом PTC та же модель, что и у текущего агента, решает, разрешить ли действие; вы одобряете или отклоняете каждый запрещённый ею вызов. Функция экспериментальная, может ошибочно разрешать или запрещать действия и расходует дополнительные токены. Неизменяемые пределы рабочей области или проекта сохраняются.',
  'auto.confirm.acknowledge': 'Я понимаю эти риски и хочу продолжить',
  'auto.confirm.enable': 'Включить автопроверку',
} satisfies Record<PermissionAccessKey, string>
