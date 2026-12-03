import { useId, useRef, useState } from 'react'
import { useScanStore } from '../../app/scanStore'
import { Button } from '../../components/ui/Button'
import { GRID_PRESETS, parseGrid, type GridPreset } from '../../domain/layout'
import { FPS_MAX, FPS_MIN, isValidFps, type ProjectSettings } from '../../domain/settings'
import { framesPerPage, pageCount } from '../../domain/frameMap'
import { useT } from '../../i18n'

/** Shows the settings restored from the QR as one pill, or a small form to enter them by hand. */
export function SettingsBar() {
  const { settings, settingsSource, setManualSettings, clearSettings, scans } = useScanStore()
  const [open, setOpen] = useState(false)
  const formId = useId()
  const changeRef = useRef<HTMLButtonElement>(null)
  const t = useT()
  // The form's own buttons go away with it, so focus goes back to the button that opened it.
  const close = () => {
    setOpen(false)
    changeRef.current?.focus()
  }

  if (!settings) return <ManualForm initial={null} onSubmit={setManualSettings} />

  // The pill stays while the form is open, so "Change" keeps focus and says the form is open.
  return (
    <>
      <div className="flex max-w-full flex-wrap items-center gap-x-3.5 gap-y-1.5 whitespace-nowrap rounded-2xl bg-surface py-1.5 pl-4 pr-2 font-mono text-xs text-[#3c3c3a] sm:h-10 sm:flex-nowrap sm:overflow-x-auto sm:rounded-full sm:py-0">
        <span className="font-medium text-ink">{settings.projectId}</span>
        <span>{settings.fps}fps</span>
        <span>{settings.grid.cols}×{settings.grid.rows}</span>
        <span>{settings.frameCount} / {settings.pageCount}p</span>
        <span>{settings.dims.width}×{settings.dims.height}</span>
        <span className="text-ink-3">{settingsSource === 'qr' ? t.scan.fromQr : t.scan.enteredByHand}</span>
        <button ref={changeRef} type="button" aria-expanded={open} aria-controls={formId} className="h-7 rounded-full bg-white px-2.5 font-sans text-xs text-ink transition-colors hover:bg-rule" onClick={() => setOpen((v) => !v)}>
          {t.scan.change}
        </button>
      </div>
      {open && <ManualForm id={formId} initial={settings} onSubmit={(s) => { setManualSettings(s); close() }} onCancel={close} onClear={scans.length === 0 ? () => { clearSettings(); setOpen(false) } : undefined} />}
    </>
  )
}

export function ManualForm({ id, initial, onSubmit, onCancel, onClear }: { id?: string; initial: ProjectSettings | null; onSubmit: (s: ProjectSettings) => void; onCancel?: () => void; onClear?: () => void }) {
  const [fps, setFps] = useState(String(initial?.fps ?? 8))
  const [gridKey, setGridKey] = useState<string>(initial ? `${initial.grid.cols}x${initial.grid.rows}` : '4x3')
  const [frames, setFrames] = useState(String(initial?.frameCount ?? 40))
  const [w, setW] = useState(String(initial?.dims.width ?? 1920))
  const [h, setH] = useState(String(initial?.dims.height ?? 1080))
  const [projectId, setProjectId] = useState(initial?.projectId ?? 'manual')
  const t = useT()

  const grid = parseGrid(gridKey)
  // Why each field is out of range, shown under the form and tied to the field with aria-describedby.
  const errors = {
    fps: isValidFps(Number(fps)) ? null : t.scan.invalidFps(FPS_MIN, FPS_MAX),
    frames: Number(frames) >= 1 ? null : t.scan.atLeast(1),
    w: Number(w) >= 2 ? null : t.scan.atLeast(2),
    h: Number(h) >= 2 ? null : t.scan.atLeast(2),
  }
  const names = { fps: 'fps', frames: t.scan.totalFrames, w: t.scan.widthPx, h: t.scan.heightPx }
  const valid = grid && !Object.values(errors).some(Boolean)
  const check = (key: keyof typeof errors) => (errors[key] ? { 'aria-invalid': true, 'aria-describedby': `manual-${key}-error` } : {})
  const submit = () => {
    if (!valid || !grid) return
    const frameCount = Math.round(Number(frames))
    onSubmit({
      projectId: projectId.trim() || 'manual',
      paper: 'A4',
      fps: Number(fps),
      grid,
      dims: { width: Math.round(Number(w)), height: Math.round(Number(h)) },
      frameCount,
      pageCount: pageCount(frameCount, framesPerPage(grid)),
    })
  }
  const field = 'h-10 w-24 rounded-full bg-white px-4 font-mono text-sm text-ink'
  const label = 'flex flex-col gap-1.5 text-[13px] font-semibold tracking-[0.02em]'

  return (
    <div id={id} className="w-full basis-full rounded-[20px] bg-surface p-5 text-sm">
      <div className="mb-4 text-sm leading-[22px] text-ink-2">{t.scan.manualIntro}</div>
      <div className="flex flex-wrap items-end gap-4">
        <label className={label}>
          fps
          <input {...check('fps')} className={field} type="number" min={FPS_MIN} max={FPS_MAX} value={fps} onChange={(e) => setFps(e.target.value)} />
        </label>
        <label className={label}>
          {t.scan.grid}
          <select className={field} value={gridKey} onChange={(e) => setGridKey(e.target.value)}>
            {(Object.keys(GRID_PRESETS) as GridPreset[]).map((k) => (
              <option key={k} value={k}>
                {k.replace('x', '×')}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          {t.scan.totalFrames}
          <input {...check('frames')} className={field} type="number" min={1} value={frames} onChange={(e) => setFrames(e.target.value)} />
        </label>
        <label className={label}>
          {t.scan.widthPx}
          <input {...check('w')} className={field} type="number" min={2} value={w} onChange={(e) => setW(e.target.value)} />
        </label>
        <label className={label}>
          {t.scan.heightPx}
          <input {...check('h')} className={field} type="number" min={2} value={h} onChange={(e) => setH(e.target.value)} />
        </label>
        <label className={label}>
          {t.scan.projectId}
          <input className={field} value={projectId} onChange={(e) => setProjectId(e.target.value)} />
        </label>
        <Button onClick={submit} disabled={!valid}>
          {t.scan.useSettings}
        </Button>
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            {t.common.cancel}
          </Button>
        )}
        {onClear && (
          <Button variant="ghost" onClick={onClear}>
            {t.common.clear}
          </Button>
        )}
      </div>
      {(Object.keys(errors) as (keyof typeof errors)[]).map((key) =>
        errors[key] ? (
          <p key={key} id={`manual-${key}-error`} className="mt-2 text-[13px] text-danger">
            {names[key]}: {errors[key]}
          </p>
        ) : null,
      )}
    </div>
  )
}
