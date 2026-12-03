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
import { useScanStore } from '../src/app/scanStore'
import { useAppStore } from '../src/app/store'
import { Announcer } from '../src/components/ui/Announcer'
import { useAnnouncer } from '../src/components/ui/announce'
import { GRID_PRESETS } from '../src/domain/layout'
import { createProjectSettings } from '../src/domain/settings'
import { ManualForm } from '../src/features/scan/SettingsBar'
import { useLocaleStore } from '../src/i18n'
import { en } from '../src/i18n/en'

/** What the Announcer's region with this role holds now. */
const region = (role: 'status' | 'alert') => useAnnouncer.getState()[role].text

let stop: () => void
beforeEach(() => {
  useLocaleStore.getState().setLocale('en')
  useAnnouncer.setState({ status: { text: '', n: 0 }, alert: { text: '', n: 0 } })
  useScanStore.getState().reset()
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
    useAppStore.setState({ status: 'extracting', progress: { label: en.app.extractingFrames, done: 0, total: 40 } })
    expect(region('status')).toBe(en.app.extractingFrames)
    const n = useAnnouncer.getState().status.n
    useAppStore.setState({ progress: { label: en.app.extractingFrames, done: 20, total: 40 } })
    useAppStore.setState({ status: 'building', progress: { label: en.app.buildingPdf, done: 0, total: 4 } })
    useAppStore.setState({ progress: { label: en.app.buildingPdf, done: 3, total: 4 } })
    expect(useAnnouncer.getState().status.n).toBe(n + 1)
    expect(region('status')).toBe(en.app.buildingPdf)
    useAppStore.setState({ status: 'saving', progress: null })
    useAppStore.setState({ status: 'done', lastSaved: 'mixion-abc.pdf' })
    expect(region('status')).toBe(en.print.saved('mixion-abc.pdf'))
  })

  it('reads a failed save as an alert, and the same error again after a retry', () => {
    useAppStore.setState({ pdfError: 'disk full' })
    expect(region('alert')).toBe('disk full')
    const n = useAnnouncer.getState().alert.n
    useAppStore.setState({ pdfError: null })
    useAppStore.setState({ pdfError: 'disk full' })
    expect(useAnnouncer.getState().alert.n).toBe(n + 1)
  })

  it('reads a video that cannot be loaded, a frame that cannot be read and a failed sample as alerts', () => {
    useAppStore.setState({ loadError: 'cannot decode' })
    expect(region('alert')).toBe('cannot decode')
    useAppStore.setState({ frameError: 'frame 3 failed' })
    expect(region('alert')).toBe('frame 3 failed')
    useDemoStore.setState({ error: 'sample 404' })
    expect(region('alert')).toBe('sample 404')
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
    useAnimateStore.setState({ exportError: 'encoder failed' })
    expect(region('alert')).toBe('encoder failed')
    useAnimateStore.setState({ originalError: 'not a video' })
    expect(region('alert')).toBe('not a video')
  })
})

describe('Scan import', () => {
  const settings = createProjectSettings({ projectId: 'test', fps: 8, grid: GRID_PRESETS['2x2'], dims: { width: 640, height: 360 }, duration: 1 })

  it('reads the start, and at the end what is left to do and how many frames are cut', () => {
    useScanStore.setState({ importing: true })
    expect(region('status')).toBe(en.scan.importStarted)
    const outputFrames = new Map([1, 2, 3, 4].map((f) => [f, { blob: new Blob([]), source: 'scan' as const }]))
    useScanStore.setState({ settings, outputFrames })
    useScanStore.setState({ importing: false })
    expect(region('status')).toBe(`${en.scan.importDone(0, 0)} ${en.scan.partialDone(4, 8)}`)
  })

  it('reads a wrong file type as an alert, from the real import', async () => {
    await useScanStore.getState().importScans([new File(['x'], 'notes.txt', { type: 'text/plain' })])
    expect(region('alert')).toBe(en.scan.errChooseImages)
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
