import { create } from 'zustand'
import { layoutFromSettings } from '../domain/settings'
import { renderPageToBlob } from '../lib/print/renderPage'
import { describeError, t } from '../i18n'
import { throwIfAborted } from '../lib/abort'
import { useScanStore } from './scanStore'
import { deriveSettings, useAppStore } from './store'

/**
 * Try the whole flow without a video, a printer, or a scanner:
 * the bundled sample clip stands in for the video, and the printed pages are
 * rendered to images and fed through the real scan pipeline (QR, markers, warp).
 */
interface DemoState {
  running: boolean
  label: string | null
  error: string | null
}

export const useDemoStore = create<DemoState>(() => ({ running: false, label: null, error: null }))

const SAMPLE_URL = `${import.meta.env.BASE_URL}sample.mp4`

/** The running demo's stop switch; `startOver` pulls it, so an earlier run cannot write into the next one. */
let run = new AbortController()

/** Load the bundled sample clip as if the user had dropped it. */
export async function loadSampleVideo(signal?: AbortSignal): Promise<void> {
  const res = await fetch(SAMPLE_URL, { signal })
  if (!res.ok) throw new Error(t().demo.sampleLoadFailed(res.status))
  const blob = await res.blob()
  throwIfAborted(signal)
  await useAppStore.getState().loadVideo(new File([blob], 'sample.mp4', { type: 'video/mp4' }), { sample: true })
  const { loadError } = useAppStore.getState()
  if (loadError) throw new Error(loadError)
}

/** Render every printed page to an image and import them as scans. Needs a loaded video. */
async function importPrintedPages(signal: AbortSignal, onProgress?: (label: string) => void): Promise<void> {
  throwIfAborted(signal)
  const app = useAppStore.getState()
  const settings = deriveSettings(app)
  if (!settings) throw new Error(t().demo.loadVideoFirst)
  const all = Array.from({ length: settings.frameCount }, (_, i) => i + 1)
  onProgress?.(t().demo.extractingFrames)
  await app.ensureFrames(all)
  throwIfAborted(signal)
  const frames = useAppStore.getState().frames
  const layout = layoutFromSettings(settings)
  const files: File[] = []
  for (let page = 1; page <= settings.pageCount; page++) {
    onProgress?.(t().demo.renderingPage(page, settings.pageCount))
    // A little rotation and margin so the import has something to correct, like a real scan.
    const r = await renderPageToBlob(settings, layout, page, frames, { dpi: 150, rotateDeg: page % 2 ? 0.8 : -0.6, paddingMm: 6 })
    throwIfAborted(signal)
    files.push(new File([r.blob], `sample-page-${String(page).padStart(2, '0')}.png`, { type: 'image/png' }))
  }
  onProgress?.(t().demo.importing)
  await useScanStore.getState().importScans(files)
}

/** One click from the empty start page to the Scan step with every sample page imported and cut. */
export async function runDemo(): Promise<void> {
  if (useDemoStore.getState().running) return
  const { signal } = (run = new AbortController())
  useDemoStore.setState({ running: true, label: t().demo.loadingSample, error: null })
  try {
    await loadSampleVideo(signal)
    await importPrintedPages(signal, (label) => useDemoStore.setState({ label }))
    throwIfAborted(signal)
    // Stop at Scan so the imported pages and the cut frames can be looked at before Animate.
    useAppStore.getState().setStep('scan')
    useDemoStore.setState({ running: false, label: null })
  } catch (e) {
    if (signal.aborted) return
    // Back to the empty start page, where the button and the error are. Scans are left alone: they may be the user's own.
    useAppStore.getState().clearVideo()
    useDemoStore.setState({ running: false, label: null, error: describeError(e) })
  }
}

/** Scan-step variant: skip printing, use the current project's pages. */
export async function runScanWithoutPaper(): Promise<void> {
  if (useDemoStore.getState().running) return
  const { signal } = (run = new AbortController())
  useDemoStore.setState({ running: true, label: t().demo.preparing, error: null })
  try {
    await importPrintedPages(signal, (label) => useDemoStore.setState({ label }))
    throwIfAborted(signal)
    useDemoStore.setState({ running: false, label: null })
  } catch (e) {
    if (signal.aborted) return
    useDemoStore.setState({ running: false, label: null, error: describeError(e) })
  }
}

/** Back to the empty start page, dropping the video, the scans and everything made from them. */
export function startOver(): void {
  run.abort()
  // Drop ?sample, otherwise the start page would load the sample clip again on mount.
  if (location.search) history.replaceState(null, '', location.pathname + location.hash)
  useScanStore.getState().reset()
  useAppStore.getState().clearVideo()
  useAppStore.getState().setStep('print')
  useDemoStore.setState({ running: false, label: null, error: null })
}
