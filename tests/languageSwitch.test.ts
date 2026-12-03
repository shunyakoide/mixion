// @vitest-environment happy-dom
/**
 * The stores keep codes, not sentences, so switching the language rewords an
 * error or a progress line that is already on screen.
 */
import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it } from 'vitest'
import { useDemoStore } from '../src/app/demo'
import { useScanStore } from '../src/app/scanStore'
import { useAppStore } from '../src/app/store'
import { ScanEmpty } from '../src/features/scan/ScanEmpty'
import { useLocaleStore } from '../src/i18n'
import { en } from '../src/i18n/en'
import { ja } from '../src/i18n/ja'
import type { VideoInfo } from '../src/lib/video/decode'

afterEach(() => {
  cleanup()
  useLocaleStore.getState().setLocale('en')
  useScanStore.getState().reset()
  useDemoStore.setState({ running: false, label: null, error: null })
  useAppStore.setState({ info: null })
})

it('rewords the errors and the progress shown when the language changes', () => {
  useLocaleStore.getState().setLocale('en')
  useAppStore.setState({ info: { width: 640, height: 360 } as VideoInfo })
  useScanStore.setState({ importError: { code: 'chooseImages' } })
  useDemoStore.setState({ running: true, label: { step: 'renderingPage', page: 2, total: 5 }, error: { code: 'sampleLoadFailed', status: 404 } })
  render(createElement(ScanEmpty))
  for (const text of [en.scan.errChooseImages, en.demo.renderingPage(2, 5), en.demo.sampleLoadFailed(404)]) expect(screen.getByText(text)).toBeTruthy()

  act(() => useLocaleStore.getState().setLocale('ja'))

  for (const text of [ja.scan.errChooseImages, ja.demo.renderingPage(2, 5), ja.demo.sampleLoadFailed(404)]) expect(screen.getByText(text)).toBeTruthy()
  expect(screen.queryByText(en.scan.errChooseImages)).toBeNull()
})
