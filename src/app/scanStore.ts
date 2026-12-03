import { create } from 'zustand'
import { describeError, t, type Dict } from '../i18n'
import { framesOnPage, framesPerPage } from '../domain/frameMap'
import { pageToScanHomography, reprojectionError, type Homography } from '../domain/homography'
import type { Corner, Point } from '../domain/layout'
import { layoutFromSettings, settingsFromQr, type ProjectSettings, type QrPayload } from '../domain/settings'
import { cuttable, mergePrepared, statusFor, type Prepared } from './mergePrepared'
import { useAnimateStore } from './animateStore'
import { QR_QUICK_PASSES, QR_THOROUGH_PASSES, readPageQr, type QrRead } from '../lib/qrPage'
import type { QrReadFailure } from '../domain/scan/qrRead'
import { detectMarkers, detectMarkersBlind, type BlindDetectResult } from '../domain/scan/detectMarkers'
import { orientationMismatch, quarterTurnsToUpright, rotateQrCorners } from '../domain/scan/orientation'
import { warmUpWarpPool, warpCells } from '../workers/warpPool'
import { bitmapToRgba, compareNames, isImageFile, loadBitmap, rotateBitmap } from '../lib/image'
import { hashBlob } from '../lib/files'
import { splitDuplicateFiles, type SkippedDuplicate } from '../domain/scan/duplicates'
import { stopwatch } from '../lib/timing'

/** What to say about the QR beside the page number: why it was not read, or that it belongs elsewhere. */
export type QrNote = QrReadFailure | { kind: 'otherProject'; projectId: string } | { kind: 'otherPrint' }

export type ScanStatus = 'reading' | 'detecting' | 'needs_corners' | 'ready' | 'applying' | 'applied' | 'error'

export interface ScanItem {
  id: string
  file: File
  name: string
  url: string
  width: number
  height: number
  qr: QrPayload | null
  /** Bounding box of the QR in scan px, so a click on it can be told apart from a marker. */
  qrRect: { x: number; y: number; w: number; h: number } | null
  qrNote: QrNote | null
  page: number | null
  pageSource: 'qr' | 'marker' | 'manual' | 'order' | null
  corners: Partial<Record<Corner, Point>>
  /** How the corners were obtained. */
  cornerSource: 'auto' | 'manual' | null
  /** Markers the detector could not find (shown so the user knows what to click). */
  missingCorners: Corner[]
  /** Corners as the detector found them, so a dragged point can be put back. */
  detectedCorners: Partial<Record<Corner, Point>>
  status: ScanStatus
  error: string | null
  /** RMS reprojection error of the last apply, in scan px (0 for 4 exact points). */
  fitError: number | null
  /** Degrees the image was turned clockwise after import so the page reads upright. */
  rotation: number
  /** SHA-256 of the imported file, so the same image is not added twice. Null when it could not be computed. */
  hash: string | null
}

interface OutputFrame {
  blob: Blob
  source: 'scan' | 'original'
  scanId?: string
}

interface ScanState {
  settings: ProjectSettings | null
  settingsSource: 'qr' | 'manual' | null
  scans: ScanItem[]
  selectedId: string | null
  outputFrames: Map<number, OutputFrame>
  importing: boolean
  importError: string | null
  /** Files of the last import that were not added because the same image was already in the list. */
  skippedDuplicates: SkippedDuplicate[]
  dismissSkipped: () => void
  importScans: (files: File[]) => Promise<void>
  removeScan: (id: string) => void
  select: (id: string | null) => void
  setPage: (id: string, page: number | null) => void
  setCorner: (id: string, corner: Corner, point: Point) => void
  resetCorners: (id: string) => void
  /** Put every corner back where the detector found it. */
  restoreDetectedCorners: (id: string) => void
  /** Turn the scan 90° clockwise and detect the markers again. For pages whose QR could not be read. */
  rotateScan: (id: string) => Promise<void>
  /** Run the automatic detection again (QR, orientation, markers), replacing the current corners. */
  redetectScan: (id: string) => Promise<void>
  setManualSettings: (settings: ProjectSettings) => void
  clearSettings: () => void
  /** Forget everything: scans, cut frames, settings, and the Animate store with them. */
  reset: () => void
  /** Drop the imported pages and cut frames to start the import over. Manual settings survive; QR-restored ones come back with the next import. */
  clearScans: () => void
  applyScan: (id: string) => Promise<void>
}

