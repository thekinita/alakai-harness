/** Shared zoom copy embedded into renderer-owned dictionaries. */
/** Shared English zoom copy. */
export const zoomEn = {
  zoomControls: 'Zoom controls',
  zoomMenu: 'Choose zoom',
  zoomOut: 'Zoom out',
  zoomIn: 'Zoom in',
  zoomFitWidth: 'Fit width',
  zoomValue: '{percent}%',
}

/** Shared zoom dictionary keys. */
export type ZoomLocaleKey = keyof typeof zoomEn

/** Russian dictionary, checked against the English keys. */
export const zoomRu = {
  zoomControls: 'Элементы управления масштабированием',
  zoomMenu: 'Выберите масштаб',
  zoomOut: 'Уменьшить масштаб',
  zoomIn: 'Увеличить масштаб',
  zoomFitWidth: 'Подходит по ширине',
  zoomValue: '{percent}%',
} satisfies typeof zoomEn
