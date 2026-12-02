import type { Corner, Point, Size } from '../layout'

/** Which corner a click means, from where it lands on the scan. Click order then does not matter. */
export function cornerFromPosition(p: Point, width: number, height: number): Corner {
  const left = p.x < width / 2
  const top = p.y < height / 2
  if (top) return left ? 0 : 1
  return left ? 3 : 2
}

/** True when TL→TR→BR→BL goes clockwise around a convex shape, i.e. the four points are labelled consistently. */
export function cornersConsistent(c: Partial<Record<Corner, Point>>): boolean {
  const pts = [c[0], c[1], c[2], c[3]]
  if (pts.some((q) => q === undefined)) return true
  const q = pts as Point[]
  for (let i = 0; i < 4; i++) {
    const a = q[i]
    const b = q[(i + 1) % 4]
    const d = q[(i + 2) % 4]
    const cross = (b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x)
    if (cross <= 0) return false
  }
  return true
}

/** Where a corner placed from the keyboard starts: the marker's printed centre, scaled from the page to the scan. */
export function expectedCorner(markerCenter: Point, pageSize: Size, width: number, height: number): Point {
  return { x: Math.round((markerCenter.x / pageSize.w) * width), y: Math.round((markerCenter.y / pageSize.h) * height) }
}

const ARROWS: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }

/** Move a corner one step for an arrow key, kept on the scan. Null for any other key. */
export function nudgeCorner(p: Point, key: string, step: number, width: number, height: number): Point | null {
  const d = ARROWS[key]
  if (!d) return null
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v))
  return { x: clamp(p.x + d.x * step, width - 1), y: clamp(p.y + d.y * step, height - 1) }
}
