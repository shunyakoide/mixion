/** The sentences a screen picks from a few cases: one test per case, so a swapped branch shows. */
import { describe, expect, it } from 'vitest'
import { framesSentence } from '../src/app/announcements'
import { describeOriginal, describeSettingsProblem } from '../src/app/describe'
import { GRID_PRESETS } from '../src/domain/layout'
import { createProjectSettings, MAX_PAGES } from '../src/domain/settings'
import { en } from '../src/i18n/en'

describe('describeSettingsProblem', () => {
  it('says the video makes too many pages', () => {
    expect(describeSettingsProblem('tooManyPages', en)).toBe(en.settings.tooManyPages(MAX_PAGES))
  })
  it('says the video is too short', () => {
    expect(describeSettingsProblem('tooShort', en)).toBe(en.settings.tooShort)
  })
  it('asks for a video when there is no problem to name', () => {
    expect(describeSettingsProblem(null, en)).toBe(en.settings.loadVideoFirst)
  })
})

describe('describeOriginal', () => {
  const video = { canDecodeVideo: true, hasAudio: true }
  it('counts the frames being filled in, whatever the video holds', () => {
    expect(describeOriginal({ canDecodeVideo: false, hasAudio: false }, { done: 2, total: 5 }, en)).toBe(en.animate.filling(2, 5))
  })
  it('says only the audio is used when the video track cannot be decoded', () => {
    expect(describeOriginal({ canDecodeVideo: false, hasAudio: true }, null, en)).toBe(en.animate.audioOnly)
  })
  it('says the video has sound', () => {
    expect(describeOriginal(video, null, en)).toBe(en.common.withAudio)
  })
  it('says the video has no sound', () => {
    expect(describeOriginal({ ...video, hasAudio: false }, null, en)).toBe(en.common.noAudio)
  })
})

describe('framesSentence', () => {
  const settings = createProjectSettings({ projectId: 'test', fps: 8, grid: GRID_PRESETS['2x2'], dims: { width: 640, height: 360 }, duration: 1 })
  const frames = (n: number) => new Map(Array.from({ length: n }, (_, i) => [i + 1, { blob: new Blob([]), source: 'scan' as const }]))
  it('says nothing without settings', () => {
    expect(framesSentence({ settings: null, outputFrames: frames(3) }, en)).toBe('')
  })
  it('says nothing before any frame is cut', () => {
    expect(framesSentence({ settings, outputFrames: frames(0) }, en)).toBe('')
  })
  it('counts the frames cut so far', () => {
    expect(framesSentence({ settings, outputFrames: frames(3) }, en)).toBe(en.scan.partialDone(3, settings.frameCount))
  })
  it('says every frame is cut', () => {
    expect(framesSentence({ settings, outputFrames: frames(settings.frameCount) }, en)).toBe(en.scan.allDone(settings.frameCount))
  })
})
