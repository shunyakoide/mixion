import { create } from 'zustand'

type Kind = 'status' | 'alert'

interface Message {
  text: string
  /** Bumped on every announcement, so the same sentence twice is still a new node the screen reader reads. */
  n: number
}

/** What the Announcer's two live regions hold. */
export const useAnnouncer = create<Record<Kind, Message>>(() => ({ status: { text: '', n: 0 }, alert: { text: '', n: 0 } }))

/** Read `text` out once: politely after what is being read (`status`), or right away (`alert`, for errors). */
export function announce(text: string, kind: Kind = 'status'): void {
  useAnnouncer.setState((s) => ({ [kind]: { text, n: s[kind].n + 1 } }))
}