let nextId = 1
/** Bumped by `reset` and `clearScans`, so work started on an earlier set of pages stops writing into the new one. */
let generation = 0
/** Imports run one after another: a drop that lands while a batch is still being read waits for it. */
let importQueue: Promise<void> = Promise.resolve()

const ALL_CORNERS: Corner[] = [0, 1, 2, 3]

/**
 * Read the QR, turn the image upright when it was scanned sideways, and find the corner markers.
 * `forceTurns` applies a manual rotation instead of the automatic one. Without a readable QR the
 * markers themselves say which way the page is turned and which page it is.
 *
 * The QR is read on a downscaled copy first; the slow full-resolution pass only runs when nothing
 * else can tell us about the page (no settings yet, or no marker decoded either). `quickQr` hands
 * over a downscaled read that was already made while looking for the project settings.
 */
async function prepareScan(file: File, settings: ProjectSettings | null, options: { forceTurns?: number; autoRotate: boolean; quickQr?: QrRead }): Promise<Prepared> {
  const lap = stopwatch(`prepare ${file.name}`)
  let bitmap = await loadBitmap(file)
  lap('decode')
  let qr: QrRead = options.quickQr ?? readPageQr(bitmap, QR_QUICK_PASSES)
  lap(options.quickQr ? 'qr cached' : 'qr quick')
  let thorough = false
  const readThorough = (current: QrRead): QrRead => {
    if (current.ok || thorough) return current
    thorough = true
    const r = readPageQr(bitmap, QR_THOROUGH_PASSES, current.tried)
    lap('qr thorough')
    return r
  }
  const layoutFor = () => (settings ? layoutFromSettings(settings) : qr.ok ? layoutFromSettings(settingsFromQr(qr.payload)) : null)
  // Without settings the QR is the only way to learn the layout, so it is worth the slow pass.
  if (!layoutFor()) qr = readThorough(qr)
  const layout = layoutFor()

  let rotation = 0
  let outFile = file
  const turn = async (k: number) => {
    const kk = ((k % 4) + 4) % 4
    if (kk === 0) return
    const size = { width: bitmap.width, height: bitmap.height }
    const rotated = await rotateBitmap(bitmap, kk)
    bitmap.close()
    bitmap = await loadBitmap(rotated.blob)
    outFile = new File([rotated.blob], file.name, { type: rotated.blob.type })
    rotation = (rotation + kk * 90) % 360
    lap(`turn ${kk}`)
    // Carry the QR over by geometry: a second jsQR pass on the re-encoded image can fail and would lose a good read.
    if (qr.ok) qr = { ...qr, corners: rotateQrCorners(qr.corners, kk, size) }
  }
  const autoTurns = options.forceTurns === undefined && options.autoRotate
  if (options.forceTurns !== undefined) await turn(options.forceTurns)
  else if (autoTurns && qr.ok) await turn(quarterTurnsToUpright(qr.corners))
  else if (autoTurns && layout && orientationMismatch(bitmap, layout.pageSize)) await turn(1)

  let detected: Prepared['detected'] = null
  let markerPage: number | null = null
  if (layout) {
    try {
      let blind: BlindDetectResult | null = null
      if (!qr.ok) {
        blind = detectMarkersBlind(bitmapToRgba(bitmap), layout)
        lap('blind')
        if (blind.decoded === 0) {
          // Neither the quick QR pass nor the markers read anything: last resort, the full-resolution QR.
          qr = readThorough(qr)
          if (qr.ok && autoTurns) await turn(quarterTurnsToUpright(qr.corners))
        }
      }
      if (qr.ok) {
        const r = detectMarkers(bitmapToRgba(bitmap), layout, qr.corners)
        lap('detect')
        detected = { corners: r.corners, missing: ALL_CORNERS.filter((c) => !r.found.includes(c)) }
      } else if (blind) {
        let r = blind
        if (r.turns !== 0 && options.forceTurns === undefined) {
          await turn(r.turns)
          r = detectMarkersBlind(bitmapToRgba(bitmap), layout)
          lap('blind again')
        }
        markerPage = r.page
        if (r.found.length > 0) detected = { corners: r.corners, missing: ALL_CORNERS.filter((c) => !r.found.includes(c)) }
      }
    } catch {
      detected = null
    }
  }
  const { width, height } = bitmap
  bitmap.close()
  return { file: outFile, width, height, qr, detected, markerPage, rotation }
}

