import { useEffect, useRef, useState } from 'react'
import { loadSampleOnOpen, runDemo, useDemoStore } from '../../app/demo'
import { describeDemoStep, describeProblem } from '../../app/describe'
import { deriveSettings, useAppStore } from '../../app/store'
import { Button } from '../../components/ui/Button'
import { ArrowRight, Check, ChevronRight, Download, Pencil, Printer, Scan, Spinner } from '../../components/ui/icons'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { useT } from '../../i18n'
import { FpsPreview } from './FpsPreview'
import { PagePreview } from './PagePreview'
import { SettingsPanel } from './SettingsPanel'
import { VideoDrop } from './VideoDrop'

export function PrintStep() {
  const { info, fps, gridKey, projectId, status, progress, pdfError, lastSaved, savedKind, createPdf, createPngPages, cancelPrint, setStep, file } = useAppStore()
  const demo = useDemoStore()
  const t = useT()
  const settings = deriveSettings({ info, fps, gridKey, projectId })
  const busy = status === 'extracting' || status === 'building' || status === 'saving'
  /** The save button that started the running save: Cancel disappears once pressed, so focus goes back here. Empty after leaving Print mid-save. */
  const startedBy = useRef<HTMLButtonElement | null>(null)
  /** The sample loads a video part way through: keep this screen, and the pressed button with its focus, until the demo moves on to Scan. */
  const [demoStarted, setDemoStarted] = useState(false)
  /** Counts presses of Try the sample, so a run stopped by Start over does not drop the mark a newer run set. */
  const demoRuns = useRef(0)

  // ?sample opens the app with the sample clip already loaded.
  useEffect(() => {
    if (file || !new URLSearchParams(location.search).has('sample')) return
    void loadSampleOnOpen().catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!file || demoStarted) {
    return (
      <div className="mx-auto max-w-2xl pt-4 sm:pt-8">
        {/* auto-phrase keeps Japanese words such as ミックスドメディア whole when the heading wraps; balance avoids a short last line. */}
        <h1 className="text-[32px] font-semibold leading-9 tracking-[-0.03em] [word-break:auto-phrase] text-balance">{t.print.title}</h1>
        <FlowSteps steps={t.print.flow} label={t.print.flowLabel} />
        <div className="mt-10">
          <h2 className="mb-3 text-[15px] font-semibold">{t.print.startLabel}</h2>
          <VideoDrop />
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col rounded-[20px] bg-surface p-5">
            <div className="text-[15px] font-semibold">{t.print.haveDrawnTitle}</div>
            <div className="mt-1 flex-1 text-sm leading-[22px] text-ink-2">{t.print.haveDrawnBody}</div>
            <Button variant="secondary" className="mt-4 self-start" onClick={() => setStep('scan')}>
              <Scan size={16} /> {t.print.importScans}
            </Button>
          </div>
          <div className="flex flex-col rounded-[20px] bg-surface p-5">
            <div className="text-[15px] font-semibold">{t.print.tryTitle}</div>
            <div className="mt-1 flex-1 text-sm leading-[22px] text-ink-2">{t.print.tryBody}</div>
            <Button variant="secondary" className="mt-4 self-start" onClick={() => { if (demo.running) return; const n = ++demoRuns.current; setDemoStarted(true); void runDemo().finally(() => { if (demoRuns.current === n) setDemoStarted(false) }) }} aria-disabled={demo.running}>
              {demo.running ? (
                <>
                  <Spinner /> {demo.label && describeDemoStep(demo.label, t)}
                </>
              ) : (
                t.print.trySample
              )}
            </Button>
            {demo.error && <p className="mt-2 text-sm text-danger">{describeProblem(demo.error, t)}</p>}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[360px_minmax(0,1fr)] lg:gap-10">
      <div className="flex flex-col gap-8 lg:sticky lg:top-[84px] lg:gap-9">
        <div>
          <h1 className="text-[32px] font-semibold leading-9 tracking-[-0.03em]">{t.print.loadedTitle}</h1>
          <p className="mt-2.5 text-sm leading-[22px] text-ink-2">{t.print.loadedIntro}</p>
        </div>
        <VideoDrop />
        <SettingsPanel />
        <div className="flex flex-col gap-2.5">
          <Button id="create-pdf" size="lg" onClick={(e) => { if (!busy) startedBy.current = e.currentTarget; void createPdf() }} disabled={!settings} aria-disabled={busy} className="w-full">
            {busy ? (
              <>
                <Spinner /> {progress ? t.app[progress.phase] : t.print.saving}
              </>
            ) : (
              <>
                {status === 'done' && savedKind === 'pdf' ? t.print.savePdfAgain : t.print.savePdf}
                <ArrowRight size={16} />
              </>
            )}
          </Button>
          {busy && progress ? (
            <div className="flex items-center gap-3">
              <ProgressBar className="min-w-0 flex-1" aria-label={t.app[progress.phase]} value={progress.done} max={progress.total} />
              <Button variant="link" className="shrink-0" onClick={() => { cancelPrint(); (startedBy.current ?? document.getElementById('create-pdf'))?.focus() }}>
                {t.common.cancel}
              </Button>
            </div>
          ) : (
            <p className="text-center text-xs leading-[18px] text-ink-3">{t.print.afterSave}</p>
          )}
          {pdfError && <p className="text-sm text-danger">{describeProblem(pdfError, t)}</p>}
          <Button
            variant="link"
            className="mt-1 self-center"
            onClick={(e) => { if (!busy) startedBy.current = e.currentTarget; void createPngPages() }}
            disabled={!settings}
            aria-disabled={busy}
          >
            {t.print.savePng}
          </Button>
          {!(status === 'done' && lastSaved) && (
            <Button variant="link" className="self-center" onClick={() => setStep('scan')}>
              {t.print.goScanEarly}
            </Button>
          )}
        </div>

        {status === 'done' && lastSaved && (
          <div className="rounded-[20px] bg-surface p-5">
            <div className="flex items-center gap-2 font-semibold">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-white">
                <Check size={12} strokeWidth={3} />
              </span>
              <span className="truncate">{t.print.saved(lastSaved)}</span>
            </div>
            <div className="mt-4 text-[13px] font-semibold tracking-[0.02em]">{savedKind === 'png' ? t.print.whenDigital : t.print.whenDrawing}</div>
            <ul className="mt-2 space-y-1.5 text-sm leading-[22px] text-ink-2">
              {(savedKind === 'png' ? t.print.digitalNotes : t.print.drawNotes).map((note) => (
                <li key={note} className="flex gap-2">
                  <span className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-ink-3" aria-hidden />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
            <Button className="mt-5 w-full" onClick={() => setStep('scan')}>
              {t.print.goScan} <ArrowRight size={16} />
            </Button>
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-6">
        {settings && <FpsPreview settings={settings} />}
        <PagePreview />
      </div>
    </div>
  )
}

const FLOW_ICONS = [Printer, Pencil, Scan, Download]

function FlowSteps({ steps, label }: { steps: string[]; label: string }) {
  // role="list": Safari drops list semantics from an <ol> with list-style: none.
  return (
    <ol role="list" aria-label={label} className="mt-6 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
      {steps.map((step, i) => {
        const Icon = FLOW_ICONS[i]
        return (
          <li key={step} className="relative flex flex-col items-center gap-2 text-center">
            {/* Centred in the 16px gap between columns. */}
            {i > 0 && <ChevronRight size={16} className="absolute -left-2 top-4 hidden -translate-x-1/2 text-ink-3 sm:block" />}
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-rule-3 text-ink">
              <Icon size={22} strokeWidth={1.75} />
            </span>
            <span className="text-[13px] leading-[18px] text-ink-2">{step}</span>
          </li>
        )
      })}
    </ol>
  )
}
