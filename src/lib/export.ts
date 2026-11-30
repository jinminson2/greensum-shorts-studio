import type { Clip, Project } from '../types'
import { TRACK_META } from '../types'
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
  onProgress: (progress: number, elapsed: number) => void
  signal: AbortSignal
  drawFrame: (ctx: CanvasRenderingContext2D, time: number) => void
}

export interface ExportResult {
  blob: Blob
  mimeType: string
  extension: 'mp4' | 'webm'
  duration: number
}

const MIME_CANDIDATES: Array<{ mime: string; extension: 'mp4' | 'webm' }> = [
  // Chrome's MP4 muxer records video+audio reliably with the plain container type;
  // explicit "avc1,...,mp4a" strings silently drop the audio track on some builds.
  { mime: 'video/mp4', extension: 'mp4' },
  { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
  { mime: 'video/mp4;codecs=avc1', extension: 'mp4' },
  { mime: 'video/webm;codecs=vp9,opus', extension: 'webm' },
  { mime: 'video/webm;codecs=vp8,opus', extension: 'webm' },
  { mime: 'video/webm', extension: 'webm' },
]

export function pickMime(): { mime: string; extension: 'mp4' | 'webm' } | null {
  if (typeof MediaRecorder === 'undefined') return null
  for (const candidate of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(candidate.mime)) return candidate
  }
  return null
}

export function mp4Supported(): boolean {
  const picked = pickMime()
  return picked?.extension === 'mp4'
}

/** Audio-bearing clips (video + audio) that must join the export mix. */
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

/**
 * Recorded export: the compositor canvas is captured in real time together with
 * the Web Audio mix, so subtitles, Ken Burns motion, fades and audio all end up
 * in the file exactly (timing-wise) as in the preview.
 */
export async function exportVideo(options: ExportOptions): Promise<ExportResult> {
  const { project, elementFor, canvas, fps, bitrate, onProgress, signal, drawFrame } = options
  const duration = projectDuration(project)
  if (duration <= 0.05) throw new Error('타임라인이 비어 있습니다. 클립을 먼저 올려 주세요.')
  const picked = pickMime()
  if (!picked) throw new Error('이 브라우저는 영상 녹화(MediaRecorder)를 지원하지 않습니다. Chrome을 사용해 주세요.')

  canvas.width = project.width
  canvas.height = project.height
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('캔버스를 초기화할 수 없습니다.')

  await resumeAudio()
  const audioCtx = getAudioContext()

  // Draw the first frame before the stream starts so the file never opens black.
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

  const recorder = new MediaRecorder(stream, {
    mimeType: picked.mime,
    videoBitsPerSecond: bitrate,
    audioBitsPerSecond: 192_000,
  })

  const chunks: BlobPart[] = []
  let stopped = false
  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data)
    }
    recorder.onstop = () => {
      stopped = true
      resolve(new Blob(chunks, { type: picked.mime }))
    }
    recorder.onerror = (event) => {
      stopped = true
      const err = (event as unknown as { error?: DOMException }).error
      reject(err ?? new Error('녹화 중 오류가 발생했습니다.'))
    }
  })

  // Make sure every media element is parked at the right in-point.
  for (const clip of project.clips) {
    const el = elementFor(clip)
    if (el && !(el instanceof HTMLImageElement)) {
      const media = el as HTMLMediaElement
      media.pause()
      try {
        media.currentTime = clip.inPoint
      } catch {
        /* ignore */
      }
    }
  }

  recorder.start(500)
  const startWall = performance.now()
  let raf = 0
  let cancelled = false

  const stopEverything = () => {
    cancelled = true
    cancelAnimationFrame(raf)
    syncPlayback({ project, time: 0, playing: false, elementFor, setGain: setElementGain })
    for (const el of usedAudio) {
      el.pause()
      setElementGain(el, 0)
    }
    stopExportMix()
  }

  const abortHandler = () => {
    stopEverything()
    if (recorder.state !== 'inactive') recorder.stop()
  }
  signal.addEventListener('abort', abortHandler, { once: true })

  await new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (cancelled) return resolve()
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
    void audioCtx
    void reject
  })

  // Hold the final frame for a beat so the recorder flushes it, then stop.
  drawFrame(ctx, Math.max(0, duration - 0.001))
  await new Promise((r) => window.setTimeout(r, 220))
  if (recorder.state !== 'inactive') recorder.stop()
  const blob = await finished
  signal.removeEventListener('abort', abortHandler)
  syncPlayback({ project, time: 0, playing: false, elementFor, setGain: setElementGain })
  for (const el of usedAudio) {
    el.pause()
    setElementGain(el, 0)
  }
  stopExportMix()
  if (!stopped) throw new Error('녹화가 비정상 종료되었습니다.')
  if (signal.aborted) throw new DOMException('cancelled', 'AbortError')
  if (blob.size < 1024) throw new Error('영상 데이터가 만들어지지 않았습니다. 다시 시도해 주세요.')

  return { blob, mimeType: picked.mime, extension: picked.extension, duration }
}

export function trackLabel(trackId: keyof typeof TRACK_META): string {
  return TRACK_META[trackId].label
}