export const useScanStore = create<ScanState>((set, get) => ({
  settings: null,
  settingsSource: null,
  scans: [],
  selectedId: null,
  outputFrames: new Map(),
  importing: false,
  importError: null,
  skippedDuplicates: [],
  dismissSkipped: () => set({ skippedDuplicates: [] }),

  importScans: (files) => {
    const turn = importQueue.then(() => importBatch(files))
    importQueue = turn.catch(() => undefined)
    return turn
  },

  removeScan: (id) => {
    const item = get().scans.find((x) => x.id === id)
    if (item) URL.revokeObjectURL(item.url)
    const wasInUse = [...get().outputFrames.values()].some((f) => f.scanId === id)
    set((s) => {
      const outputFrames = new Map([...s.outputFrames].filter(([, f]) => f.scanId !== id))
      const scans = s.scans.filter((x) => x.id !== id)
      return { scans, outputFrames, selectedId: s.selectedId === id ? (scans[0]?.id ?? null) : s.selectedId }
    })
    // Its frames were cut over another scan of the same page: bring that one's back.
    if (item && wasInUse && item.page !== null) {
      const other = get().scans.findLast((x) => x.page === item.page && x.status === 'applied')
      if (other) void get().applyScan(other.id)
    }
  },

  select: (id) => set({ selectedId: id }),

  setPage: (id, page) =>
    set((s) => ({
      scans: s.scans.map((x) => (x.id === id ? statusUpdate({ ...x, page, pageSource: 'manual', status: x.status === 'applied' ? 'needs_corners' : x.status }) : x)),
    })),

  setCorner: (id, corner, point) =>
    set((s) => ({
      scans: s.scans.map((x) =>
        x.id === id ? statusUpdate({ ...x, corners: { ...x.corners, [corner]: point }, cornerSource: 'manual', missingCorners: x.missingCorners.filter((c) => c !== corner), status: x.status === 'applied' ? 'needs_corners' : x.status, error: null }) : x,
      ),
    })),

  resetCorners: (id) =>
    set((s) => ({
      scans: s.scans.map((x) => (x.id === id ? statusUpdate({ ...x, corners: {}, cornerSource: null, missingCorners: [], status: 'needs_corners', error: null, fitError: null }) : x)),
    })),

  restoreDetectedCorners: (id) =>
    set((s) => ({
      scans: s.scans.map((x) => {
        if (x.id !== id) return x
        const corners = { ...x.detectedCorners }
        const missing = ([0, 1, 2, 3] as Corner[]).filter((c) => corners[c] === undefined)
        return statusUpdate({ ...x, corners, cornerSource: 'auto', missingCorners: missing, status: x.status === 'applied' ? 'needs_corners' : x.status, error: null })
      }),
    })),

  rotateScan: (id) => reanalyze(id, { forceTurns: 1, autoRotate: false }),

  redetectScan: (id) => reanalyze(id, { autoRotate: true }),

  setManualSettings: (settings) => set({ settings, settingsSource: 'manual' }),

  clearSettings: () => set({ settings: null, settingsSource: null }),

  clearScans: () => {
    generation++
    for (const item of get().scans) URL.revokeObjectURL(item.url)
    set((s) => ({
      scans: [],
      selectedId: null,
      outputFrames: new Map(),
      importing: false,
      importError: null,
      skippedDuplicates: [],
      settings: s.settingsSource === 'manual' ? s.settings : null,
      settingsSource: s.settingsSource === 'manual' ? 'manual' : null,
    }))
    // What was exported came from frames that are gone now.
    useAnimateStore.getState().forgetExports()
  },

  reset: () => {
    generation++
    for (const item of get().scans) URL.revokeObjectURL(item.url)
    set({
      settings: null,
      settingsSource: null,
      scans: [],
      selectedId: null,
      outputFrames: new Map(),
      importing: false,
      importError: null,
      skippedDuplicates: [],
    })
    // Animate builds on these frames: the original video and the export record go with them.
    useAnimateStore.getState().reset()
  },

  applyScan: async (id) => {
    const { settings } = get()
    const item = get().scans.find((x) => x.id === id)
    if (!settings || !item || !cuttable(item)) return
    const page = item.page
    const layout = layoutFromSettings(settings)
    let h: Homography
    try {
      h = pageToScanHomography(layout, item.corners)
    } catch (e) {
      updateScan(id, (x) => ({ ...x, status: 'error', error: t().scan.errBadCorners(describeError(e)) }))
      return
    }
    const fitError = reprojectionError(
      h,
      layout.markers.map((m) => m.center),
      layout.markers.map((m) => item.corners[m.corner]),
    )
    updateScan(id, (x) => ({ ...x, status: 'applying', error: null }))
    const end = await runOnScan(
      id,
      cutInputs,
      async () => {
        const lap = stopwatch(`apply ${item.name}`)
        const bitmap = await loadBitmap(item.file)
        const rgba = bitmapToRgba(bitmap)
        bitmap.close()
        lap('decode')
        const frames = framesOnPage(page, framesPerPage(settings.grid), settings.frameCount)
        const outWidth = settings.dims.width - (settings.dims.width % 2)
        const outHeight = settings.dims.height - (settings.dims.height % 2)
        const jobs = frames.map((_, i) => ({ cropRect: layout.cells[i].cropRect, outWidth, outHeight }))
        const blobs = await warpCells(rgba, h, jobs)
        lap(`warp ${jobs.length}`)
        return { frames, blobs }
      },
      ({ frames, blobs }) =>
        set((s) => {
          const outputFrames = new Map(s.outputFrames)
          // Drop frames previously produced by this scan (page may have changed).
          for (const [f, o] of outputFrames) if (o.scanId === id) outputFrames.delete(f)
          frames.forEach((f, i) => outputFrames.set(f, { blob: blobs[i], source: 'scan', scanId: id }))
          return { outputFrames, scans: s.scans.map((x) => (x.id === id ? { ...x, status: 'applied', fitError } : x)) }
        }),
    )
    if (end !== 'changed') return
    // Corners, page or settings moved on while the cells were cut: cut again from what is there now, or wait for corners that can be cut.
    updateScan(id, (x) => statusUpdate({ ...x, status: 'needs_corners' }))
    if (get().scans.find((x) => x.id === id)?.status === 'ready') await get().applyScan(id)
  },
}))

