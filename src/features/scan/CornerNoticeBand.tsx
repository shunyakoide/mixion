import type { ScanItem } from '../../app/scanStore'
import { Check, RotateCw } from '../../components/ui/icons'
import { framesOnPage, framesPerPage } from '../../domain/frameMap'
import type { ProjectSettings } from '../../domain/settings'
import { useT } from '../../i18n'
import type { CornerNotice } from './cornerNotice'
import { MarkerGlyph } from './MarkerGlyph'

interface Props {
  notice: CornerNotice
  scan: ScanItem
  settings: ProjectSettings
  busy: boolean
  onRotate: () => void
}

/** The black band above the scan: what to do next, as `cornerNotice` decides. */
export function CornerNoticeBand({ notice: n, scan, settings, busy, onRotate }: Props) {
  const t = useT()
  const content = () => {
    switch (n.kind) {
      case 'turn':
        return (
          <>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-warn-ink font-mono text-xs font-semibold">!</span>
            <span className="min-w-0 flex-1">
              {n.orientation.kind === 'qr_misplaced' ? t.scan.qrMisplaced(t.scan.corners[n.orientation.expected]) : t.scan.aspectMismatch}
            </span>
            <button
              type="button"
              onClick={onRotate}
              disabled={busy}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-white px-3 text-[13px] font-medium text-ink transition-colors hover:bg-surface disabled:opacity-35"
            >
              <RotateCw size={14} />
              {t.scan.rotate}
            </button>
          </>
        )
      case 'inconsistent':
        return (
          <>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-danger font-mono text-xs font-semibold">!</span>
            <span className="min-w-0 flex-1">{t.scan.inconsistent}</span>
          </>
        )
      case 'choosePage':
        return (
          <>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-warn-ink font-mono text-xs font-semibold">!</span>
            <span className="min-w-0 flex-1">{t.scan.choosePage}</span>
          </>
        )
      case 'cut':
        return (
          <>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ok text-white">
              <Check size={14} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{t.scan.cutPage(scan.page, framesOnPage(scan.page ?? 1, framesPerPage(settings.grid), settings.frameCount).length)}</span>
              <span className="block text-[13px] text-white/60">{t.scan.adjust(true)}</span>
            </span>
          </>
        )
      case 'fourSet':
        return (
          <>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white font-mono text-xs font-semibold text-ink">4</span>
            <span className="min-w-0 flex-1">
              {t.scan.fourSet} {t.scan.adjust(false)}
            </span>
          </>
        )
      case 'place':
        return (
          <>
            <span className={['flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold', n.qrHint ? 'bg-danger text-white' : 'bg-white text-ink'].join(' ')}>{n.qrHint ? '!' : 4 - n.remaining.length}</span>
            <span className="min-w-40 flex-1">
              {n.qrHint ? t.scan.qrHint : n.autoFound !== null ? `${t.scan.autoFound(n.autoFound)} ` : ''}
              {t.scan.clickMarker}{' '}
              {n.remaining.map((c, i) => (
                <span key={c}>
                  {i > 0 && ' / '}
                  <strong className="font-semibold">{t.scan.corners[c]}</strong>
                </span>
              ))}
            </span>
            <span className="flex items-center gap-2">
              <MarkerGlyph page={scan.page} corner={n.remaining[0]} className="rounded-[3px] outline outline-1 outline-white" />
              <span className="font-mono text-xs text-white/60">{4 - n.remaining.length}/4</span>
            </span>
          </>
        )
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[14px] bg-ink px-3.5 py-3 text-sm text-white" aria-live="polite">
      {content()}
    </div>
  )
}
