import { announce } from '../components/ui/announce'
import { t } from '../i18n'
import { useAnimateStore } from './animateStore'
import { useDemoStore } from './demo'
import { describeExportNote, describeProblem, describeQrNote } from './describe'
import type { Problem } from './problem'
import { useScanStore } from './scanStore'
import { useAppStore } from './store'

/** Calls `say` with `next` when it is set and differs from `prev`. */
function onNew<T>(next: T | null | undefined, prev: T | null | undefined, say: (v: T) => void): void {
  if (next != null && next !== prev) say(next)
}

const alert = (p: Problem) => announce(describeProblem(p), 'alert')

/**
 * Sends the start and end of each long task, and every error, to the screen
 * reader through the Announcer. The progress in between is left to the
 * progress bars, so nothing is read more than once per step. Returns the
 * function that stops listening.
 */
export function watchAnnouncements(): () => void {
  const stops = [
    useAppStore.subscribe((s, prev) => {
      // Each phase of a PDF or PNG save (extracting, building or rendering) once, not every page.
      onNew(s.progress?.phase, prev.progress?.phase, (phase) => announce(t().app[phase]))
      if (s.status === 'done' && prev.status !== 'done' && s.lastSaved) announce(t().print.saved(s.lastSaved))
      onNew(s.pdfError, prev.pdfError, alert)
      onNew(s.loadError, prev.loadError, alert)
      // Every visible page and preview chunk asks for frames, so one bad clip fails many times with the same error: read it once.
      const frameText = (p: Problem | null) => (p ? describeProblem(p) : null)
      onNew(frameText(s.frameError), frameText(prev.frameError), (text) => announce(text, 'alert'))
    }),
    useDemoStore.subscribe((s, prev) => onNew(s.error, prev.error, alert)),
    useAnimateStore.subscribe((s, prev) => {
      if (s.exporting && !prev.exporting) announce(t().animate.exporting(s.exporting.kind.toUpperCase()))
      onNew(s.exportNote, prev.exportNote, (note) => announce(describeExportNote(note)))
      onNew(s.exportError, prev.exportError, alert)
      onNew(s.originalError, prev.originalError, alert)
    }),
    useScanStore.subscribe((s, prev) => {
      const dict = t()
      const frames = !s.settings || s.outputFrames.size === 0 ? '' : s.outputFrames.size >= s.settings.frameCount ? dict.scan.allDone(s.settings.frameCount) : dict.scan.partialDone(s.outputFrames.size, s.settings.frameCount)
      if (s.importing && !prev.importing) announce(dict.scan.importStarted)
      // `reset` (Start over) also clears `importing`, with the list emptied: that is not a finished import.
      else if (!s.importing && prev.importing && s.scans.length > 0) {
        const count = (status: string) => s.scans.filter((x) => x.status === status).length
        const skipped = s.skippedDuplicates.length > 0 ? dict.scan.duplicateSkipped(s.skippedDuplicates.length) : ''
        // One sentence for the whole import, so nothing said during it is cut off by what follows.
        announce([dict.scan.importDone(count('needs_corners'), count('error')), skipped, frames].filter(Boolean).join(' '))
      } else if (!s.importing && s.outputFrames.size > prev.outputFrames.size) announce(frames)
      onNew(s.importError, prev.importError, alert)
      // Only the open page shows its error and QR note, so only the open page's are read, when they change; opening a page reads nothing.
      const open = s.scans.find((x) => x.id === s.selectedId)
      const before = prev.scans.find((x) => x.id === s.selectedId)
      if (!open || !before) return
      onNew(open.error, before.error, alert)
      const note = (x: typeof open) => (x.qrNote && x.pageSource !== 'marker' ? describeQrNote(x.qrNote, dict) : null)
      onNew(note(open), note(before), (text) => announce(text, 'alert'))
    }),
  ]
  return () => stops.forEach((stop) => stop())
}
