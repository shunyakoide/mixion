/**
 * The scan store's async actions against changes that land while they run:
 * a page removed during its cut, the list cleared during an import, and a
 * page from another project through import and re-detect.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const pending: { bitmaps: (() => void)[]; warps: ((blobs: Blob[]) => void)[]; hashes: (() => void)[] } = { bitmaps: [], warps: [], hashes: [] }
/** Names of the files decoded, in order, so a test can tell which pages were read. */
let opened: string[] = []
/** When set, each file's hash waits in `pending.hashes` until the test lets it through. */
let holdHashes = false
/** What every QR read returns; tests swap it for a real page. */
let qrRead: QrRead = { ok: false, failure: { kind: 'noQr' }, text: null, tried: [] }

/** A decoded page of `blob`: tiny blank pixels, `qrRead` for its QR, and a turn that re-encodes as `turned`. */
function fakePage(blob: Blob, width = 2480, height = 3508): BitmapPage {
  return {
    blob,
    width,
    height,
    rgba: () => ({ width: 4, height: 4, data: new Uint8ClampedArray(64) }),
    readQr: () => qrRead,
    turn: (quarterTurns) =>
      Promise.resolve(quarterTurns % 2 === 1 ? fakePage(new Blob(['turned'], { type: 'image/jpeg' }), height, width) : fakePage(new Blob(['same']), width, height)),
    close: () => undefined,
  }
}

// Decoding a page waits until the test lets it through.
vi.mock('../src/lib/bitmapPage', () => ({
  openPage: (blob: Blob) => {
    opened.push(blob instanceof File ? blob.name : '')
    return new Promise<BitmapPage>((resolve) => pending.bitmaps.push(() => resolve(fakePage(blob))))
  },
}))
vi.mock('../src/workers/warpPool', () => ({
  warmUpWarpPool: () => undefined,
  warpCells: () => new Promise<Blob[]>((resolve) => pending.warps.push(resolve)),
}))
vi.mock('../src/lib/files', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/files')>()),
  hashBlob: (blob: Blob) => (holdHashes ? new Promise<string>((resolve) => pending.hashes.push(() => resolve(`hash-${blob.size}`))) : Promise.resolve(`hash-${blob.size}`)),
}))

import type { BitmapPage } from '../src/lib/bitmapPage'
import { exportIsCurrent, type ExportRecord } from '../src/app/animateStore'
import { useScanStore, type ScanItem } from '../src/app/scanStore'
import { GRID_PRESETS } from '../src/domain/layout'
import type { QrRead } from '../src/domain/scan/qrRead'
import { buildQrPayload, createProjectSettings, layoutFromSettings } from '../src/domain/settings'

const settings = createProjectSettings({ projectId: 'test', fps: 8, grid: GRID_PRESETS['2x2'], dims: { width: 640, height: 360 }, duration: 1 })
/** Marker centres as they would sit on a 10 px/mm scan of the page. */
const corners = Object.fromEntries(layoutFromSettings(settings).markers.map((m) => [m.corner, { x: m.center.x * 10, y: m.center.y * 10 }])) as ScanItem['corners']

function scan(id: string, over: Partial<ScanItem> = {}): ScanItem {
  return {
    id,
    file: new File([''], `${id}.jpg`, { type: 'image/jpeg' }),
    name: `${id}.jpg`,
    url: `blob:${id}`,
    width: 2480,
    height: 3508,
    qr: null,
    qrRect: null,
    qrNote: null,
    page: null,
    pageSource: null,
    corners: {},
    cornerSource: null,
    missingCorners: [],
    detectedCorners: {},
    status: 'needs_corners',
    error: null,
    fitError: null,
    rotation: 0,
    hash: null,
    ...over,
  }
}

