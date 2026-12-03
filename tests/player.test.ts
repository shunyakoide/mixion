// @vitest-environment happy-dom
/** The frame player opens paused when the system asks for less motion, and plays from its button either way. */
import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Player } from '../src/features/shared/Player'
import type { ProjectSettings } from '../src/domain/settings'

const settings = { projectId: 'abc123', fps: 8, grid: { cols: 4, rows: 3 }, frameCount: 2, pageCount: 1, dims: { width: 1920, height: 1080 } } as ProjectSettings

function open(reduce: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation((q) => ({ matches: reduce && q === '(prefers-reduced-motion: reduce)', media: q }) as MediaQueryList)
  render(createElement(Player, { settings, resolved: { frames: [new Blob(), new Blob()] } }))
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Player autoplay', () => {
  it('plays on open by default', () => {
    open(false)
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy()
  })
  it('opens paused with reduced motion, and the play button still plays', () => {
    open(true)
    act(() => screen.getByRole('button', { name: 'Play' }).click())
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy()
  })
})
