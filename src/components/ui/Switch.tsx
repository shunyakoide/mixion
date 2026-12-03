import { Switch as RadixSwitch } from 'radix-ui'
import type { ComponentProps } from 'react'

/** An on/off switch: solid black when on, a light rule when off. Name it with `aria-labelledby` or `aria-label`. */
export function Switch(props: Omit<ComponentProps<typeof RadixSwitch.Root>, 'className' | 'children'>) {
  return (
    <RadixSwitch.Root
      {...props}
      className="relative h-6 w-10 shrink-0 rounded-full bg-rule-3 transition-colors duration-150 disabled:cursor-not-allowed data-[state=checked]:bg-ink"
    >
      <RadixSwitch.Thumb className="absolute left-[3px] top-[3px] h-[18px] w-[18px] rounded-full bg-white transition-[left] duration-150 data-[state=checked]:left-[19px]" />
    </RadixSwitch.Root>
  )
}
