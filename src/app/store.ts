import { create } from 'zustand'
import { problemOf, type Problem } from './problem'
import { framesOnPage, framesPerPage } from '../domain/frameMap'
import { GRID_PRESETS, coerceGridPreset, type GridPreset, type Layout } from '../domain/layout'
import { createProjectSettings, fileBaseName, generateProjectId, isValidFps, layoutFromSettings, settingsProblem, type ProjectSettings, type SettingsProblem } from '../domain/settings'
import { renderPageToBlob } from '../lib/print/renderPage'
import { saveAsZip, saveBlob, type SaveResult } from '../lib/files'
import type { FrameExtractor, VideoInfo } from '../lib/video/decode'
import { anySignal, isAbort, throwIfAborted } from '../lib/abort'
import { extractMissing } from '../lib/video/extractMissing'

export type Step = 'print' | 'scan' | 'animate'
export const STEP_ORDER: readonly Step[] = ['print', 'scan', 'animate']

type PrintStatus = 'idle' | 'extracting' | 'building' | 'saving' | 'done'

/** True while a PDF or PNG save is running. */
export function isPrintBusy(status: PrintStatus): boolean {
  return status === 'extracting' || status === 'building' || status === 'saving'
}

/** The phase of a PDF or PNG save; its name is in the dictionary under `app`. */
export type PrintPhase = 'extractingFrames' | 'buildingPdf' | 'renderingPages'

export interface Progress {
  phase: PrintPhase
  done: number
  total: number
}

interface PrintSlice {
  file: File | null
  info: VideoInfo | null
  /** Long-lived decoder for `file`. */
  extractor: FrameExtractor | null
  probing: boolean
  loadError: Problem | null
  /** True while the bundled sample clip is the source. */
  sample: boolean
  fps: number
  gridKey: GridPreset
  projectId: string
  /** JPEG blobs by 1-based frame number. Cleared when the source or fps changes. */
  frames: Map<number, Blob>
  /** Why the last preview extraction failed, shown on the page instead of the spinner. */
  frameError: Problem | null
  status: PrintStatus
  progress: Progress | null
  pdfError: Problem | null
  /** Name of the PDF or zip that was last saved. */
  lastSaved: string | null
  savedKind: 'pdf' | 'png' | null
}

interface Actions {
  setStep: (step: Step) => void
  loadVideo: (file: File, options?: { sample?: boolean }) => Promise<void>
  clearVideo: () => void
  setFps: (fps: number) => void
  setGrid: (key: GridPreset) => void
  /** Extract any of `frameNumbers` not yet cached. */
  ensureFrames: (frameNumbers: number[]) => Promise<void>
  createPdf: () => Promise<void>
  /** Save a zip with one 300 dpi PNG per page instead of the PDF, for drawing in an app. */
  createPngPages: () => Promise<void>
  /** Stop the PDF or PNG run that is extracting or building. Frames already decoded stay cached. */
  cancelPrint: () => void
}

export interface AppState extends PrintSlice, Actions {
  step: Step
}

/** Why the loaded video cannot be printed with the current fps and grid; null when it can or when nothing is loaded. */
export function deriveProblem(s: Pick<AppState, 'info' | 'fps' | 'gridKey'>): SettingsProblem | null {
  if (!s.info || !isValidFps(s.fps)) return null
  const dims = { width: s.info.width, height: s.info.height }
  return settingsProblem({ fps: s.fps, grid: GRID_PRESETS[coerceGridPreset(s.gridKey, dims)], duration: s.info.duration })
}

/** Settings derived from the current print inputs, or null until a video is loaded. */
export function deriveSettings(s: Pick<AppState, 'info' | 'fps' | 'gridKey' | 'projectId'>): ProjectSettings | null {
  if (!s.info || !isValidFps(s.fps)) return null
  const dims = { width: s.info.width, height: s.info.height }
  try {
    return createProjectSettings({
      projectId: s.projectId,
      fps: s.fps,
      grid: GRID_PRESETS[coerceGridPreset(s.gridKey, dims)],
      dims,
      duration: s.info.duration,
    })
  } catch {
    return null
  }
}

export function deriveLayout(settings: ProjectSettings | null): Layout | null {
  return settings ? layoutFromSettings(settings) : null
}

/** Every decode of the current file listens to this; a new file or none at all aborts it before the decoder is closed. */
let source = new AbortController()
/** The PDF or PNG run in progress, for the Cancel button. */
let job: AbortController | null = null