/** Replace the scan `id` with `change(scan)`; nothing happens when it is no longer listed. */
function updateScan(id: string, change: (x: ScanItem) => ScanItem): void {
  useScanStore.setState((s) => ({ scans: s.scans.map((x) => (x.id === id ? change(x) : x)) }))
}

/** What a run on one scan was started from; when any of it changes meanwhile, the result is out of date. */
type RunInputs = (item: ScanItem, state: ScanState) => unknown[]
/** A cut is made from the image, the corners, the page number and the settings (its grid and frame size). */
const cutInputs: RunInputs = (x, s) => [x.file, x.corners, x.page, s.settings]
/**
 * A read is merged into the scan as it is when the read ends, so only removal makes it stale.
 * A second read cannot start on a scan while one runs: `reanalyze` refuses busy scans.
 */
const readInputs: RunInputs = () => []

/**
 * Run `work` on the scan `id` and hand its result to `write`, or mark the scan as an error when it
 * fails, but only while the scan is still listed, the list was not cleared since, and `inputs` give
 * what they gave when the work started (compared with `===`; the store replaces what it changes).
 * - 'written': the result or the error was written.
 * - 'changed': still listed but its inputs moved on, so nothing was written and the scan keeps its
 *   busy status for the caller to settle.
 * - 'gone': removed, or the list was cleared; nothing was written.
 */
