/** Keys inside the Animate frame strip: arrows step one frame, Home and End jump to the ends. */
import { describe, expect, it } from 'vitest'
import { frameForKey } from '../src/features/animate/frameForKey'

describe('frameForKey', () => {
  it('steps back and forward with the arrows', () => {
    expect(frameForKey('ArrowLeft', 5, 40)).toBe(4)
    expect(frameForKey('ArrowUp', 5, 40)).toBe(4)
    expect(frameForKey('ArrowRight', 5, 40)).toBe(6)
    expect(frameForKey('ArrowDown', 5, 40)).toBe(6)
  })

  it('stops at the first and the last frame', () => {
    expect(frameForKey('ArrowLeft', 0, 40)).toBe(0)
    expect(frameForKey('ArrowRight', 39, 40)).toBe(39)
  })

  it('jumps to the ends with Home and End', () => {
    expect(frameForKey('Home', 17, 40)).toBe(0)
    expect(frameForKey('End', 17, 40)).toBe(39)
  })

  it('leaves other keys alone, so Tab and Enter keep working', () => {
    expect(frameForKey('Tab', 5, 40)).toBeNull()
    expect(frameForKey('Enter', 5, 40)).toBeNull()
  })
})
