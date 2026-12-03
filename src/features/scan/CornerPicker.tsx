import { useEffect, useMemo, useRef, useState } from 'react'
import { describeProblem, describeQrNote } from '../../app/describe'
import { useScanStore, type ScanItem } from '../../app/scanStore'
import { cuttable } from '../../app/mergePrepared'
import { checkOrientation } from '../../domain/scan/orientation'
import { RotateCw, X } from '../../components/ui/icons'
import { Button } from '../../components/ui/Button'
import { Tooltip } from '../../components/ui/Tooltip'
import { pageToScanHomography, type Homography } from '../../domain/homography'
import { CORNERS, type Corner, type Layout, type Point } from '../../domain/layout'
import { framesOnPage, framesPerPage } from '../../domain/frameMap'
import type { ProjectSettings } from '../../domain/settings'
import { useT } from '../../i18n'
import { pageDuplicates } from '../../domain/scan/duplicates'
import { applyLabel, cornerNotice } from './cornerNotice'
import { CornerNoticeBand } from './CornerNoticeBand'
import { CornerHandles } from './CornerHandles'
import { drawLoupe, drawScanOverlay, LOUPE, loupePosition } from './scanOverlay'
import { useCornerDrag } from './useCornerDrag'

interface Props {
  scan: ScanItem
  settings: ProjectSettings
  layout: Layout
}

/**
 * Click the four marker centres (TL → TR → BR → BL), drag to adjust, with a
 * loupe and a live overlay of where the frames will be cut.
 */