async function runOnScan<T>(id: string, inputs: RunInputs, work: (item: ScanItem) => Promise<T>, write: (result: T) => void): Promise<'written' | 'changed' | 'gone'> {
  const get = useScanStore.getState
  const gen = generation
  const item = get().scans.find((x) => x.id === id)
  if (!item) return 'gone'
  const before = inputs(item, get())
  const stale = (): 'changed' | 'gone' | null => {
    const now = generation === gen ? get().scans.find((x) => x.id === id) : undefined
    if (!now) return 'gone'
    return inputs(now, get()).every((v, i) => v === before[i]) ? null : 'changed'
  }
  let result: T
  try {
    result = await work(item)
  } catch (e) {
    const end = stale()
    if (end) return end
    updateScan(id, (x) => ({ ...x, status: 'error', error: describeError(e) }))
    return 'written'
  }
  const end = stale()
  if (end) return end
  write(result)
  return 'written'
}

/** Read the page `id` (QR, orientation, markers), take over what was found, and cut it when that is enough. */
async function readScan(id: string, options: { forceTurns?: number; autoRotate: boolean; quickQr?: QrRead }): Promise<void> {
  const get = useScanStore.getState
  const end = await runOnScan(id, readInputs, (item) => prepareScan(item.file, get().settings, options), (prepared) => takeOver(id, prepared))
  if (end === 'written' && get().scans.find((x) => x.id === id)?.status === 'ready') await get().applyScan(id)
}