/** No save on record and no save error: what every change to the print inputs, and every new run, starts from. */
const NOT_SAVED = { status: 'idle', pdfError: null, lastSaved: null, savedKind: null } as const satisfies Partial<PrintSlice>

export const useAppStore = create<AppState>((set, get) => ({
  step: 'print',
  file: null,
  sample: false,
  info: null,
  extractor: null,
  probing: false,
  loadError: null,
  fps: 8,
  gridKey: '4x3',
  projectId: generateProjectId(),
  frames: new Map(),
  frameError: null,
  ...NOT_SAVED,
  progress: null,

  setStep: (step) => set({ step }),

  loadVideo: async (file, options) => {
    source.abort()
    source = new AbortController()
    void get().extractor?.dispose()
    set({ file, sample: options?.sample === true, info: null, extractor: null, probing: true, loadError: null, frames: new Map(), frameError: null, ...NOT_SAVED, projectId: generateProjectId() })
    try {
      // mediabunny is about half the app's code; fetched when the first video arrives, not on the first screen.
      const { probeVideo, FrameExtractor } = await import('../lib/video/decode')
      const info = await probeVideo(file)
      if (get().file !== file) return
      if (!info.canDecodeVideo) {
        set({ probing: false, loadError: { code: 'cannotDecode', codec: info.videoCodec ?? null } })
        return
      }
      set({ info, gridKey: coerceGridPreset(get().gridKey, info), probing: false, extractor: new FrameExtractor(file, { maxSide: PRINT_FRAME_MAX_SIDE }) })
    } catch (e) {
      if (get().file !== file) return
      set({ probing: false, loadError: problemOf(e) })
    }
  },

  clearVideo: () => {
    source.abort()
    void get().extractor?.dispose()
    set({ file: null, sample: false, info: null, extractor: null, probing: false, loadError: null, frames: new Map(), frameError: null, ...NOT_SAVED, progress: null })
  },

  setFps: (fps) => {
    if (fps === get().fps) return
    set({ fps, frames: new Map(), frameError: null, ...NOT_SAVED })
  },

  setGrid: (gridKey) => set({ gridKey, ...NOT_SAVED }),

  ensureFrames: async (frameNumbers) => {
    const { file, fps, frames, extractor } = get()
    if (!file || !extractor) return
    let got: Map<number, Blob>
    try {
      got = await extractMissing(extractor, fps, frames, frameNumbers, { signal: source.signal })
    } catch (e) {
      const now = get()
      // Each page and preview chunk asks for its own frames, so one bad clip fails once per request, each at its own time: the first failure wins and stays until the clip or frame rate changes, so it is read once.
      if (now.file === file && now.fps === fps && !isAbort(e)) set({ frameError: now.frameError ?? problemOf(e) })
      return
    }
    if (got.size === 0) return
    // Ignore results if the source changed meanwhile.
    const now = get()
    if (now.file !== file || now.fps !== fps) return
    // frameError stays: the pages that got their frames show them, the rest still cannot.
    set({ frames: merge(now.frames, got) })
  },

  createPdf: () =>
    printRun(async (settings, signal) => {
      const frames = await extractAllFrames(settings, signal)
      set({ status: 'building', progress: { phase: 'buildingPdf', done: 0, total: settings.pageCount } })
      const { buildPrintPdf } = await import('../lib/print/buildPdf')
      const bytes = await buildPrintPdf({
        settings,
        getFrameImage: async (frame) => {
          const blob = frames.get(frame)
          return blob ? { kind: 'jpeg', bytes: new Uint8Array(await blob.arrayBuffer()) } : null
        },
        onProgress: (done, total) => {
          throwIfAborted(signal)
          set({ progress: { phase: 'buildingPdf', done, total } })
        },
      })
      set({ status: 'saving', progress: null })
      const filename = `${baseName(settings)}.pdf`
      const pdfBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
      const result = await saveBlob(new Blob([pdfBuffer], { type: 'application/pdf' }), filename, 'application/pdf')
      // The video went away during the dialog: nothing to record the save against.
      throwIfAborted(signal)
      recordSave(result, filename, 'pdf')
    }),

  createPngPages: () =>
    printRun(async (settings, signal) => {
      const frames = await extractAllFrames(settings, signal)
      const layout = layoutFromSettings(settings)
      const perPage = framesPerPage(settings.grid)
      const base = baseName(settings)
      const pad = String(settings.pageCount).length
      const files = []
      set({ status: 'building', progress: { phase: 'renderingPages', done: 0, total: settings.pageCount } })
      for (let page = 1; page <= settings.pageCount; page++) {
        throwIfAborted(signal)
        // Only hand the renderer the frames on this page; it decodes every blob it is given.
        const onPage = new Map<number, Blob>()
        for (const f of framesOnPage(page, perPage, settings.frameCount)) {
          const blob = frames.get(f)
          if (blob) onPage.set(f, blob)
        }
        const rendered = await renderPageToBlob(settings, layout, page, onPage, { dpi: PNG_PAGE_DPI, type: 'image/png' })
        files.push({ name: `${base}-p${String(page).padStart(pad, '0')}.png`, blob: rendered.blob })
        set({ progress: { phase: 'renderingPages', done: page, total: settings.pageCount } })
      }
      set({ status: 'saving', progress: null })
      const zipName = `${base}-png.zip`
      const result = await saveAsZip(files, zipName)
      throwIfAborted(signal)
      recordSave(result, zipName, 'png')
    }),

  cancelPrint: () => job?.abort(),
}))

