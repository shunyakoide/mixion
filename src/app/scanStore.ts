import { create } from 'zustand'
import { problemOf, type Problem } from './problem'
import { framesOnPage, framesPerPage } from '../domain/frameMap'
import { pageToScanHomography, reprojectionError, type Homography } from '../domain/homography'
import { CORNERS, type Corner, type Point } from '../domain/layout'
import { layoutFromSettings, settingsFromQr, type ProjectSettings, type QrPayload } from '../domain/settings'
import { cuttable, isBusy, mergePrepared, statusFor, type Prepared } from './mergePrepared'
import type { QrRead, QrReadFailure } from '../domain/scan/qrRead'
import type { ReadPageOptions } from '../domain/scan/readPage'
import { warmUpWarpPool, warpCells } from '../workers/warpPool'
import { compareNames, isImageFile } from '../lib/image'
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
  error: Problem | null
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
  importError: Problem | null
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
  /** Forget everything: scans, cut frames and settings. Starting over resets the other stores too (`startOver`). */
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

/** The page reader brings jsQR, which the first screen never needs; it is fetched with the first scan. */
async function pageReader() {
  const [{ openPage }, { readPage }, { QR_QUICK_PASSES }] = await Promise.all([import('../lib/bitmapPage'), import('../domain/scan/readPage'), import('../domain/scan/qrRead')])
  return { openPage, readPage, QR_QUICK_PASSES }
}

/** Read the page in `file` through `readPage` and hand back what it found, with the image as it ends up. */
async function prepareScan(file: File, settings: ProjectSettings | null, options: Omit<ReadPageOptions, 'lap'>): Promise<Prepared> {
  const lap = stopwatch(`prepare ${file.name}`)
  const { openPage, readPage } = await pageReader()
  const opened = await openPage(file)
  lap('decode')
  const { page, ...read } = await readPage(opened, settings, { ...options, lap })
  const { width, height } = page
  page.close()
  const out = page.blob === file ? file : new File([page.blob], file.name, { type: page.blob.type })
  return { ...read, file: out, width, height }
}

type ScanData = Pick<ScanState, 'scans' | 'selectedId' | 'outputFrames' | 'importing' | 'importError' | 'skippedDuplicates'>
type SettingsData = Pick<ScanState, 'settings' | 'settingsSource'>

/** No pages, no cut frames, no import under way. A function, so every reset gets its own Map. */
const noScans = (): ScanData => ({ scans: [], selectedId: null, outputFrames: new Map(), importing: false, importError: null, skippedDuplicates: [] })
const NO_SETTINGS: SettingsData = { settings: null, settingsSource: null }

export const useScanStore = create<ScanState>((set, get) => ({
  ...NO_SETTINGS,
  ...noScans(),
  dismissSkipped: () => set({ skippedDuplicates: [] }),

  importScans: (files) => {
    // Taken now, not when its turn comes: a reset while it waits drops it too.
    const gen = generation
    const turn = importQueue.then(() => importBatch(files, gen))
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

  setPage: (id, page) => editScan(id, () => ({ page, pageSource: 'manual' })),

  setCorner: (id, corner, point) =>
    editScan(id, (x) => ({ corners: { ...x.corners, [corner]: point }, cornerSource: 'manual', missingCorners: x.missingCorners.filter((c) => c !== corner), error: null })),

  resetCorners: (id) =>
    set((s) => ({
      scans: s.scans.map((x) => (x.id === id ? statusUpdate({ ...x, corners: {}, cornerSource: null, missingCorners: [], status: 'needs_corners', error: null, fitError: null }) : x)),
    })),

  restoreDetectedCorners: (id) =>
    editScan(id, (x) => ({ corners: { ...x.detectedCorners }, cornerSource: 'auto', missingCorners: CORNERS.filter((c) => x.detectedCorners[c] === undefined), error: null })),

  rotateScan: (id) => reanalyze(id, { forceTurns: 1, autoRotate: false }),

  redetectScan: (id) => reanalyze(id, { autoRotate: true }),

  setManualSettings: (settings) => set({ settings, settingsSource: 'manual' }),

  clearSettings: () => set({ settings: null, settingsSource: null }),

  clearScans: () => {
    const { settings, settingsSource } = get()
    dropScans(settingsSource === 'manual' ? { settings, settingsSource } : NO_SETTINGS)
  },

  reset: () => dropScans(NO_SETTINGS),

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
      updateScan(id, (x) => ({ ...x, status: 'error', error: { code: 'badCorners', cause: problemOf(e) } }))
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
        const { openPage } = await pageReader()
        const scanned = await openPage(item.file)
        const rgba = scanned.rgba()
        scanned.close()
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

/** Empty the list for `reset` and `clearScans`, keeping `settings`, and stop work started on the old list. */
function dropScans(settings: SettingsData): void {
  generation++
  for (const item of useScanStore.getState().scans) URL.revokeObjectURL(item.url)
  useScanStore.setState({ ...noScans(), ...settings })
}

/**
 * A hand edit of the scan `id`: take `change(scan)` and work the status out again. An applied scan
 * is no longer applied, its cut frames no longer match; a scan being read or cut stays busy.
 */
function editScan(id: string, change: (x: ScanItem) => Partial<ScanItem>): void {
  updateScan(id, (x) => statusUpdate({ ...x, ...change(x), status: x.status === 'applied' ? 'needs_corners' : x.status }))
}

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
    updateScan(id, (x) => ({ ...x, status: 'error', error: problemOf(e) }))
    return 'written'
  }
  const end = stale()
  if (end) return end
  write(result)
  return 'written'
}

/** Read the page `id` (QR, orientation, markers), take over what was found, and cut it when that is enough. */
async function readScan(id: string, options: Omit<ReadPageOptions, 'lap'>): Promise<void> {
  const get = useScanStore.getState
  const end = await runOnScan(id, readInputs, (item) => prepareScan(item.file, get().settings, options), (prepared) => takeOver(id, prepared))
  if (end === 'written' && get().scans.find((x) => x.id === id)?.status === 'ready') await get().applyScan(id)
}

/** One import: hash, read the QR, find the markers and cut every page that comes out complete. */
async function importBatch(files: File[], gen: number): Promise<void> {
  const { set, get } = { set: useScanStore.setState, get: useScanStore.getState }
  if (generation !== gen) return
  const images = files.filter(isImageFile).sort((a, b) => compareNames(a.name, b.name))
  if (images.length === 0) {
    // A new object each time, so the same error a second time is still read out.
    set({ importError: { code: 'chooseImages' } })
    return
  }
  set({ importing: true, importError: null, skippedDuplicates: [] })
  /** Whether the page is still in the list; `reset`, `clearScans` and `removeScan` can take it out while it is being read. */
  const listed = (id: string) => generation === gen && get().scans.some((x) => x.id === id)
  // The same file added twice brings nothing; drop it and say so. Hashing is quick next to decoding.
  const hashed = await Promise.all(images.map(async (file) => ({ file, hash: await hashBlob(file).catch(() => null) })))
  if (generation !== gen) return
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
        const { openPage, QR_QUICK_PASSES } = await pageReader()
        const page = await openPage(file)
        if (generation !== gen) {
          page.close()
          return
        }
        const qr = page.readQr(QR_QUICK_PASSES)
        page.close()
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
  // Applied, applying and broken pages are skipped by their status when the pass began; a page busy now is refused by `reanalyze`.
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
  if (!item || isBusy(item.status)) return
  updateScan(id, (x) => ({ ...x, status: 'detecting', error: null }))
  await readScan(id, options)
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __scanStore?: typeof useScanStore }).__scanStore = useScanStore
}
