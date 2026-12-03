import { ToggleGroup } from 'radix-ui'
import { useRef, type ComponentProps, type ReactNode } from 'react'

interface ChipGroupProps extends Omit<ComponentProps<typeof ToggleGroup.Root>, 'type' | 'value' | 'defaultValue' | 'onValueChange'> {
  /** The selected chip's value, or '' when none is (such as a custom fps). */
  value: string
  onValueChange: (value: string) => void
}

/** A row of chips where one is picked, read as a radio group: one Tab stop, arrow keys pick the next chip. Name it with `aria-labelledby`. */
export function ChipGroup({ onValueChange, ...props }: ChipGroupProps) {
  const moving = useRef(false)
  return (
    <ToggleGroup.Root
      {...props}
      type="single"
      // Pressing the selected chip again would clear the value; keep one chip selected instead.
      onValueChange={(v) => v && onValueChange(v)}
      // Radix only moves focus on arrow keys; pick the chip focus lands on, as radios do. Tabbing in picks nothing.
      onKeyDownCapture={(e) => { moving.current = NAV_KEYS.has(e.key) }}
      onFocus={(e) => {
        if (!moving.current) return
        moving.current = false
        if (e.target instanceof HTMLButtonElement && e.target.dataset.state === 'off') e.target.click()
      }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) moving.current = false }}
    />
  )
}

const NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'])

interface ChipProps {
  value: string
  children: ReactNode
  /** `sm` for a row of options inside a panel. */
  size?: 'md' | 'sm'
  /** `panel` when the chip sits on a surface-tinted panel, so the unselected ones stay visible. */
  tone?: 'page' | 'panel'
}

/** One option in a `ChipGroup`. Selected is solid black; the rest sit on a light tint with no border. */
export function Chip({ value, children, size = 'md', tone = 'page' }: ChipProps) {
  return (
    <ToggleGroup.Item
      value={value}
      className={[
        'whitespace-nowrap rounded-full font-medium transition-colors duration-150 disabled:opacity-35 data-[state=on]:bg-ink data-[state=on]:text-white',
        size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-sm',
        tone === 'panel' ? 'bg-white text-ink hover:bg-rule' : 'bg-surface text-ink hover:bg-rule',
      ].join(' ')}
    >
      {children}
    </ToggleGroup.Item>
  )
}