/** Let queued microtasks and timers run, so an async action reaches its next await. */
const settle = () => new Promise((r) => setTimeout(r, 0))
/** Wait until the action under test is parked on the given kind of pending call. */
async function until(kind: keyof typeof pending, count = 1) {
  for (let i = 0; i < 50 && pending[kind].length < count; i++) await settle()
  expect(pending[kind].length).toBeGreaterThanOrEqual(count)
}
const file = (name: string, size = 1) => new File(['x'.repeat(size)], name, { type: 'image/jpeg' })

beforeEach(() => {
  pending.bitmaps = []
  pending.warps = []
  pending.hashes = []
  holdHashes = false
  opened = []
  qrRead = { ok: false, failure: { kind: 'noQr' }, text: null, tried: [] }
  useScanStore.getState().reset()
  globalThis.URL.createObjectURL ??= () => 'blob:mock'
  globalThis.URL.revokeObjectURL ??= () => undefined
})

describe('applyScan', () => {
  it('writes the cut frames back while the scan is still listed', async () => {
    useScanStore.setState({ settings, scans: [scan('a', { page: 1, corners, status: 'ready' })] })
    const done = useScanStore.getState().applyScan('a')
    await until('bitmaps')
    pending.bitmaps.shift()!()
    await until('warps')
    pending.warps.shift()!([1, 2, 3, 4].map((f) => new Blob([`f${f}`])))
    await done
    const s = useScanStore.getState()
    expect([...s.outputFrames.keys()]).toEqual([1, 2, 3, 4])
    expect(s.scans[0].status).toBe('applied')
  })
  it('drops the cut frames of a scan removed while its cells were being warped', async () => {
    useScanStore.setState({ settings, scans: [scan('a', { page: 1, corners, status: 'ready' })] })
    const done = useScanStore.getState().applyScan('a')
    await until('bitmaps')
    pending.bitmaps.shift()!()
    await until('warps')
    useScanStore.getState().removeScan('a')
    pending.warps.shift()!([1, 2, 3, 4].map((f) => new Blob([`f${f}`])))
    await done
    const s = useScanStore.getState()
    expect(s.scans).toEqual([])
    expect(s.outputFrames.size).toBe(0)
  })

  /** Let the cut that is running decode its page and hand its cells to the warp. */
  async function reachWarp(count = 1) {
    await until('bitmaps')
    pending.bitmaps.shift()!()
    await until('warps', count)
  }
  const blobs = (tag: string) => [1, 2, 3, 4].map((f) => new Blob([`${tag}${f}`]))

  it('cuts again with the corner moved while its cells were being warped', async () => {
    useScanStore.setState({ settings, scans: [scan('a', { page: 1, corners, status: 'ready' })] })
    const done = useScanStore.getState().applyScan('a')
    await reachWarp()
    const moved = { x: corners[0]!.x + 30, y: corners[0]!.y + 20 }
    useScanStore.getState().setCorner('a', 0, moved)
    pending.warps.shift()!(blobs('old'))
    // The frames from the old corners are not taken; the page is cut again from the new ones.
    await reachWarp()
    expect(useScanStore.getState().outputFrames.size).toBe(0)
    expect(useScanStore.getState().scans[0].status).toBe('applying')
    pending.warps.shift()!(blobs('new'))
    await done
    const s = useScanStore.getState()
    expect(s.scans[0]).toMatchObject({ status: 'applied', corners: { 0: moved } })
    expect(await s.outputFrames.get(1)!.blob.text()).toBe('new1')
  })
  it('does not cut again when the corners moved during the cut cannot be cut', async () => {
    useScanStore.setState({ settings, scans: [scan('a', { page: 1, corners, status: 'ready' })] })
    const done = useScanStore.getState().applyScan('a')
    await reachWarp()
    // Top-left dragged past the bottom-right: the quad folds over itself.
    useScanStore.getState().setCorner('a', 0, { x: corners[2]!.x + 50, y: corners[2]!.y + 50 })
    pending.warps.shift()!(blobs('old'))
    await done
    await settle()
    const s = useScanStore.getState()
    expect(s.scans[0].status).toBe('needs_corners')
    expect(s.outputFrames.size).toBe(0)
    expect(pending.bitmaps).toHaveLength(0)
  })
  it('cuts the new page when the page number is changed during the cut', async () => {
    const twoPages = createProjectSettings({ projectId: 'test', fps: 8, grid: GRID_PRESETS['2x2'], dims: { width: 640, height: 360 }, duration: 2 })
    useScanStore.setState({ settings: twoPages, scans: [scan('a', { page: 1, corners, status: 'ready' })] })
    const done = useScanStore.getState().applyScan('a')
    await reachWarp()
    useScanStore.getState().setPage('a', 2)
    pending.warps.shift()!(blobs('old'))
    await reachWarp()
    pending.warps.shift()!(blobs('new'))
    await done
    const s = useScanStore.getState()
    expect(s.scans[0]).toMatchObject({ status: 'applied', page: 2 })
    expect([...s.outputFrames.keys()]).toEqual([5, 6, 7, 8])
  })
  it('cuts again along the new grid when the settings are changed during the cut', async () => {
    useScanStore.setState({ settings, scans: [scan('a', { page: 1, corners, status: 'ready' })] })
    const done = useScanStore.getState().applyScan('a')
    await reachWarp()
    const typed = createProjectSettings({ projectId: 'test', fps: 8, grid: GRID_PRESETS['2x2'], dims: { width: 640, height: 360 }, duration: 1.5 })
    useScanStore.getState().setManualSettings(typed)
    pending.warps.shift()!(blobs('old'))
    await reachWarp()
    pending.warps.shift()!(blobs('new'))
    await done
    expect(await useScanStore.getState().outputFrames.get(1)!.blob.text()).toBe('new1')
  })
})

