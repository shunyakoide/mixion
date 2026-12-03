/**
 * Project settings and the QR payload printed on every page.
 *
 * Mixion keeps no state between Print and Scan. Everything the scan side needs
 * to rebuild the page layout travels on the paper itself, inside the QR code.
 * `settingsFromQr` must therefore reproduce exactly the layout that
 * `createProjectSettings` produced at print time.
 */
import { frameCount, frameRangeOnPage, framesPerPage, pageCount } from './frameMap'
import { MAX_MARKER_PAGES } from './markers'
import {
  computeLayout,
  formatGrid,
  parseGrid,
  type Dims,
  type Grid,
  type Layout,
  type Paper,
} from './layout'
import type { QrPayload } from './qrPayload'

export type { QrPayload } from './qrPayload'

/**
 * Version of the printed page: the QR payload and the layout it describes.
 * Version 1 was JSON; version 2 is a short `/`-separated string, so a typical
 * project needs a 25-module code instead of a 41-module one and each module
 * prints about 1.6× larger in the same 16 mm square. Both versions are still
 * read; the page layout did not change between them. A change that moves the
 * markers, cells or QR needs a new version too, even if the fields stay the
 * same, since the scan side rebuilds the layout from this payload alone.
 */
export const QR_VERSION = 2

/** Unambiguous alphabet for project ids (no 0/O, 1/I/l). */
const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
const PROJECT_ID_LENGTH = 4

export function generateProjectId(length = PROJECT_ID_LENGTH): string {
  const bytes = new Uint8Array(length)
  globalThis.crypto.getRandomValues(bytes)
  let id = ''
  for (const b of bytes) id += ID_ALPHABET[b % ID_ALPHABET.length]
  return id
}

export interface ProjectSettings {
  projectId: string
  paper: Paper
  fps: number
  grid: Grid
  /** Source video pixel size. Also the output video size. */
  dims: Dims
  frameCount: number
  pageCount: number
}

export interface CreateSettingsInput {
  projectId?: string
  fps: number
  grid: Grid
  dims: Dims
  /** Source video duration in seconds. */
  duration: number
  paper?: Paper
}

export const FPS_PRESETS = [6, 8, 12] as const
export const FPS_MIN = 1
export const FPS_MAX = 30

export function isValidFps(fps: number): boolean {
  return Number.isInteger(fps) && fps >= FPS_MIN && fps <= FPS_MAX
}

/** Pages a project can have: every page carries four corner markers of its own. */
export const MAX_PAGES = MAX_MARKER_PAGES

export type SettingsProblem = 'tooShort' | 'tooManyPages'

/** Why a video cannot be printed with these settings, if it cannot. */
export function settingsProblem(input: Pick<CreateSettingsInput, 'fps' | 'grid' | 'duration'>): SettingsProblem | null {
  const total = frameCount(input.duration, input.fps)
  if (total === 0) return 'tooShort'
  if (pageCount(total, framesPerPage(input.grid)) > MAX_PAGES) return 'tooManyPages'
  return null
}

export function createProjectSettings(input: CreateSettingsInput): ProjectSettings {
  if (!isValidFps(input.fps)) throw new Error(`fps must be an integer between ${FPS_MIN} and ${FPS_MAX}`)
  const problem = settingsProblem(input)
  if (problem === 'tooShort') throw new Error('video is too short or duration is unknown')
  if (problem === 'tooManyPages') throw new Error(`more than ${MAX_PAGES} pages: the corner markers cannot label them`)
  const total = frameCount(input.duration, input.fps)
  return {
    projectId: input.projectId ?? generateProjectId(),
    paper: input.paper ?? 'A4',
    fps: input.fps,
    grid: input.grid,
    dims: input.dims,
    frameCount: total,
    pageCount: pageCount(total, framesPerPage(input.grid)),
  }
}

/**
 * The start of every saved file's name: the project and its fps, then what tells
 * the file apart from the others saved for it, such as the grid of a PDF or the size of a video.
 */
export function fileBaseName(settings: ProjectSettings, tag?: string): string {
  return `mixion-${settings.projectId}-${settings.fps}fps${tag ? `-${tag}` : ''}`
}

export function layoutFromSettings(settings: ProjectSettings): Layout {
  return computeLayout({ paper: settings.paper, grid: settings.grid, dims: settings.dims })
}

export function buildQrPayload(settings: ProjectSettings, page: number): QrPayload {
  if (page < 1 || page > settings.pageCount) throw new Error(`page ${page} out of range`)
  const range = frameRangeOnPage(page, framesPerPage(settings.grid), settings.frameCount)
  if (!range) throw new Error(`page ${page} has no frames`)
  return {
    v: QR_VERSION,
    p: settings.projectId,
    pg: page,
    of: settings.pageCount,
    f: range,
    n: settings.frameCount,
    fps: settings.fps,
    g: formatGrid(settings.grid),
    d: [settings.dims.width, settings.dims.height],
  }
}

/**
 * Text printed in the QR: `2/<project>/<page>/<frames>/<fps>/<grid>/<width>x<height>`.
 * Page count and the frame range are left out because they follow from the rest.
 */
export function encodeQrPayload(settings: ProjectSettings, page: number): string {
  const p = buildQrPayload(settings, page)
  return [p.v, p.p, p.pg, p.n, p.fps, p.g, `${p.d[0]}x${p.d[1]}`].join('/')
}

export function settingsFromQr(payload: QrPayload): ProjectSettings {
  const grid = parseGrid(payload.g)
  if (!grid) throw new Error(`bad grid ${payload.g}`)
  return {
    projectId: payload.p,
    paper: 'A4',
    fps: payload.fps,
    grid,
    dims: { width: payload.d[0], height: payload.d[1] },
    frameCount: payload.n,
    pageCount: payload.of,
  }
}

/** True when two settings describe the same print run: same project, cut along the same lines. */
export function sameSettings(a: ProjectSettings, b: ProjectSettings): boolean {
  return (
    a.projectId === b.projectId &&
    a.paper === b.paper &&
    a.fps === b.fps &&
    a.grid.cols === b.grid.cols &&
    a.grid.rows === b.grid.rows &&
    a.dims.width === b.dims.width &&
    a.dims.height === b.dims.height &&
    a.frameCount === b.frameCount &&
    a.pageCount === b.pageCount
  )
}

/** True when two pages belong to the same print run. */
export function sameProject(a: QrPayload, b: QrPayload): boolean {
  return (
    a.p === b.p &&
    a.v === b.v &&
    a.of === b.of &&
    a.n === b.n &&
    a.fps === b.fps &&
    a.g === b.g &&
    a.d[0] === b.d[0] &&
    a.d[1] === b.d[1]
  )
}
