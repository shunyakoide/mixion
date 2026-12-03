// @vitest-environment happy-dom
/** The three progress bars are named and carry their values, and Cancel puts focus back on the button that started the work (SHU-284). */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useAnimateStore, type ResolvedFrames } from '../src/app/animateStore'
import { useAppStore } from '../src/app/store'
import { useScanStore } from '../src/app/scanStore'
import { ProgressBar } from '../src/components/ui/ProgressBar'
import { ExportPanel } from '../src/features/animate/ExportPanel'
import { PrintStep } from '../src/features/print/PrintStep'
import { ScanProgress } from '../src/features/scan/ScanProgress'
import { useLocaleStore } from '../src/i18n'
import type { ProjectSettings } from '../src/domain/settings'

const settings = { projectId: 'abc123', fps: 8, grid: { cols: 4, rows: 3 }, frameCount: 24, pageCount: 2, dims: { width: 1920, height: 1080 } } as ProjectSettings
const values = (bar: HTMLElement) => [bar.getAttribute('aria-valuemin'), bar.getAttribute('aria-valuenow'), bar.getAttribute('aria-valuemax')]
const fill = (bar: HTMLElement) => (bar.firstElementChild as HTMLElement).style.width

beforeEach(() => useLocaleStore.getState().setLocale('en'))
afterEach(cleanup)

describe('ProgressBar', () => {
  it('is a named progressbar whose fill follows the value', () => {
    render(createElement(ProgressBar, { 'aria-label': 'Saving', value: 3, max: 4 }))
    const bar = screen.getByRole('progressbar', { name: 'Saving' })
    expect(values(bar)).toEqual(['0', '3', '4'])
    expect(fill(bar)).toBe('75%')
  })

  it('must be named', () => {
    // @ts-expect-error: a bar without aria-label or aria-labelledby does not type-check.
    expect(() => createElement(ProgressBar, { value: 1, max: 2 })).not.toThrow()
  })

  it('stays a valid empty bar when there is nothing to count yet', () => {
    render(createElement(ProgressBar, { 'aria-label': 'Saving', value: 0, max: 0 }))
    const bar = screen.getByRole('progressbar', { name: 'Saving' })
    expect(values(bar)).toEqual(['0', '0', '1'])
    expect(fill(bar)).toBe('0%')
  })
})

describe('Scan progress', () => {
  it('is named by its heading and counts the cut frames', () => {
    useScanStore.setState({ outputFrames: new Map(Array.from({ length: 6 }, (_, i) => [i, {}])) as never })
    render(createElement(ScanProgress, { settings }))
    const bar = screen.getByRole('progressbar', { name: 'Frames cut' })
    expect(values(bar)).toEqual(['0', '6', '24'])
    expect(fill(bar)).toBe('25%')
  })
})

describe('Animate export', () => {
  it('names the bar by the format being saved, and Cancel returns focus to that format’s button', () => {
    useAnimateStore.setState({ exporting: { kind: 'gif', done: 2, total: 8 }, cancelExport: () => useAnimateStore.setState({ exporting: null }) })
    render(createElement(ExportPanel, { settings, resolved: { frames: [], from: 'scan' } as unknown as ResolvedFrames }))
    expect(values(screen.getByRole('progressbar', { name: 'Saving GIF' }))).toEqual(['0', '2', '8'])
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    cancel.focus()
    fireEvent.click(cancel)
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(document.activeElement?.id).toBe('export-gif')
  })
})

describe('Print save', () => {
  it('names the bar by the running phase, and Cancel returns focus to Save PDF', () => {
    useAppStore.setState({
      file: new File([], 'clip.mp4'),
      info: { width: 1920, height: 1080, duration: 3, fps: 24, hasAudio: false } as never,
      status: 'building',
      progress: { phase: 'buildingPdf', done: 1, total: 2 },
      cancelPrint: () => useAppStore.setState({ status: 'idle', progress: null }),
    })
    render(createElement(PrintStep))
    expect(values(screen.getByRole('progressbar', { name: 'Building the PDF' }))).toEqual(['0', '1', '2'])
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    cancel.focus()
    fireEvent.click(cancel)
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(document.activeElement?.id).toBe('create-pdf')
  })

  it('returns focus to the PNG link when the PNG run it started is cancelled', () => {
    useAppStore.setState({
      file: new File([], 'clip.mp4'),
      info: { width: 1920, height: 1080, duration: 3, fps: 24, hasAudio: false } as never,
      status: 'idle',
      progress: null,
      createPngPages: async () => useAppStore.setState({ status: 'building', progress: { phase: 'renderingPages', done: 0, total: 2 } }),
      cancelPrint: () => useAppStore.setState({ status: 'idle', progress: null }),
    })
    render(createElement(PrintStep))
    const png = screen.getByRole('button', { name: 'Drawing digitally? Save the pages as PNG instead' })
    act(() => fireEvent.click(png))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(document.activeElement).toBe(png)
  })
})
