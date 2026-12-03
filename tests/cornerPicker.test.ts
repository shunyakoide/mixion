// @vitest-environment happy-dom
/**
 * The corner picker places and moves corners by pointer and by keyboard,
 * and puts back where a corner was before each drag or keyboard move.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useScanStore, type ScanItem } from '../src/app/scanStore'
import { computeLayout, GRID_PRESETS } from '../src/domain/layout'
import type { ProjectSettings } from '../src/domain/settings'
import { CornerPicker } from '../src/features/scan/CornerPicker'
import { useLocaleStore } from '../src/i18n'

const settings = { projectId: 'abc123', fps: 8, grid: GRID_PRESETS['2x2'], frameCount: 8, pageCount: 2, dims: { width: 1920, height: 1080 } } as ProjectSettings
const layout = computeLayout({ grid: settings.grid, dims: settings.dims })
/** The picker draws 320 css px wide until it is measured, so 1 css px is 10 scan px. */
const WIDTH = 3200
const HEIGHT = 2263

function makeScan(over: Partial<ScanItem> = {}): ScanItem {
  return {
    id: 'scan-1', file: new File([], 'p.png'), name: 'p.png', url: 'blob:p', width: WIDTH, height: HEIGHT,
    qr: null, qrRect: null, qrNote: null, page: 1, pageSource: 'qr', corners: {}, cornerSource: null,
    missingCorners: [], detectedCorners: {}, status: 'needs_corners', error: null, fitError: null, rotation: 0, hash: null,
    ...over,
  }
}

function Host() {
  const scan = useScanStore((s) => s.scans[0])
  return createElement(CornerPicker, { scan, settings, layout })
}

const corner = (c: 0 | 1 | 2 | 3) => useScanStore.getState().scans[0].corners[c]

async function renderPicker(over: Partial<ScanItem> = {}) {
  useScanStore.setState({ settings, scans: [makeScan(over)], outputFrames: new Map() })
  render(createElement(Host))
  // The handles appear once the image has loaded.
  await act(async () => {})
  return screen.getByRole('img')
}

