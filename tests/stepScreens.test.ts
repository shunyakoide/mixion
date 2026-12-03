// @vitest-environment happy-dom
/** The main area shows the current step's screen, or the unsupported notice when the browser lacks a feature. */
import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { useAppStore } from '../src/app/store'
import { useScanStore } from '../src/app/scanStore'
import { GRID_PRESETS } from '../src/domain/layout'
import { createProjectSettings } from '../src/domain/settings'
import { useLocaleStore } from '../src/i18n'
import { en } from '../src/i18n/en'

// happy-dom has no WebCodecs; App reads the missing features once, when it first renders.
const missing = vi.hoisted(() => ({ list: [] as string[] }))
vi.mock('../src/lib/support', () => ({ missingFeatures: () => missing.list }))

beforeEach(() => {
  useLocaleStore.getState().setLocale('en')
  useAppStore.setState({ step: 'print' })
  useScanStore.setState({ settings: null, settingsSource: null, scans: [], selectedId: null, importing: false, outputFrames: new Map() })
  missing.list = []
})
afterEach(cleanup)

const heading = () => screen.getByRole('heading', { level: 1 }).textContent

describe('the screen for each step', () => {
  it('shows Print, Scan or Animate by the current step', () => {
    render(createElement(App))
    expect(heading()).toBe(en.print.title)
    act(() => useAppStore.getState().setStep('scan'))
    expect(heading()).toBe(en.scan.emptyTitle)
    // Animate opens only with cut frames, and goes back to Scan without them.
    const settings = createProjectSettings({ projectId: 'test', fps: 8, grid: GRID_PRESETS['2x2'], dims: { width: 640, height: 360 }, duration: 1 })
    act(() => useScanStore.setState({ settings, outputFrames: new Map([[1, { blob: new Blob([]), source: 'scan' as const }]]) }))
    act(() => useAppStore.getState().setStep('animate'))
    expect(heading()).toBe(en.animate.title)
  })

  it('shows the unsupported notice instead, whatever the step', () => {
    missing.list = ['VideoEncoder']
    useAppStore.setState({ step: 'scan' })
    render(createElement(App))
    expect(heading()).toBe(en.unsupported.title)
  })
})