describe('the exported mark', () => {
  /** Cut page `page` of scan `id` from `tag`-labelled cells. */
  async function cut(id: string, page: number, tag: string) {
    const done = useScanStore.getState().applyScan(id)
    await until('bitmaps')
    pending.bitmaps.shift()!()
    await until('warps')
    pending.warps.shift()!([1, 2, 3, 4].map((f) => new Blob([`${tag}${page}-${f}`])))
    await done
  }
  /** An export of what is cut right now, as the Animate store records it. */
  const exportNow = (): ExportRecord => ({ name: 'x.gif', from: useScanStore.getState().outputFrames, settings: useScanStore.getState().settings! })
  const current = (record: ExportRecord) => exportIsCurrent(record, useScanStore.getState().outputFrames, useScanStore.getState().settings)

  async function twoPagesCut() {
    useScanStore.setState({ settings, scans: [scan('a', { page: 1, corners, status: 'ready' }), scan('b', { page: 2, corners, status: 'ready' })] })
    await cut('a', 1, 'a')
    await cut('b', 2, 'b')
    expect(useScanStore.getState().outputFrames.size).toBe(8)
  }

  it('goes when a page is removed', async () => {
    await twoPagesCut()
    const record = exportNow()
    expect(current(record)).toBe(true)
    useScanStore.getState().removeScan('b')
    expect(current(record)).toBe(false)
  })
  it('goes when a page is cut again', async () => {
    await twoPagesCut()
    const record = exportNow()
    await cut('a', 1, 'again')
    expect(current(record)).toBe(false)
  })
  it('stays when a scan that gave no frames is removed', async () => {
    await twoPagesCut()
    useScanStore.setState((s) => ({ scans: [...s.scans, scan('c')] }))
    const record = exportNow()
    useScanStore.getState().removeScan('c')
    expect(current(record)).toBe(true)
  })
  it('goes when the pages are cleared, or the settings change', async () => {
    await twoPagesCut()
    const record = exportNow()
    useScanStore.getState().setManualSettings({ ...settings })
    expect(current(record)).toBe(false)
    useScanStore.getState().setManualSettings(record.settings)
    expect(current(record)).toBe(true)
    useScanStore.getState().clearScans()
    expect(current(record)).toBe(false)
  })
})

