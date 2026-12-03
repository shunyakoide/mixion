import { useEffect, useId, useState, type ReactNode } from 'react'
import { describeExportNote, describeProblem } from '../../app/describe'
import { useAnimateStore, videoFileName, type ExportKind, type ResolvedFrames } from '../../app/animateStore'
import { useExportStore } from '../../app/exportStore'
import { Button } from '../../components/ui/Button'
import { Chip } from '../../components/ui/Chip'
import { gifWidthOptions, MP4_QUALITIES, mp4Bitrate, outputDims, resolveGifWidth, resolveSize, sizeOptionsFor } from '../../domain/exportOptions'
import type { ProjectSettings } from '../../domain/settings'
import { useT } from '../../i18n'

function OptionRow({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="text-[13px] font-semibold tracking-[0.02em]">
          {label}
        </h2>
        {note && <span className="font-mono text-xs text-ink-3">{note}</span>}
      </div>
      <div role="group" aria-labelledby={id} className="flex flex-wrap gap-1.5">
        {children}
      </div>
    </div>
  )
}

export function ExportPanel({ settings, resolved }: { settings: ProjectSettings; resolved: ResolvedFrames | null }) {
  const original = useAnimateStore((s) => s.original)
  const busy = useAnimateStore((s) => s.exporting)
  const note = useAnimateStore((s) => s.exportNote)
  const error = useAnimateStore((s) => s.exportError)
  const exportVideo = useAnimateStore((s) => s.exportVideo)
  const cancelExport = useAnimateStore((s) => s.cancelExport)
  const leaveExport = useAnimateStore((s) => s.leaveExport)
  const options = useExportStore()
  const [withAudio, setWithAudio] = useState(true)
  // Leaving the screen stops the export, so no save dialog turns up elsewhere.
  useEffect(() => leaveExport, [leaveExport])
  const audioAvailable = !!original?.info.hasAudio
  const audioOn = withAudio && audioAvailable
  const t = useT()

  // The stored choices are checked against this source: a 720p clip cannot be exported at 1080p.
  const sizes = sizeOptionsFor(settings.dims)
  const size = resolveSize(settings.dims, options.size)
  const dims = outputDims(settings.dims, size)
  const gifWidths = gifWidthOptions(dims)
  const gifWidth = resolveGifWidth(dims, options.gifWidth)
  const bitrate = mp4Bitrate(dims, options.quality)

  const run = (kind: ExportKind) => {
    if (resolved) void exportVideo(kind, { settings, frames: resolved.frames, from: resolved.from, size, dims, bitrate, gifWidth, withAudio: audioOn })
  }
  const noteText = note ? describeExportNote(note, t) : null

  const locked = busy !== null

  return (
    <div className="flex flex-col gap-3 rounded-[20px] bg-surface p-5">
      <div className="mb-1 flex flex-col gap-4">
        <OptionRow label={t.animate.exportSize} note={`${dims.width}×${dims.height}`}>
          {sizes.map((o) => (
            <Chip key={o.choice} size="sm" tone="panel" selected={size === o.choice} onClick={() => options.update({ size: o.choice })} disabled={locked}>
              {o.choice === 'source' ? t.animate.sourceSize : t.animate.sizeLabel(o.choice)}
            </Chip>
          ))}
        </OptionRow>
        <OptionRow label={t.animate.mp4Quality} note={t.animate.qualityNote((bitrate / 1e6).toFixed(bitrate % 1e6 ? 1 : 0))}>
          {MP4_QUALITIES.map((q) => (
            <Chip key={q} size="sm" tone="panel" selected={options.quality === q} onClick={() => options.update({ quality: q })} disabled={locked}>
              {t.animate.quality[q]}
            </Chip>
          ))}
        </OptionRow>
        <OptionRow label={t.animate.gifWidth}>
          {gifWidths.map((w) => (
            <Chip key={w} size="sm" tone="panel" selected={gifWidth === w} onClick={() => options.update({ gifWidth: w })} disabled={locked}>
              {w}px
            </Chip>
          ))}
        </OptionRow>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span id="audio-label" className={['text-sm', audioAvailable ? 'text-ink' : 'text-ink-3'].join(' ')}>
          {t.animate.includeAudio}
        </span>
        <span className="flex items-center gap-2 text-xs text-ink-3">
          {!audioAvailable && <span id="audio-needs-original">{t.animate.needsOriginal}</span>}
          <button
            type="button"
            role="switch"
            aria-checked={audioOn}
            aria-labelledby="audio-label"
            aria-describedby={audioAvailable ? undefined : 'audio-needs-original'}
            disabled={!audioAvailable}
            onClick={() => setWithAudio((v) => !v)}
            className={['relative h-6 w-10 shrink-0 rounded-full transition-colors duration-150 disabled:cursor-not-allowed', audioOn ? 'bg-ink' : 'bg-rule-3'].join(' ')}
          >
            <span className={['absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white transition-[left] duration-150', audioOn ? 'left-[19px]' : 'left-[3px]'].join(' ')} />
          </button>
        </span>
      </div>
      <Button id="export-mp4" size="lg" onClick={() => run('mp4')} disabled={!resolved} aria-disabled={locked}>
        {busy?.kind === 'mp4' ? `MP4 ${busy.done}/${busy.total}` : t.animate.exportMp4}
      </Button>
      <Button id="export-gif" size="lg" variant="secondary" onClick={() => run('gif')} disabled={!resolved} aria-disabled={locked}>
        {busy?.kind === 'gif' ? (
          `GIF ${busy.done}/${busy.total}`
        ) : (
          <>
            {t.animate.exportGif}
            <span className="text-[13px] font-normal text-ink-3">{t.animate.gifSize(gifWidth)}</span>
          </>
        )}
      </Button>
      {busy ? (
        <div className="flex items-center gap-3">
          <div
            className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-rule-3"
            role="progressbar"
            aria-label={t.animate.exporting(busy.kind.toUpperCase())}
            aria-valuemin={0}
            aria-valuenow={busy.done}
            aria-valuemax={busy.total}
          >
            <div className="h-full rounded-full bg-ink transition-[width]" style={{ width: `${(100 * busy.done) / Math.max(1, busy.total)}%` }} />
          </div>
          <button
            type="button"
            // Cancel disappears once pressed: put focus back on the export button it stopped.
            onClick={() => { cancelExport(); document.getElementById(`export-${busy.kind}`)?.focus() }}
            className="shrink-0 text-[13px] leading-[18px] text-ink-2 underline underline-offset-2 hover:text-ink"
          >
            {t.common.cancel}
          </button>
        </div>
      ) : (
        <p className="text-center font-mono text-xs text-ink-3">{videoFileName(settings, size, 'mp4')}</p>
      )}
      {noteText && <p className="text-[13px] text-ink-2">{noteText}</p>}
      {error && <p className="text-[13px] text-danger">{describeProblem(error, t)}</p>}
    </div>
  )
}
