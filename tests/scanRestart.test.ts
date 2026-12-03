// @vitest-environment happy-dom
/** "Start the import over" asks in the app's own dialog, and focus never falls to the page body. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useScanStore, type ScanItem } from '../src/app/scanStore'
import { ScanStep } from '../src/features/scan/ScanStep'
import { useLocaleStore } from '../src/i18n'
import type { ProjectSettings } from '../src/domain/settings'

const settings = { projectId: 'abc123', fps: 8, grid: { cols: 4, rows: 3 }, frameCount: 24, pageCount: 2, dims: { width: 1920, height: 1080 } } as ProjectSettings
const scan = { id: 'a', name: 'page-01.png', url: '', page: 1, status: 'ready' } as ScanItem

// Radix moves focus back to the trigger in a timeout after the dialog closes.
const settle = () => act(() => new Promise((r) => setTimeout(r, 10)))

function open() {
  render(createElement('main', null, createElement(ScanStep)))
  const restart = screen.getByRole('button', { name: 'Start the import over' })
  restart.focus()
  fireEvent.click(restart)
  return { restart, dialog: screen.getByRole('alertdialog', { name: 'Start the import over' }) }
}

beforeEach(() => {
  useLocaleStore.getState().setLocale('en')
  useScanStore.setState({ settings, settingsSource: 'qr', scans: [scan], selectedId: null, importing: false })
})
afterEach(cleanup)

describe('Start the import over', () => {
  it('asks with named buttons, in the shown language', () => {
    useLocaleStore.getState().setLocale('ja')
    render(createElement('main', null, createElement(ScanStep)))
    fireEvent.click(screen.getByRole('button', { name: '取り込みをやり直す' }))
    expect(screen.getByRole('alertdialog', { name: '取り込みをやり直す' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'キャンセル' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'やり直す' })).toBeTruthy()
  })

  it('keeps every page and returns focus to the button on Cancel', async () => {
    const { restart } = open()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await settle()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(useScanStore.getState().scans).toHaveLength(1)
    expect(document.activeElement).toBe(restart)
  })

  it('keeps every page on Esc', async () => {
    const { dialog, restart } = open()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await settle()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(useScanStore.getState().scans).toHaveLength(1)
    expect(document.activeElement).toBe(restart)
  })

  it('moves focus to Add scans when the list stays (manual settings)', async () => {
    useScanStore.setState({ settingsSource: 'manual' })
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }))
    await settle()
    expect(useScanStore.getState().scans).toHaveLength(0)
    expect(document.activeElement?.id).toBe('import-scans')
  })

  it('moves focus to the heading when the list goes with the pages', async () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }))
    await settle()
    expect(useScanStore.getState().scans).toHaveLength(0)
    expect(document.activeElement?.tagName).toBe('H1')
  })
})