describe('importScans', () => {
  it('reads a second drop after the first batch, not alongside it', async () => {
    const first = useScanStore.getState().importScans([file('a.jpg', 1)])
    const second = useScanStore.getState().importScans([file('b.jpg', 2)])
    await until('bitmaps')
    // Only the first batch is in the list; the second has not even been hashed yet.
    expect(useScanStore.getState().scans.map((x) => x.name)).toEqual(['a.jpg'])
    expect(useScanStore.getState().importing).toBe(true)
    // Release every page read until both batches are through.
    let settled = 0
    void first.then(() => settled++)
    void second.then(() => settled++)
    for (let i = 0; i < 100 && settled < 2; i++) {
      pending.bitmaps.shift()?.()
      await settle()
    }
    await Promise.all([first, second])
    const s = useScanStore.getState()
    expect(s.scans.map((x) => [x.name, x.status])).toEqual([
      ['a.jpg', 'needs_corners'],
      ['b.jpg', 'needs_corners'],
    ])
    expect(s.importing).toBe(false)
  })
  it('leaves nothing behind when the list is cleared during an import', async () => {
    const done = useScanStore.getState().importScans([file('a.jpg', 1), file('b.jpg', 2)])
    await until('bitmaps')
    expect(useScanStore.getState().scans).toHaveLength(2)
    useScanStore.getState().reset()
    pending.bitmaps.shift()!()
    await done
    const s = useScanStore.getState()
    expect(s.scans).toEqual([])
    expect(s.settings).toBeNull()
    expect(s.importing).toBe(false)
    // The abandoned batch did not go on decoding pages that are no longer listed.
    expect(pending.bitmaps).toHaveLength(0)
  })
  it('does not add the pages of an import still waiting its turn when the list was reset', async () => {
    const first = useScanStore.getState().importScans([file('a.jpg', 1)])
    const second = useScanStore.getState().importScans([file('b.jpg', 2)])
    await until('bitmaps')
    useScanStore.getState().reset()
    let settled = 0
    void first.then(() => settled++)
    void second.then(() => settled++)
    for (let i = 0; i < 100 && settled < 2; i++) {
      pending.bitmaps.shift()?.()
      await settle()
    }
    await Promise.all([first, second])
    expect(useScanStore.getState().scans).toEqual([])
    expect(useScanStore.getState().importing).toBe(false)
  })
  it('does not add the pages of an import whose files were still being hashed when the list was reset', async () => {
    holdHashes = true
    const done = useScanStore.getState().importScans([file('a.jpg', 1), file('b.jpg', 2)])
    await until('hashes', 2)
    useScanStore.getState().reset()
    pending.hashes.splice(0).forEach((release) => release())
    // Let any page read through, so a batch that wrongly went on still ends.
    let settled = false
    void done.then(() => (settled = true))
    for (let i = 0; i < 100 && !settled; i++) {
      pending.bitmaps.shift()?.()
      await settle()
    }
    await done
    const s = useScanStore.getState()
    expect(s.scans).toEqual([])
  })
})

