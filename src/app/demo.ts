import { create } from 'zustand'
import { layoutFromSettings } from '../domain/settings'
import { renderPageToBlob } from '../lib/print/renderPage'
import { throwIfAborted } from '../lib/abort'
import { ProblemError, problemOf, type Problem } from './problem'
import { useScanStore } from './scanStore'
import { deriveSettings, useAppStore } from './store'

/** What the demo is doing; its words are in the dictionary under `demo`. */
export type DemoStep = { step: 'loadingSample' | 'preparing' | 'extractingFrames' | 'importing' } | { step: 'renderingPage'; page: number; total: number }

/**
 * Try the flow without a video, a printer, or a scanner: Try the sample imports
 * two bundled pages that were printed, drawn on and scanned for real; the Scan
 * step's link renders the current project's pages and imports those instead.
 */
interface DemoState {
  running: boolean
  label: DemoStep | null
  error: Problem | null
}

export const useDemoStore = create<DemoState>(() => ({ running: false, label: null, error: null }))

const SAMPLE_URL = `${import.meta.env.BASE_URL}sample.mp4`
/** Two drawn-on pages, scanned sideways at about 180 dpi: frames #01–#24 of project xbha at 8 fps. */
const SAMPLE_PAGES = ['sample-page-1.jpg', 'sample-page-2.jpg']

/** The running demo's stop switch; `startOver` pulls it (`stopDemo`), so an earlier run cannot write into the next one. */
let run = new AbortController()

/** Load the bundled sample clip as if the user had dropped it. */
export async function loadSampleVideo(signal?: AbortSignal): Promise<void> {
  const res = await fetch(SAMPLE_URL, { signal })
  if (!res.ok) throw new ProblemError({ code: 'sampleLoadFailed', status: res.status })
  const blob = await res.blob()
  throwIfAborted(signal)
  await useAppStore.getState().loadVideo(new File([blob], 'sample.mp4', { type: 'video/mp4' }), { sample: true })
  const { loadError } = useAppStore.getState()
  if (loadError) throw new ProblemError(loadError)
}

/** The `?sample` load's own stop switch, so a demo started meanwhile cannot replace it; `stopDemo` pulls both. */
let opening = new AbortController()

/** `?sample`: load the clip on opening; Start over stops it like a demo run. */
export function loadSampleOnOpen(): Promise<void> {
  // A remount (Print → Scan → Print, or StrictMode) starts another load; only the newest may finish.
  opening.abort()
  const { signal } = (opening = new AbortController())
  return loadSampleVideo(signal)
}

/** Render every printed page to an image and import them as scans. Needs a loaded video. */
async function importPrintedPages(signal: AbortSignal, onProgress?: (label: DemoStep) => void): Promise<void> {
  throwIfAborted(signal)
  const app = useAppStore.getState()
  const settings = deriveSettings(app)
  if (!settings) throw new ProblemError({ code: 'loadVideoFirst' })
  const all = Array.from({ length: settings.frameCount }, (_, i) => i + 1)
  onProgress?.({ step: 'extractingFrames' })
  await app.ensureFrames(all)
  throwIfAborted(signal)
  const frames = useAppStore.getState().frames
  const layout = layoutFromSettings(settings)
  const files: File[] = []
  for (let page = 1; page <= settings.pageCount; page++) {
    onProgress?.({ step: 'renderingPage', page, total: settings.pageCount })
    // A little rotation and margin so the import has something to correct, like a real scan.
    const r = await renderPageToBlob(settings, layout, page, frames, { dpi: 150, rotateDeg: page % 2 ? 0.8 : -0.6, paddingMm: 6 })
    throwIfAborted(signal)
    files.push(new File([r.blob], `sample-page-${String(page).padStart(2, '0')}.png`, { type: 'image/png' }))
  }
  onProgress?.({ step: 'importing' })
  await useScanStore.getState().importScans(files)
}

/** Fetch the bundled scans as if the user had chosen them. */
async function fetchSamplePages(signal: AbortSignal): Promise<File[]> {
  return Promise.all(
    SAMPLE_PAGES.map(async (name) => {
      const res = await fetch(`${import.meta.env.BASE_URL}${name}`, { signal })
      if (!res.ok) throw new ProblemError({ code: 'sampleLoadFailed', status: res.status })
      return new File([await res.blob()], name, { type: 'image/jpeg' })
    }),
  )
}

/** One click from the empty start page to the Scan step with the sample scans imported and cut. */
export async function runDemo(): Promise<void> {
  if (useDemoStore.getState().running) return
  const { signal } = (run = new AbortController())
  useDemoStore.setState({ running: true, label: { step: 'loadingSample' }, error: null })
  try {
    const files = await fetchSamplePages(signal)
    throwIfAborted(signal)
    useDemoStore.setState({ label: { step: 'importing' } })
    await useScanStore.getState().importScans(files)
    throwIfAborted(signal)
    // Stop at Scan so the pages and the cut frames can be looked at before Animate.
    useAppStore.getState().setStep('scan')
    useDemoStore.setState({ running: false, label: null })
  } catch (e) {
    if (signal.aborted) return
    // The start page keeps the button and shows the error. Scans are left alone: they may be the user's own.
    useDemoStore.setState({ running: false, label: null, error: problemOf(e) })
  }
}

/** Scan-step variant: skip printing, use the current project's pages. */
export async function runScanWithoutPaper(): Promise<void> {
  if (useDemoStore.getState().running) return
  const { signal } = (run = new AbortController())
  useDemoStore.setState({ running: true, label: { step: 'preparing' }, error: null })
  try {
    await importPrintedPages(signal, (label) => useDemoStore.setState({ label }))
    throwIfAborted(signal)
    useDemoStore.setState({ running: false, label: null })
  } catch (e) {
    if (signal.aborted) return
    useDemoStore.setState({ running: false, label: null, error: problemOf(e) })
  }
}

/** Stop the running demo where it is; `startOver` calls it before emptying the stores. */
export function stopDemo(): void {
  run.abort()
  opening.abort()
}
