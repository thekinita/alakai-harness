/** Read browser-selected raster attachments through the exact strict Session filesystem. */
import { win32 } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import { WorkspaceIsolationUnavailableError } from '@alakai-harness/alakai-agent'
import type { AttachmentAdmissionPart } from '@alakai-harness/alakai-attachment'
import { FsError } from '@alakai-harness/alakai-fs'
import { RemoteError } from '@alakai-harness/alakai-typert-protocol'
import mime from 'mime-types'
import type { PromptContentPart } from './types.ts'

/**
 * Resolve strict prompt parts without any storage writes or browser-provided bytes.
 * @param ctx - Host filesystem and attachment limits.
 * @param agent - Receiving Agent and owner of the verified file reader.
 * @param authority - Exact placement valid through admission.
 * @param parts - Text and user-selected project image paths.
 * @param signal - Browser cancellation and the placement lifetime.
 * @returns Image bytes validated for location, with the ordinary raster admission still to run.
 */
export async function readProjectImages(
  ctx: Context, agent: Agent, authority: SessionWorkspaceAuthority, parts: readonly PromptContentPart[], signal: AbortSignal,
): Promise<AttachmentAdmissionPart[]> {
  const reader = ctx.fs.sessionReader(agent)
  if (reader === undefined) throw new WorkspaceIsolationUnavailableError()
  const limits = ctx.attachments.imageLimits
  if (parts.filter(part => part.type === 'project-image').length > limits.maxImagesPerMessage) {
    throw new RemoteError('session/attachment-invalid', 'Too many images in this message.', { reason: 'TOO_MANY_IMAGES' })
  }
  await authority.verify(signal)
  let remaining = limits.maxMessageImageBytes
  const content: AttachmentAdmissionPart[] = []
  for (const part of parts) {
    if (part.type === 'text') {
      content.push(part)
      continue
    }
    if (part.type !== 'project-image' || part.path.length === 0 || part.path.length > 4096) {
      throw new RemoteError('session/attachment-invalid', 'Select an image in this Session directory.', { reason: 'STRICT_PROJECT_IMAGE_REQUIRED' })
    }
    const declaredType = mime.lookup(part.path)
    const mediaType = limits.mediaTypes.find(type => type === declaredType)
    if (mediaType === undefined) {
      throw new RemoteError('session/attachment-invalid', 'This image type is not supported.', { reason: 'UNSUPPORTED_IMAGE_TYPE' })
    }
    if (remaining <= 0) {
      throw new RemoteError('session/attachment-invalid', 'Images exceed the message byte limit.', { reason: 'IMAGES_TOO_LARGE' })
    }
    try {
      const target = await reader.resolve(part.path, { signal })
      const data = await reader.readBytes(target, signal, Math.min(limits.maxImageBytes, remaining))
      remaining -= data.byteLength
      content.push({ type: 'image', mediaType, data: Buffer.from(data).toString('base64'), name: win32.basename(target.displayPath) })
    } catch (error: unknown) {
      signal.throwIfAborted()
      if (!(error instanceof FsError)) throw error
      throw new RemoteError('session/attachment-invalid', 'The verified Session filesystem cannot read this image.',
        { reason: error.code === 'FS_TOO_LARGE' ? 'IMAGE_TOO_LARGE' : 'STRICT_PROJECT_IMAGE_UNAVAILABLE' })
    }
  }
  await authority.verify(signal)
  return content
}