/** One import: hash, read the QR, find the markers and cut every page that comes out complete. */
async function importBatch(files: File[]): Promise<void> {
  const { set, get } = { set: useScanStore.setState, get: useScanStore.getState }
  const images = files.filter(isImageFile).sort((a, b) => compareNames(a.name, b.name))
  if (images.length === 0) {
    // Cleared first, so the same message a second time is still a new error that is read out.
    set({ importError: null })
    set({ importError: t().scan.errChooseImages })
    return
  }
  set({ importing: true, importError: null, skippedDuplicates: [] })
  const gen = generation
  /** Whether the page is still in the list; `reset`, `clearScans` and `removeScan` can take it out while it is being read. */
  const listed = (id: string) => generation === gen && get().scans.some((x) => x.id === id)
  // The same file added twice brings nothing; drop it and say so. Hashing is quick next to decoding.
  const hashed = await Promise.all(images.map(async (file) => ({ file, hash: await hashBlob(file).catch(() => null) })))
  const existing = new Map<string, string>()
  for (const x of get().scans) if (x.hash) existing.set(x.hash, x.name)
  const { fresh, skipped } = splitDuplicateFiles(hashed, existing)
  set({ skippedDuplicates: skipped })
  if (fresh.length === 0) {
    set({ importing: false })
    return
  }
  const hashOf = new Map(hashed.map((h) => [h.file, h.hash]))
  warmUpWarpPool()
  const items = fresh.map((file): ScanItem => ({
    id: `scan-${nextId++}`,
    file,
    name: file.name,
    url: URL.createObjectURL(file),
    width: 0,
    height: 0,
    qr: null,
    qrRect: null,
    qrNote: null,
    page: null,
    pageSource: null,
    corners: {},
    cornerSource: null,
    missingCorners: [],
    detectedCorners: {},
    status: 'reading',
    error: null,
    fitError: null,
    rotation: 0,
    hash: hashOf.get(file) ?? null,
  }))
  set((s) => ({ scans: [...s.scans, ...items], selectedId: s.selectedId ?? items[0].id }))
  // Find the project settings before analysing anything, so pages ahead of the first readable QR get a layout too.
  const quickQr = new Map<File, QrRead>()
  if (!get().settings) {
    const lap = stopwatch('settings pass')
    for (const file of fresh) {
      try {
        const bitmap = await loadBitmap(file)
        if (generation !== gen) {
          bitmap.close()
          return
        }
        const qr = readPageQr(bitmap, QR_QUICK_PASSES)
        bitmap.close()
        lap(file.name)
        quickQr.set(file, qr)
        if (qr.ok) {
          set({ settings: settingsFromQr(qr.payload), settingsSource: 'qr' })
          break
        }
      } catch {
        // The page itself reports the problem when it is analysed below.
      }
    }
  }
  for (const { id, file } of items) {
    if (generation !== gen) return
    if (!listed(id)) continue
    updateScan(id, (x) => ({ ...x, status: 'detecting' }))
    await readScan(id, { autoRotate: true, quickQr: quickQr.get(file) })
  }
  if (generation !== gen) return
  // Pages read before any QR fixed the settings had no layout to work with; give them one now.
  if (get().settings) {
    for (const x of get().scans) {
      if (x.page === null && x.status !== 'applied' && x.status !== 'applying' && x.status !== 'error') await reanalyze(x.id, { autoRotate: true })
    }
  }
  set({ importing: false })
}

function statusUpdate(item: ScanItem): ScanItem {
  return { ...item, status: statusFor(item) }
}

/**
 * Write a `prepareScan` result into the listed scan `id` through `mergePrepared`, swapping the
 * image URL when the page was turned. The caller has checked that the scan is still listed.
 */
function takeOver(id: string, prepared: Prepared): void {
  const { set, get } = { set: useScanStore.setState, get: useScanStore.getState }
  const item = get().scans.find((x) => x.id === id)
  if (!item) return
  const url = prepared.file === item.file ? item.url : URL.createObjectURL(prepared.file)
  if (url !== item.url) URL.revokeObjectURL(item.url)
  set((s) => {
    const current = s.scans.find((x) => x.id === id)
    if (!current) return {}
    const merged = mergePrepared({ ...current, url }, prepared, { settings: s.settings, settingsSource: s.settingsSource, scans: s.scans })
    return { scans: s.scans.map((x) => (x.id === id ? merged.item : x)), settings: merged.settings, settingsSource: merged.settingsSource }
  })
}

/** Run `prepareScan` again on an imported page and take over its image, corners and page number. */
async function reanalyze(id: string, options: { forceTurns?: number; autoRotate: boolean }): Promise<void> {
  const item = useScanStore.getState().scans.find((x) => x.id === id)
  if (!item || item.status === 'reading' || item.status === 'detecting' || item.status === 'applying') return
  updateScan(id, (x) => ({ ...x, status: 'detecting', error: null }))
  await readScan(id, options)
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __scanStore?: typeof useScanStore }).__scanStore = useScanStore
}

/** What the QR on a scanned page said, or why it could not be used. */
export function describeQrNote(note: QrNote, dict: Dict = t()): string {
  switch (note.kind) {
    case 'noQr':
      return dict.scan.errNoQr
    case 'notMixion':
      return dict.scan.errNotMixionQr(note.detail)
    case 'otherProject':
      return dict.scan.errOtherProject(note.projectId)
    case 'otherPrint':
      return dict.scan.errOtherPrint
  }
}
