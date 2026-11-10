/** Render maintained English persistence documentation without translation sidecars. */

/** One repository-relative generated file and its complete UTF-8 content. */
export interface PersistenceArtifact {
  readonly path: string
  readonly content: string
}

/**
 * Render one English persistence reference.
 * @param source - Repository-relative English document path.
 * @param content - Complete authored or generated English Markdown.
 * @returns The English document only; no locale sibling or pairing sidecar is created.
 */
export function renderPersistenceDocument(source: string, content: string): PersistenceArtifact[] {
  return [{ path: source, content }]
}
