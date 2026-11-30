import type { MediaAsset, MediaKind } from '../types'
import { uid, clamp } from './utils'

/* ------------------------------------------------------------------ */
/* Object URLs for media blobs                                         */
/* ------------------------------------------------------------------ */

const urlById = new Map<string, string>()

export function mediaUrl(id: string, blob: Blob): string {
  const existing = urlById.get(id)
  if (existing) return existing
  const url = URL.createObjectURL(blob)
  urlById.set(id, url)
  return url
}

export function getMediaUrl(id: string): string | undefined {
  return urlById.get(id)
}

export function forgetMedia(id: string): void {
  const url = urlById.get(id)
  if (url) URL.revokeObjectURL(url)
  urlById.delete(id)
  const el = elements.get(id)
  if (el) {
    if (el instanceof HTMLMediaElement) {
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
    elements.delete(id)
  }
}

/* ------------------------------------------------------------------ */
/* Element registry (video / audio / image)                            */
/* ------------------------------------------------------------------ */

export type MediaElement = HTMLVideoElement | HTMLAudioElement | HTMLImageElement

const elements = new Map<string, MediaElement>()

export function peekElement(id: string): MediaElement | undefined {
  return elements.get(id)
}

export function getMediaElement(asset: MediaAsset): MediaElement | null {
  const found = elements.get(asset.id)
  if (found) return found
  const url = getMediaUrl(asset.id)
  if (!url) return null

  let el: MediaElement
  if (asset.kind === 'image') {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    el = img
  } else if (asset.kind === 'video') {
    const v = document.createElement('video')
    v.src = url
    v.preload = 'auto'
    v.playsInline = true
    v.muted = false
    v.volume = 1
    v.crossOrigin = 'anonymous'
    el = v
  } else {
    const a = document.createElement('audio')
    a.src = url
    a.preload = 'auto'
    a.volume = 1
    el = a
  }
  elements.set(asset.id, el)
  return el
}

/* ------------------------------------------------------------------ */
/* Import / probe                                                      */
/* ------------------------------------------------------------------ */

const VIDEO_EXT = ['mp4', 'mov', 'webm', 'm4v', 'ogv']
const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp']
const AUDIO_EXT = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus']

export function kindOf(file: File): MediaKind | null {
  const mime = file.type || ''
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('audio/')) return 'audio'
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (VIDEO_EXT.includes(ext)) return 'video'
  if (IMAGE_EXT.includes(ext)) return 'image'
  if (AUDIO_EXT.includes(ext)) return 'audio'
  return null
}

export const ACCEPT_ATTR =
  'video/mp4,video/quicktime,video/webm,image/*,audio/mpeg,audio/wav,audio/mp4,audio/x-m4a,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp,.mp3,.wav,.m4a'

function waitEvent(el: HTMLMediaElement, event: string, timeoutMs = 15000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => cleanup(() => reject(new Error('timeout'))), timeoutMs)
    const onOk = () => cleanup(resolve)
    const onErr = () => cleanup(() => reject(new Error('decode-error')))
    function cleanup(fn: () => void) {
      window.clearTimeout(timer)
      el.removeEventListener(event, onOk)
      el.removeEventListener('error', onErr)
      fn()
    }
    el.addEventListener(event, onOk, { once: true })
    el.addEventListener('error', onErr, { once: true })
  })
}

