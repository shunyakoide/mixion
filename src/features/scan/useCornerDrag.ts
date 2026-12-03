import { useRef, useState, type PointerEvent } from 'react'
import type { ScanItem } from '../../app/scanStore'
import { cornerFromPosition } from '../../domain/scan/cornerGeometry'
import { CORNERS, type Corner, type Point } from '../../domain/layout'

const HIT_RADIUS = { mouse: 14, touch: 28 }

interface Options {
  scan: ScanItem
  /** css px per scan px */
  scale: number
  cursor: Point | null
  setCursor: (p: Point | null) => void
  setCorner: (id: string, corner: Corner, p: Point) => void
  /** Called with a corner's position before a drag moves it. */
  pushUndo: (corner: Corner, point: Point) => void
}

/**
 * Pointer on the scan canvas: a click places the corner of the quadrant it
 * lands in, a press on a set corner drags it. Returns the canvas's handlers and
 * cursor class, and whether the last click landed on the QR instead of a marker.
 */
export function useCornerDrag({ scan, scale, cursor, setCursor, setCorner, pushUndo }: Options) {
  const [qrHint, setQrHint] = useState(false)
  const [grabbing, setGrabbing] = useState(false)
  const dragging = useRef<Corner | null>(null)
  const nextCorner = CORNERS.find((c) => scan.corners[c] === undefined) ?? null

  const toScan = (e: PointerEvent<HTMLCanvasElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }
  }

  const hitCorner = (p: Point, radius = HIT_RADIUS.mouse): Corner | null => {
    for (const c of CORNERS) {
      const q = scan.corners[c]
      if (q && Math.hypot((q.x - p.x) * scale, (q.y - p.y) * scale) <= radius) return c
    }
    return null
  }

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Some pointers cannot be captured; dragging still works while the pointer stays over the canvas.
    }
    const p = toScan(e)
    setCursor(p)
    const hit = hitCorner(p, e.pointerType === 'touch' ? HIT_RADIUS.touch : HIT_RADIUS.mouse)
    if (hit !== null) {
      const from = scan.corners[hit]
      if (from) pushUndo(hit, from)
      dragging.current = hit
      setGrabbing(true)
      return
    }
    if (nextCorner !== null) {
      // A click on the QR is a common slip: say so instead of taking it as a corner.
      const q = scan.qrRect
      if (q && p.x >= q.x - q.w * 0.15 && p.x <= q.x + q.w * 1.15 && p.y >= q.y - q.h * 0.15 && p.y <= q.y + q.h * 1.15) {
        setQrHint(true)
        return
      }
      setQrHint(false)
      // The quadrant decides which corner this is, so the markers can be clicked in any order.
      const corner = cornerFromPosition(p, scan.width, scan.height)
      setCorner(scan.id, corner, p)
      dragging.current = corner
    }
  }
  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = toScan(e)
    setCursor(p)
    if (dragging.current !== null && e.buttons === 1) setCorner(scan.id, dragging.current, p)
  }
  const onPointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    dragging.current = null
    setGrabbing(false)
    // A finger has no hover: hide the loupe once it lifts.
    if (e.pointerType !== 'mouse') setCursor(null)
  }
  const onPointerLeave = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && dragging.current === null) setCursor(null)
  }

  const hovering = cursor !== null && !grabbing && hitCorner(cursor) !== null
  const cursorClass = grabbing ? 'cursor-grabbing' : hovering ? 'cursor-grab' : 'cursor-crosshair'

  return {
    qrHint,
    cursorClass,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onPointerLeave },
  }
}