beforeEach(() => {
  useLocaleStore.getState().setLocale('en')
  vi.stubGlobal(
    'Image',
    class {
      onload: (() => void) | null = null
      set src(_: string) {
        queueMicrotask(() => this.onload?.())
      }
    },
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('keyboard handles', () => {
  it('sit in an application, one per corner, with how to use them', async () => {
    await renderPicker()
    const group = screen.getByRole('application')
    const handles = group.querySelectorAll('button')
    expect(handles).toHaveLength(4)
    expect(handles[0].getAttribute('aria-label')).toBe('top left corner: not set')
    expect(document.getElementById(handles[0].getAttribute('aria-describedby')!)?.textContent).toMatch(/Press Enter/)
  })

  it('place an unset corner with Enter, then move it with the arrows', async () => {
    await renderPicker()
    const tl = screen.getByRole('button', { name: 'top left corner: not set' })
    fireEvent.focus(tl)
    fireEvent.keyDown(tl, { key: 'Enter' })
    const placed = corner(0)!
    expect(placed).toBeDefined()
    fireEvent.keyDown(tl, { key: 'ArrowRight' })
    expect(corner(0)).toEqual({ x: placed.x + 10, y: placed.y })
    fireEvent.keyDown(tl, { key: 'ArrowDown', shiftKey: true })
    expect(corner(0)).toEqual({ x: placed.x + 10, y: placed.y + 100 })
    expect(tl.getAttribute('aria-label')).toBe(`top left corner: x ${Math.round(placed.x + 10)}, y ${Math.round(placed.y + 100)} px`)
  })

  it('place an unset corner on click, as a screen reader presses it', async () => {
    await renderPicker()
    fireEvent.click(screen.getByRole('button', { name: 'bottom right corner: not set' }))
    expect(corner(2)).toBeDefined()
  })

  it('put only the position before the first move on the undo stack', async () => {
    await renderPicker({ corners: { 0: { x: 300, y: 300 } } })
    const tl = screen.getByRole('button', { name: /top left corner: x 300/ })
    fireEvent.focus(tl)
    fireEvent.keyDown(tl, { key: 'ArrowRight' })
    fireEvent.keyDown(tl, { key: 'ArrowRight' })
    fireEvent.keyDown(tl, { key: 'ArrowRight' })
    expect(corner(0)).toEqual({ x: 330, y: 300 })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(corner(0)).toEqual({ x: 300, y: 300 })
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('start a new undo entry after focus leaves and comes back', async () => {
    await renderPicker({ corners: { 0: { x: 300, y: 300 } } })
    const tl = screen.getByRole('button', { name: /top left corner/ })
    fireEvent.focus(tl)
    fireEvent.keyDown(tl, { key: 'ArrowRight' })
    fireEvent.blur(tl)
    fireEvent.focus(tl)
    fireEvent.keyDown(tl, { key: 'ArrowRight' })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(corner(0)).toEqual({ x: 310, y: 300 })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(corner(0)).toEqual({ x: 300, y: 300 })
  })

  it('do nothing while the page is being cut', async () => {
    await renderPicker({ status: 'applying', corners: { 0: { x: 300, y: 300 } } })
    const tl = screen.getByRole('button', { name: /top left corner/ })
    fireEvent.keyDown(tl, { key: 'ArrowRight' })
    fireEvent.click(screen.getByRole('button', { name: 'bottom right corner: not set' }))
    expect(corner(0)).toEqual({ x: 300, y: 300 })
    expect(corner(2)).toBeUndefined()
  })
})

describe('pointer', () => {
  it('places the corner of the quadrant clicked, and drags it while held', async () => {
    const canvas = await renderPicker()
    fireEvent.pointerDown(canvas, { button: 0, buttons: 1, clientX: 280, clientY: 200, pointerType: 'mouse' })
    expect(corner(2)).toEqual({ x: 2800, y: 2000 })
    fireEvent.pointerMove(canvas, { buttons: 1, clientX: 290, clientY: 210, pointerType: 'mouse' })
    expect(corner(2)).toEqual({ x: 2900, y: 2100 })
    fireEvent.pointerUp(canvas, { pointerType: 'mouse' })
    fireEvent.pointerMove(canvas, { buttons: 0, clientX: 100, clientY: 100, pointerType: 'mouse' })
    expect(corner(2)).toEqual({ x: 2900, y: 2100 })
    // Placing a corner is not a move: nothing to undo yet.
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('takes a click on the QR as a slip, not a corner', async () => {
    const canvas = await renderPicker({ qrRect: { x: 2700, y: 100, w: 200, h: 200 } })
    fireEvent.pointerDown(canvas, { button: 0, buttons: 1, clientX: 280, clientY: 20, pointerType: 'mouse' })
    expect(corner(1)).toBeUndefined()
    expect(document.body.textContent).toContain('That is the QR code')
  })

  it('moves a set corner and puts it back with undo', async () => {
    const canvas = await renderPicker({ corners: { 0: { x: 300, y: 300 } } })
    fireEvent.pointerDown(canvas, { button: 0, buttons: 1, clientX: 31, clientY: 30, pointerType: 'mouse' })
    fireEvent.pointerMove(canvas, { buttons: 1, clientX: 50, clientY: 40, pointerType: 'mouse' })
    fireEvent.pointerUp(canvas, { pointerType: 'mouse' })
    expect(corner(0)).toEqual({ x: 500, y: 400 })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(corner(0)).toEqual({ x: 300, y: 300 })
  })

  it('ignores buttons other than the main one', async () => {
    const canvas = await renderPicker()
    fireEvent.pointerDown(canvas, { button: 2, buttons: 2, clientX: 20, clientY: 20, pointerType: 'mouse' })
    expect(useScanStore.getState().scans[0].corners).toEqual({})
  })
})