export function CornerPicker({ scan, settings, layout }: Props) {
  const { setCorner, resetCorners, restoreDetectedCorners, setPage, applyScan, rotateScan, redetectScan, removeScan } = useScanStore()
  const scans = useScanStore((s) => s.scans)
  const outputFrames = useScanStore((s) => s.outputFrames)
  const duplicate = useMemo(() => pageDuplicates(scans, outputFrames, framesPerPage(settings.grid)).get(scan.id) ?? null, [scans, outputFrames, settings.grid, scan.id])
  const t = useT()
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const loupeRef = useRef<HTMLCanvasElement>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const loaded = loadedUrl === scan.url
  const [cssWidth, setCssWidth] = useState(320)
  const [cursor, setCursor] = useState<Point | null>(null)
  /** Positions before each drag or keyboard move, newest last. Shared by pointer and keyboard; cleared when the scan changes (component is keyed by scan id). */
  const [undo, setUndo] = useState<{ corner: Corner; point: Point }[]>([])
  const pushUndo = (corner: Corner, point: Point) => setUndo((u) => [...u.slice(-19), { corner, point }])

  // Load the scan image.
  useEffect(() => {
    const img = new Image()
    img.onload = () => {
      imgRef.current = img
      setLoadedUrl(scan.url)
    }
    img.src = scan.url
    return () => {
      imgRef.current = null
    }
  }, [scan.url])

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver((es) => setCssWidth(Math.max(200, Math.floor(es[0].contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const scale = scan.width ? cssWidth / scan.width : 1 // css px per scan px
  const cssHeight = scan.height * scale
  const complete = CORNERS.every((c) => scan.corners[c] !== undefined)
  const drag = useCornerDrag({ scan, scale, cursor, setCursor, setCorner, pushUndo })
  // Only worth warning while corners still have to be clicked: a detected set already knows where the page is.
  const orientation = scan.status === 'needs_corners' && scan.width > 0 ? checkOrientation(scan, scan.qrRect, layout) : { kind: 'ok' as const }
  const notice = cornerNotice(scan, orientation, drag.qrHint)

  // Memoised: it is a dependency of the canvas effects, and a fresh object per render would redraw the full-resolution scan on every cursor move.
  const homography = useMemo<Homography | null>(() => {
    if (!complete) return null
    try {
      return pageToScanHomography(layout, scan.corners as Record<Corner, Point>)
    } catch {
      return null
    }
  }, [complete, layout, scan.corners])

  // Draw the main canvas.
  useEffect(() => {
    const canvas = canvasRef.current
    const img = imgRef.current
    if (!canvas || !img || !loaded) return
    const frames = homography ? framesOnPage(scan.page ?? 1, framesPerPage(settings.grid), settings.frameCount) : []
    drawScanOverlay(canvas, { img, cssWidth, cssHeight, scale, corners: scan.corners, homography, layout, frames })
  }, [loaded, cssWidth, cssHeight, scale, scan.corners, scan.page, homography, layout, settings])

  // Draw the loupe.
  useEffect(() => {
    const loupe = loupeRef.current
    const img = imgRef.current
    if (!loupe || !img || !loaded) return
    drawLoupe(loupe, img, cursor)
  }, [cursor, loaded])

  const undoLast = () => {
    const last = undo[undo.length - 1]
    if (!last) return
    setCorner(scan.id, last.corner, last.point)
    setUndo((u) => u.slice(0, -1))
  }

  const busy = scan.status === 'applying'
  const canApply = cuttable(scan) && !busy
  const detectedDiffers = CORNERS.some((c) => {
    const a = scan.corners[c]
    const d = scan.detectedCorners[c]
    return (a === undefined) !== (d === undefined) || (a && d && (a.x !== d.x || a.y !== d.y))
  })

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="min-w-0 truncate font-mono text-[13px]" title={scan.name}>{scan.name}</span>
        <label className="flex items-center gap-2 text-[13px] text-ink-2">
          {t.scan.page}
          <select
            value={scan.page ?? ''}
            onChange={(e) => setPage(scan.id, e.target.value === '' ? null : Number(e.target.value))}
            className="h-8 rounded-full bg-surface px-3 font-mono text-xs text-ink"
            disabled={busy}
          >
            <option value="">—</option>
            {Array.from({ length: settings.pageCount }, (_, i) => i + 1).map((p) => (
              <option key={p} value={p}>
                {p} / {settings.pageCount}
              </option>
            ))}
          </select>
          {scan.pageSource === 'qr' && <span className="font-mono text-xs text-ink-3">QR</span>}
          {scan.pageSource === 'marker' && <span className="font-mono text-xs text-ink-3">{t.scan.markerSource}</span>}
          {scan.pageSource === 'order' && <span className="text-xs text-warn-ink">{t.scan.orderSource}</span>}
        </label>
        {scan.qrNote && <span className={['text-xs', scan.pageSource === 'marker' ? 'text-ink-3' : 'text-warn-ink'].join(' ')}>{describeQrNote(scan.qrNote, t)}</span>}
        {(scan.qrNote?.kind === 'otherProject' || scan.qrNote?.kind === 'otherPrint') && (
          <button
            type="button"
            onClick={() => removeScan(scan.id)}
            disabled={busy}
            className="flex h-7 items-center gap-1 rounded-full bg-surface px-2.5 text-xs text-ink transition-colors hover:bg-rule disabled:opacity-35"
          >
            <X size={12} />
            {t.scan.remove}
          </button>
        )}
        <span className="ml-auto flex items-center gap-2">
          {scan.rotation !== 0 && <span className="font-mono text-xs text-ink-3">{t.scan.rotated(scan.rotation)}</span>}
          <button
            type="button"
            onClick={() => void rotateScan(scan.id)}
            disabled={busy}
            className="flex h-8 items-center gap-1.5 rounded-full bg-surface px-3 text-[13px] text-ink transition-colors hover:bg-rule disabled:opacity-35"
          >
            <RotateCw size={14} />
            {t.scan.rotate}
          </button>
        </span>
      </div>

      {duplicate && (
        <div className="flex items-center gap-3 rounded-[14px] bg-warn/10 px-3.5 py-2.5 text-[13px] text-ink" role="status">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-warn-ink font-mono text-xs font-semibold text-white">!</span>
          <span className="min-w-0 flex-1">{t.scan.duplicatePageNote(duplicate.page, duplicate.others.join(', '))}</span>
          <span className={['shrink-0 rounded-full px-2.5 py-1 text-xs font-medium', duplicate.inUse ? 'bg-ink text-white' : 'bg-white text-ink-2'].join(' ')}>
            {duplicate.inUse ? t.scan.duplicateInUse : t.scan.duplicateUnused}
          </span>
        </div>
      )}

      <CornerNoticeBand notice={notice} scan={scan} settings={settings} busy={busy} onRotate={() => void rotateScan(scan.id)} />

      <div ref={wrapRef} className="relative overflow-hidden rounded-2xl">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={t.scan.scanImage(scan.name)}
          {...drag.handlers}
          className={['block w-full max-w-full touch-none bg-surface', drag.cursorClass].join(' ')}
          style={{ height: cssHeight }}
        />
        {loaded && <CornerHandles scan={scan} layout={layout} scale={scale} busy={busy} setCursor={setCursor} setCorner={setCorner} pushUndo={pushUndo} />}
        <canvas ref={loupeRef} className="pointer-events-none absolute rounded-xl bg-white shadow-page ring-1 ring-white" style={{ width: LOUPE.size, height: LOUPE.size, ...(cursor ? loupePosition(cursor, scale, cssWidth, cssHeight) : {}) }} hidden={cursor === null} />
        {!loaded && <div className="absolute inset-0 flex items-center justify-center text-sm text-ink-3">{t.common.loading}</div>}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <Button id="apply-scan" onClick={() => void applyScan(scan.id)} disabled={!canApply}>
          {t.scan[applyLabel(scan.status)]}
        </Button>
        {undo.length > 0 && (
          <Tooltip content={t.scan.undoTitle}>
            <Button variant="ghost" onClick={undoLast} disabled={busy}>
              {t.scan.undo}
            </Button>
          </Tooltip>
        )}
        {Object.keys(scan.detectedCorners).length > 0 && detectedDiffers && (
          <Button variant="ghost" onClick={() => { restoreDetectedCorners(scan.id); setUndo([]) }} disabled={busy}>
            {t.scan.restoreDetected}
          </Button>
        )}
        <Button variant="secondary" onClick={() => { void redetectScan(scan.id); setUndo([]) }} disabled={busy}>
          {t.scan.redetect}
        </Button>
        <Button variant="ghost" onClick={() => { resetCorners(scan.id); setUndo([]) }} disabled={busy || Object.keys(scan.corners).length === 0}>
          {t.scan.resetCorners}
        </Button>
        {scan.status === 'applied' && <span className="text-[13px] text-ink-2">{t.scan.cutDone}</span>}
        {scan.error && <span className="text-[13px] text-danger">{describeProblem(scan.error, t)}</span>}
      </div>
    </div>
  )
}
