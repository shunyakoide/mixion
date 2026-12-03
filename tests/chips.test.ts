// @vitest-environment happy-dom
/** The settings chips (one Tab stop, arrow keys pick) and the audio switch, driven as a person would. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useAnimateStore } from '../src/app/animateStore'
import { useExportStore } from '../src/app/exportStore'
import { useAppStore } from '../src/app/store'
import type { ProjectSettings } from '../src/domain/settings'
import { ExportPanel } from '../src/features/animate/ExportPanel'
import { SettingsPanel } from '../src/features/print/SettingsPanel'
import { useLocaleStore } from '../src/i18n'

const settings = { projectId: 'abc123', fps: 8, grid: { cols: 4, rows: 3 }, frameCount: 24, pageCount: 2, dims: { width: 1920, height: 1080 } } as ProjectSettings
const checked = (el: HTMLElement) => el.getAttribute('aria-checked') === 'true'

beforeEach(() => {
  useLocaleStore.getState().setLocale('en')
  useAppStore.setState({ fps: 8, status: 'idle' })
})
afterEach(cleanup)

describe('settings chips', () => {
  it('keeps the selected chip selected when it is pressed again', () => {
    render(createElement(SettingsPanel))
    const chip = screen.getByRole('radio', { name: '8 fps' })
    fireEvent.click(chip)
    expect(checked(chip)).toBe(true)
    expect(useAppStore.getState().fps).toBe(8)
  })

  it('is one Tab stop, on the selected chip, and an arrow key picks the next chip', async () => {
    render(createElement(SettingsPanel))
    const group = screen.getByRole('radiogroup', { name: 'Frame rate' })
    const radios = within(group).getAllByRole('radio')
    // Radix makes the row the Tab stop and hands focus on to the selected chip.
    expect([group.tabIndex, ...radios.map((r) => r.tabIndex)]).toEqual([0, ...radios.map(() => -1)])
    act(() => group.focus())
    const from = radios.findIndex(checked)
    expect(document.activeElement).toBe(radios[from])
    expect(radios.map((r) => r.tabIndex)).toEqual(radios.map((r) => (checked(r) ? 0 : -1)))
    fireEvent.keyDown(radios[from], { key: 'ArrowRight' })
    const next = radios[(from + 1) % radios.length]
    await waitFor(() => expect(checked(next)).toBe(true))
    expect(document.activeElement).toBe(next)
    expect(useAppStore.getState().fps).toBe(Number(next.textContent!.replace(' fps', '')))
  })

  it('picks nothing when Tab enters a row with no chip selected, such as a custom fps', () => {
    useAppStore.setState({ fps: 10 })
    render(createElement(SettingsPanel))
    const group = screen.getByRole('radiogroup', { name: 'Frame rate' })
    act(() => group.focus())
    expect(document.activeElement?.getAttribute('role')).toBe('radio')
    expect(useAppStore.getState().fps).toBe(10)
    expect(within(group).getAllByRole('radio').some(checked)).toBe(false)
  })

  it('cannot be pressed while the PDF is saved', () => {
    useAppStore.setState({ status: 'saving' })
    render(createElement(SettingsPanel))
    for (const r of screen.getAllByRole('radio')) expect((r as HTMLButtonElement).disabled).toBe(true)
  })

  it('cannot be pressed while a video is exported', () => {
    useAnimateStore.setState({ exporting: { kind: 'mp4', done: 0, total: 1 } })
    render(createElement(ExportPanel, { settings, resolved: null }))
    for (const r of screen.getAllByRole('radio')) expect((r as HTMLButtonElement).disabled).toBe(true)
    useAnimateStore.setState({ exporting: null })
  })

  it('stores the export choice a chip picks', () => {
    render(createElement(ExportPanel, { settings, resolved: null }))
    fireEvent.click(screen.getByRole('radio', { name: '720p' }))
    expect(useExportStore.getState().size).toBe(720)
  })
})

describe('audio switch', () => {
  it('turns sound off and on when clicked', () => {
    useAnimateStore.setState({ original: { file: new File([], 'a.mp4'), info: { hasAudio: true } } as never })
    render(createElement(ExportPanel, { settings, resolved: null }))
    const sw = screen.getByRole('switch', { name: 'Include audio' })
    expect(checked(sw)).toBe(true)
    fireEvent.click(sw)
    expect(checked(sw)).toBe(false)
    fireEvent.click(sw)
    expect(checked(sw)).toBe(true)
    useAnimateStore.setState({ original: null })
  })
})
