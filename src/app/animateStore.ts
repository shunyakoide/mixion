import { create } from 'zustand'
import { problemOf, type Problem } from './problem'
import type { SizeChoice } from '../domain/exportOptions'
import type { Dims } from '../domain/layout'
import { fileBaseName, type ProjectSettings } from '../domain/settings'
import { anySignal, isAbort, throwIfAborted } from '../lib/abort'
import type { AudioNote } from '../lib/errors'
import { saveBlob } from '../lib/files'
import type { FrameExtractor, VideoInfo } from '../lib/video/decode'
import { extractMissing } from '../lib/video/extractMissing'

export type FrameSource = 'scan' | 'original' | 'hold' | 'blank'

/** The cut frames by frame number, as the Scan store holds them. */
export type CutFrames = ReadonlyMap<number, { blob: Blob }>

export interface ResolvedFrames {
  frames: Blob[]
  sources: FrameSource[]
  /** The cut frames these were made from, so an export can tell later whether they have changed. */
  from: CutFrames
}

export type ExportKind = 'mp4' | 'gif'

/** What one MP4 or GIF export is made from; the panel decides the size and quality. */
export interface ExportJob {
  settings: ProjectSettings
  frames: Blob[]
  /** The cut frames `frames` were made from. */
  from: CutFrames
  size: SizeChoice
  /** MP4 frame size. */
  dims: Dims
  /** MP4 bits per second. */
  bitrate: number
  gifWidth: number
  /** Copy the original's audio into the MP4, when an original is loaded. */
  withAudio: boolean
}

/** What the last save gave, for the note under the export buttons. */
export type ExportNote = { kind: 'mp4'; bytes: number; audioCopied: boolean; audioNote: AudioNote | null } | { kind: 'gif'; bytes: number }

/** A saved MP4 or GIF and what it was made from. */
export interface ExportRecord {
  name: string
  from: CutFrames
  settings: ProjectSettings
}

/** Whether a saved export was made from these cut frames and settings, so it still stands for the current work. */
export function exportIsCurrent(record: ExportRecord | null, cut: CutFrames, settings: ProjectSettings | null): boolean {
  if (!record || record.settings !== settings || record.from.size !== cut.size) return false
  for (const [f, frame] of record.from) if (cut.get(f)?.blob !== frame.blob) return false
  return true
}

/** The name an MP4 or GIF of this project is saved under. */
export function videoFileName(settings: ProjectSettings, size: SizeChoice, kind: ExportKind): string {
  return `${fileBaseName(settings, size === 'source' ? undefined : `${size}p`)}.${kind}`
}

/**
 * Where each of frames 1..n comes from: its scan, else the original's frame,
 * else the frame before it held. Only a missing first frame has nothing to hold, so it is blank.
 */
export function pickSources(n: number, cut: CutFrames, originalFrames: ReadonlyMap<number, Blob>): FrameSource[] {
  const sources: FrameSource[] = []
  for (let f = 1; f <= n; f++) sources.push(cut.has(f) ? 'scan' : originalFrames.has(f) ? 'original' : f > 1 ? 'hold' : 'blank')
  return sources
}

/** A white JPEG frame, for a first frame that has neither a scan nor an original frame. */
async function blankFrame(dims: Dims): Promise<Blob> {
  const c = new OffscreenCanvas(dims.width, dims.height)
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
  }
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
}

interface AnimateState {
  /** Optional source video: audio and fallback frames. Kept even when this browser cannot decode its video, for the audio. */
  original: { file: File; info: VideoInfo } | null
  originalLoading: boolean
  originalError: Problem | null
  /** Frames taken from the original at the project fps, by frame number. */
  originalFrames: Map<number, Blob>
  /** How far the frames for the current resolve have been taken from the original; null when nothing is being taken. */
  filling: { done: number; total: number } | null
  /** Last export per format, for the step indicator; `exportIsCurrent` says whether it still counts. */
  exported: { mp4: ExportRecord | null; gif: ExportRecord | null }
  /** The export in progress and how many frames it has encoded. */
  exporting: { kind: ExportKind; done: number; total: number } | null
  exportNote: ExportNote | null
  exportError: Problem | null

  loadOriginal: (file: File) => Promise<void>
  clearOriginal: () => void
  /**
   * Final frame list for playback and export: the cut frames, gaps filled from
   * the original or by holding the previous frame. Taking frames from the
   * original is the slow part; `signal` stops it, and so do `clearOriginal`,
   * a new original and `reset`.
   */
  resolveFrames: (settings: ProjectSettings, cut: CutFrames, options?: { signal?: AbortSignal }) => Promise<ResolvedFrames>
  /** Encode, save and record an MP4 or GIF. One at a time: a second call while one runs is ignored. */
  exportVideo: (kind: ExportKind, job: ExportJob) => Promise<void>
  /** Stop the export in progress. A stopped export shows no error and records nothing, even when its save dialog was already open. */
  cancelExport: () => void
  /** The export panel is gone: stop its export and drop its note and error, as leaving the screen always did. */
  leaveExport: () => void
  /** Drop the original video, its frames and the export record, stopping an export in progress. */
  reset: () => void
}

/** The original being probed, so a slower probe cannot overwrite a newer choice. */
let pendingOriginal: File | null = null
/** Long-lived decoder for the original, so each resolve does not reopen the file. */
let extractor: FrameExtractor | null = null
/** The frames being taken from the original right now. */
let fill: AbortController | null = null
/** The MP4 or GIF export in progress, for the Cancel button. */
let job: AbortController | null = null

