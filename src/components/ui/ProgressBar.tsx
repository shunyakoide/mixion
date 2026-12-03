import { Progress } from 'radix-ui'

type Name = { 'aria-label': string; 'aria-labelledby'?: never } | { 'aria-labelledby': string; 'aria-label'?: never }

/** A thin black bar on a light track. It must be named; `className` places it (width, flex), the look stays here. */
export function ProgressBar({ value, max, className = '', ...name }: { value: number; max: number; className?: string } & Name) {
  // Radix rejects a max of 0, and the width would divide by it.
  const top = Math.max(1, max)
  return (
    <Progress.Root {...name} value={Math.min(value, top)} max={top} className={`h-1.5 overflow-hidden rounded-full bg-rule-3 ${className}`}>
      <Progress.Indicator className="h-full rounded-full bg-ink transition-[width]" style={{ width: `${(100 * Math.min(value, top)) / top}%` }} />
    </Progress.Root>
  )
}
