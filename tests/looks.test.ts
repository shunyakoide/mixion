// @vitest-environment happy-dom
/** The few look classes picked from a state: the current step's underline, a locked step's fade, a scan's status dot. */
import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useAnimateStore } from '../src/app/animateStore'
import { useScanStore, type ScanItem } from '../src/app/scanStore'
import { Steps } from '../src/app/Steps'
import { useAppStore } from '../src/app/store'
import type { ProjectSettings } from '../src/domain/settings'
import { ScanList } from '../src/features/scan/ScanList'
import { useLocaleStore } from '../src/i18n'

const settings = { projectId: 'abc123', fps: 8, grid: { cols: 2, rows: 2 }, frameCount: 8, pageCount: 2, dims: { width: 640, height: 360 } } as ProjectSettings

beforeEach(() => useLocaleStore.setState({ locale: 'en' }))
afterEach(cleanup)

describe('header steps', () => {
  it('underlines the current step, fades a locked one, and leaves an open one plain', () => {
    useAppStore.setState({ step: 'print', status: 'idle' })
    useScanStore.setState({ outputFrames: new Map(), settings: null })
    useAnimateStore.setState({ exported: { mp4: null, gif: null } })
    render(createElement(Steps))
    const [print, scan, animate] = screen.getAllByRole('button').map((b) => b.className)
    expect(print).toContain('font-semibold text-ink shadow-[inset_0_-2px_0_#0e0e0e]')
    expect(scan).toContain('font-medium text-ink-3 hover:text-ink')
    expect(scan).not.toContain('cursor-not-allowed')
    expect(animate).toContain('cursor-not-allowed font-medium text-ink-3/50')
  })
})

describe('scan list dots', () => {
  const scan = (id: string, over: Partial<ScanItem>) => ({ id, name: `${id}.png`, url: '', page: null, status: 'ready', ...over }) as ScanItem
  /** The status dot of the row named `name`. */
  const dot = (name: string) => screen.getByText(name, { exact: false }).closest('button')!.querySelector('[aria-hidden]')!.className

  it('is white on the open row, warns on an unused duplicate, and otherwise shows the status', () => {
    useScanStore.setState({
      settings,
      selectedId: 'open',
      scans: [
        scan('open', { status: 'needs_corners' }),
        scan('kept', { page: 1, status: 'applied' }),
        scan('spare', { page: 1, status: 'applied' }),
        scan('plain', { status: 'error' }),
      ],
      outputFrames: new Map([[1, { blob: new Blob([]), source: 'scan' as const, scanId: 'kept' }]]),
    })
    render(createElement(ScanList))
    expect(dot('open.png')).toContain('bg-white')
    expect(dot('kept.png')).toContain('bg-ok')
    expect(dot('spare.png')).toContain('bg-warn-ink')
    expect(dot('plain.png')).toContain('bg-danger')
    // The open row stays white even when it is an unused duplicate.
    act(() => useScanStore.setState({ selectedId: 'spare' }))
    expect(dot('spare.png')).toContain('bg-white')
  })
})
