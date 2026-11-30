import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import type { ExportOptions, ExportResult } from './exportTypes'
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

/** H.264 levels that can carry 1080x1920; the first supported one wins. */
const AVC_CODECS = ['avc1.4d0028', 'avc1.640028', 'avc1.4d0034', 'avc1.640034', 'avc1.42E01E']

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

export function webCodecsAvailable(): boolean {
  return (
    typeof VideoEncoder !== 'undefined' &&
    typeof AudioEncoder !== 'undefined' &&
    typeof MediaStreamTrackProcessor !== 'undefined' &&
    typeof VideoFrame !== 'undefined'
  )
}

/** True when this browser can encode a real H.264 MP4 at the project's size. */
export async function canEncodeH264(width: number, height: number, fps: number, bitrate: number): Promise<boolean> {
  if (!webCodecsAvailable()) return false
  for (const codec of AVC_CODECS) {
    try {
      const result = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        framerate: fps,
        bitrate,
        avc: { format: 'avc' },
      })
      if (result.supported) return true
    } catch {
      /* try the next level */
    }
  }
  return false
}

/**
 * Some Chrome builds advertise AAC support but fail on the first real encode
 * (no licensed AAC encoder). Probe once with a silent frame.
 */
async function aacAvailable(sampleRate: number, channels: number): Promise<boolean> {
  try {
    const support = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels: channels,
      bitrate: 128_000,
    })
    if (!support.supported) return false
    let produced = false
    const probe = new AudioEncoder({
      output: () => {
        produced = true
      },
      error: () => undefined,
    })
    probe.configure({ codec: 'mp4a.40.2', sampleRate, numberOfChannels: channels, bitrate: 128_000 })
    const silence = new Float32Array(1024 * channels)
    const data = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: 1024,
      numberOfChannels: channels,
      timestamp: 0,
      data: silence,
    })
    probe.encode(data)
    data.close()
    await probe.flush().catch(() => undefined)
    probe.close()
    return produced
  } catch {
    return false
  }
}

/**
 * H.264 MP4 export through WebCodecs + mp4-muxer.
 *
 * Frames are drawn by the same compositor as the preview and encoded by VideoEncoder;
 * the Web Audio mix is encoded as AAC through MediaStreamTrackProcessor. Rendering still
 * runs on the wall clock, because video/audio sources are played by the browser.
 */
