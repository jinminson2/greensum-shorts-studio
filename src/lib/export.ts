import type { Clip } from '../types'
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
import type { ExportOptions, ExportResult } from './exportTypes'
import { canEncodeH264, exportMp4WebCodecs } from './exportWebCodecs'

export type { ExportOptions, ExportResult } from './exportTypes'
export { canEncodeH264 } from './exportWebCodecs'

interface Candidate {
  mime: string
  extension: 'mp4' | 'webm'
}

/** Fallback used only when WebCodecs cannot produce H.264 in this browser. */
const RECORDER_CANDIDATES: Candidate[] = [
  { mime: 'video/webm;codecs=vp9,opus', extension: 'webm' },
  { mime: 'video/webm;codecs=vp8,opus', extension: 'webm' },
  { mime: 'video/webm', extension: 'webm' },
  { mime: 'video/mp4', extension: 'mp4' },
]

export function pickRecorderMime(): Candidate | null {
  if (typeof MediaRecorder === 'undefined') return null
  return RECORDER_CANDIDATES.find((c) => MediaRecorder.isTypeSupported(c.mime)) ?? null
}

function audioElements(project: ExportOptions['project'], elementFor: (clip: Clip) => MediaElement | null) {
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

async function recordOnce(options: ExportOptions, candidate: Candidate): Promise<Blob> {
  const { project, elementFor, canvas, fps, bitrate, onProgress, signal, drawFrame } = options
  const duration = projectDuration(project)
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('캔버스를 초기화할 수 없습니다.')
  canvas.width = project.width
  canvas.height = project.height
  drawFrame(ctx, 0)

  const stream = canvas.captureStream(fps)
  const dest = startExportMix()
  const usedAudio = audioElements(project, elementFor)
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
    stream.getTracks().forEach((t) => t.stop())
    throw new Error(`녹화를 시작할 수 없습니다 (${describeError(error)})`)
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
      failure = new Error(`인코더 오류 (${describeError(err)})`)
    }
  })

  for (const clip of project.clips) {
    const el = elementFor(clip)
    if (el && !(el instanceof HTMLImageElement)) {
      const media = el as HTMLMediaElement
      media.pause()
      try {
        media.currentTime = clip.inPoint
      } catch {
        /* not seekable */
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
  await new Promise((r) => window.setTimeout(r, 200))
  if (recorder.state !== 'inactive') recorder.stop()
  else if (failure) throw failure
  const blob = await finished
  for (const el of usedAudio) el.pause()
  stopExportMix()
  stream.getTracks().forEach((t) => t.stop())
  if (signal.aborted) throw new DOMException('cancelled', 'AbortError')
  return blob
}

/**
 * Exports the timeline to a real video file.
 * 1) WebCodecs H.264 + AAC → MP4 (best for Instagram Reels / YouTube Shorts)
 * 2) MediaRecorder fallback → WebM (VP9 + Opus) when H.264 encoding is unavailable
 */
export async function exportVideo(options: ExportOptions): Promise<ExportResult> {
  const { project, fps, bitrate, onProgress, signal } = options
  const duration = projectDuration(project)
  if (duration <= 0.05) throw new Error('타임라인이 비어 있습니다. 클립을 먼저 올려 주세요.')

  await resumeAudio()
  getAudioContext()

  let lastError: Error | null = null

  if (await canEncodeH264(project.width, project.height, fps, bitrate)) {
    try {
      onProgress(0, 0, 'MP4(H.264/AAC)로 인코딩 중…')
      return await exportMp4WebCodecs(options)
    } catch (error) {
      if (signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) throw error
      lastError = error instanceof Error ? error : new Error(String(error))
      onProgress(0, 0, 'MP4 인코딩이 막혀 WebM으로 다시 시도합니다…')
      stopExportMix()
    }
  }

  const candidate = pickRecorderMime()
  if (!candidate) throw lastError ?? new Error('이 브라우저는 영상 내보내기를 지원하지 않습니다. Chrome을 사용해 주세요.')

  try {
    const blob = await recordOnce(options, candidate)
    if (blob.size < 1024) throw new Error('영상 데이터가 만들어지지 않았습니다')
    syncPlayback({ project, time: 0, playing: false, elementFor: options.elementFor, setGain: setElementGain })
    return { blob, mimeType: candidate.mime, extension: candidate.extension, duration, engine: 'mediarecorder' }
  } catch (error) {
    if (signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) throw error
    const fallbackError = error instanceof Error ? error : new Error(String(error))
    throw lastError
      ? new Error(`${lastError.message} / ${fallbackError.message}`)
      : fallbackError
  }
}
