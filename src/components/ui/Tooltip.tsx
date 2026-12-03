import { Tooltip as RadixTooltip } from 'radix-ui'
import { useRef, useState, type ReactElement } from 'react'

/**
 * A short hint shown on hover and on keyboard focus, read as the trigger's description while it shows.
 * Not for disabled buttons: they get no focus or hover, so say why with `aria-describedby` instead.
 */
export function Tooltip({ content, children }: { content: string; children: ReactElement }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLElement>(null)
  const escaped = useRef(false)
  // Radix closes a tooltip when the page scrolls, and Tab scrolls to a button below the fold:
  // while the trigger has keyboard focus, only Esc closes it.
  const onOpenChange = (next: boolean) => {
    if (next) escaped.current = false
    else if (!escaped.current && trigger.current?.matches(':focus-visible')) return
    setOpen(next)
  }
  return (
    <RadixTooltip.Provider delayDuration={300}>
      <RadixTooltip.Root open={open} onOpenChange={onOpenChange}>
        <RadixTooltip.Trigger asChild ref={trigger}>{children}</RadixTooltip.Trigger>
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            sideOffset={6}
            collisionPadding={8}
            onEscapeKeyDown={() => { escaped.current = true }}
            className="z-50 max-w-60 rounded-lg bg-ink px-2.5 py-1.5 text-xs leading-[18px] text-white shadow-page"
          >
            {content}
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  )
}
