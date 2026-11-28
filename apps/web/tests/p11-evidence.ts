/** Local evidence capture for P11 browser scenes. */
import { join } from 'node:path'
import type { Page } from 'playwright'

/**
 * Save an assembled browser scene when the coordinator supplies an evidence directory.
 * @param page - Browser page showing the scene.
 * @param filename - PNG filename within the evidence directory.
 */
export async function captureP11(page: Page, filename: string): Promise<void> {
  const directory = process.env.ALAKAI_P11_CAPTURE_DIR
  if (directory === undefined) return
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.screenshot({ path: join(directory, filename), animations: 'disabled' })
}
