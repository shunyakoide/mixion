import { Tooltip as RadixTooltip } from 'radix-ui'
import { useEffect, useRef, useState, type ReactElement } from 'react'

/**
 * A short hint shown on hover and on keyboard focus, read as the trigger's description while it shows.
 * Not for disabled buttons: they get no focus or hover, so say why with `aria-describedby` instead.
 */
export function Tooltip({ content, children }: { content: string; children: ReactElement }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const dismissed = useRef(false)
  // Radix closes a tooltip when the page scrolls, and Tab scrolls to a button below the fold:
  // while the trigger has keyboard focus, only Esc, pressing it or another tooltip opening closes it.
  const onOpenChange = (next: boolean) => {
    if (next) dismissed.current = false
    else if (!dismissed.current && trigger.current?.matches(':focus-visible')) return
    setOpen(next)
  }
  useEffect(() => {
    if (!open) return
    // Capture runs before Radix's own listener, which then closes this one.
    const onOther = () => { dismissed.current = true }
    document.addEventListener('tooltip.open', onOther, true)
    return () => document.removeEventListener('tooltip.open', onOther, true)
  }, [open])
  return (
    <RadixTooltip.Provider delayDuration={300}>
      <RadixTooltip.Root open={open} onOpenChange={onOpenChange}>
        <RadixTooltip.Trigger asChild ref={trigger} onClick={() => { dismissed.current = true }}>{children}</RadixTooltip.Trigger>
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            sideOffset={6}
            collisionPadding={8}
            onEscapeKeyDown={() => { dismissed.current = true }}
            className="z-50 max-w-60 rounded-lg bg-ink px-2.5 py-1.5 text-xs leading-[18px] text-white shadow-page"
          >
            {content}
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  )
}
