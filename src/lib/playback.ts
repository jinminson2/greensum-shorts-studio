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

interface DesiredState {
  clip: Clip
  target: number
  gain: number
}

/**
 * Keeps every video/audio element aligned to the playhead and applies clip volume + fades.
 *
 * One media element can back several clips (e.g. right after a split, or the same BGM used
 * twice). Each element is therefore evaluated once: it plays when any of its clips is active,
 * using the clip that started last. Pausing on the inactive sibling every frame would make
 * the sound stutter and corrupt an in-progress recording.
 */
export function syncPlayback({ project, time, playing, elementFor, setGain }: SyncOptions): void {
  const desired = new Map<HTMLMediaElement, DesiredState | null>()

  for (const clip of project.clips) {
    if (clip.track !== 'V1' && clip.track !== 'A1' && clip.track !== 'A2') continue
    if (!clip.mediaId) continue
    const el = elementFor(clip)
    if (!el || el instanceof HTMLImageElement) continue
    const media = el as HTMLMediaElement

    const trackMuted = project.tracks[clip.track].muted
    const active = !trackMuted && isClipActive(clip, time)
    if (!active) {
      if (!desired.has(media)) desired.set(media, null)
      continue
    }

    const rawTarget = clip.inPoint + clipLocalTime(clip, time)
    const limit = Number.isFinite(media.duration) && media.duration > 0 ? Math.max(0, media.duration - 0.03) : rawTarget
    const target = Math.min(limit, Math.max(0, rawTarget))
    const gain = clip.volume * fadeFactor(clip, time)

    const current = desired.get(media)
    if (!current || clip.start > current.clip.start) {
      desired.set(media, { clip, target, gain })
    }
  }

  for (const [media, state] of desired) {
    if (!state) {
      if (!media.paused) media.pause()
      setGain(media, 0)
      continue
    }

    if (playing) {
      if (Math.abs(media.currentTime - state.target) > 0.28) {
        try {
          media.currentTime = state.target
        } catch {
          /* not seekable yet */
        }
      }
      if (media.paused) media.play().catch(() => undefined)
    } else {
      if (!media.paused) media.pause()
      if (Math.abs(media.currentTime - state.target) > 0.04) {
        try {
          media.currentTime = state.target
        } catch {
          /* not seekable yet */
        }
      }
    }
    setGain(media, state.gain)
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