async function videoThumbnail(video: HTMLVideoElement, width = 320): Promise<string | undefined> {
  try {
    const vw = video.videoWidth
    const vh = video.videoHeight
    if (!vw || !vh) return undefined
    const canvas = document.createElement('canvas')
    const ratio = vh / vw
    canvas.width = width
    canvas.height = Math.max(1, Math.round(width * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.72)
  } catch {
    return undefined
  }
}

async function imageThumbnail(img: HTMLImageElement, width = 320): Promise<string | undefined> {
  try {
    const canvas = document.createElement('canvas')
    const ratio = img.naturalHeight / img.naturalWidth || 1
    canvas.width = width
    canvas.height = Math.max(1, Math.round(width * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.72)
  } catch {
    return undefined
  }
}

export interface ProbeResult {
  asset: MediaAsset
  blob: Blob
}

/**
 * Reads a picked/dropped file: stores the blob, measures duration and builds a thumbnail.
 * Throws with a readable message when the browser cannot decode the file.
 */
export async function probeFile(file: File): Promise<ProbeResult> {
  const kind = kindOf(file)
  if (!kind) throw new Error(`지원하지 않는 형식: ${file.name}`)

  const id = uid('m')
  const blob = file.slice(0, file.size, file.type || undefined)
  const url = mediaUrl(id, blob)

  if (kind === 'image') {
    const img = new Image()
    img.src = url
    await waitEvent(img as unknown as HTMLMediaElement, 'load', 15000).catch(() => undefined)
    if (!img.naturalWidth) throw new Error(`이미지를 읽을 수 없습니다: ${file.name}`)
    elements.set(id, img)
    return {
      asset: {
        id,
        name: file.name,
        kind,
        mimeType: file.type || 'image/*',
        duration: 0,
        width: img.naturalWidth,
        height: img.naturalHeight,
        thumbnail: await imageThumbnail(img),
        createdAt: Date.now(),
      },
      blob,
    }
  }

  const el = document.createElement(kind === 'video' ? 'video' : 'audio') as HTMLVideoElement | HTMLAudioElement
  el.src = url
  el.preload = 'auto'
  if (el instanceof HTMLVideoElement) {
    el.playsInline = true
    el.muted = true
  }

  try {
    if (el.readyState < 1) await waitEvent(el, 'loadedmetadata')
    if (kind === 'video') {
      // Some MOV/H.264 files report duration only after a seek to the end (Chrome quirk).
      if (!Number.isFinite(el.duration) || el.duration === 0) {
        await new Promise<void>((resolve) => {
          const done = () => resolve()
          el.addEventListener('timeupdate', done, { once: true })
          el.currentTime = 1e9
          window.setTimeout(done, 3000)
        })
        el.currentTime = 0
      }
      el.currentTime = clamp(0.15, 0, Math.max(0.15, (el.duration || 1) / 3))
      await waitEvent(el, 'seeked', 6000).catch(() => undefined)
    }
  } catch {
    forgetMedia(id)
    throw new Error(
      `이 파일은 브라우저에서 재생할 수 없습니다: ${file.name}. MP4(H.264) · WebM 으로 변환해 주세요.`,
    )
  }

  const duration = Number.isFinite(el.duration) ? el.duration : 0
  if (kind === 'video' && duration <= 0) {
    forgetMedia(id)
    throw new Error(`영상 길이를 읽지 못했습니다: ${file.name}. MP4(H.264)로 변환해 주세요.`)
  }

  const thumbnail =
    kind === 'video' ? await videoThumbnail(el as HTMLVideoElement) : undefined

  if (el instanceof HTMLVideoElement) el.currentTime = 0
  elements.set(id, el)

  return {
    asset: {
      id,
      name: file.name,
      kind,
      mimeType: file.type || (kind === 'video' ? 'video/mp4' : 'audio/mpeg'),
      duration,
      width: el instanceof HTMLVideoElement ? el.videoWidth : 0,
      height: el instanceof HTMLVideoElement ? el.videoHeight : 0,
      thumbnail: thumbnail ?? undefined,
      createdAt: Date.now(),
    },
    blob,
  }
}

/** Rebuilds in-memory URLs/elements from stored blobs after a reload. */
export async function hydrateMedia(assets: MediaAsset[], load: (id: string) => Promise<Blob | undefined>): Promise<MediaAsset[]> {
  const alive: MediaAsset[] = []
  for (const asset of assets) {
    const blob = await load(asset.id)
    if (!blob) continue
    mediaUrl(asset.id, blob)
    alive.push({ ...asset, synthetic: false })
  }
  return alive
}