/** Stop the export and let a new one start, even while the stopped one still waits for its save dialog. */
function dropExport(): void {
  job?.abort()
  job = null
}

function dropOriginalWork(): void {
  fill?.abort()
  fill = null
  pendingOriginal = null
  const old = extractor
  extractor = null
  void old?.dispose()
}

export const useAnimateStore = create<AnimateState>((set, get) => ({
  original: null,
  originalLoading: false,
  originalError: null,
  originalFrames: new Map(),
  filling: null,
  exported: { mp4: null, gif: null },
  exporting: null,
  exportNote: null,
  exportError: null,

  loadOriginal: async (file) => {
    dropOriginalWork()
    pendingOriginal = file
    set({ originalLoading: true, originalError: null, original: null, originalFrames: new Map(), filling: null })
    try {
      const { probeVideo, FrameExtractor } = await import('../lib/video/decode')
      const info = await probeVideo(file)
      if (pendingOriginal !== file) return
      // Without a decoder the frames come from the scans alone; the audio track is copied, not decoded.
      if (info.canDecodeVideo) extractor = new FrameExtractor(file)
      set({ original: { file, info }, originalLoading: false })
    } catch (e) {
      if (pendingOriginal !== file) return
      set({ originalLoading: false, originalError: problemOf(e) })
    }
  },

  clearOriginal: () => {
    dropOriginalWork()
    set({ original: null, originalLoading: false, originalError: null, originalFrames: new Map(), filling: null })
  },

  resolveFrames: async (settings, cut, options = {}) => {
    const n = settings.frameCount
    const missing: number[] = []
    for (let f = 1; f <= n; f++) if (!cut.has(f)) missing.push(f)

    const { original } = get()
    let originalFrames = get().originalFrames
    if (original && extractor && missing.some((f) => !originalFrames.has(f))) {
      // A newer resolve supersedes the fill of an older one.
      fill?.abort()
      const own = new AbortController()
      fill = own
      const signal = options.signal ? anySignal([options.signal, own.signal]) : own.signal
      try {
        const got = await extractMissing(extractor, settings.fps, originalFrames, missing, {
          signal,
          onProgress: (done, total) => set({ filling: { done, total } }),
          // Cached as they come, so a fill stopped halfway is not repeated from the start. Only for the same video.
          onFrame: (f, blob) => {
            if (get().original === original) set((s) => ({ originalFrames: new Map(s.originalFrames).set(f, blob) }))
          },
        })
        originalFrames = new Map(get().originalFrames)
        for (const [f, blob] of got) originalFrames.set(f, blob)
        if (get().original === original) set({ originalFrames })
      } finally {
        if (fill === own) {
          fill = null
          set({ filling: null })
        }
      }
    }

    const sources = pickSources(n, cut, original ? originalFrames : new Map())
    const frames: Blob[] = []
    for (const [i, source] of sources.entries()) {
      const f = i + 1
      if (source === 'scan') frames.push(cut.get(f)!.blob)
      else if (source === 'original') frames.push(originalFrames.get(f)!)
      else if (source === 'hold') frames.push(frames[i - 1])
      else frames.push(await blankFrame(settings.dims))
    }
    return { frames, sources, from: cut }
  },

  exportVideo: async (kind, { settings, frames, from, size, dims, bitrate, gifWidth, withAudio }) => {
    if (job) return
    const own = new AbortController()
    job = own
    const { signal } = own
    const name = videoFileName(settings, size, kind)
    set({ exporting: { kind, done: 0, total: frames.length }, exportNote: null, exportError: null })
    const onProgress = (done: number, total: number) => {
      if (!signal.aborted) set({ exporting: { kind, done, total } })
    }
    try {
      let blob: Blob
      let note: ExportNote
      if (kind === 'mp4') {
        const audioFrom = withAudio ? (get().original?.file ?? null) : null
        const { encodeMp4 } = await import('../lib/video/encode')
        const r = await encodeMp4({ frames, fps: settings.fps, width: dims.width, height: dims.height, bitrate, audioFrom, onProgress, signal })
        blob = r.blob
        note = { kind, bytes: blob.size, audioCopied: r.audioCopied, audioNote: r.audioNote }
      } else {
        const { encodeGif } = await import('../lib/video/gif')
        blob = await encodeGif({ frames, fps: settings.fps, width: gifWidth, onProgress, signal })
        note = { kind, bytes: blob.size }
      }
      throwIfAborted(signal)
      const saved = await saveBlob(blob, name, kind === 'mp4' ? 'video/mp4' : 'image/gif')
      // Cancelled or started over during the dialog: nothing to record the save against.
      throwIfAborted(signal)
      if (saved === 'cancelled') return
      set((s) => ({ exported: { ...s.exported, [kind]: { name, from, settings } }, exportNote: note }))
    } catch (e) {
      // A cancelled export is not a failure.
      if (!isAbort(e) && !signal.aborted) set({ exportError: problemOf(e) })
    } finally {
      if (job === own) {
        job = null
        set({ exporting: null })
      }
    }
  },

  cancelExport: () => job?.abort(),

  leaveExport: () => {
    dropExport()
    set({ exporting: null, exportNote: null, exportError: null })
  },

  reset: () => {
    dropOriginalWork()
    dropExport()
    set({ original: null, originalLoading: false, originalError: null, originalFrames: new Map(), filling: null, exported: { mp4: null, gif: null }, exporting: null, exportNote: null, exportError: null })
  },
}))
