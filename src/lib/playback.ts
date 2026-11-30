import type { Clip, MediaAsset, Project } from '../types'
import type { MediaElement } from './media'

/** Seconds into the clip's own timeline. */
export function clipLocalTime(clip: Clip, time: number): number {
  return Math.max(0, time - clip.start)
}

export function fadeFactor(clip: Clip, time: number): number {
  const rel = clipLocalTime(clip, time)
  let factor = 1
  if (clip.fadeIn > 0 && rel < clip.fadeIn) factor *= rel / clip.fadeIn
  const remain = clip.duration - rel
  if (clip.fadeOut > 0 && remain < clip.fadeOut) factor *= Math.max(0, remain / clip.fadeOut)
  return Math.max(0, Math.min(1, factor))
}

export function isClipActive(clip: Clip, time: number): boolean {
  return time >= clip.start - 1e-6 && time < clip.start + clip.duration - 1e-6
}

export interface SyncOptions {
  project: Project
  time: number
  playing: boolean
  elementFor: (clip: Clip) => MediaElement | null
  setGain: (el: HTMLMediaElement, value: number) => void
}

/**
 * Keeps every video/audio element aligned to the playhead and applies
 * clip volume + fades. Used by both the preview loop and the exporter,
 * so what you see is what gets recorded.
 */
export function syncPlayback({ project, time, playing, elementFor, setGain }: SyncOptions): void {
  for (const clip of project.clips) {
    if (clip.track !== 'V1' && clip.track !== 'A1' && clip.track !== 'A2') continue
    if (!clip.mediaId) continue
    const el = elementFor(clip)
    if (!el || el instanceof HTMLImageElement) continue
    const media = el as HTMLVideoElement | HTMLAudioElement
    const active = isClipActive(clip, time)
    const track = project.tracks[clip.track]

    if (!active || track.muted) {
      if (!media.paused) media.pause()
      setGain(media, 0)
      continue
    }

    const target = Math.min(
      Number.isFinite(media.duration) ? media.duration - 0.02 : clip.inPoint + clipLocalTime(clip, time),
      Math.max(0, clip.inPoint + clipLocalTime(clip, time)),
    )

    if (playing) {
      const drift = Math.abs(media.currentTime - target)
      if (drift > 0.28) media.currentTime = target
      if (media.paused) {
        media.play().catch(() => undefined)
      }
    } else {
      if (!media.paused) media.pause()
      if (Math.abs(media.currentTime - target) > 0.04) media.currentTime = target
    }

    setGain(media, clip.volume * fadeFactor(clip, time))
  }
}

export function pauseAll(assets: MediaAsset[], elementFor: (clip: Clip) => MediaElement | null, clips: Clip[]): void {
  void assets
  const seen = new Set<MediaElement>()
  for (const clip of clips) {
    const el = elementFor(clip)
    if (el && !(el instanceof HTMLImageElement) && !seen.has(el)) {
      seen.add(el)
      ;(el as HTMLMediaElement).pause()
    }
  }
}
