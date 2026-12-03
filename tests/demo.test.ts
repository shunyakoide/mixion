// @vitest-environment happy-dom
/**
 * Try the sample on the start page: Start over stops a running demo so a
 * second press runs alone, and a demo that fails after the sample clip loaded
 * still shows its error, next to the button that keeps the keyboard focus.
 */
import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExtractedFrame, ExtractOptions, VideoInfo } from '../src/lib/video/decode'

/** Each page render waits here until the test settles it. */
const pending: { renders: { resolve: () => void; reject: (e: Error) => void }[]; fetches: (() => void)[] } = { renders: [], fetches: [] }

vi.mock('../src/lib/video/decode', () => {
  const info: VideoInfo = { width: 640, height: 360, duration: 1, frameRate: 8, hasAudio: false, audioCodec: null, videoCodec: 'avc1', canDecodeVideo: true }
  class FrameExtractor {
    extract(timestamps: number[], _options: ExtractOptions = {}): Promise<ExtractedFrame[]> {
      return Promise.resolve(timestamps.map((ts, index) => ({ index, requested: ts, actual: ts, blob: new Blob([`t${ts}`]) })))
    }
    dispose(): Promise<void> {
      return Promise.resolve()
    }
  }
  return { FrameExtractor, probeVideo: () => Promise.resolve(info) }
})
vi.mock('../src/lib/print/renderPage', () => ({
  renderPageToBlob: () => new Promise((resolve, reject) => pending.renders.push({ resolve: () => resolve({ blob: new Blob(['page'], { type: 'image/png' }) }), reject })),
}))

import { useDemoStore } from '../src/app/demo'
import { startOver } from '../src/app/startOver'
import { useScanStore, type ScanItem } from '../src/app/scanStore'
import { useAppStore } from '../src/app/store'
import { PrintStep } from '../src/features/print/PrintStep'
import { useLocaleStore } from '../src/i18n'

const importScans = vi.fn((_files: File[]) => Promise.resolve())
const settle = async () => {
  for (let i = 0; i < 20; i++) await act(() => new Promise((r) => setTimeout(r, 0)))
}
const tryButton = () => screen.getByRole('button', { name: /Try the sample|Loading|Extracting|Rendering|Importing/ })

/** Press Try the sample with the keyboard focus on it, as a keyboard user would. */
async function pressTry() {
  const button = tryButton()
  button.focus()
  await act(async () => button.click())
}

beforeEach(() => {
  useLocaleStore.getState().setLocale('en')
  pending.renders = []
  pending.fetches = []
  importScans.mockClear()
  startOver()
  useAppStore.setState({ fps: 8, gridKey: '2x2' })
  useScanStore.setState({ importScans })
  vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => pending.fetches.push(() => resolve(new Response(new Blob(['clip'], { type: 'video/mp4' }))))))
  render(createElement(PrintStep))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Try the sample', () => {
  it('stops at Start over, so pressing it again runs only the second demo', async () => {
    await pressTry()
    pending.fetches.shift()!()
    await settle()
    const first = useAppStore.getState().file
    expect(first).not.toBeNull()
    expect(pending.renders).toHaveLength(1)

    act(() => startOver())
    await pressTry()
    pending.fetches.shift()!()
    await settle()
    expect(useAppStore.getState().file).not.toBe(first)
    // The first run's page render lands once the second run has loaded its clip.
    pending.renders.shift()!.resolve()
    await settle()
    expect(importScans).not.toHaveBeenCalled()
    expect(useAppStore.getState().step).toBe('print')
    // The second run still has its button, with the focus on it.
    expect(document.activeElement).toBe(tryButton())
    while (pending.renders.length > 0) {
      pending.renders.shift()!.resolve()
      await settle()
    }
    expect(importScans).toHaveBeenCalledTimes(1)
    expect(importScans.mock.calls[0][0]).toHaveLength(2)
    expect(useAppStore.getState().step).toBe('scan')
    expect(useDemoStore.getState().running).toBe(false)
  })

  it('stops at Start over while the sample clip is still downloading', async () => {
    await pressTry()
    act(() => startOver())
    pending.fetches.shift()!()
    await settle()
    expect(useAppStore.getState().file).toBeNull()
    expect(pending.renders).toHaveLength(0)
    expect(useDemoStore.getState()).toMatchObject({ running: false, error: null })
  })

  it('shows the error and keeps the focus on the button when it fails after the clip loaded', async () => {
    // Pages the user imported before coming back to Print must survive the failed demo.
    const mine = { id: 'mine' } as ScanItem
    useScanStore.setState({ scans: [mine] })
    await pressTry()
    pending.fetches.shift()!()
    await settle()
    expect(useAppStore.getState().file).not.toBeNull()
    pending.renders.shift()!.reject(new Error('Page render broke'))
    await settle()

    expect(screen.getByText('Page render broke')).toBeTruthy()
    expect(document.activeElement).toBe(tryButton())
    expect(tryButton().textContent).toBe('Try the sample')
    expect(useAppStore.getState().file).toBeNull()
    expect(importScans).not.toHaveBeenCalled()
    expect(useScanStore.getState().scans).toEqual([mine])
  })
})

describe('Opening with ?sample', () => {
  it('does not load the sample clip when Start over is pressed while it is still downloading', async () => {
    cleanup()
    history.replaceState(null, '', '/?sample')
    render(createElement(PrintStep))
    await settle()
    expect(pending.fetches).toHaveLength(1)
    act(() => startOver())
    pending.fetches.shift()!()
    await settle()
    expect(useAppStore.getState().file).toBeNull()
    expect(location.search).toBe('')
  })
  it('stops both the ?sample load and a demo started during it at Start over', async () => {
    cleanup()
    history.replaceState(null, '', '/?sample')
    render(createElement(PrintStep))
    await settle()
    await pressTry()
    expect(pending.fetches).toHaveLength(2)
    act(() => startOver())
    pending.fetches.splice(0).forEach((release) => release())
    await settle()
    expect(useAppStore.getState().file).toBeNull()
    expect(pending.renders).toHaveLength(0)
  })
  it('stops the load of an earlier mount too, so Start over keeps the start page after Print is shown again', async () => {
    cleanup()
    history.replaceState(null, '', '/?sample')
    render(createElement(PrintStep))
    await settle()
    cleanup()
    render(createElement(PrintStep))
    await settle()
    expect(pending.fetches).toHaveLength(2)
    act(() => startOver())
    pending.fetches.splice(0).forEach((release) => release())
    await settle()
    expect(useAppStore.getState().file).toBeNull()
  })
  it('loads the sample clip when left alone', async () => {
    cleanup()
    history.replaceState(null, '', '/?sample')
    render(createElement(PrintStep))
    await settle()
    pending.fetches.shift()!()
    await settle()
    expect(useAppStore.getState().file?.name).toBe('sample.mp4')
    history.replaceState(null, '', '/')
  })
})
