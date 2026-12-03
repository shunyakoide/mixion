import { describe, expect, it } from 'vitest'
import { cornerFromPosition, cornerKey, cornersConsistent, expectedCorner, nudgeCorner } from '../src/domain/scan/cornerGeometry'

const W = 2480
const H = 3508

describe('cornerFromPosition', () => {
  it('maps each quadrant to its corner, whatever the click order', () => {
    expect(cornerFromPosition({ x: 100, y: 100 }, W, H)).toBe(0)
    expect(cornerFromPosition({ x: W - 100, y: 100 }, W, H)).toBe(1)
    expect(cornerFromPosition({ x: W - 100, y: H - 100 }, W, H)).toBe(2)
    expect(cornerFromPosition({ x: 100, y: H - 100 }, W, H)).toBe(3)
  })
  it('splits exactly at the centre lines', () => {
    expect(cornerFromPosition({ x: W / 2 - 1, y: H / 2 - 1 }, W, H)).toBe(0)
    expect(cornerFromPosition({ x: W / 2, y: H / 2 }, W, H)).toBe(2)
  })
})

describe('cornersConsistent', () => {
  const good = { 0: { x: 100, y: 100 }, 1: { x: 2300, y: 120 }, 2: { x: 2280, y: 3400 }, 3: { x: 90, y: 3380 } }
  it('accepts a clockwise convex quad', () => {
    expect(cornersConsistent(good)).toBe(true)
  })
  it('accepts a rotated or skewed page', () => {
    expect(cornersConsistent({ 0: { x: 300, y: 50 }, 1: { x: 2400, y: 400 }, 2: { x: 2100, y: 3450 }, 3: { x: 50, y: 3100 } })).toBe(true)
  })
  it('rejects two corners swapped (the wrong click order)', () => {
    expect(cornersConsistent({ ...good, 1: good[2], 2: good[1] })).toBe(false)
    expect(cornersConsistent({ ...good, 0: good[3], 3: good[0] })).toBe(false)
  })
  it('rejects a self-intersecting quad', () => {
    expect(cornersConsistent({ ...good, 2: good[3], 3: good[2] })).toBe(false)
  })
  it('does not complain while corners are still missing', () => {
    expect(cornersConsistent({ 0: good[0], 1: good[2] })).toBe(true)
    expect(cornersConsistent({})).toBe(true)
  })
})

describe('expectedCorner', () => {
  it('scales the printed marker centre from the page to the scan', () => {
    expect(expectedCorner({ x: 10, y: 10 }, { w: 210, h: 297 }, 2100, 2970)).toEqual({ x: 100, y: 100 })
    expect(expectedCorner({ x: 200, y: 287 }, { w: 210, h: 297 }, W, H)).toEqual({ x: Math.round((200 / 210) * W), y: Math.round((287 / 297) * H) })
  })
})

describe('nudgeCorner', () => {
  const p = { x: 500, y: 600 }
  it('moves one step in the direction of each arrow key', () => {
    expect(nudgeCorner(p, 'ArrowLeft', 4, W, H)).toEqual({ x: 496, y: 600 })
    expect(nudgeCorner(p, 'ArrowRight', 4, W, H)).toEqual({ x: 504, y: 600 })
    expect(nudgeCorner(p, 'ArrowUp', 4, W, H)).toEqual({ x: 500, y: 596 })
    expect(nudgeCorner(p, 'ArrowDown', 40, W, H)).toEqual({ x: 500, y: 640 })
  })
  it('keeps the corner on the scan', () => {
    expect(nudgeCorner({ x: 2, y: 2 }, 'ArrowLeft', 10, W, H)).toEqual({ x: 0, y: 2 })
    expect(nudgeCorner({ x: 2, y: 2 }, 'ArrowUp', 10, W, H)).toEqual({ x: 2, y: 0 })
    expect(nudgeCorner({ x: W - 3, y: H - 3 }, 'ArrowRight', 10, W, H)).toEqual({ x: W - 1, y: H - 3 })
    expect(nudgeCorner({ x: W - 3, y: H - 3 }, 'ArrowDown', 10, W, H)).toEqual({ x: W - 3, y: H - 1 })
  })
  it('ignores keys that are not arrows', () => {
    expect(nudgeCorner(p, 'Enter', 4, W, H)).toBeNull()
    expect(nudgeCorner(p, 'a', 4, W, H)).toBeNull()
  })
})

describe('cornerKey', () => {
  const expected = { x: 90, y: 95 }
  it('places a corner that is not set at the expected point, for Enter, Space or an arrow', () => {
    for (const key of ['Enter', ' ', 'ArrowRight', 'ArrowUp']) expect(cornerKey(undefined, expected, key, false, 2.5, W, H)).toEqual(expected)
    expect(cornerKey(undefined, expected, 'ArrowDown', true, 2.5, W, H)).toEqual(expected)
  })
  it('moves a set corner one css px per arrow, ten with Shift, in whole scan px', () => {
    const p = { x: 500, y: 600 }
    expect(cornerKey(p, expected, 'ArrowRight', false, 2.5, W, H)).toEqual({ x: 503, y: 600 })
    expect(cornerKey(p, expected, 'ArrowRight', true, 2.5, W, H)).toEqual({ x: 525, y: 600 })
    // A scan shown larger than its pixels still moves at least one pixel.
    expect(cornerKey(p, expected, 'ArrowLeft', false, 0.2, W, H)).toEqual({ x: 499, y: 600 })
  })
  it('does nothing for other keys, and Enter does not move a set corner', () => {
    expect(cornerKey(undefined, expected, 'a', false, 2.5, W, H)).toBeNull()
    expect(cornerKey({ x: 500, y: 600 }, expected, 'Enter', false, 2.5, W, H)).toBeNull()
  })
})