export async function exportMp4WebCodecs(options: ExportOptions): Promise<ExportResult> {
  const { project, elementFor, canvas, fps, bitrate, onProgress, signal, drawFrame } = options
  const duration = projectDuration(project)
  if (duration <= 0.05) throw new Error('타임라인이 비어 있습니다.')
  if (!webCodecsAvailable()) throw new Error('이 브라우저는 WebCodecs를 지원하지 않습니다.')

  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('캔버스를 초기화할 수 없습니다.')
  canvas.width = project.width
  canvas.height = project.height
  drawFrame(ctx, 0)

  let codec = ''
  for (const candidate of AVC_CODECS) {
    try {
      const result = await VideoEncoder.isConfigSupported({
        codec: candidate,
        width: project.width,
        height: project.height,
        framerate: fps,
        bitrate,
        avc: { format: 'avc' },
      })
      if (result.supported) {
        codec = candidate
        break
      }
    } catch {
      /* next */
    }
  }
  if (!codec) throw new Error('H.264 인코더를 사용할 수 없습니다.')

  await resumeAudio()
  const audioCtx = getAudioContext()
  const dest = startExportMix()
  const usedAudio = audioElements(project, elementFor)
  for (const el of usedAudio) {
    getGain(el)
    setElementGain(el, 0)
    connectGainToExport(el)
  }
  const track = dest.stream.getAudioTracks()[0]
  const settings = track?.getSettings?.() ?? {}
  const trackRate = settings.sampleRate || audioCtx.sampleRate || 48000
  const channels = Math.min(2, settings.channelCount || 2)
  // AAC is the Instagram-friendly codec; Chromium builds without a licensed AAC
  // encoder fall back to Opus inside the same MP4 container.
  const useAac = await aacAvailable(trackRate, channels)
  const audioCodec: 'aac' | 'opus' = useAac ? 'aac' : 'opus'
  const sampleRate = useAac ? trackRate : 48000

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: project.width, height: project.height, frameRate: fps },
    audio: { codec: audioCodec, numberOfChannels: channels, sampleRate },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'strict',
  })

  let fatal: Error | null = null
  let audioBase = -1

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addVideoChunk(chunk, meta)
      } catch (error) {
        fatal = error instanceof Error ? error : new Error(String(error))
      }
    },
    error: (error) => {
      fatal = new Error(`H.264 인코더 오류 (${error.name}: ${error.message})`)
    },
  })
  videoEncoder.configure({
    codec,
    width: project.width,
    height: project.height,
    bitrate,
    framerate: fps,
    latencyMode: 'quality',
    avc: { format: 'avc' },
  })

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => {
      try {
        if (audioBase < 0) audioBase = chunk.timestamp
        muxer.addAudioChunk(chunk, meta, Math.max(0, chunk.timestamp - audioBase))
      } catch (error) {
        fatal = error instanceof Error ? error : new Error(String(error))
      }
    },
    error: (error) => {
      fatal = new Error(`AAC 인코더 오류 (${error.name}: ${error.message})`)
    },
  })
  audioEncoder.configure({
    codec: useAac ? 'mp4a.40.2' : 'opus',
    sampleRate,
    numberOfChannels: channels,
    bitrate: 128_000,
  })

  let reader: ReadableStreamDefaultReader<AudioData> | null = null
  let pump: Promise<void> = Promise.resolve()
  if (track) {
    const processor = new MediaStreamTrackProcessor({ track })
    reader = processor.readable.getReader()
    pump = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader!.read()
          if (done) break
          const data = value
          if (audioEncoder.state === 'configured') audioEncoder.encode(data)
          data.close()
        }
      } catch {
        /* stream cancelled at the end */
      }
    })()
  }

  const totalFrames = Math.max(1, Math.round(duration * fps))
  const frameDurUs = Math.round(1_000_000 / fps)
  let frameIndex = 0
  let cancelled = false
  const abortHandler = () => {
    cancelled = true
  }
  signal.addEventListener('abort', abortHandler, { once: true })

  const startWall = performance.now()
  const frameInterval = 1000 / fps
  let nextFrameAt = startWall
  await new Promise<void>((resolve) => {
    const tick = () => {
      if (cancelled || fatal) return resolve()
      const now = performance.now()
      const elapsed = (now - startWall) / 1000
      const time = Math.min(duration, elapsed)

      // Draw + encode only when the next frame is due: redrawing on every rAF starves
      // the encoder's output callbacks and the file ends up short.
      if (now >= nextFrameAt || elapsed >= duration) {
        nextFrameAt = now + frameInterval
        syncPlayback({ project, time, playing: true, elementFor, setGain: setElementGain })
        drawFrame(ctx, time)
        if (videoEncoder.state === 'configured' && videoEncoder.encodeQueueSize < 120) {
          const frame = new VideoFrame(canvas, {
            timestamp: Math.min(frameIndex, totalFrames - 1) * frameDurUs,
            duration: frameDurUs,
          })
          videoEncoder.encode(frame, { keyFrame: frameIndex % (fps * 2) === 0 })
          frame.close()
        }
        frameIndex = Math.min(totalFrames, frameIndex + 1)
      }

      onProgress(Math.min(1, time / duration), time)
      if (elapsed >= duration + 0.04) {
        resolve()
        return
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })

  signal.removeEventListener('abort', abortHandler)

  // top up the remaining frames so the track ends exactly at `duration`
  while (frameIndex < totalFrames && !fatal) {
    if (videoEncoder.state === 'configured' && videoEncoder.encodeQueueSize < 120) {
      const frame = new VideoFrame(canvas, { timestamp: frameIndex * frameDurUs, duration: frameDurUs })
      videoEncoder.encode(frame, { keyFrame: frameIndex % (fps * 2) === 0 })
      frame.close()
      frameIndex++
    } else {
      await new Promise((r) => window.setTimeout(r, 40))
    }
  }

  for (const el of usedAudio) {
    el.pause()
    setElementGain(el, 0)
  }
  // MediaStreamTrackProcessor's reader can leave cancel()/read() pending forever;
  // the encoders already hold everything we need, so never block on it.
  const timed = <T>(p: Promise<T | void>, ms: number) =>
    Promise.race([p.catch(() => undefined), new Promise<undefined>((r) => setTimeout(r, ms))])
  await timed(reader?.cancel() ?? Promise.resolve(), 600)
  await timed(pump, 600)

  if (signal.aborted) {
    videoEncoder.close()
    audioEncoder.close()
    stopExportMix()
    throw new DOMException('cancelled', 'AbortError')
  }
  if (fatal) {
    videoEncoder.close()
    audioEncoder.close()
    stopExportMix()
    throw fatal
  }

  onProgress(1, duration, '마무리 중… 파일을 쓰고 있어요')
  // Some Chrome builds never resolve flush() for one of the encoders; the muxer
  // already has every chunk that was emitted, so cap the wait instead of hanging.
  await timed(videoEncoder.flush(), 25_000)
  await timed(audioEncoder.flush(), 6000)
  try {
    videoEncoder.close()
    audioEncoder.close()
  } catch {
    /* already closed */
  }
  stopExportMix()

  try {
    muxer.finalize()
  } catch (error) {
    throw new Error(`MP4 파일을 마무리하지 못했습니다 (${error instanceof Error ? error.message : String(error)})`)
  }
  const buffer = (muxer.target as ArrayBufferTarget).buffer
  if (!buffer || buffer.byteLength < 1024) throw new Error('MP4 데이터가 만들어지지 않았습니다.')
  syncPlayback({ project, time: 0, playing: false, elementFor, setGain: setElementGain })

  return {
    blob: new Blob([buffer], { type: 'video/mp4' }),
    mimeType: 'video/mp4',
    extension: 'mp4',
    duration,
    engine: 'webcodecs',
    audioCodec,
  }
}
