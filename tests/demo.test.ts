// @vitest-environment happy-dom
/**
 * Try the sample on the start page: it imports the bundled scans and stops at
 * Scan; Start over stops a running demo so a second press runs alone, and a
 * failed download shows its error next to the button that keeps the focus.
 */
import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExtractedFrame, ExtractOptions, VideoInfo } from '../src/lib/video/decode'

/** Each fetch waits here until the test settles it, with a 200 unless given another status. */
const pending: { fetches: { url: string; settle: (status?: number) => void }[] } = { fetches: [] }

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
const tryButton = () => screen.getByRole('button', { name: /Try the sample|Loading|Importing/ })
const releaseAll = () => pending.fetches.splice(0).forEach((f) => f.settle())

/** Press Try the sample with the keyboard focus on it, as a keyboard user would. */
async function pressTry() {
  const button = tryButton()
  button.focus()
  await act(async () => button.click())
}

beforeEach(() => {
  useLocaleStore.getState().setLocale('en')
  pending.fetches = []
  importScans.mockClear()
  startOver()
  useScanStore.setState({ importScans })
  vi.stubGlobal('fetch', (url: string) => new Promise<Response>((resolve) => pending.fetches.push({ url, settle: (status = 200) => resolve(new Response(new Blob(['x']), { status })) })))
  render(createElement(PrintStep))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Try the sample', () => {
  it('imports the two bundled scans without loading a video and stops at Scan', async () => {
    await pressTry()
    expect(pending.fetches.map((f) => f.url.split('/').pop())).toEqual(['sample-page-1.jpg', 'sample-page-2.jpg'])
    releaseAll()
    await settle()
    expect(importScans).toHaveBeenCalledTimes(1)
    expect(importScans.mock.calls[0][0].map((f) => [f.name, f.type])).toEqual([
      ['sample-page-1.jpg', 'image/jpeg'],
      ['sample-page-2.jpg', 'image/jpeg'],
    ])
    expect(useAppStore.getState().file).toBeNull()
    expect(useAppStore.getState().step).toBe('scan')
    expect(useDemoStore.getState().running).toBe(false)
  })

  it('stops at Start over, so pressing it again runs only the second demo', async () => {
    await pressTry()
    const first = pending.fetches.splice(0)
    act(() => startOver())
    await pressTry()
    // The first run's downloads land once the second run has started.
    first.forEach((f) => f.settle())
    await settle()
    expect(importScans).not.toHaveBeenCalled()
    expect(useAppStore.getState().step).toBe('print')
    // The second run still has its button, with the focus on it.
    expect(document.activeElement).toBe(tryButton())
    releaseAll()
    await settle()
    expect(importScans).toHaveBeenCalledTimes(1)
    expect(useAppStore.getState().step).toBe('scan')
  })

  it('shows the error and keeps the focus on the button when a page cannot be downloaded', async () => {
    // Pages the user imported before coming back to Print must survive the failed demo.
    const mine = { id: 'mine' } as ScanItem
    useScanStore.setState({ scans: [mine] })
    await pressTry()
    pending.fetches[0].settle()
    pending.fetches[1].settle(404)
    await settle()

    expect(screen.getByText('Could not load the sample (404)')).toBeTruthy()
    expect(document.activeElement).toBe(tryButton())
    expect(tryButton().textContent).toBe('Try the sample')
    expect(importScans).not.toHaveBeenCalled()
    expect(useAppStore.getState().step).toBe('print')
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
    pending.fetches.shift()!.settle()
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
    expect(pending.fetches).toHaveLength(3)
    act(() => startOver())
    releaseAll()
    await settle()
    expect(useAppStore.getState().file).toBeNull()
    expect(importScans).not.toHaveBeenCalled()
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
    releaseAll()
    await settle()
    expect(useAppStore.getState().file).toBeNull()
  })
  it('loads the sample clip when left alone', async () => {
    cleanup()
    history.replaceState(null, '', '/?sample')
    render(createElement(PrintStep))
    await settle()
    pending.fetches.shift()!.settle()
    await settle()
    expect(useAppStore.getState().file?.name).toBe('sample.mp4')
    history.replaceState(null, '', '/')
  })
})
