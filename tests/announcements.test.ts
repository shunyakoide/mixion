/**
 * What the screen reader is told: the start and end of each long task go to the
 * page's `role="status"` region, errors to its `role="alert"` region, both
 * rendered before anything is said in them.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { watchAnnouncements } from '../src/app/announcements'
import { useAnimateStore } from '../src/app/animateStore'
import { useDemoStore } from '../src/app/demo'
import { useScanStore, type ScanItem } from '../src/app/scanStore'
import { useAppStore } from '../src/app/store'
import { Announcer } from '../src/components/ui/Announcer'
import { useAnnouncer } from '../src/components/ui/announce'
import { GRID_PRESETS } from '../src/domain/layout'
import { createProjectSettings } from '../src/domain/settings'
import { ManualForm } from '../src/features/scan/SettingsBar'
import { useLocaleStore } from '../src/i18n'
import { en } from '../src/i18n/en'

function scan(id: string, over: Partial<ScanItem> = {}): ScanItem {
  return {
    id, file: new File([''], `${id}.jpg`, { type: 'image/jpeg' }), name: `${id}.jpg`, url: `blob:${id}`, width: 2480, height: 3508,
    qr: null, qrRect: null, qrNote: null, page: null, pageSource: null, corners: {}, cornerSource: null, missingCorners: [], detectedCorners: {},
    status: 'needs_corners', error: null, fitError: null, rotation: 0, hash: null, ...over,
  }
}

/** What the Announcer's region with this role holds now. */
const region = (role: 'status' | 'alert') => useAnnouncer.getState()[role].text

let stop: () => void
beforeEach(() => {
  useLocaleStore.getState().setLocale('en')
  useAnnouncer.setState({ status: { text: '', n: 0 }, alert: { text: '', n: 0 } })
  useScanStore.getState().reset()
  useAnimateStore.getState().reset()
  stop = watchAnnouncements()
})
afterEach(() => stop())

describe('Announcer', () => {
  // Static rendering reads a store's initial state, which is what the page shows before anything is said.
  it('renders both regions, empty, before anything is announced', () => {
    expect(renderToStaticMarkup(createElement(Announcer))).toBe('<div class="sr-only"><div role="status"><span></span></div><div role="alert"><span></span></div></div>')
  })
})

describe('PDF and PNG save', () => {
  it('reads each phase once, not every page, and the saved file name at the end', () => {
    useAppStore.setState({ status: 'extracting', progress: { phase: 'extractingFrames', done: 0, total: 40 } })
    expect(region('status')).toBe(en.app.extractingFrames)
    const n = useAnnouncer.getState().status.n
    useAppStore.setState({ progress: { phase: 'extractingFrames', done: 20, total: 40 } })
    useAppStore.setState({ status: 'building', progress: { phase: 'buildingPdf', done: 0, total: 4 } })
    useAppStore.setState({ progress: { phase: 'buildingPdf', done: 3, total: 4 } })
    expect(useAnnouncer.getState().status.n).toBe(n + 1)
    expect(region('status')).toBe(en.app.buildingPdf)
    useAppStore.setState({ status: 'saving', progress: null })
    useAppStore.setState({ status: 'done', lastSaved: 'mixion-abc.pdf' })
    expect(region('status')).toBe(en.print.saved('mixion-abc.pdf'))
  })

  it('reads a failed save as an alert, and the same error again after a retry', () => {
    useAppStore.setState({ pdfError: { code: 'message', message: 'disk full' } })
    expect(region('alert')).toBe('disk full')
    const n = useAnnouncer.getState().alert.n
    useAppStore.setState({ pdfError: null })
    useAppStore.setState({ pdfError: { code: 'message', message: 'disk full' } })
    expect(useAnnouncer.getState().alert.n).toBe(n + 1)
  })

  it('reads a video that cannot be loaded, a frame that cannot be read and a failed sample as alerts', () => {
    useAppStore.setState({ loadError: { code: 'cannotDecode', codec: 'av01' } })
    expect(region('alert')).toBe(en.app.cannotDecode('av01'))
    useAppStore.setState({ frameError: { code: 'frameFailed', at: 0.375 } })
    expect(region('alert')).toBe(en.errors.frameFailed(0.375))
    useDemoStore.setState({ error: { code: 'sampleLoadFailed', status: 404 } })
    expect(region('alert')).toBe(en.demo.sampleLoadFailed(404))
  })

  it('does not read an error shown on screen again when the language changes', () => {
    useAppStore.setState({ frameError: { code: 'frameFailed', at: 0.375 } })
    const before = useAnnouncer.getState()
    useLocaleStore.getState().setLocale('ja')
    useAppStore.setState({ progress: null })
    expect(useAnnouncer.getState()).toBe(before)
  })
})

describe('MP4 and GIF export', () => {
  it('reads the start once and the saved sentence at the end', () => {
    useAnimateStore.setState({ exporting: { kind: 'mp4', done: 0, total: 40 } })
    expect(region('status')).toBe(en.animate.exporting('MP4'))
    const n = useAnnouncer.getState().status.n
    useAnimateStore.setState({ exporting: { kind: 'mp4', done: 30, total: 40 } })
    expect(useAnnouncer.getState().status.n).toBe(n)
    useAnimateStore.setState({ exporting: null, exportNote: { kind: 'mp4', bytes: 2 * 1024 * 1024, audioCopied: true, audioNote: null } })
    expect(region('status')).toBe(en.animate.savedMp4('2.0', en.common.withAudio))
  })

  it('reads a failed export and an unreadable original as alerts', () => {
    useAnimateStore.setState({ exportError: { code: 'mp4Failed' } })
    expect(region('alert')).toBe(en.errors.mp4Failed)
    useAnimateStore.setState({ originalError: { code: 'noVideoTrackInFile' } })
    expect(region('alert')).toBe(en.errors.noVideoTrackInFile)
  })
})

