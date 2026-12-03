import { announce } from '../components/ui/announce'
import { t } from '../i18n'
import { describeExportNote, useAnimateStore } from './animateStore'
import { useDemoStore } from './demo'
import { describeQrNote, useScanStore } from './scanStore'
import { useAppStore } from './store'

/** Calls `say` with `next` when it is set and differs from `prev`. */
function onNew<T>(next: T | null | undefined, prev: T | null | undefined, say: (v: T) => void): void {
  if (next != null && next !== prev) say(next)
}

const alert = (text: string) => announce(text, 'alert')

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
      onNew(s.progress?.label, prev.progress?.label, announce)
      if (s.status === 'done' && prev.status !== 'done' && s.lastSaved) announce(t().print.saved(s.lastSaved))
      onNew(s.pdfError, prev.pdfError, alert)
      onNew(s.loadError, prev.loadError, alert)
      onNew(s.frameError, prev.frameError, alert)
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
      else if (!s.importing && prev.importing) {
        const count = (status: string) => s.scans.filter((x) => x.status === status).length
        announce([dict.scan.importDone(count('needs_corners'), count('error')), frames].join(' ').trim())
      } else if (!s.importing && s.outputFrames.size > prev.outputFrames.size) announce(frames)
      onNew(s.importError, prev.importError, alert)
      if (s.skippedDuplicates.length > 0 && s.skippedDuplicates !== prev.skippedDuplicates) announce(dict.scan.duplicateSkipped(s.skippedDuplicates.length))
      // Only the open page shows its error and QR note, so only the open page's are read, when they change while it is open.
      if (s.selectedId !== prev.selectedId) return
      const open = s.scans.find((x) => x.id === s.selectedId)
      const before = prev.scans.find((x) => x.id === s.selectedId)
      if (!open || !before) return
      onNew(open.error, before.error, alert)
      const note = (x: typeof open) => (x.qrNote && x.pageSource !== 'marker' ? describeQrNote(x.qrNote, dict) : null)
      onNew(note(open), note(before), alert)
    }),
  ]
  return () => stops.forEach((stop) => stop())
}
