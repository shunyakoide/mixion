/**
 * Reading one scanned page: its QR, which way up it is, and its corner markers.
 * The order of the steps is decided here; the pixels come through `ScanPage`,
 * which the app gives from a decoded image (`src/lib/bitmapPage.ts`) and the
 * tests from RGBA they painted or loaded.
 */
import type { Corner, Point } from '../layout'
import { layoutFromSettings, settingsFromQr, type ProjectSettings } from '../settings'
import { detectMarkers, detectMarkersBlind, type BlindDetectResult } from './detectMarkers'
import { orientationMismatch, quarterTurnsToUpright, rotateQrCorners } from './orientation'
import { QR_QUICK_PASSES, QR_THOROUGH_PASSES, type QrPass, type QrRead } from './qrRead'
import type { RgbaImage } from './rgba'

/** A scanned page and what can be done to its pixels. `P` is the adapter's own page type, which `turn` gives back. */
export interface ScanPage<P> {
  readonly width: number
  readonly height: number
  /** The page's pixels at full size. */
  rgba(): RgbaImage
  /** Read the QR with `passes`, skipping those in `tried`; corners are in this page's pixels. */
  readQr(passes: QrPass[], tried?: string[]): QrRead
  /** The page turned `quarterTurns` (1 to 3) clockwise. This page is closed. */
  turn(quarterTurns: number): Promise<P>
  close(): void
}

export interface ReadPageOptions {
  /** Turn by this many quarter turns instead of turning automatically. */
  forceTurns?: number
  autoRotate: boolean
  /** A read with `QR_QUICK_PASSES` already made on this page. */
  quickQr?: QrRead
  /** Called after each step, for timing. */
  lap?: (label: string) => void
}

export interface PageRead<P> {
  /** The page as it ends up, turned or not. Still open: the caller closes it. */
  page: P
  qr: QrRead
  detected: { corners: Partial<Record<Corner, Point>>; missing: Corner[] } | null
  /** Page number read from the corner markers when the QR could not be. */
  markerPage: number | null
  /** Degrees clockwise the page was turned here. */
  rotation: number
}

const ALL_CORNERS: Corner[] = [0, 1, 2, 3]

/**
 * Read the QR, turn the page upright when it was scanned sideways, and find the corner markers.
 * `forceTurns` applies a manual rotation instead of the automatic one. Without a readable QR the
 * markers themselves say which way the page is turned and which page it is.
 *
 * The QR is read with the quick passes first; the thorough passes only run when nothing else can
 * tell us about the page (no settings yet, or no marker decoded either). `quickQr` hands over a
 * quick read that was already made while looking for the project settings.
 */
export async function readPage<P extends ScanPage<P>>(first: P, settings: ProjectSettings | null, options: ReadPageOptions): Promise<PageRead<P>> {
  const lap = options.lap ?? (() => {})
  let page = first
  let qr: QrRead = options.quickQr ?? page.readQr(QR_QUICK_PASSES)
  lap(options.quickQr ? 'qr cached' : 'qr quick')
  let thorough = false
  const readThorough = (current: QrRead): QrRead => {
    if (current.ok || thorough) return current
    thorough = true
    const r = page.readQr(QR_THOROUGH_PASSES, current.tried)
    lap('qr thorough')
    return r
  }
  const layoutFor = () => (settings ? layoutFromSettings(settings) : qr.ok ? layoutFromSettings(settingsFromQr(qr.payload)) : null)
  // Without settings the QR is the only way to learn the layout, so it is worth the slow pass.
  if (!layoutFor()) qr = readThorough(qr)
  const layout = layoutFor()

  let rotation = 0
  const turn = async (k: number) => {
    const kk = ((k % 4) + 4) % 4
    if (kk === 0) return
    const size = { width: page.width, height: page.height }
    page = await page.turn(kk)
    rotation = (rotation + kk * 90) % 360
    lap(`turn ${kk}`)
    // Carry the QR over by geometry: a second QR pass on the re-encoded image can fail and would lose a good read.
    if (qr.ok) qr = { ...qr, corners: rotateQrCorners(qr.corners, kk, size) }
  }
  const autoTurns = options.forceTurns === undefined && options.autoRotate
  if (options.forceTurns !== undefined) await turn(options.forceTurns)
  else if (autoTurns && qr.ok) await turn(quarterTurnsToUpright(qr.corners))
  else if (autoTurns && layout && orientationMismatch(page, layout.pageSize)) await turn(1)

  let detected: PageRead<P>['detected'] = null
  let markerPage: number | null = null
  if (layout) {
    try {
      let blind: BlindDetectResult | null = null
      if (!qr.ok) {
        blind = detectMarkersBlind(page.rgba(), layout)
        lap('blind')
        if (blind.decoded === 0) {
          // Neither the quick QR pass nor the markers read anything: last resort, the thorough QR.
          qr = readThorough(qr)
          if (qr.ok && autoTurns) await turn(quarterTurnsToUpright(qr.corners))
        }
      }
      if (qr.ok) {
        const r = detectMarkers(page.rgba(), layout, qr.corners)
        lap('detect')
        detected = { corners: r.corners, missing: ALL_CORNERS.filter((c) => !r.found.includes(c)) }
      } else if (blind) {
        let r = blind
        if (r.turns !== 0 && options.forceTurns === undefined) {
          await turn(r.turns)
          r = detectMarkersBlind(page.rgba(), layout)
          lap('blind again')
        }
        markerPage = r.page
        if (r.found.length > 0) detected = { corners: r.corners, missing: ALL_CORNERS.filter((c) => !r.found.includes(c)) }
      }
    } catch {
      detected = null
    }
  }
  return { page, qr, detected, markerPage, rotation }
}
