import { MAX_PAGES, type SettingsProblem } from '../domain/settings'
import { describeAudioNote, describeMediaError, t, type Dict } from '../i18n'
import type { VideoInfo } from '../lib/video/decode'
import type { ExportNote } from './animateStore'
import type { DemoStep } from './demo'
import type { Problem } from './problem'
import type { QrNote } from './scanStore'

/**
 * The words for what the stores keep as codes. The stores do not import i18n;
 * a screen calls these with `useT()` while it renders, so a language switch
 * also changes the messages already on screen.
 */

/** The message for a failure the stores recorded. */
export function describeProblem(p: Problem, dict: Dict = t()): string {
  switch (p.code) {
    case 'message':
      return p.message
    case 'cannotDecode':
      return dict.app.cannotDecode(p.codec)
    case 'chooseImages':
      return dict.scan.errChooseImages
    case 'badCorners':
      return dict.scan.errBadCorners(describeProblem(p.cause, dict))
    case 'sampleLoadFailed':
      return dict.demo.sampleLoadFailed(p.status)
    case 'loadVideoFirst':
      return dict.demo.loadVideoFirst
    case 'chunkLoadFailed':
      return dict.app.chunkLoadFailed
    default:
      return describeMediaError(p, dict)
  }
}

/** What the demo says it is doing. */
export function describeDemoStep(s: DemoStep, dict: Dict = t()): string {
  return s.step === 'renderingPage' ? dict.demo.renderingPage(s.page, s.total) : dict.demo[s.step]
}

/** What the QR on a scanned page said, or why it could not be used. */
export function describeQrNote(note: QrNote, dict: Dict = t()): string {
  switch (note.kind) {
    case 'noQr':
      return dict.scan.errNoQr
    case 'notMixion':
      return dict.scan.errNotMixionQr(note.detail)
    case 'otherProject':
      return dict.scan.errOtherProject(note.projectId)
    case 'otherPrint':
      return dict.scan.errOtherPrint
  }
}

/** The sentence for a finished MP4 or GIF export. */
export function describeExportNote(note: ExportNote, dict: Dict = t()): string {
  const mb = (note.bytes / 1024 / 1024).toFixed(1)
  if (note.kind === 'gif') return dict.animate.savedGif(mb)
  return dict.animate.savedMp4(mb, note.audioCopied ? dict.common.withAudio : note.audioNote ? describeAudioNote(note.audioNote, dict) : null)
}

/** Why Print shows no frame and page count: the settings' problem, or no video yet when there is none. */
export function describeSettingsProblem(problem: SettingsProblem | null, dict: Dict = t()): string {
  switch (problem) {
    case 'tooManyPages':
      return dict.settings.tooManyPages(MAX_PAGES)
    case 'tooShort':
      return dict.settings.tooShort
    case null:
      return dict.settings.loadVideoFirst
  }
}

/** The line under the source video's name on Animate: the frames being filled in, or what the video holds. */
export function describeOriginal(info: Pick<VideoInfo, 'canDecodeVideo' | 'hasAudio'>, filling: { done: number; total: number } | null, dict: Dict = t()): string {
  if (filling) return dict.animate.filling(filling.done, filling.total)
  if (!info.canDecodeVideo) return dict.animate.audioOnly
  return info.hasAudio ? dict.common.withAudio : dict.common.noAudio
}
