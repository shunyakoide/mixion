import { useEffect, useRef } from 'react'
import { Check } from '../components/ui/icons'
import { useAppStore } from './store'
import { useStepProgress } from './useStepProgress'
import { useT } from '../i18n'

/** The current step is bold and underlined; one you cannot reach yet is faded. */
function stepLook(active: boolean, enabled: boolean): string {
  if (active) return 'font-semibold text-ink shadow-[inset_0_-2px_0_#0e0e0e]'
  return enabled ? 'font-medium text-ink-3 hover:text-ink' : 'cursor-not-allowed font-medium text-ink-3/50'
}

/** Header stepper: a numbered badge per step, the current one underlined across the header's full height. On phones the labels give way to the badges but stay in each button's name. */
export function Steps() {
  const setStep = useAppStore((s) => s.setStep)
  const { steps, current } = useStepProgress()
  const t = useT()
  const list = useRef<HTMLOListElement>(null)
  // On a narrow screen the list can still overflow; keep the current step in view rather than hidden off the edge.
  useEffect(() => {
    const ol = list.current
    const active = ol?.querySelector<HTMLElement>('[aria-current]')
    if (!ol || !active) return
    const left = active.offsetLeft
    const right = left + active.offsetWidth
    if (left < ol.scrollLeft) ol.scrollLeft = left
    else if (right > ol.scrollLeft + ol.clientWidth) ol.scrollLeft = right - ol.clientWidth
  }, [current])
  return (
    <ol ref={list} className="@container flex h-15 min-w-0 flex-1 items-stretch justify-center gap-1 overflow-x-auto [scrollbar-width:none]" aria-label={t.header.steps}>
      {steps.map((s) => {
        const active = s.id === current
        const hintId = `step-${s.id}-locked`
        return (
          <li key={s.id} className="flex items-stretch">
            <button
              type="button"
              onClick={() => setStep(s.id)}
              disabled={!s.enabled}
              title={s.lockedHint}
              aria-describedby={s.lockedHint ? hintId : undefined}
              aria-current={active ? 'step' : undefined}
              className={[
                'flex items-center gap-2 whitespace-nowrap px-1.5 text-[15px] transition-colors sm:gap-2.5 sm:px-3.5',
                stepLook(active, s.enabled),
              ].join(' ')}
            >
              <span
                className={[
                  'flex h-[22px] w-[22px] items-center justify-center rounded-full font-mono text-[11px] font-semibold',
                  s.done || active ? 'bg-ink text-white' : 'border border-[#d9d9d5] text-ink-3',
                ].join(' ')}
              >
                {s.done ? <Check size={12} strokeWidth={3} /> : String(s.index + 1).padStart(2, '0')}
              </span>
              {/* Inactive labels need a wide screen; the current one shows whenever the list has room for it (about 11rem: three badges plus the longest label). sr-only, not hidden, so the name keeps the label. */}
              <span className={active ? 'sr-only @min-[11rem]:not-sr-only sm:not-sr-only' : 'sr-only sm:not-sr-only'}>{s.label}</span>
              {s.done && <span className="sr-only"> ({t.steps.done})</span>}
            </button>
            {/* A disabled button takes no focus, so the hint is its description rather than only a hover title. Hidden, so browsing does not read it a second time. */}
            {s.lockedHint && (
              <span id={hintId} hidden>
                {s.lockedHint}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}
