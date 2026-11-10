import { createSnapshotStore, type SnapshotStore } from '@alakai-harness/alakai-client-store'

/** Remember the dismissed creation notice across sessions in this browser.
 * @returns a plugin-owned preference; unavailable storage only disables persistence.
 */
export function createCreationInfoStore(): SnapshotStore<boolean> {
  return createSnapshotStore(false, { persist: { name: 'alakai.creation-recommendations.info-dismissed' } })
}
