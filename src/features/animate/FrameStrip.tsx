import { memo, useMemo, useState, type FocusEvent, type KeyboardEvent } from 'react'
import type { ResolvedFrames } from '../../app/animateStore'
import { frameLabel } from '../../domain/frameMap'
import type { ProjectSettings } from '../../domain/settings'
import { useT } from '../../i18n'
import { frameForKey } from './frameForKey'
import { useThumbnails } from './useThumbnails'

type Source = ResolvedFrames['sources'][number]

const RING: Record<Source, string> = {
  scan: '',
  original: 'shadow-[inset_0_0_0_2px_#c98a2b]',
  hold: 'shadow-[inset_0_0_0_2px_#dcdcd8]',
  blank: 'shadow-[inset_0_0_0_2px_#dcdcd8]',
}
const CURRENT = 'shadow-[0_0_0_2px_#fff,0_0_0_4px_#0e0e0e]'
/** A shape per source besides the ring colour, for people who cannot tell the colours apart; the legend repeats it. */
const MARK: Record<Source, string> = { scan: '', original: '●', hold: '○', blank: '○' }

interface Props {
  settings: ProjectSettings
  resolved: ResolvedFrames | null
  current: number
  onSelect: (index: number) => void
}

function Legend({ swatch, mark, children }: { swatch: string; mark?: string; children: string }) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap text-ink-2">
      <span className={`h-2.5 w-2.5 rounded-[2px] ${swatch}`} aria-hidden />
      {mark && <span className="-ml-0.5 text-[10px] leading-none" aria-hidden>{mark}</span>}
      {children}
    </span>
  )
}

interface ThumbProps {
  index: number
  url: string | null
  label: string
  source: Source
  sourceName: string
  current: boolean
  tabbable: boolean
  onSelect: (index: number) => void
}

// Memoised so a tick of the player re-renders the two thumbnails whose ring changed, not all of them.
const Thumb = memo(function Thumb({ index, url, label, source, sourceName, current, tabbable, onSelect }: ThumbProps) {
  return (
    <li>
      <button
        type="button"
        data-index={index}
        tabIndex={tabbable ? 0 : -1}
        onClick={() => onSelect(index)}
        aria-label={`${label} (${sourceName})`}
        aria-current={current ? 'true' : undefined}
        className={['relative block w-full overflow-hidden rounded-lg bg-ink transition-shadow', current ? CURRENT : RING[source]].join(' ')}
      >
        {url ? <img src={url} alt="" className="aspect-video w-full object-cover" /> : <div className="aspect-video w-full" />}
        <span className="absolute left-1.5 top-1 font-mono text-[10px] leading-[14px] text-white [text-shadow:0_0_3px_rgba(0,0,0,.8)]">{label}</span>
        {MARK[source] && (
          <span className="absolute bottom-1 right-1.5 text-[10px] leading-[14px] text-white [text-shadow:0_0_3px_rgba(0,0,0,.8)]" aria-hidden>
            {MARK[source]}
          </span>
        )}
      </button>
    </li>
  )
})

/** Thumbnails of every frame in order. Click one to jump the player to it. */
export function FrameStrip({ settings, resolved, current, onSelect }: Props) {
  const urls = useThumbnails(resolved?.frames ?? null)
  const t = useT()
  // Roving tabindex: the strip is one Tab stop and arrows move inside it. From outside, Tab lands on the
  // player's frame; inside, the stop stays on the focused frame, or Tab would step along with playback.
  const [focused, setFocused] = useState<number | null>(null)
  const counts = useMemo(() => {
    const c: Partial<Record<Source, number>> = {}
    for (const s of resolved?.sources ?? []) c[s] = (c[s] ?? 0) + 1
    return c
  }, [resolved])
  if (!resolved) return null

  const count = resolved.frames.length
  const tabStop = Math.min(focused ?? current, count - 1)
  const indexOf = (e: { target: EventTarget }) => Number((e.target as HTMLElement).dataset.index)
  const onFocus = (e: FocusEvent<HTMLOListElement>) => {
    const i = indexOf(e)
    if (!Number.isNaN(i)) setFocused(i)
  }
  const onBlur = (e: FocusEvent<HTMLOListElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLOListElement>) => {
    // Leave Alt/Cmd/Ctrl + arrow to the browser (back, forward).
    if (e.altKey || e.metaKey || e.ctrlKey) return
    const from = indexOf(e)
    if (Number.isNaN(from)) return
    const to = frameForKey(e.key, from, count)
    if (to === null) return
    e.preventDefault()
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-index="${to}"]`)?.focus()
    onSelect(to)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-[18px] gap-y-2 text-[13px]">
        <h2 className="font-semibold">{t.animate.framesTitle}</h2>
        <Legend swatch="bg-ink">{t.animate.fromScan(counts.scan ?? 0)}</Legend>
        {counts.original ? <Legend swatch="bg-white shadow-[inset_0_0_0_2px_#c98a2b]" mark={MARK.original}>{t.animate.fromOriginal(counts.original)}</Legend> : null}
        {(counts.hold ?? 0) + (counts.blank ?? 0) > 0 ? <Legend swatch="bg-white shadow-[inset_0_0_0_2px_#dcdcd8]" mark={MARK.hold}>{t.animate.held((counts.hold ?? 0) + (counts.blank ?? 0))}</Legend> : null}
      </div>
      <ol onFocus={onFocus} onBlur={onBlur} onKeyDown={onKeyDown} className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
        {resolved.frames.map((_, i) => (
          <Thumb
            key={i}
            index={i}
            url={urls[i] ?? null}
            label={frameLabel(i + 1, settings.frameCount)}
            source={resolved.sources[i]}
            sourceName={t.animate.source[resolved.sources[i]]}
            current={i === current}
            tabbable={i === tabStop}
            onSelect={onSelect}
          />
        ))}
      </ol>
    </div>
  )
}
