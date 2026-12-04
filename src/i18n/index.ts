import { create } from 'zustand'
import type { AudioNote, MediaErrorInfo } from '../lib/errors'
import { en, type Dict } from './en'
import { ja } from './ja'

export type Locale = 'en' | 'ja'
export const LOCALES: { id: Locale; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' },
]

export const dicts: Record<Locale, Dict> = { en, ja }
const STORAGE_KEY = 'mixion.locale'

function isLocale(v: unknown): v is Locale {
  return v === 'en' || v === 'ja'
}

/** English unless the user picked a language before; the browser language is not consulted. */
function initialLocale(): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (isLocale(stored)) return stored
  } catch {
    // Storage can be unavailable (private mode, node). English it is.
  }
  return 'en'
}

/** Japanese glyphs are many megabytes, so Google Fonts serves them sliced; fetched only once Japanese is shown, never blocking the first paint. */
const JA_FONT_CSS = 'https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700&display=swap'

function applyToDocument(locale: Locale) {
  if (typeof document === 'undefined') return
  document.documentElement.lang = locale
  if (locale === 'ja' && !document.querySelector(`link[href="${JA_FONT_CSS}"]`)) {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = JA_FONT_CSS
    document.head.append(link)
  }
}

interface LocaleState {
  locale: Locale
  setLocale: (locale: Locale) => void
}

export const useLocaleStore = create<LocaleState>((set) => ({
  locale: initialLocale(),
  setLocale: (locale) => {
    try {
      localStorage.setItem(STORAGE_KEY, locale)
    } catch {
      // Not persisting is fine; the choice lasts for this page.
    }
    applyToDocument(locale)
    set({ locale })
  },
}))

applyToDocument(useLocaleStore.getState().locale)

/** Strings for the current language, for components. */
export function useT(): Dict {
  return dicts[useLocaleStore((s) => s.locale)]
}

/** Strings for the current language, for code outside React (stores, workers, libraries). */
export function t(): Dict {
  return dicts[useLocaleStore.getState().locale]
}

export type { Dict }

/** The message for one of lib's coded errors. */
export function describeMediaError(info: MediaErrorInfo, dict: Dict = t()): string {
  const e = dict.errors
  switch (info.code) {
    case 'cannotLoadImage':
      return e.cannotLoadImage(info.name)
    case 'cannotDecodeCodec':
      return e.cannotDecodeCodec(info.codec)
    case 'frameFailed':
      return e.frameFailed(info.at)
    case 'noVideoTrackInFile':
    case 'noVideoTrack':
    case 'noFrames':
    case 'cannotEncodeH264':
    case 'mp4Failed':
      return e[info.code]
  }
}

/** Why an MP4 export has no audio, in the current language. */
export function describeAudioNote(note: AudioNote, dict: Dict = t()): string {
  return dict.errors[note]
}
