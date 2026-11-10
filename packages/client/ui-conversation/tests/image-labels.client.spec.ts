import { describe, expect, it } from 'vitest'
import { makeTranslate } from '@alakai-harness/alakai-client-test-runtime'
import { ru as commonRu } from '@alakai-harness/alakai-client-locale/src/locales/ru.ts'
import { attachmentErrorText, imageSizeText } from '../src/client/image-labels.ts'
import { en, ru } from '../src/client/locales.ts'

const t = makeTranslate(ru, commonRu)
const enT = makeTranslate(en, commonRu)

describe('attachment rejection copy', () => {
  const limits = {
    maxImageBytes: 5 * 1024 * 1024,
    maxImagesPerMessage: 20,
    maxMessageImageBytes: 100 * 1024 * 1024,
    maxImagePixels: 40_000_000,
    maxImageDimension: 2000,
    mediaTypes: ['image/png'] as const,
  }

  it('renders megabytes without a trailing fraction unless one exists', () => {
    expect(imageSizeText(10 * 1024 * 1024)).toBe('10MB')
    expect(imageSizeText(2.5 * 1024 * 1024)).toBe('2.5MB')
  })

  it('maps user-solvable reasons to limit-naming copy', () => {
    expect(attachmentErrorText(t, 'MODEL_DOES_NOT_SUPPORT_IMAGES')).toBe('Текущая модель не поддерживает изображения; переключиться на модель, которая делает')
    expect(attachmentErrorText(t, 'IMAGE_TOO_MANY_PIXELS')).toBe('Разрешение изображения слишком высокое; сожми его и попробуй еще раз')
    expect(attachmentErrorText(t, 'INVALID_IMAGE')).toBe('Поддерживаются только изображения PNG, JPG, WebP и GIF.')
    expect(attachmentErrorText(t, 'IMAGE_TYPE_MISMATCH')).toBe('Поддерживаются только изображения PNG, JPG, WebP и GIF.')
    expect(attachmentErrorText(t, 'TOO_MANY_IMAGES', limits)).toBe('Сообщение может содержать до 20 изображений.')
    expect(attachmentErrorText(t, 'IMAGE_TOO_LARGE', limits)).toBe('Каждое изображение должно быть меньше 5MB.')
    expect(attachmentErrorText(t, 'IMAGES_TOO_LARGE', limits)).toBe('Общее количество изображений превышает 100MB; удалите некоторые и попробуйте еще раз')
    expect(attachmentErrorText(t, 'IMAGE_DIMENSION_TOO_LARGE', limits)).toBe('Стороны изображения должны быть не более 2000px; уменьшите масштаб и попробуйте еще раз')
    expect(attachmentErrorText(enT, 'TOO_MANY_IMAGES', limits)).toBe('A message can include up to 20 images')
  })

  it('folds unknown reasons and limit reasons without projected limits into the send-failed line', () => {
    expect(attachmentErrorText(t, 'INVALID_IMAGE_BASE64')).toBe('Отправка изображений не удалась (INVALID_IMAGE_BASE64); добавьте их повторно и попробуйте еще раз')
    expect(attachmentErrorText(t, 'TOO_MANY_IMAGES')).toBe('Отправка изображений не удалась (TOO_MANY_IMAGES); добавьте их повторно и попробуйте еще раз')
    expect(attachmentErrorText(t, 'IMAGE_TOO_LARGE')).toBe('Отправка изображений не удалась (IMAGE_TOO_LARGE); добавьте их повторно и попробуйте еще раз')
    expect(attachmentErrorText(t, 'IMAGES_TOO_LARGE')).toBe('Отправка изображений не удалась (IMAGES_TOO_LARGE); добавьте их повторно и попробуйте еще раз')
    expect(attachmentErrorText(t, 'IMAGE_DIMENSION_TOO_LARGE')).toBe('Отправка изображений не удалась (IMAGE_DIMENSION_TOO_LARGE); добавьте их повторно и попробуйте еще раз')
  })
})