describe('the pass after an import', () => {
  /** Import one page while `waiting` and `other` are listed without a page; stop once the pass is reading `waiting` again. */
  async function untilPassReads(other: ScanItem) {
    useScanStore.setState({ settings, settingsSource: 'qr', scans: [scan('waiting'), other] })
    const done = useScanStore.getState().importScans([file('new.jpg')])
    await until('bitmaps')
    pending.bitmaps.shift()!()
    await until('bitmaps')
    expect(opened).toEqual(['new.jpg', 'waiting.jpg'])
    // Wrapped: an async function handing back a promise would wait for it.
    return { done }
  }
  async function release(done: Promise<void>) {
    let settled = false
    void done.then(() => (settled = true))
    for (let i = 0; i < 100 && !settled; i++) {
      pending.bitmaps.shift()?.()
      await settle()
    }
    await done
  }
  it('reads a page that was being read when the pass began and is done by the time the pass gets to it', async () => {
    const { done } = await untilPassReads(scan('rotated', { status: 'detecting' }))
    // Its rotate ends while the pass is busy with the page before it.
    useScanStore.setState((s) => ({ scans: s.scans.map((x) => (x.id === 'rotated' ? { ...x, status: 'needs_corners' } : x)) }))
    await release(done)
    expect(opened).toContain('rotated.jpg')
  })
  it('does not read a page that was being cut when the pass began, even once the cut is over', async () => {
    // Its page number was cleared during the cut.
    const { done } = await untilPassReads(scan('cut', { status: 'applying' }))
    useScanStore.setState((s) => ({ scans: s.scans.map((x) => (x.id === 'cut' ? { ...x, status: 'needs_corners' } : x)) }))
    await release(done)
    expect(opened).not.toContain('cut.jpg')
  })
})

describe("another project's page", () => {
  const theirs = createProjectSettings({ projectId: 'theirs', fps: 12, grid: GRID_PRESETS['3x3'], dims: { width: 1280, height: 720 }, duration: 3 })
  const upright = { topLeft: { x: 100, y: 100 }, topRight: { x: 260, y: 100 }, bottomRight: { x: 260, y: 260 }, bottomLeft: { x: 100, y: 260 } }
  /** Release page reads until the action is through. */
  async function release(done: Promise<void>) {
    let settled = false
    void done.then(() => (settled = true))
    for (let i = 0; i < 100 && !settled; i++) {
      pending.bitmaps.shift()?.()
      await settle()
    }
    await done
  }
  it('is imported without a page and is not cut, and the pass after the import does not place it either', async () => {
    useScanStore.setState({ settings, settingsSource: 'qr' })
    qrRead = { ok: true, payload: buildQrPayload(theirs, 1), text: '', corners: upright }
    await release(useScanStore.getState().importScans([file('theirs-1.jpg')]))
    const s = useScanStore.getState()
    expect(s.scans).toHaveLength(1)
    expect(s.scans[0]).toMatchObject({ page: null, pageSource: null, status: 'needs_corners', qrNote: { kind: 'otherProject', projectId: 'theirs' } })
    expect(s.settings).toBe(settings)
    expect(s.outputFrames.size).toBe(0)
    expect(pending.warps).toHaveLength(0)
  })
  it('stays without a page after a rotate', async () => {
    useScanStore.setState({ settings, settingsSource: 'qr' })
    qrRead = { ok: true, payload: buildQrPayload(theirs, 1), text: '', corners: upright }
    await release(useScanStore.getState().importScans([file('theirs-1.jpg')]))
    const id = useScanStore.getState().scans[0].id
    // The code is not found again on the turned image.
    qrRead = { ok: false, failure: { kind: 'noQr' }, text: null, tried: [] }
    await release(useScanStore.getState().rotateScan(id))
    const x = useScanStore.getState().scans[0]
    expect(x).toMatchObject({ page: null, pageSource: null, rotation: 90, status: 'needs_corners', qrNote: { kind: 'otherProject', projectId: 'theirs' } })
    expect(await x.file.text()).toBe('turned')
  })
  it('takes the page from its QR once the settings are those of its project', async () => {
    useScanStore.setState({ settings, settingsSource: 'qr' })
    qrRead = { ok: true, payload: buildQrPayload(theirs, 2), text: '', corners: upright }
    await release(useScanStore.getState().importScans([file('theirs-2.jpg')]))
    const id = useScanStore.getState().scans[0].id
    useScanStore.getState().setManualSettings(theirs)
    await release(useScanStore.getState().redetectScan(id))
    expect(useScanStore.getState().scans[0]).toMatchObject({ page: 2, pageSource: 'qr', qrNote: null })
    expect(useScanStore.getState().settingsSource).toBe('qr')
  })
})
