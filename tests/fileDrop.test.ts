// @vitest-environment happy-dom
/** Choosing and dropping files: the rules every drop target and file picker in the app share. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAnimateStore } from '../src/app/animateStore'
import { useAppStore } from '../src/app/store'
import { OriginalDrop } from '../src/features/animate/OriginalDrop'
import { VideoDrop } from '../src/features/print/VideoDrop'
import { useFileDrop } from '../src/features/shared/useFileDrop'
import { en } from '../src/i18n/en'

const video = (name: string) => new File([''], name, { type: 'video/mp4' })
const image = (name: string) => new File([''], name, { type: 'image/png' })

/** A change event as the browser sends it after the picker closes: the input holds the chosen file until the app clears it. */
function choose(input: HTMLInputElement, files: File[]) {
  let value = files.length ? `C:\\fakepath\\${files[0].name}` : ''
  Object.defineProperty(input, 'files', { configurable: true, value: files })
  Object.defineProperty(input, 'value', { configurable: true, get: () => value, set: (v: string) => { value = v } })
  fireEvent.change(input)
}

function fileInput(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) throw new Error('no file input')
  return input
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('OriginalDrop', () => {
  function open() {
    const loadOriginal = vi.fn(async () => {})
    useAnimateStore.setState({ original: null, originalLoading: false, originalError: null, filling: null, loadOriginal })
    render(createElement(OriginalDrop))
    return loadOriginal
  }

  it('says what to drop, that a video is loading, or why the last one failed', () => {
    open()
    expect(screen.getByRole('button').textContent).toBe(en.animate.originalDrop)
    act(() => useAnimateStore.setState({ originalLoading: true }))
    expect(screen.getByRole('button').textContent).toBe(en.common.loading)
    act(() => useAnimateStore.setState({ originalLoading: false, originalError: { code: 'message', message: 'boom' } }))
    const message = screen.getByText('boom')
    expect(message.className).toBe('text-danger')
  })

  it('keeps a drop to itself, so the page-wide drop on Print does not replace the video', () => {
    const loadOriginal = open()
    const pageDrop = vi.fn()
    window.addEventListener('drop', pageDrop)
    try {
      const f = video('source.mp4')
      fireEvent.drop(screen.getByRole('button'), { dataTransfer: { files: [f], types: ['Files'] } })
      expect(loadOriginal).toHaveBeenCalledWith(f)
      expect(pageDrop).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('drop', pageDrop)
    }
  })

  it('can choose the same file twice in a row', () => {
    const loadOriginal = open()
    const input = fileInput()
    const f = video('source.mp4')
    act(() => choose(input, [f]))
    expect(input.value).toBe('')
    act(() => choose(input, [f]))
    expect(loadOriginal).toHaveBeenCalledTimes(2)
  })
})

describe('VideoDrop', () => {
  function open() {
    const loadVideo = vi.fn(async () => {})
    useAppStore.setState({ file: null, loadVideo })
    const { container } = render(createElement(VideoDrop))
    return { loadVideo, target: container.firstElementChild as HTMLElement }
  }
  const drop = (el: Element, f: File) => fireEvent.drop(el, { dataTransfer: { files: [f], types: ['Files'] } })

  it('loads a video dropped on it once', () => {
    const { loadVideo, target } = open()
    const f = video('clip.mp4')
    drop(target, f)
    expect(loadVideo).toHaveBeenCalledTimes(1)
    expect(loadVideo).toHaveBeenCalledWith(f)
  })

  it('loads a video dropped anywhere else on the page once', () => {
    const { loadVideo } = open()
    const f = video('clip.mp4')
    drop(document.body, f)
    expect(loadVideo).toHaveBeenCalledTimes(1)
    expect(loadVideo).toHaveBeenCalledWith(f)
  })
})

describe('useFileDrop', () => {
  function Target(props: Parameters<typeof useFileDrop>[0]) {
    const { over, dropProps, input, open } = useFileDrop(props)
    return createElement('div', { ...dropProps, 'data-testid': 'zone', 'data-over': String(over) }, createElement('button', { type: 'button', onClick: open }, 'Choose'), input)
  }
  function mount(props: Partial<Parameters<typeof useFileDrop>[0]> = {}) {
    const onFiles = vi.fn()
    render(createElement(Target, { accept: 'image/*', onFiles, ...props }))
    return { onFiles, zone: screen.getByTestId('zone') }
  }
  const drop = (zone: HTMLElement, files: File[]) => fireEvent.drop(zone, { dataTransfer: { files, types: ['Files'] } })

  it('does nothing for a drop with no files, and clears the outline', () => {
    const { onFiles, zone } = mount({ multiple: true })
    fireEvent.dragOver(zone, { dataTransfer: { files: [], types: ['Files'] } })
    expect(zone.dataset.over).toBe('true')
    drop(zone, [])
    expect(onFiles).not.toHaveBeenCalled()
    expect(zone.dataset.over).toBe('false')
  })

  it('does nothing when the filter leaves no dropped file', () => {
    const { onFiles, zone } = mount({ dropFilter: (f) => f.type.startsWith('video/') })
    drop(zone, [image('a.png')])
    expect(onFiles).not.toHaveBeenCalled()
  })

  it('takes only the first file without multiple, from a drop and from the picker', () => {
    const { onFiles, zone } = mount()
    const [a, b] = [image('a.png'), image('b.png')]
    drop(zone, [a, b])
    expect(onFiles).toHaveBeenLastCalledWith([a])
    choose(fileInput(), [b, a])
    expect(onFiles).toHaveBeenLastCalledWith([b])
    expect(fileInput().multiple).toBe(false)
  })

  it('takes the first file the filter accepts', () => {
    const { onFiles, zone } = mount({ dropFilter: (f) => f.type.startsWith('video/') })
    const v = video('v.mp4')
    drop(zone, [image('a.png'), v])
    expect(onFiles).toHaveBeenCalledWith([v])
  })

  it('takes every file with multiple', () => {
    const { onFiles, zone } = mount({ multiple: true })
    const files = [image('a.png'), image('b.png')]
    drop(zone, files)
    expect(onFiles).toHaveBeenCalledWith(files)
    expect(fileInput().multiple).toBe(true)
  })

  it('can choose the same file twice in a row, and ignores a picker closed with nothing', () => {
    const { onFiles } = mount()
    const input = fileInput()
    const a = image('a.png')
    choose(input, [a])
    expect(input.value).toBe('')
    choose(input, [a])
    choose(input, [])
    expect(onFiles).toHaveBeenCalledTimes(2)
  })

  it('lets a drop reach the page-wide handler unless told to stop it', () => {
    const pageDrop = vi.fn()
    window.addEventListener('drop', pageDrop)
    try {
      drop(mount().zone, [image('a.png')])
      expect(pageDrop).toHaveBeenCalledTimes(1)
      cleanup()
      drop(mount({ stopPropagation: true }).zone, [image('a.png')])
      expect(pageDrop).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener('drop', pageDrop)
    }
  })

  it('opens the picker from open()', () => {
    mount()
    const click = vi.spyOn(fileInput(), 'click').mockImplementation(() => {})
    screen.getByRole('button', { name: 'Choose' }).click()
    expect(click).toHaveBeenCalled()
  })
})