function merge(base: ReadonlyMap<number, Blob>, more: ReadonlyMap<number, Blob>): Map<number, Blob> {
  const next = new Map(base)
  for (const [f, blob] of more) next.set(f, blob)
  return next
}

/**
 * One PDF or PNG run: a fresh job to cancel, tied to the file's own signal so
 * clearing or replacing the video stops it too. Only one runs at a time; a
 * cancelled run leaves no error, the decoded frames stay for the next one.
 */
async function printRun(work: (settings: ProjectSettings, signal: AbortSignal) => Promise<void>): Promise<void> {
  const state = useAppStore.getState()
  const settings = deriveSettings(state)
  if (!settings || !state.file || !state.extractor || job) return
  const own = new AbortController()
  job = own
  const signal = anySignal([source.signal, own.signal])
  try {
    await work(settings, signal)
  } catch (e) {
    if (isAbort(e) || signal.aborted) useAppStore.setState({ status: 'idle', progress: null })
    else useAppStore.setState({ status: 'idle', progress: null, pdfError: problemOf(e) })
  } finally {
    if (job === own) job = null
  }
}

/** End a run at the save dialog: a cancelled dialog leaves no record, a save keeps its name and kind. */
function recordSave(result: SaveResult, name: string, kind: 'pdf' | 'png'): void {
  useAppStore.setState(result === 'cancelled' ? NOT_SAVED : { status: 'done', lastSaved: name, savedKind: kind })
}

/**
 * Longest side of the frames decoded for printing. The largest cell (A4, 2x2) is
 * about 1450 px at 300 dpi, so a 4K clip need not be decoded, encoded and embedded at full size.
 */
const PRINT_FRAME_MAX_SIDE = 1600

/** Resolution of the PNG pages: the same 300 dpi that is recommended for scans. */
export const PNG_PAGE_DPI = 300

function baseName(settings: ProjectSettings): string {
  return fileBaseName(settings, `${settings.grid.cols}x${settings.grid.rows}`)
}

/**
 * Make sure every frame of the project is decoded, reporting progress on the
 * store, and return the complete frame map. Shared by the PDF and PNG saves.
 */
async function extractAllFrames(settings: ProjectSettings, signal: AbortSignal): Promise<Map<number, Blob>> {
  const state = useAppStore.getState()
  const { extractor, fps } = state
  if (!extractor) throw new Error('no video loaded')
  const all = Array.from({ length: settings.frameCount }, (_, i) => i + 1)
  const set = useAppStore.setState
  set({ ...NOT_SAVED, status: 'extracting', progress: { phase: 'extractingFrames', done: 0, total: all.length } })
  const got = await extractMissing(extractor, fps, state.frames, all, {
    signal,
    onProgress: (done, total) => set({ progress: { phase: 'extractingFrames', done, total } }),
    // Frame by frame, so a cancelled run keeps what it got and the next one starts from there.
    onFrame: (f, blob) => set({ frames: merge(useAppStore.getState().frames, new Map([[f, blob]])) }),
  })
  if (got.size > 0) set({ frames: merge(useAppStore.getState().frames, got) })
  return useAppStore.getState().frames
}

/** Frame numbers shown on the current preview page. */
export function previewFrameNumbers(settings: ProjectSettings, page: number): number[] {
  return framesOnPage(page, framesPerPage(settings.grid), settings.frameCount)
}

// Dev convenience: inspect and drive the store from the browser console.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __store?: typeof useAppStore }).__store = useAppStore
}
