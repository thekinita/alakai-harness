import { afterEach, expect, it, vi } from 'vitest'
import { desktopClientMetadata, desktopClientVersion } from '../src/client-metadata.ts'

afterEach(() => { vi.unstubAllEnvs() })

it('reports the inlined client build version and the requested language', () => {
  vi.stubEnv('ALAKAI_CLIENT_VERSION', '1.2.3')
  expect(desktopClientVersion()).toBe('1.2.3')
  expect(desktopClientMetadata('ru')).toMatchObject({ version: '1.2.3', locale: 'ru',
    timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60 })
})

it('refuses a build that carries no client version instead of guessing one', () => {
  vi.stubEnv('ALAKAI_CLIENT_VERSION', undefined)
  expect(() => desktopClientVersion()).toThrow(/ALAKAI_CLIENT_VERSION/)
  vi.stubEnv('ALAKAI_CLIENT_VERSION', '')
  expect(() => desktopClientMetadata('en')).toThrow(/ALAKAI_CLIENT_VERSION/)
})
