// @vitest-environment happy-dom
/**
 * Buttons that open something below them say whether it is open, point at
 * what they open, and keep focus when pressed.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useScanStore } from '../src/app/scanStore'
import type { ProjectSettings } from '../src/domain/settings'
import { ScanEmpty } from '../src/features/scan/ScanEmpty'
import { SettingsBar } from '../src/features/scan/SettingsBar'
import { useLocaleStore } from '../src/i18n'

const settings: ProjectSettings = { projectId: 'abc123', fps: 8, grid: { cols: 4, rows: 3 }, frameCount: 24, pageCount: 2, dims: { width: 1920, height: 1080 } } as ProjectSettings

beforeEach(() => {
  useLocaleStore.getState().setLocale('en')
  useScanStore.setState({ settings: null, scans: [] })
})
afterEach(cleanup)

/** Presses the button and checks it opened what it points at. */
function expectOpens(button: HTMLElement) {
  expect(button.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(button)
  expect(button.getAttribute('aria-expanded')).toBe('true')
  const target = document.getElementById(button.getAttribute('aria-controls') ?? '')
  expect(target).not.toBeNull()
  return target!
}

describe('Scan first screen', () => {
  it('says whether the drawing notes are open and where they are', () => {
    render(createElement(ScanEmpty))
    const notes = expectOpens(screen.getByRole('button', { name: 'Show the drawing notes' }))
    expect(notes.tagName).toBe('UL')
    const button = screen.getByRole('button', { name: 'Hide the drawing notes' })
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })

  it('says whether the hand-entry form is open and where it is', () => {
    render(createElement(ScanEmpty))
    const form = expectOpens(screen.getByRole('button', { name: 'QR unreadable? Enter the settings by hand' }))
    expect(form.querySelector('input')).not.toBeNull()
    const button = screen.getByRole('button', { name: 'Close' })
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })
})

describe('Scan settings pill', () => {
  // The old pill was replaced by the form, so "Change" left the page and took focus with it.
  for (const close of ['Cancel', 'Use these settings']) {
    it(`keeps "Change" focused while the form is open, and ${close} sends focus back to it`, () => {
      useScanStore.setState({ settings })
      render(createElement(SettingsBar))
      const change = screen.getByRole('button', { name: 'Change' })
      change.focus()
      const form = expectOpens(change)
      expect(form.querySelector('input')).not.toBeNull()
      expect(document.activeElement).toBe(change)
      const button = screen.getByRole('button', { name: close })
      button.focus()
      fireEvent.click(button)
      expect(change.getAttribute('aria-expanded')).toBe('false')
      expect(document.getElementById(change.getAttribute('aria-controls')!)).toBeNull()
      expect(document.activeElement).toBe(change)
    })
  }

  it('closes the form when Clear empties the settings, so entering them again shows the pill closed', () => {
    useScanStore.setState({ settings })
    render(createElement(SettingsBar))
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    fireEvent.click(screen.getByRole('button', { name: 'Use these settings' }))
    expect(screen.getByRole('button', { name: 'Change' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('button', { name: 'Use these settings' })).toBeNull()
  })
})
