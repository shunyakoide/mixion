import { describe, expect, it } from 'vitest'
import { describeProblem } from '../src/app/describe'
import { problemOf, ProblemError, type Problem } from '../src/app/problem'
import { describeAudioNote, describeMediaError } from '../src/i18n'
import { en } from '../src/i18n/en'
import { ja } from '../src/i18n/ja'
import { MediaError, type MediaErrorInfo } from '../src/lib/errors'

type Tree = Record<string, unknown>

/** Every key present in one dictionary, with the type of its leaf, so the two can be compared. */
function shape(node: unknown, prefix = ''): string[] {
  if (Array.isArray(node)) return [`${prefix}:array(${node.length})`]
  if (typeof node === 'function') return [`${prefix}:fn(${node.length})`]
  if (node && typeof node === 'object') return Object.entries(node as Tree).flatMap(([k, v]) => shape(v, prefix ? `${prefix}.${k}` : k))
  return [`${prefix}:${typeof node}`]
}

describe('translations', () => {
  it('ja has exactly the keys, arities and array lengths of en', () => {
    expect(shape(ja).sort()).toEqual(shape(en).sort())
  })
  it('no leaf is empty', () => {
    const leaves = (node: unknown): unknown[] =>
      Array.isArray(node) ? node.flatMap(leaves) : node && typeof node === 'object' ? Object.values(node as Tree).flatMap(leaves) : [node]
    for (const d of [en, ja]) for (const v of leaves(d)) if (typeof v === 'string') expect(v.trim()).not.toBe('')
  })
})

describe('describeMediaError', () => {
  const infos: MediaErrorInfo[] = [
    { code: 'cannotLoadImage', name: 'page-01.jpg' },
    { code: 'noVideoTrackInFile' },
    { code: 'noVideoTrack' },
    { code: 'cannotDecodeCodec', codec: 'av01' },
    { code: 'cannotDecodeCodec', codec: null },
    { code: 'frameFailed', at: 1.5 },
    { code: 'noFrames' },
    { code: 'cannotEncodeH264' },
    { code: 'mp4Failed' },
  ]
  it('renders every lib error code in both languages, never the code itself', () => {
    for (const dict of [en, ja]) {
      for (const info of infos) {
        const text = describeMediaError(info, dict)
        expect(text.trim()).not.toBe('')
        expect(text).not.toBe(info.code)
      }
    }
  })
  it('carries the detail into the message', () => {
    expect(describeMediaError({ code: 'cannotLoadImage', name: 'page-01.jpg' }, en)).toContain('page-01.jpg')
    expect(describeMediaError({ code: 'cannotDecodeCodec', codec: 'av01' }, ja)).toContain('av01')
    expect(describeMediaError({ code: 'frameFailed', at: 1.5 }, en)).toContain('1.5')
  })
  it('names every audio note', () => {
    for (const note of ['noAudioTrack', 'unknownAudioCodec', 'noAudioPackets'] as const) {
      expect(describeAudioNote(note, en)).not.toBe(note)
      expect(describeAudioNote(note, ja)).not.toBe(note)
    }
  })
})

describe('problemOf and describeProblem', () => {
  it("keeps lib's and the app's codes, and other errors' own text", () => {
    expect(problemOf(new MediaError({ code: 'noFrames' }))).toEqual({ code: 'noFrames' })
    expect(problemOf(new ProblemError({ code: 'sampleLoadFailed', status: 404 }))).toEqual({ code: 'sampleLoadFailed', status: 404 })
    expect(problemOf(new Error('canvas context unavailable'))).toEqual({ code: 'message', message: 'canvas context unavailable' })
    expect(problemOf('boom')).toEqual({ code: 'message', message: 'boom' })
  })
  it('recognises a code chunk that could not be fetched, in each browser\'s wording', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: https://example.com/assets/decode-x.js',
      'error loading dynamically imported module: https://example.com/assets/decode-x.js',
      'Importing a module script failed.',
      'Unable to preload CSS for https://example.com/assets/x.css',
    ]) {
      expect(problemOf(new TypeError(message))).toEqual({ code: 'chunkLoadFailed' })
    }
  })
  it('words the same problem in the language asked for', () => {
    const problems: [Problem, (d: typeof en) => string][] = [
      [{ code: 'cannotDecode', codec: 'av01' }, (d) => d.app.cannotDecode('av01')],
      [{ code: 'chooseImages' }, (d) => d.scan.errChooseImages],
      [{ code: 'badCorners', cause: { code: 'noFrames' } }, (d) => d.scan.errBadCorners(d.errors.noFrames)],
      [{ code: 'sampleLoadFailed', status: 404 }, (d) => d.demo.sampleLoadFailed(404)],
      [{ code: 'loadVideoFirst' }, (d) => d.demo.loadVideoFirst],
      [{ code: 'chunkLoadFailed' }, (d) => d.app.chunkLoadFailed],
      [{ code: 'frameFailed', at: 1.5 }, (d) => d.errors.frameFailed(1.5)],
    ]
    for (const [p, words] of problems) {
      expect(describeProblem(p, en)).toBe(words(en))
      expect(describeProblem(p, ja)).toBe(words(ja))
      expect(words(en)).not.toBe(words(ja))
    }
    expect(describeProblem({ code: 'message', message: 'boom' }, ja)).toBe('boom')
  })
})

describe('the Japanese font in index.html', () => {
  it('uses the storage key and stylesheet the app uses, so the app does not add a second link', async () => {
    const { readFile } = await import('node:fs/promises')
    const [html, i18n] = await Promise.all([readFile('index.html', 'utf8'), readFile('src/i18n/index.ts', 'utf8')])
    const key = /const STORAGE_KEY = '([^']+)'/.exec(i18n)![1]
    const css = /const JA_FONT_CSS = '([^']+)'/.exec(i18n)![1]
    expect(html).toContain(`localStorage.getItem('${key}') === 'ja'`)
    expect(html).toContain(`'${css}'`)
  })
})
