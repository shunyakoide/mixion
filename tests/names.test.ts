// @vitest-environment happy-dom
/**
 * Accessible names of controls whose name differs from what is on screen:
 * each must hold the visible word, in the language shown, and chips must be
 * grouped under their setting's name.
 */
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { useAppStore } from '../src/app/store'
import { useScanStore, type ScanItem } from '../src/app/scanStore'
import { ExportPanel } from '../src/features/animate/ExportPanel'
import { SettingsPanel } from '../src/features/print/SettingsPanel'
import { ScanList } from '../src/features/scan/ScanList'
import { LanguageToggle } from '../src/i18n/LanguageToggle'
import { useLocaleStore, type Locale } from '../src/i18n'
import type { ProjectSettings } from '../src/domain/settings'

// Before App is imported, which reads the first screen's title from the document.
vi.hoisted(() => {
  document.title = 'Home title'
})

const settings: ProjectSettings = { projectId: 'abc123', fps: 8, grid: { cols: 4, rows: 3 }, frameCount: 24, pageCount: 2, dims: { width: 1920, height: 1080 } } as ProjectSettings

const at = (locale: Locale) => useLocaleStore.getState().setLocale(locale)

beforeEach(() => at('en'))
afterEach(cleanup)

describe('language toggle', () => {
  it('is named in the language it switches to, holding the word it shows', () => {
    render(createElement(LanguageToggle))
    expect(screen.getByRole('button', { name: '日本語に切り替える' }).textContent).toBe('日本語')
    cleanup()
    at('ja')
    render(createElement(LanguageToggle))
    expect(screen.getByRole('button', { name: 'Switch to English' }).textContent).toBe('English')
  })
})

describe('Print settings', () => {
  it('groups the chips under their setting and names the custom fps field in the shown language', () => {
    at('ja')
    render(createElement(SettingsPanel))
    const fps = screen.getByRole('group', { name: 'フレームレート' })
    expect(within(fps).getByRole('radio', { name: '8 fps' })).toBeTruthy()
    expect(within(fps).getByRole('spinbutton', { name: '任意の値' })).toBeTruthy()
    expect(screen.getByRole('radiogroup', { name: '1 ページのコマ数' })).toBeTruthy()
  })
})

describe('Animate export', () => {
  it('groups each option row and says why sound is off', () => {
    render(createElement(ExportPanel, { settings, resolved: null }))
    for (const name of ['Size', 'MP4 quality', 'GIF width']) expect(within(screen.getByRole('radiogroup', { name })).getAllByRole('radio').length).toBeGreaterThan(0)
    expect(screen.getByRole('switch', { name: 'Include audio', description: 'Needs the original video' })).toBeTruthy()
  })
})

describe('Scan list', () => {
  it('names each remove button after its file', () => {
    const scan = (id: string, name: string) => ({ id, name, url: '', page: null, status: 'ready' }) as ScanItem
    useScanStore.setState({ settings, scans: [scan('a', 'page-01.png'), scan('b', 'page-02.png')] })
    at('ja')
    render(createElement(ScanList))
    expect(screen.getByRole('button', { name: 'page-01.png を削除' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'page-02.png を削除' })).toBeTruthy()
  })
})

describe('header and page title', () => {
  it('names the logo by what it does, and titles the page after the step', () => {
    render(createElement(App))
    expect(screen.getByRole('button', { name: 'mixion, Back to the start' })).toBeTruthy()
    expect(document.title).toBe('Home title')
    act(() => useAppStore.getState().setStep('scan'))
    expect(document.title).toBe('Scan — Mixion')
    act(() => at('ja'))
    expect(screen.getByRole('button', { name: 'mixion, 最初の画面に戻る' })).toBeTruthy()
    act(() => useAppStore.getState().setStep('print'))
    expect(document.title).toBe('Home title')
  })

  it('shows the logo hint on keyboard focus, as a description that leaves the name alone', () => {
    render(createElement(App))
    const logo = screen.getByRole('button', { name: 'mixion, Back to the start' })
    expect(logo.getAttribute('aria-describedby')).toBeNull()
    act(() => logo.focus())
    expect(screen.getByRole('button', { name: 'mixion, Back to the start', description: 'Back to the start' })).toBe(logo)
    expect(screen.getByRole('tooltip').textContent).toBe('Back to the start')
    // Tab scrolls the page to a button below the fold; the hint stays until Esc.
    act(() => { document.dispatchEvent(new Event('scroll')) })
    expect(screen.getByRole('tooltip').textContent).toBe('Back to the start')
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(document.activeElement).toBe(logo)
    // Pressing it closes the hint too.
    act(() => { logo.blur(); logo.focus() })
    expect(screen.getByRole('tooltip')).toBeTruthy()
    vi.stubGlobal('confirm', () => false)
    act(() => logo.click())
    vi.unstubAllGlobals()
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})
