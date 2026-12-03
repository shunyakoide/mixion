import { useId, useState } from 'react'
import { runScanWithoutPaper, useDemoStore } from '../../app/demo'
import { describeDemoStep, describeProblem } from '../../app/describe'
import { useScanStore } from '../../app/scanStore'
import { useAppStore } from '../../app/store'
import { Button } from '../../components/ui/Button'
import { Scan, Spinner } from '../../components/ui/icons'
import { useT } from '../../i18n'
import { useFileDrop } from '../shared/useFileDrop'
import { SettingsBar } from './SettingsBar'

/** First screen of Scan: one big drop target and the three things that happen next. */
export function ScanEmpty() {
  const { importScans, importing, importError } = useScanStore()
  const hasVideo = useAppStore((s) => s.info !== null)
  const demo = useDemoStore()
  const t = useT()
  const { over, dropProps, input, open } = useFileDrop({ accept: 'image/*,.jpg,.jpeg,.png', multiple: true, onFiles: (files) => void importScans(files) })
  const [showNotes, setShowNotes] = useState(false)
  const [manual, setManual] = useState(false)
  const notesId = useId()
  const manualId = useId()

  return (
    <div className="mx-auto max-w-2xl pt-4 sm:pt-8">
      <h1 className="text-[32px] font-semibold leading-9 tracking-[-0.03em]">{t.scan.emptyTitle}</h1>
      <p className="mt-3 max-w-[60ch] text-pretty text-sm leading-[22px] text-ink-2">{t.scan.emptyIntro}</p>

      <div
        {...dropProps}
        className={['mt-8 flex min-h-[300px] flex-col items-center justify-center rounded-3xl bg-surface px-6 py-12 text-center transition-shadow', over ? 'shadow-[inset_0_0_0_2px_#0e0e0e]' : ''].join(' ')}
      >
        {importing ? <Spinner size={28} className="text-ink-3" /> : <Scan size={28} className="text-ink-3" />}
        <div className="mt-4 text-lg font-semibold">{over ? t.scan.dropToImport : t.scan.dropScans}</div>
        <div className="mt-1 text-sm text-ink-2">{t.scan.multipleFiles}</div>
        <Button size="lg" className="mt-6 min-w-48" onClick={open} disabled={importing}>
          {t.common.chooseFile}
        </Button>
        {input}
        {importError && <p className="mt-3 text-sm text-danger">{describeProblem(importError, t)}</p>}
      </div>

      <ol className="mt-6 grid gap-4 sm:grid-cols-3">
        {t.scan.howSteps.map(([title, d], i) => (
          <li key={title} className="rounded-[20px] bg-surface p-5">
            <div className="flex items-center gap-2.5 text-sm font-semibold">
              <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full border border-[#d9d9d5] font-mono text-[11px] text-ink-3">{String(i + 1).padStart(2, '0')}</span>
              {title}
            </div>
            <div className="mt-1.5 text-sm leading-[22px] text-ink-2">{d}</div>
          </li>
        ))}
      </ol>

      <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2">
        {/* These keep their names when opened: aria-expanded says open or closed, so the name saying it too is read twice. */}
        <Button variant="link" aria-expanded={showNotes} aria-controls={notesId} onClick={() => setShowNotes((v) => !v)}>
          {t.scan.drawingNotes}
        </Button>
        <Button variant="link" aria-expanded={manual} aria-controls={manualId} onClick={() => setManual((v) => !v)}>
          {t.scan.manualOpen}
        </Button>
        {hasVideo && (
          <Button
            variant="link"
            // While the sample runs this shows its step, so it stays readable: 70%, not the usual disabled 35%.
            className="flex items-center gap-2 disabled:no-underline disabled:opacity-70!"
            onClick={() => void runScanWithoutPaper()} disabled={demo.running || importing}
          >
            {demo.running ? (
              <>
                <Spinner size={14} /> {demo.label && describeDemoStep(demo.label, t)}
              </>
            ) : (
              t.scan.tryWithoutPaper
            )}
          </Button>
        )}
      </div>
      {demo.error && <p className="mt-2 text-sm text-danger">{describeProblem(demo.error, t)}</p>}
      {showNotes && (
        <ul id={notesId} className="mt-3 space-y-1.5 text-sm leading-[22px] text-ink-2">
          {t.print.drawNotes.map((note) => (
            <li key={note} className="flex gap-2">
              <span className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-ink-3" aria-hidden />
              <span>{note}</span>
            </li>
          ))}
        </ul>
      )}
      {manual && (
        <div id={manualId} className="mt-3">
          <SettingsBar />
        </div>
      )}
    </div>
  )
}
