import { describe, expect, it } from 'vitest'
import { applyLabel, cornerNotice } from '../src/features/scan/cornerNotice'
import type { OrientationCheck } from '../src/domain/scan/orientation'

const ok: OrientationCheck = { kind: 'ok' }
const misplaced: OrientationCheck = { kind: 'qr_misplaced', expected: 2 }
const square = { 0: { x: 0, y: 0 }, 1: { x: 100, y: 0 }, 2: { x: 100, y: 100 }, 3: { x: 0, y: 100 } }
/** TR and BR swapped: four corners that cannot be a page. */
const crossed = { 0: { x: 0, y: 0 }, 1: { x: 100, y: 100 }, 2: { x: 100, y: 0 }, 3: { x: 0, y: 100 } }

const scan = (over: Partial<Parameters<typeof cornerNotice>[0]> = {}) => ({ corners: {}, page: 1, status: 'needs_corners' as const, missingCorners: [], ...over })

describe('cornerNotice', () => {
  it('asks to turn the scan when the orientation is wrong', () => {
    expect(cornerNotice(scan(), misplaced, false)).toEqual({ kind: 'turn', orientation: misplaced })
    expect(cornerNotice(scan(), { kind: 'aspect_mismatch' }, false).kind).toBe('turn')
  })
  it('says the corners are inconsistent', () => {
    expect(cornerNotice(scan({ corners: crossed }), ok, false)).toEqual({ kind: 'inconsistent' })
  })
  it('asks for the page once four consistent corners are set', () => {
    expect(cornerNotice(scan({ corners: square, page: null }), ok, false)).toEqual({ kind: 'choosePage' })
  })
  it('says the page is cut', () => {
    expect(cornerNotice(scan({ corners: square, status: 'applied' }), ok, false)).toEqual({ kind: 'cut' })
  })
  it('says four corners are set', () => {
    expect(cornerNotice(scan({ corners: square, status: 'ready' }), ok, false)).toEqual({ kind: 'fourSet' })
  })
  it('lists the corners still to place, in order', () => {
    expect(cornerNotice(scan({ corners: { 1: square[1] } }), ok, false)).toEqual({ kind: 'place', remaining: [0, 2, 3], qrHint: false, autoFound: null })
  })
  it('counts the corners detection found only when it found some but not all', () => {
    const notice = (missingCorners: (0 | 1 | 2 | 3)[]) => cornerNotice(scan({ missingCorners }), ok, false)
    expect(notice([3])).toMatchObject({ autoFound: 3 })
    expect(notice([0, 1, 2, 3])).toMatchObject({ autoFound: null })
    expect(notice([])).toMatchObject({ autoFound: null })
  })
  it('carries the QR hint while corners are being placed', () => {
    expect(cornerNotice(scan(), ok, true)).toMatchObject({ kind: 'place', qrHint: true })
  })

  describe('when several hold, the earlier wins', () => {
    it('orientation beats four corners, inconsistent corners and no page', () => {
      expect(cornerNotice(scan({ corners: square, status: 'applied' }), misplaced, true).kind).toBe('turn')
      expect(cornerNotice(scan({ corners: crossed, page: null }), misplaced, false).kind).toBe('turn')
    })
    it('inconsistent beats no page and cut', () => {
      expect(cornerNotice(scan({ corners: crossed, page: null, status: 'applied' }), ok, false).kind).toBe('inconsistent')
    })
    it('no page beats cut', () => {
      expect(cornerNotice(scan({ corners: square, page: null, status: 'applied' }), ok, false).kind).toBe('choosePage')
    })
    it('a QR hint is not shown once four corners are set', () => {
      expect(cornerNotice(scan({ corners: square }), ok, true).kind).toBe('fourSet')
    })
  })
})

describe('applyLabel', () => {
  it('names the cut button by status', () => {
    expect(applyLabel('applying')).toBe('cutting')
    expect(applyLabel('applied')).toBe('cutAgain')
    expect(applyLabel('ready')).toBe('apply')
    expect(applyLabel('needs_corners')).toBe('apply')
  })
})
