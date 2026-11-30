import type { Clip, Project } from '../types'
import { projectDuration } from './render'
import { syncPlayback } from './playback'
import {
  connectGainToExport,
  getAudioContext,
  getGain,
  resumeAudio,
  setElementGain,
  startExportMix,
  stopExportMix,
} from './audio'
import type { MediaElement } from './media'

export interface ExportOptions {
  project: Project
  elementFor: (clip: Clip) => MediaElement | null
  canvas: HTMLCanvasElement
  fps: number
  bitrate: number
  onProgress: (progress: number, elapsed: number, note?: string) => void
  signal: AbortSignal
  drawFrame: (ctx: CanvasRenderingContext2D, time: number) => void
}

export interface ExportResult {
  blob: Blob
  mimeType: string
  extension: 'mp4' | 'webm'
  duration: number
  attempts: number
}

interface Candidate {
  mime: string
  extension: 'mp4' | 'webm'
}

/**
 * Chrome's MP4 muxer records canvas + audio reliably with the plain container type;
 * explicit "avc1...,mp4a..." strings silently drop audio on some builds. WebM is the
 * fallback, and every candidate is tried in order if the muxer fails mid-recording.
 */
const MIME_CANDIDATES: Candidate[] = [
  { mime: 'video/mp4', extension: 'mp4' },
  { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
  { mime: 'video/webm;codecs=vp9,opus', extension: 'webm' },
  { mime: 'video/webm;codecs=vp8,opus', extension: 'webm' },
  { mime: 'video/webm', extension: 'webm' },
]

export function pickMime(): Candidate | null {
  if (typeof MediaRecorder === 'undefined') return null
  return MIME_CANDIDATES.find((candidate) => MediaRecorder.isTypeSupported(candidate.mime)) ?? null
}

export function mp4Supported(): boolean {
  return pickMime()?.extension === 'mp4'
}

function audioElements(project: Project, elementFor: (clip: Clip) => MediaElement | null): HTMLMediaElement[] {
  const out: HTMLMediaElement[] = []
  const seen = new Set<HTMLMediaElement>()
  for (const clip of project.clips) {
    if (!clip.mediaId) continue
    if (clip.track !== 'V1' && clip.track !== 'A1' && clip.track !== 'A2') continue
    const el = elementFor(clip)
    if (!el || el instanceof HTMLImageElement) continue
    const media = el as HTMLVideoElement | HTMLAudioElement
    if (seen.has(media)) continue
    seen.add(media)
    out.push(media)
  }
  return out
}

function describeError(error: unknown): string {
  if (error instanceof DOMException) return `${error.name}: ${error.message}`
  if (error instanceof Error) return error.message
  return String(error)
}

interface AttemptContext {
  options: ExportOptions
  candidate: Candidate
  usedAudio: HTMLMediaElement[]
  duration: number
}

async function recordOnce({ options, candidate, usedAudio, duration }: AttemptContext): Promise<Blob> {
  const { project, elementFor, canvas, fps, bitrate, onProgress, signal, drawFrame } = options
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('캔버스를 초기화할 수 없습니다.')

  canvas.width = project.width
  canvas.height = project.height
  drawFrame(ctx, 0)

  const stream = canvas.captureStream(fps)
  const dest = startExportMix()
  for (const el of usedAudio) {
    getGain(el)
    setElementGain(el, 0)
    connectGainToExport(el)
  }
  for (const track of dest.stream.getAudioTracks()) stream.addTrack(track)

  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: candidate.mime,
      videoBitsPerSecond: bitrate,
      audioBitsPerSecond: 128_000,
    })
  } catch (error) {
    stopExportMix()
    stream.getTracks().forEach((track) => track.stop())
    throw new Error(`${candidate.extension.toUpperCase()} 녹화를 시작할 수 없습니다 (${describeError(error)})`)
  }

  const chunks: BlobPart[] = []
  let failure: Error | null = null
  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data)
    }
    recorder.onstop = () => {
      if (failure) reject(failure)
      else resolve(new Blob(chunks, { type: candidate.mime }))
    }
    recorder.onerror = (event) => {
      const err = (event as unknown as { error?: DOMException }).error
      failure = new Error(`${candidate.extension.toUpperCase()} 인코더 오류 (${describeError(err)})`)
    }
  })

  // park every source at its in-point before the clock starts
  for (const clip of project.clips) {
    const el = elementFor(clip)
    if (el && !(el instanceof HTMLImageElement)) {
      const media = el as HTMLMediaElement
      media.pause()
      try {
        media.currentTime = clip.inPoint
      } catch {
        /* not seekable yet */
      }
    }
  }

  recorder.start(1000)
  const startWall = performance.now()
  let raf = 0
  let cancelled = false

  const abortHandler = () => {
    cancelled = true
    cancelAnimationFrame(raf)
    if (recorder.state !== 'inactive') recorder.stop()
  }
  signal.addEventListener('abort', abortHandler, { once: true })

  await new Promise<void>((resolve) => {
    const tick = () => {
      if (cancelled || failure) return resolve()
      const elapsed = (performance.now() - startWall) / 1000
      const time = Math.min(duration, elapsed)
      syncPlayback({ project, time, playing: true, elementFor, setGain: setElementGain })
      drawFrame(ctx, time)
      onProgress(Math.min(1, time / duration), time)
      if (elapsed >= duration + 0.08) {
        resolve()
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
  })

  signal.removeEventListener('abort', abortHandler)
  drawFrame(ctx, Math.max(0, duration - 0.001))
  await new Promise((r) => window.setTimeout(r, 220))
  if (recorder.state !== 'inactive') recorder.stop()
  else if (failure) throw failure
  const blob = await finished
  for (const el of usedAudio) el.pause()
  stopExportMix()
  stream.getTracks().forEach((track) => track.stop())
  if (signal.aborted) throw new DOMException('cancelled', 'AbortError')
  return blob
}

/**
 * Records the compositor canvas in real time with the Web Audio mix, so subtitles,
 * Ken Burns motion, fades and audio land in the file as in the preview.
 */
export async function exportVideo(options: ExportOptions): Promise<ExportResult> {
  const { project, elementFor, signal, onProgress, drawFrame, canvas } = options
  const duration = projectDuration(project)
  if (duration <= 0.05) throw new Error('타임라인이 비어 있습니다. 클립을 먼저 올려 주세요.')
  if (!pickMime()) throw new Error('이 브라우저는 영상 녹화(MediaRecorder)를 지원하지 않습니다. Chrome을 사용해 주세요.')

  await resumeAudio()
  getAudioContext()
  const usedAudio = audioElements(project, elementFor)
  const candidates = MIME_CANDIDATES.filter((c) => MediaRecorder.isTypeSupported(c.mime))

  let lastError: Error | null = null
  let attempt = 0
  for (const candidate of candidates) {
    if (signal.aborted) throw new DOMException('cancelled', 'AbortError')
    attempt++
    try {
      onProgress(0, 0, attempt > 1 ? `${candidate.extension.toUpperCase()}로 다시 시도 중…` : undefined)
      const blob = await recordOnce({ options, candidate, usedAudio, duration })
      if (blob.size < 1024) throw new Error('영상 데이터가 만들어지지 않았습니다')
      syncPlayback({ project, time: 0, playing: false, elementFor, setGain: setElementGain })
      return { blob, mimeType: candidate.mime, extension: candidate.extension, duration, attempts: attempt }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      if (signal.aborted) throw new DOMException('cancelled', 'AbortError')
      lastError = error instanceof Error ? error : new Error(String(error))
      // An interrupted attempt must not leave audio routed to a dead mix.
      for (const el of usedAudio) {
        el.pause()
        setElementGain(el, 0)
      }
      stopExportMix()
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
      void drawFrame
    }
  }

  throw lastError ?? new Error('내보내기에 실패했습니다.')
}
