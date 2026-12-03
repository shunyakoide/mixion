/**
 * The Animate store's exports: cancelling an MP4 or GIF while it encodes,
 * leaving the screen or starting over underneath it, even while its save
 * dialog is open, and a second click while one runs.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EncodeMp4Options, EncodeMp4Result } from '../src/lib/video/encode'
import type { EncodeGifOptions } from '../src/lib/video/gif'
import type { SaveResult } from '../src/lib/files'

interface Pending<O, R> {
  options: O
  resolve: (r: R) => void
  reject: (e: unknown) => void
}
const pending: { mp4: Pending<EncodeMp4Options, EncodeMp4Result>[]; gif: Pending<EncodeGifOptions, Blob>[]; saves: { name: string; resolve: (r: SaveResult) => void }[] } = { mp4: [], gif: [], saves: [] }

function encoder<O extends { signal?: AbortSignal }, R>(queue: () => Pending<O, R>[]) {
  return (options: O) =>
    new Promise<R>((resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      queue().push({ options, resolve, reject })
    })
}
vi.mock('../src/lib/video/encode', () => ({ encodeMp4: encoder(() => pending.mp4) }))
vi.mock('../src/lib/video/gif', () => ({ encodeGif: encoder(() => pending.gif) }))
// Like the native save dialog: it cannot be closed from the page, so it ignores the signal.
vi.mock('../src/lib/files', () => ({ saveBlob: (_blob: Blob, name: string) => new Promise<SaveResult>((resolve) => pending.saves.push({ name, resolve })) }))

import { useAnimateStore, type ExportJob } from '../src/app/animateStore'
import { GRID_PRESETS } from '../src/domain/layout'
import { createProjectSettings } from '../src/domain/settings'

const settings = createProjectSettings({ projectId: 'test', fps: 8, grid: GRID_PRESETS['2x2'], dims: { width: 640, height: 360 }, duration: 1 })
const frames = Array.from({ length: 8 }, (_, i) => new Blob([`f${i}`]))
const cut = new Map(frames.map((blob, i) => [i + 1, { blob }]))
const job = (over: Partial<ExportJob> = {}): ExportJob => ({
  settings,
  frames,
  from: cut,
  size: 'source',
  dims: { width: 640, height: 360 },
  bitrate: 1e6,
  gifWidth: 320,
  withAudio: false,
  ...over,
})
const settle = () => new Promise((r) => setTimeout(r, 0))
async function until(kind: keyof typeof pending) {
  for (let i = 0; i < 50 && pending[kind].length === 0; i++) await settle()
  expect(pending[kind].length).toBeGreaterThan(0)
}
const mp4Result = (bytes: number): EncodeMp4Result => ({ blob: new Blob([new Uint8Array(bytes)]), audioCopied: false, audioNote: null })

beforeEach(() => {
  pending.mp4 = []
  pending.gif = []
  pending.saves = []
  useAnimateStore.getState().reset()
})

describe('exportVideo', () => {
  it('saves and records an MP4 when nothing stops it, reporting progress on the way', async () => {
    const done = useAnimateStore.getState().exportVideo('mp4', job({ size: 480 }))
    expect(useAnimateStore.getState().exporting).toEqual({ kind: 'mp4', done: 0, total: 8 })
    await until('mp4')
    const encode = pending.mp4.shift()!
    expect(encode.options).toMatchObject({ fps: 8, width: 640, height: 360, bitrate: 1e6, audioFrom: null })
    encode.options.onProgress?.(3, 8)
    expect(useAnimateStore.getState().exporting).toEqual({ kind: 'mp4', done: 3, total: 8 })
    encode.resolve(mp4Result(1024 * 1024))
    await until('saves')
    const save = pending.saves.shift()!
    expect(save.name).toBe('mixion-test-8fps-480p.mp4')
    save.resolve('saved')
    await done
    const s = useAnimateStore.getState()
    expect(s.exporting).toBeNull()
    expect(s.exported).toEqual({ mp4: { name: 'mixion-test-8fps-480p.mp4', from: cut, settings }, gif: null })
    expect(s.exportNote).toEqual({ kind: 'mp4', bytes: 1024 * 1024, audioCopied: false, audioNote: null })
    expect(s.exportError).toBeNull()
  })

  it('can be cancelled while encoding, showing no error and recording nothing', async () => {
    const done = useAnimateStore.getState().exportVideo('gif', job())
    await until('gif')
    const encode = pending.gif.shift()!
    useAnimateStore.getState().cancelExport()
    expect(encode.options.signal?.aborted).toBe(true)
    // A late progress report from the stopped encoder changes nothing.
    encode.options.onProgress?.(5, 8)
    expect(useAnimateStore.getState().exporting).toEqual({ kind: 'gif', done: 0, total: 8 })
    await done
    const s = useAnimateStore.getState()
    expect(s.exporting).toBeNull()
    expect(s.exportError).toBeNull()
    expect(s.exportNote).toBeNull()
    expect(s.exported).toEqual({ mp4: null, gif: null })
    expect(pending.saves).toHaveLength(0)
  })

  it('is stopped when the panel unmounts, dropping its note', async () => {
    useAnimateStore.setState({ exportNote: { kind: 'gif', bytes: 1 } })
    const done = useAnimateStore.getState().exportVideo('mp4', job())
    await until('mp4')
    const encode = pending.mp4.shift()!
    useAnimateStore.getState().leaveExport()
    expect(encode.options.signal?.aborted).toBe(true)
    await done
    const s = useAnimateStore.getState()
    expect(s.exporting).toBeNull()
    expect(s.exportNote).toBeNull()
    expect(s.exportError).toBeNull()
  })

  it.each([
    ['start over', () => useAnimateStore.getState().reset()],
    ['leaving the screen', () => useAnimateStore.getState().leaveExport()],
  ])('records nothing when %s happens while the save dialog is open', async (_, stop) => {
    const done = useAnimateStore.getState().exportVideo('gif', job())
    await until('gif')
    pending.gif.shift()!.resolve(new Blob(['gif']))
    await until('saves')
    stop()
    // Coming back to the panel shows no stale progress while the old dialog is still open.
    expect(useAnimateStore.getState().exporting).toBeNull()
    pending.saves.shift()!.resolve('saved')
    await done
    const s = useAnimateStore.getState()
    expect(s.exported).toEqual({ mp4: null, gif: null })
    expect(s.exportNote).toBeNull()
    expect(s.exportError).toBeNull()
    expect(s.exporting).toBeNull()
  })

  it('lets a new export start after leaving during a save dialog, and the old dialog does not touch it', async () => {
    const first = useAnimateStore.getState().exportVideo('mp4', job())
    await until('mp4')
    pending.mp4.shift()!.resolve(mp4Result(10))
    await until('saves')
    const oldSave = pending.saves.shift()!
    useAnimateStore.getState().leaveExport()
    const second = useAnimateStore.getState().exportVideo('gif', job())
    await until('gif')
    oldSave.resolve('saved')
    await first
    expect(useAnimateStore.getState().exporting).toEqual({ kind: 'gif', done: 0, total: 8 })
    // Still one at a time: the new run holds the job.
    await useAnimateStore.getState().exportVideo('mp4', job())
    expect(pending.mp4).toHaveLength(0)
    pending.gif.shift()!.resolve(new Blob(['gif']))
    await until('saves')
    pending.saves.shift()!.resolve('saved')
    await second
    expect(useAnimateStore.getState().exported).toEqual({ mp4: null, gif: { name: 'mixion-test-8fps.gif', from: cut, settings } })
  })

  it('ignores a second click while one runs', async () => {
    const done = useAnimateStore.getState().exportVideo('mp4', job())
    const again = useAnimateStore.getState().exportVideo('gif', job())
    await until('mp4')
    await again
    expect(pending.gif).toHaveLength(0)
    expect(useAnimateStore.getState().exporting?.kind).toBe('mp4')
    pending.mp4.shift()!.resolve(mp4Result(10))
    await until('saves')
    pending.saves.shift()!.resolve('cancelled')
    await done
    // A save cancelled in the dialog records nothing either.
    expect(useAnimateStore.getState().exported).toEqual({ mp4: null, gif: null })
    expect(useAnimateStore.getState().exportNote).toBeNull()
  })

  it('shows a failed encode as an error', async () => {
    const done = useAnimateStore.getState().exportVideo('mp4', job())
    await until('mp4')
    pending.mp4.shift()!.reject(new Error('boom'))
    await done
    expect(useAnimateStore.getState().exportError).toEqual({ code: 'message', message: 'boom' })
    expect(useAnimateStore.getState().exporting).toBeNull()
  })
})
