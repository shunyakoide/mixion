/**
 * Reading the QR payload back: parse either version and validate it. Apart
 * from settings.ts so its validator (zod) loads with the scan code, not the
 * first screen.
 */
import { z } from 'zod'
import { frameRangeOnPage, framesPerPage, pageCount } from './frameMap'
import { parseGrid } from './layout'
import { FPS_MAX, FPS_MIN } from './settings'

/** What every page carries. Keys are short on purpose (they are the v1 JSON keys). */
const qrPayloadSchema = z
  .object({
    /** QR payload version */
    v: z.union([z.literal(1), z.literal(2)]),
    /** project id */
    p: z.string().regex(/^[A-Za-z0-9]{4,8}$/),
    /** this page (1-based) */
    pg: z.number().int().min(1),
    /** total pages */
    of: z.number().int().min(1),
    /** first and last frame on this page (1-based, inclusive) */
    f: z.tuple([z.number().int().min(1), z.number().int().min(1)]),
    /** total frames */
    n: z.number().int().min(1),
    fps: z.number().int().min(FPS_MIN).max(FPS_MAX),
    /** grid "colsxrows" */
    g: z.string().regex(/^\d+x\d+$/),
    /** source dims [width, height] */
    d: z.tuple([z.number().int().positive(), z.number().int().positive()]),
  })
  .strict()

export type QrPayload = z.infer<typeof qrPayloadSchema>

export type DecodeResult = { ok: true; payload: QrPayload } | { ok: false; error: string }

type RawResult = { ok: true; value: unknown } | { ok: false; error: string }

/** Version 1: the payload as JSON. */
function parseJsonPayload(text: string): RawResult {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, error: 'not JSON' }
  }
  const v = typeof json === 'object' && json !== null ? (json as { v?: unknown }).v : undefined
  if (v !== 1) return { ok: false, error: `unsupported version ${String(v)}` }
  return { ok: true, value: json }
}

/** Version 2: `2/<project>/<page>/<frames>/<fps>/<grid>/<width>x<height>`. */
function parseCompactPayload(text: string): RawResult {
  const parts = text.trim().split('/')
  if (parts.length !== 7) return { ok: false, error: 'not a Mixion payload' }
  const [v, p, pg, n, fps, g, d] = parts
  if (v !== '2') return { ok: false, error: `unsupported version ${v}` }
  const int = (s: string) => (/^\d{1,6}$/.test(s) ? Number(s) : NaN)
  const dims = /^(\d{1,5})x(\d{1,5})$/.exec(d)
  const grid = parseGrid(g)
  const page = int(pg)
  const total = int(n)
  if (!grid || !dims || !Number.isFinite(page) || !Number.isFinite(total) || !Number.isFinite(int(fps))) {
    return { ok: false, error: 'malformed fields' }
  }
  if (page < 1 || total < 1) return { ok: false, error: 'page or frame count out of range' }
  const perPage = framesPerPage(grid)
  const f = frameRangeOnPage(page, perPage, total)
  if (!f) return { ok: false, error: 'page number exceeds page count' }
  const value: QrPayload = { v: 2, p, pg: page, of: pageCount(total, perPage), f, n: total, fps: int(fps), g, d: [Number(dims[1]), Number(dims[2])] }
  return { ok: true, value }
}

/**
 * Parse and validate QR text in either version. Also checks internal
 * consistency, so a payload that was damaged in a way that still parses is
 * rejected.
 */
export function decodeQrPayload(text: string): DecodeResult {
  const raw = text.trimStart().startsWith('{') ? parseJsonPayload(text) : parseCompactPayload(text)
  if (!raw.ok) return raw
  const parsed = qrPayloadSchema.safeParse(raw.value)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }
  }
  const p = parsed.data
  const grid = parseGrid(p.g)
  if (!grid) return { ok: false, error: `bad grid ${p.g}` }
  const perPage = framesPerPage(grid)
  if (p.pg > p.of) return { ok: false, error: 'page number exceeds page count' }
  if (pageCount(p.n, perPage) !== p.of) return { ok: false, error: 'page count does not match frame count' }
  const expected = frameRangeOnPage(p.pg, perPage, p.n)
  if (!expected || expected[0] !== p.f[0] || expected[1] !== p.f[1]) {
    return { ok: false, error: 'frame range does not match page' }
  }
  return { ok: true, payload: p }
}
