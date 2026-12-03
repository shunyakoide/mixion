// @vitest-environment happy-dom
/** When the focused control goes with the screen, focus lands on the page's heading, not the page body. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../src/App'
import { useAppStore } from '../src/app/store'
import { useScanStore, type ScanItem } from '../src/app/scanStore'
import { ScanStep } from '../src/features/scan/ScanStep'
import { useLocaleStore } from '../src/i18n'

const scan = { id: 'a', name: 'page-01.png', url: '', page: 1, status: 'ready' } as ScanItem

beforeEach(() => {
  useLocaleStore.getState().setLocale('en')
  useAppStore.setState({ step: 'print' })
  useScanStore.setState({ settings: null, settingsSource: null, scans: [], selectedId: null, importing: false })
})
afterEach(cleanup)

describe('focus after the screen changes', () => {
  it('moves to the new step’s heading', () => {
    render(createElement(App))
    act(() => useAppStore.getState().setStep('scan'))
    const heading = document.activeElement as HTMLElement
    expect(heading.tagName).toBe('H1')
    expect(heading.closest('main')).not.toBeNull()
    expect(heading.tabIndex).toBe(-1)
  })

  it('moves to the heading when the last page is removed and the list goes', () => {
    // No settings yet (the QR was not read), so the list goes with its last page.
    useScanStore.setState({ scans: [scan] })
    render(createElement('main', null, createElement(ScanStep)))
    const remove = screen.getByRole('button', { name: 'Remove page-01.png' })
    remove.focus()
    fireEvent.click(remove)
    expect(useScanStore.getState().scans).toHaveLength(0)
    expect(document.activeElement?.tagName).toBe('H1')
  })
})
