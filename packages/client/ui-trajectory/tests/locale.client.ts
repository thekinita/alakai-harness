import { en as commonEn } from '@alakai-harness/alakai-client-locale/src/locales/en.ts'
import { ru as commonRu } from '@alakai-harness/alakai-client-locale/src/locales/ru.ts'
import { en, ru, type TrajectoryTranslate } from '../src/client/locales.ts'

function translator(dictionary: Record<string, string>): TrajectoryTranslate {
  return (key, params = {}) => {
    const template = dictionary[key] ?? key
    return template.replace(/\{(\w+)\}/g, (_match, name: string) => {
      const value = params[name]
      return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : ''
    })
  }
}

/** English trajectory translator for component and pure-layout tests. */
export const t = translator({ ...commonEn, ...en })

/** Russian trajectory translator for real-view fixtures that open in Russian. */
export const tZh = translator({ ...commonRu, ...ru })
