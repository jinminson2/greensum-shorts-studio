import type { Clip, MediaAsset, Project } from '../types'
import { TRACK_META } from '../types'
import { hydrateMedia } from './media'
import { idb } from './db'
import { LAYOUT_DEFAULTS } from './layout'
import { uid } from './utils'

export interface ProjectFile {
  format: 'greensum-shorts-studio'
  fileVersion: 1
  savedAt: string
  project: Project
  media: MediaAsset[]
}

export function projectToFile(project: Project, media: MediaAsset[]): ProjectFile {
  return {
    format: 'greensum-shorts-studio',
    fileVersion: 1,
    savedAt: new Date().toISOString(),
    project,
    media,
  }
}

const CLIP_DEFAULTS: Omit<Clip, 'id' | 'track' | 'name' | 'start' | 'duration' | 'mediaId'> = {
  inPoint: 0,
  fit: 'cover',
  scale: 100,
  offsetX: 0,
  offsetY: 0,
  kenBurns: 'none',
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
}

function normalizeClip(raw: unknown, index: number): Clip | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Partial<Clip>
  const track = (['V1', 'V2', 'A1', 'A2'] as const).includes(c.track as never) ? (c.track as Clip['track']) : 'V1'
  const duration = Number(c.duration)
  const start = Number(c.start)
  if (!Number.isFinite(duration) || duration <= 0) return null
  return {
    ...CLIP_DEFAULTS,
    ...c,
    id: typeof c.id === 'string' && c.id ? c.id : uid('c'),
    track,
    name: typeof c.name === 'string' ? c.name : `클립 ${index + 1}`,
    mediaId: typeof c.mediaId === 'string' ? c.mediaId : null,
    start: Number.isFinite(start) && start >= 0 ? start : 0,
    duration,
    inPoint: Number.isFinite(c.inPoint) ? Math.max(0, Number(c.inPoint)) : 0,
    volume: Number.isFinite(c.volume) ? Number(c.volume) : 1,
  }
}

export interface ImportedProject {
  project: Project
  media: MediaAsset[]
  missing: number
}

export async function fileToProject(file: File): Promise<ImportedProject> {
  const text = await file.text()
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('JSON 파일을 읽지 못했습니다.')
  }
  const obj = data as Partial<ProjectFile> & Partial<Project>
  const project = (obj.project ?? obj) as Partial<Project>
  if (!project || !Array.isArray(project.clips)) throw new Error('그린섬 쇼츠 스튜디오 프로젝트 파일이 아닙니다.')

  const width = Number(project.width) || 1080
  const height = Number(project.height) || 1920
  const now = Date.now()

  const normalized: Project = {
    version: 2,
    id: typeof project.id === 'string' ? project.id : uid('p'),
    name: typeof project.name === 'string' && project.name ? project.name : '가져온 프로젝트',
    width,
    height,
    fps: Number(project.fps) || 30,
    tracks: {
      V2: { ...TRACK_META.V2, ...(project.tracks?.V2 ?? {}) } as Project['tracks']['V2'],
      V1: { ...TRACK_META.V1, ...(project.tracks?.V1 ?? {}) } as Project['tracks']['V1'],
      A1: { ...TRACK_META.A1, ...(project.tracks?.A1 ?? {}) } as Project['tracks']['A1'],
      A2: { ...TRACK_META.A2, ...(project.tracks?.A2 ?? {}) } as Project['tracks']['A2'],
    },
    clips: project.clips.map(normalizeClip).filter((c): c is Clip => Boolean(c)),
    watermark: {
      enabled: project.watermark?.enabled ?? true,
      text: project.watermark?.text ?? '그린섬',
      position: project.watermark?.position ?? 'top-right',
      logo: project.watermark?.logo,
      size: project.watermark?.size,
      opacity: project.watermark?.opacity,
      badge: project.watermark?.badge,
      badgeOpacity: project.watermark?.badgeOpacity,
      ink: project.watermark?.ink,
    },
    banner: project.banner,
    layout: project.layout ? { ...LAYOUT_DEFAULTS, ...project.layout } : undefined,
    createdAt: Number(project.createdAt) || now,
    updatedAt: now,
  }

  // Track objects inherit label/muted/hidden from meta, keep only the persisted flags.
  ;(['V2', 'V1', 'A1', 'A2'] as const).forEach((t) => {
    normalized.tracks[t] = {
      label: TRACK_META[t].label,
      muted: Boolean(project.tracks?.[t]?.muted),
      hidden: Boolean(project.tracks?.[t]?.hidden),
    }
  })

  const rawMedia = Array.isArray(obj.media) ? (obj.media as MediaAsset[]) : []
  const usable = rawMedia.filter((m) => m && typeof m.id === 'string')
  const alive = await hydrateMedia(usable, idb.getMedia)
  const idleIds = new Set(alive.map((m) => m.id))
  const media = usable.map((m) => (idleIds.has(m.id) ? alive.find((a) => a.id === m.id)! : m))
  const missing = media.filter((m) => !idleIds.has(m.id)).length

  const knownIds = new Set(media.map((m) => m.id))
  normalized.clips.forEach((c) => {
    if (c.mediaId && !knownIds.has(c.mediaId)) c.mediaId = null
  })

  return { project: normalized, media, missing }
}
