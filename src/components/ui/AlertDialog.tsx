import { AlertDialog as RadixAlertDialog } from 'radix-ui'
import type { ReactElement } from 'react'
import { Button } from './Button'

/**
 * Asks before something that cannot be undone. Opens on Cancel; Cancel and Esc put focus back on the trigger.
 * When the action removes the trigger, `onAction` moves focus itself.
 */
export function AlertDialog({ trigger, title, description, cancel, action, onAction }: {
  trigger: ReactElement
  title: string
  description: string
  cancel: string
  action: string
  onAction: () => void
}) {
  return (
    <RadixAlertDialog.Root>
      <RadixAlertDialog.Trigger asChild>{trigger}</RadixAlertDialog.Trigger>
      <RadixAlertDialog.Portal>
        <RadixAlertDialog.Overlay className="fixed inset-0 z-50 bg-ink/40" />
        <RadixAlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-32px)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-paper p-6 shadow-page">
          <RadixAlertDialog.Title className="text-[17px] font-semibold leading-6">{title}</RadixAlertDialog.Title>
          <RadixAlertDialog.Description className="mt-2 text-pretty text-sm leading-[22px] text-ink-2">{description}</RadixAlertDialog.Description>
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <RadixAlertDialog.Cancel asChild>
              <Button variant="secondary" size="sm">{cancel}</Button>
            </RadixAlertDialog.Cancel>
            <RadixAlertDialog.Action asChild>
              <Button size="sm" onClick={onAction}>{action}</Button>
            </RadixAlertDialog.Action>
          </div>
        </RadixAlertDialog.Content>
      </RadixAlertDialog.Portal>
    </RadixAlertDialog.Root>
  )
}
