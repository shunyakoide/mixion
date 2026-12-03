import { useRef, useState, type KeyboardEvent } from 'react'
import type { ScanItem } from '../../app/scanStore'
import { cornerKey, expectedCorner } from '../../domain/scan/cornerGeometry'
import { CORNERS, type Corner, type Layout, type Point } from '../../domain/layout'
import { useT } from '../../i18n'

interface Props {
  scan: ScanItem
  layout: Layout
  /** css px per scan px */
  scale: number
  busy: boolean
  setCursor: (p: Point | null) => void
  setCorner: (id: string, corner: Corner, p: Point) => void
  /** Called with a corner's position before the first key moves it. */
  pushUndo: (corner: Corner, point: Point) => void
}

/** Keyboard handles: the same corners as the pointer, moved with the arrow keys (Shift for bigger steps). */
export function CornerHandles({ scan, layout, scale, busy, setCursor, setCorner, pushUndo }: Props) {
  const t = useT()
  /** Said after a key places or moves a corner; focusing a handle already reads its name. */
  const [announce, setAnnounce] = useState('')
  /** Whether the focused handle's position before its first move is already on the undo stack. */
  const keyUndoSaved = useRef(false)

  const handlePoint = (c: Corner): Point => scan.corners[c] ?? expectedCorner(layout.markers[c].center, layout.pageSize, scan.width, scan.height)
  const onHandleKey = (c: Corner, e: KeyboardEvent<HTMLButtonElement>) => {
    if (busy) return
    const from = scan.corners[c]
    const to = cornerKey(from, handlePoint(c), e.key, e.shiftKey, 1 / scale, scan.width, scan.height)
    if (!to) return
    e.preventDefault()
    if (from && !keyUndoSaved.current) {
      pushUndo(c, from)
      keyUndoSaved.current = true
    }
    setCorner(scan.id, c, to)
    setCursor(to)
    setAnnounce(t.scan.cornerHandle(t.scan.corners[c], to))
  }

  return (
    // application, not group: in a screen reader's browse mode the arrow keys move its cursor and never reach the handles.
    <div role="application" aria-label={t.scan.cornerGroup}>
      {CORNERS.map((c) => {
        const p = handlePoint(c)
        return (
          <button
            key={c}
            type="button"
            aria-label={t.scan.cornerHandle(t.scan.corners[c], scan.corners[c] ?? null)}
            aria-describedby={`corner-keys-${scan.id}`}
            onKeyDown={(e) => onHandleKey(c, e)}
            // Screen readers often press a button with a click, not a key: place an unset corner the same way Enter does.
            onClick={() => {
              if (busy || scan.corners[c]) return
              setCorner(scan.id, c, p)
              setCursor(p)
              setAnnounce(t.scan.cornerHandle(t.scan.corners[c], p))
            }}
            onFocus={() => {
              keyUndoSaved.current = false
              setCursor(p)
            }}
            onBlur={() => {
              setAnnounce('')
              setCursor(null)
            }}
            // Keyboard only: the pointer keeps working on the canvas underneath.
            className={['pointer-events-none absolute h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-0 focus-visible:opacity-100 focus-visible:outline-white', scan.corners[c] ? 'ring-2 ring-[#f26a1b]' : 'border-2 border-dashed border-[#f26a1b]'].join(' ')}
            style={{ left: p.x * scale, top: p.y * scale }}
          />
        )
      })}
      <p id={`corner-keys-${scan.id}`} className="sr-only">{t.scan.cornerKeys}</p>
      <p className="sr-only" aria-live="polite">{announce}</p>
    </div>
  )
}
