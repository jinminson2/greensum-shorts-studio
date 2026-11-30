export type TrackId = 'V2' | 'V1' | 'A1' | 'A2'
export type MediaKind = 'video' | 'image' | 'audio'
export type KenBurns = 'none' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right'
export type FitMode = 'cover' | 'contain'

export interface MediaAsset {
  id: string
  name: string
  kind: MediaKind
  mimeType: string
  /** seconds; 0 for images */
  duration: number
  width: number
  height: number
  thumbnail?: string
  createdAt: number
  /** demo asset generated in-browser, not restorable after clearing storage */
  synthetic?: boolean
}

export interface Clip {
  id: string
  track: TrackId
  name: string
  mediaId: string | null
  /** timeline position (s) */
  start: number
  /** visible length on timeline (s) */
  duration: number
  /** trim offset into the source media (s) */
  inPoint: number

  // transform / motion
  fit: FitMode
  scale: number
  offsetX: number
  offsetY: number
  kenBurns: KenBurns

  // audio
  volume: number
  fadeIn: number
  fadeOut: number

  // subtitle / text overlay
  text?: string
  fontSize?: number
  textColor?: string
  boxColor?: string
  boxOpacity?: number
  posY?: number
  align?: 'left' | 'center' | 'right'
  bold?: boolean
  outline?: boolean

  // placeholder look (used when mediaId is null)
  bg?: string
  label?: string
  accent?: string
}

export interface TrackState {
  label: string
  muted: boolean
  hidden: boolean
}

export interface Watermark {
  enabled: boolean
  text: string
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
}

export interface Project {
  version: 2
  id: string
  name: string
  width: number
  height: number
  fps: number
  tracks: Record<TrackId, TrackState>
  clips: Clip[]
  watermark: Watermark
  createdAt: number
  updatedAt: number
}

export interface ClaudeScene {
  id?: string | number
  duration?: number
  narration?: string
  subtitle?: string
  visual?: string
  imagePrompt?: string
}

export const TRACK_IDS: TrackId[] = ['V2', 'V1', 'A1', 'A2']

export const TRACK_META: Record<TrackId, { label: string; kind: 'video' | 'audio'; accepts: MediaKind[]; color: string; height: number }> = {
  V2: { label: 'V2 · 자막·오버레이', kind: 'video', accepts: ['image', 'video'], color: '#f5b544', height: 54 },
  V1: { label: 'V1 · 영상·이미지', kind: 'video', accepts: ['video', 'image'], color: '#22c55e', height: 64 },
  A1: { label: 'A1 · 나레이션', kind: 'audio', accepts: ['audio'], color: '#5aa9ff', height: 48 },
  A2: { label: 'A2 · BGM', kind: 'audio', accepts: ['audio'], color: '#a78bfa', height: 48 },
}
