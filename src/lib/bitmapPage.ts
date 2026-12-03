import type { ScanPage } from '../domain/scan/readPage'
import { bitmapToRgba, loadBitmap, rotateBitmap } from './image'
import { readPageQr } from './qrPage'

/** A scanned page decoded by the browser. */
export interface BitmapPage extends ScanPage<BitmapPage> {
  /** The image the page was decoded from: the file itself, or a JPEG of it turned. */
  readonly blob: Blob
}

/** Decode `blob` into a page the scan reader (`readPage`) and the cutter can use. */
export async function openPage(blob: Blob): Promise<BitmapPage> {
  const bitmap = await loadBitmap(blob)
  return {
    blob,
    width: bitmap.width,
    height: bitmap.height,
    rgba: () => bitmapToRgba(bitmap),
    readQr: (passes, tried) => readPageQr(bitmap, passes, tried),
    turn: async (quarterTurns) => {
      const rotated = await rotateBitmap(bitmap, quarterTurns)
      bitmap.close()
      return openPage(rotated.blob)
    },
    close: () => bitmap.close(),
  }
}
