/** The page rules of `decidePage`, one by one, in the order they are tried. */
import { describe, expect, it } from 'vitest'
import { decidePage } from '../src/app/mergePrepared'
import type { ScanItem } from '../src/app/scanStore'
import { GRID_PRESETS } from '../src/domain/layout'
import type { QrRead } from '../src/domain/scan/qrRead'
import { buildQrPayload, createProjectSettings } from '../src/domain/settings'

const settings = createProjectSettings({ projectId: 'mine', fps: 8, grid: GRID_PRESETS['2x2'], dims: { width: 640, height: 360 }, duration: 1 }) // 8 frames, 2 pages
const corners = { topLeft: { x: 0, y: 0 }, topRight: { x: 1, y: 0 }, bottomRight: { x: 1, y: 1 }, bottomLeft: { x: 0, y: 1 } }
const qrOf = (page: number): QrRead => ({ ok: true, payload: buildQrPayload(settings, page), text: '', corners })
const noQr: QrRead = { ok: false, failure: { kind: 'noQr' }, text: null, tried: [] }

const scan = (over: Partial<ScanItem> = {}) => ({ id: 'a', page: null, pageSource: null, qr: null, ...over }) as ScanItem
const decide = (item: ScanItem, qr: QrRead, markerPage: number | null, { otherProject = false, scans = [] as ScanItem[], set = settings as typeof settings | null } = {}) =>
  decidePage(item, { qr, markerPage }, set, scans, otherProject)

describe('decidePage', () => {
  it('1. takes the QR of this project over everything else', () => {
    expect(decide(scan({ page: 2, pageSource: 'manual' }), qrOf(1), 2)).toEqual({ page: 1, pageSource: 'qr' })
  })
  it('2. keeps a page chosen by hand, also for a page of another project', () => {
    expect(decide(scan({ page: 2, pageSource: 'manual' }), noQr, 1)).toEqual({ page: 2, pageSource: 'manual' })
    expect(decide(scan({ page: 2, pageSource: 'manual' }), qrOf(1), 1, { otherProject: true })).toEqual({ page: 2, pageSource: 'manual' })
  })
  it('stops after 2 for a page of another project', () => {
    expect(decide(scan({ page: 1, pageSource: 'order' }), qrOf(1), 1, { otherProject: true })).toEqual({ page: null, pageSource: null })
    // Ahead of rule 3: a page of another project whose code stopped reading keeps no page from it.
    expect(decide(scan({ page: 2, pageSource: 'qr', qr: buildQrPayload(settings, 2) }), noQr, 1, { otherProject: true })).toEqual({ page: null, pageSource: null })
  })
  it('3. keeps the page of an earlier QR read when this read found none, ahead of the markers', () => {
    expect(decide(scan({ page: 2, pageSource: 'qr', qr: buildQrPayload(settings, 2) }), noQr, 1)).toEqual({ page: 2, pageSource: 'qr' })
    // Only a page whose QR was read keeps it.
    expect(decide(scan({ page: 2, pageSource: 'qr' }), noQr, 1)).toEqual({ page: 1, pageSource: 'marker' })
  })
  it('4. takes the markers when they name a page the project has', () => {
    expect(decide(scan({ page: 1, pageSource: 'order' }), noQr, 2)).toEqual({ page: 2, pageSource: 'marker' })
    expect(decide(scan(), noQr, 3).pageSource).not.toBe('marker')
    expect(decide(scan(), noQr, 2, { set: null })).toEqual({ page: null, pageSource: null })
  })
  it('5. keeps the page an earlier read guessed from the markers or import order', () => {
    expect(decide(scan({ page: 2, pageSource: 'marker' }), noQr, null)).toEqual({ page: 2, pageSource: 'marker' })
    expect(decide(scan({ page: 2, pageSource: 'order' }), noQr, null)).toEqual({ page: 2, pageSource: 'order' })
  })
  it('6. takes the first page nobody else holds, and none without settings or when all are taken', () => {
    const one = scan({ id: 'b', page: 1 })
    expect(decide(scan(), noQr, null, { scans: [one] })).toEqual({ page: 2, pageSource: 'order' })
    expect(decide(scan(), noQr, null, { scans: [one, scan({ id: 'c', page: 2 })] })).toEqual({ page: null, pageSource: null })
    expect(decide(scan(), noQr, null, { set: null })).toEqual({ page: null, pageSource: null })
  })
})
