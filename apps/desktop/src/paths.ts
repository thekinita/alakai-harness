/** Filesystem ownership for the Electron-managed desktop installation. */

import { join } from 'node:path'
import { resolveAlakaiHome } from '@alakai-harness/alakai-home-paths'

/** Stable desktop installation paths under the shared Harness home. */
export interface DesktopPaths {
  readonly profile: string
  readonly lock: string
}

/**
 * Resolve every Electron-owned path without changing the shared data roots.
 * @param alakaiHome - Harness home shared with npm-installed alakai.
 * @returns immutable desktop path set.
 */
export function resolveDesktopPaths(alakaiHome: string = resolveAlakaiHome()): DesktopPaths {
  return {
    profile: join(alakaiHome, 'profiles', 'desktop'),
    lock: join(alakaiHome, 'profiles', 'desktop', 'lock'),
  }
}
