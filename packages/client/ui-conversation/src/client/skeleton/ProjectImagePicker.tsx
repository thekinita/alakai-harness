/** Project-rooted image selection for the strict Session composer. */
import { useEffect, useState } from 'react'
import type { ImageMediaType } from '@alakai-harness/alakai-attachment'
import { Button, FileTypeIcon, IconChevronUpOutlineRegular, IconFolderCloseRegular, Modal } from '@alakai-harness/alakai-client-ui-primitives'
import type { ComposerBarProps } from '../contract/slots.ts'
import css from './ProjectImagePicker.module.css'

type ListDirectory = NonNullable<ComposerBarProps['listProjectDirectory']>
type ListingResult = Awaited<ReturnType<ListDirectory>>
type Listing = Extract<ListingResult, { ok: true }>['value']

const IMAGE_TYPES = new Map<string, ImageMediaType>([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['webp', 'image/webp'], ['gif', 'image/gif'],
])

/** Browse verified directories and return the selected path and display metadata. */
export function ProjectImagePicker({ list, mediaTypes, onPick, onClose, t }: {
  list: ListDirectory
  mediaTypes: readonly ImageMediaType[]
  onPick: NonNullable<ComposerBarProps['addProjectImage']>
  onClose: () => void
  t: ComposerBarProps['t']
}) {
  const [folder, setFolder] = useState('')
  const [attempt, retry] = useState(0)
  const [listing, setListing] = useState<Listing | 'failed' | null>(null)
  useEffect(() => {
    const request = new AbortController()
    void list(folder || '.', request.signal).then(result => {
      if (!request.signal.aborted) setListing(result.ok ? result.value : 'failed')
    }, () => {
      if (!request.signal.aborted) setListing('failed')
    })
    return () => { request.abort() }
  }, [attempt, folder, list])

  const browse = (path: string) => {
    setListing(null)
    setFolder(path)
  }
  const entries = listing === null || listing === 'failed' ? [] : listing.entries.filter(entry => {
    if (entry.type === 'directory') return true
    const suffix = entry.name.slice(entry.name.lastIndexOf('.') + 1).toLowerCase()
    const type = IMAGE_TYPES.get(suffix)
    return entry.type === 'file' && entry.name.includes('.') && type !== undefined && mediaTypes.includes(type)
  })

  return (
    <Modal open title={t('image.projectPicker')} closeLabel={t('image.projectPickerClose')} onClose={onClose}>
      <div className={css.location}>
        <Button icon={<IconChevronUpOutlineRegular size={16} />} disabled={folder === ''}
          onClick={() => { browse(folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : '') }}>
          {t('image.projectPickerUp')}
        </Button>
        <bdi className={css.path}>{folder === '' ? t('image.projectPickerRoot') : folder}</bdi>
      </div>
      {listing === null && <div className={css.status} role="status">{t('image.projectPickerLoading')}</div>}
      {listing === 'failed' && (
        <div className={css.status} role="alert">
          {t('image.projectPickerFailed')}
          <Button onClick={() => { setListing(null); retry(value => value + 1) }}>{t('image.projectPickerRetry')}</Button>
        </div>
      )}
      {listing !== null && listing !== 'failed' && (
        <>
          {entries.length === 0 && <div className={css.status} role="status">{t('image.projectPickerEmpty')}</div>}
          {entries.map(entry => {
            const path = listing.path === '' ? entry.name : `${listing.path}/${entry.name}`
            const directory = entry.type === 'directory'
            return (
              <Button key={entry.name} className={css.entry}
                icon={directory ? <IconFolderCloseRegular size={16} /> : <FileTypeIcon path={entry.name} />}
                onClick={() => {
                  if (directory) browse(path)
                  else if (onPick({ path, name: entry.name, ...entry.size === undefined ? {} : { bytes: entry.size } })) onClose()
                }}>
                <bdi>{entry.name}</bdi>
              </Button>
            )
          })}
          {listing.truncated && <div className={css.status} role="status">{t('image.projectPickerTruncated')}</div>}
        </>
      )}
    </Modal>
  )
}
