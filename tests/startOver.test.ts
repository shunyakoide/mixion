/** Start over: every store goes back to empty, from one place. */
import { describe, expect, it, vi } from 'vitest'
import { useAnimateStore } from '../src/app/animateStore'
import { useDemoStore } from '../src/app/demo'
import { useScanStore } from '../src/app/scanStore'
import { startOver } from '../src/app/startOver'
import { useAppStore } from '../src/app/store'
import { GRID_PRESETS } from '../src/domain/layout'
import { createProjectSettings } from '../src/domain/settings'

const settings = createProjectSettings({ projectId: 'test', fps: 8, grid: GRID_PRESETS['2x2'], dims: { width: 640, height: 360 }, duration: 1 })

describe('startOver', () => {
  it('drops the scans, the Animate exports, the video and ?sample, and goes back to Print', () => {
    const replaceState = vi.fn()
    vi.stubGlobal('location', { search: '?sample', pathname: '/mixion/', hash: '' })
    vi.stubGlobal('history', { replaceState })
    const from = new Map([[1, { blob: new Blob(['f1']) }]])
    useScanStore.setState({ settings, outputFrames: new Map([[1, { blob: from.get(1)!.blob, source: 'scan' as const }]]) })
    useAnimateStore.setState({ exported: { mp4: null, gif: { name: 'a.gif', from, settings } }, exportNote: { kind: 'gif', bytes: 1 } })
    useAppStore.setState({ step: 'animate', sample: true })
    useDemoStore.setState({ error: { code: 'loadVideoFirst' } })

    startOver()

    expect(replaceState).toHaveBeenCalledWith(null, '', '/mixion/')
    expect(useScanStore.getState()).toMatchObject({ settings: null, scans: [] })
    expect(useScanStore.getState().outputFrames.size).toBe(0)
    expect(useAnimateStore.getState()).toMatchObject({ exported: { mp4: null, gif: null }, exportNote: null })
    expect(useAppStore.getState()).toMatchObject({ step: 'print', file: null, sample: false })
    expect(useDemoStore.getState().error).toBeNull()
    vi.unstubAllGlobals()
  })
})
