import { projectRect, type Homography } from '../../domain/homography'
import { CORNERS, type Corner, type Layout, type Point } from '../../domain/layout'

/** Corner handles and marker outlines: orange so they stand apart from the black-and-white markers and the green frame boxes. */
export const CORNER_COLOR = '#f26a1b'

export const LOUPE = { size: 160, zoom: 4 }

/** Put the loupe beside the cursor, flipping to the other side near the edges, so it never sits on a marker. */
export function loupePosition(cursor: Point, scale: number, cssWidth: number, cssHeight: number): { left: number; top: number } {
  const gap = 24
  const cx = cursor.x * scale
  const cy = cursor.y * scale
  let left = cx + gap
  let top = cy + gap
  if (left + LOUPE.size > cssWidth) left = cx - gap - LOUPE.size
  if (top + LOUPE.size > cssHeight) top = cy - gap - LOUPE.size
  return { left: Math.max(0, left), top: Math.max(0, top) }
}

interface Overlay {
  img: HTMLImageElement
  cssWidth: number
  cssHeight: number
  /** css px per scan px */
  scale: number
  corners: Partial<Record<Corner, Point>>
  /** Null until all four corners are set: then the frame boxes and marker outlines are drawn too. */
  homography: Homography | null
  layout: Layout
  /** Frame numbers on this page, one per cell from the first; cells past them are drawn grey. */
  frames: number[]
}

/** Sizes the canvas for the device and draws the scan, where the frames will be cut, the markers, and the corner points. */
export function drawScanOverlay(canvas: HTMLCanvasElement, { img, cssWidth, cssHeight, scale, corners, homography, layout, frames }: Overlay) {
  const dpr = window.devicePixelRatio || 1
  canvas.width = Math.round(cssWidth * dpr)
  canvas.height = Math.round(cssHeight * dpr)
  canvas.style.width = `${cssWidth}px`
  canvas.style.height = `${cssHeight}px`
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.drawImage(img, 0, 0, cssWidth, cssHeight)

  const toCss = (p: Point) => ({ x: p.x * scale, y: p.y * scale })

  if (homography) {
    ctx.lineWidth = 2
    layout.cells.forEach((cell, i) => {
      const poly = projectRect(homography, cell.cropRect).map(toCss)
      ctx.strokeStyle = i < frames.length ? 'rgba(16,185,129,0.95)' : 'rgba(160,160,160,0.6)'
      ctx.beginPath()
      poly.forEach((p, j) => (j === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      ctx.closePath()
      ctx.stroke()
      if (i < frames.length) {
        ctx.fillStyle = 'rgba(16,185,129,0.95)'
        ctx.font = '12px sans-serif'
        ctx.fillText(`#${frames[i]}`, poly[0].x + 4, poly[0].y + 14)
      }
    })
    ctx.lineWidth = 1.5
    ctx.strokeStyle = CORNER_COLOR
    for (const m of layout.markers) {
      const poly = projectRect(homography, m.rect).map(toCss)
      ctx.beginPath()
      poly.forEach((p, j) => (j === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      ctx.closePath()
      ctx.stroke()
    }
  }

  for (const c of CORNERS) {
    const p = corners[c]
    if (!p) continue
    const q = toCss(p)
    ctx.beginPath()
    ctx.arc(q.x, q.y, 8, 0, Math.PI * 2)
    ctx.fillStyle = CORNER_COLOR
    ctx.fill()
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.fillStyle = '#fff'
    ctx.font = "bold 10px 'JetBrains Mono', monospace"
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(c + 1), q.x, q.y)
    ctx.textAlign = 'start'
    ctx.textBaseline = 'alphabetic'
  }
}

/** Draws the scan around `cursor` magnified, with a crosshair; an empty grey square when there is no cursor. */
export function drawLoupe(loupe: HTMLCanvasElement, img: HTMLImageElement, cursor: Point | null) {
  const ctx = loupe.getContext('2d')
  if (!ctx) return
  const { size, zoom } = LOUPE
  loupe.width = size
  loupe.height = size
  ctx.fillStyle = '#eee'
  ctx.fillRect(0, 0, size, size)
  if (!cursor) return
  const src = size / zoom
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(img, cursor.x - src / 2, cursor.y - src / 2, src, src, 0, 0, size, size)
  ctx.strokeStyle = CORNER_COLOR
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(size / 2, 0)
  ctx.lineTo(size / 2, size)
  ctx.moveTo(0, size / 2)
  ctx.lineTo(size, size / 2)
  ctx.stroke()
}