describe('Scan import', () => {
  const settings = createProjectSettings({ projectId: 'test', fps: 8, grid: GRID_PRESETS['2x2'], dims: { width: 640, height: 360 }, duration: 1 })

  const frames = (n: number) => new Map(Array.from({ length: n }, (_, i) => [i + 1, { blob: new Blob([]), source: 'scan' as const }]))

  it('reads the start once, nothing per page, and at the end what is left to do and how many frames are cut', () => {
    useScanStore.setState({ importing: true, settings, scans: [scan('a'), scan('b', { status: 'error' }), scan('c', { status: 'applied' })] })
    expect(region('status')).toBe(en.scan.importStarted)
    const n = useAnnouncer.getState().status.n
    const alerts = useAnnouncer.getState().alert.n
    // A page that is not open fails: the summary counts it, no alert per page.
    useScanStore.setState((s) => ({ scans: s.scans.map((x) => (x.id === 'b' ? { ...x, error: { code: 'cannotLoadImage', name: 'b.jpg' } } : x)) }))
    expect(useAnnouncer.getState().alert.n).toBe(alerts)
    useScanStore.setState({ outputFrames: frames(2) })
    useScanStore.setState({ outputFrames: frames(4) })
    expect(useAnnouncer.getState().status.n).toBe(n)
    useScanStore.setState({ skippedDuplicates: [{ name: 'c2.jpg', sameAs: 'c.jpg' }] })
    useScanStore.setState({ importing: false })
    expect(useAnnouncer.getState().status.n).toBe(n + 1)
    expect(region('status')).toBe(`${en.scan.importDone(1, 1)} ${en.scan.duplicateSkipped(1)} ${en.scan.partialDone(4, 8)}`)
  })

  it('reads frames cut by hand after the import', () => {
    useScanStore.setState({ settings, scans: [scan('a')], outputFrames: frames(4) })
    expect(region('status')).toBe(en.scan.partialDone(4, 8))
    useScanStore.setState({ outputFrames: frames(8) })
    expect(region('status')).toBe(en.scan.allDone(8))
  })

  it('does not call an import stopped by Start over finished', () => {
    useScanStore.setState({ importing: true, scans: [scan('a')] })
    const n = useAnnouncer.getState().status.n
    useScanStore.getState().reset()
    expect(useAnnouncer.getState().status.n).toBe(n)
  })

  it("reads the open page's error and QR warning when they appear, not when another page is opened", () => {
    useScanStore.setState({ settings, scans: [scan('a'), scan('b', { error: { code: 'message', message: 'old' }, qrNote: { kind: 'noQr' }, pageSource: 'order' })], selectedId: 'a' })
    const n = useAnnouncer.getState().alert.n
    useScanStore.setState({ selectedId: 'b' })
    expect(useAnnouncer.getState().alert.n).toBe(n)
    useScanStore.setState((s) => ({ scans: s.scans.map((x) => (x.id === 'b' ? { ...x, error: { code: 'badCorners', cause: { code: 'message', message: 'singular' } } } : x)) }))
    expect(region('alert')).toBe(en.scan.errBadCorners('singular'))
    useScanStore.setState((s) => ({ scans: s.scans.map((x) => (x.id === 'b' ? { ...x, qrNote: { kind: 'otherProject', projectId: 'XYZ' } } : x)) }))
    expect(region('alert')).toBe(en.scan.errOtherProject('XYZ'))
    // A page placed by its markers shows the note greyed, as a remark, so it is not read as an error.
    useScanStore.setState((s) => ({ scans: s.scans.map((x) => (x.id === 'b' ? { ...x, pageSource: 'marker', qrNote: { kind: 'otherPrint' } } : x)) }))
    expect(region('alert')).toBe(en.scan.errOtherProject('XYZ'))
  })

  it('reads a wrong file type as an alert, from the real import', async () => {
    await useScanStore.getState().importScans([new File(['x'], 'notes.txt', { type: 'text/plain' })])
    expect(region('alert')).toBe(en.scan.errChooseImages)
    expect(useScanStore.getState().importError).toEqual({ code: 'chooseImages' })
    const n = useAnnouncer.getState().alert.n
    await useScanStore.getState().importScans([new File(['x'], 'notes.txt', { type: 'text/plain' })])
    expect(useAnnouncer.getState().alert.n).toBe(n + 1)
  })
})

describe('Manual settings', () => {
  const settings = createProjectSettings({ projectId: 'test', fps: 8, grid: GRID_PRESETS['2x2'], dims: { width: 640, height: 360 }, duration: 1 })
  const render = (over: object) => renderToStaticMarkup(createElement(ManualForm, { initial: { ...settings, ...over }, onSubmit: () => {} }))

  it('marks an out-of-range field invalid and points it at the reason', () => {
    const html = render({ fps: 0, frameCount: 0 })
    expect(html).toMatch(/<input aria-invalid="true" aria-describedby="manual-fps-error"/)
    expect(html).toMatch(/<input aria-invalid="true" aria-describedby="manual-frames-error"/)
    expect(html).toContain(`id="manual-fps-error"`)
    expect(html).toContain(en.scan.invalidFps(1, 30))
    expect(html).toContain(`id="manual-frames-error"`)
    expect(html).not.toContain('manual-w-error')
  })

  it('marks nothing when every field is in range', () => {
    expect(render({})).not.toContain('aria-invalid')
  })
})
