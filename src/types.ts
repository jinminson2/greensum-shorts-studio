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
  shadow?: boolean
  fontFamily?: string

  /** 색감 보정 (%) */
  brightness?: number
  contrast?: number
  saturation?: number
  /** 선명도 (%) — 그림·데생 타임랩스에 유용 */
  sharpness?: number
  /** 그린스크린 제거 */
  chromaKey?: { enabled: boolean; color?: string; tolerance?: number }

  // placeholder look (used when mediaId is null)
  bg?: string
  label?: string
  accent?: string

  /** AI 재생성 요청 (Higgsfield/Gemini/ElevenLabs) — 배지와 프롬프트를 함께 보관 */
  regen?: {
    tool: RegenTool
    prompt: string
    at: number
    duration?: number
    /** 얼굴 개인정보 보호용 캐릭터화 요청 */
    kind?: 'face-privacy'
  }

  /** 얼굴 가리기 (모자이크·블러·캐릭터 스티커) — 좌표는 원본 대비 0~1 */
  faceCover?: FaceCover
}

export type FaceCoverMode = 'blur' | 'mosaic' | 'sticker'

export interface FaceCover {
  mode: FaceCoverMode
  /** 중심 X (0~1) */
  x: number
  /** 중심 Y (0~1) */
  y: number
  /** 너비 비율 (0~1) */
  w: number
  /** 높이 비율 (0~1) */
  h: number
  /** 블러/모자이크 강도 */
  strength: number
}

export type RegenTool = 'higgsfield' | 'gemini' | 'elevenlabs'

export interface TrackState {
  label: string
  muted: boolean
  hidden: boolean
}

export interface Banner {
  enabled: boolean
  /** 상단 바 높이 (%) */
  topPct: number
  /** 하단 바 높이 (%) */
  bottomPct: number
  color: string
  title: string
  titleColor: string
  titleSize: number
  titleFont?: string
  subtitle: string
  subtitleColor: string
  subtitleSize: number
}

export type WatermarkLogo = 'greensum' | 'anisum' | 'both' | 'text'
export type WatermarkBadge = 'none' | 'pill'
export type WatermarkPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export interface Watermark {
  enabled: boolean
  text: string
  position: WatermarkPosition
  /** 어떤 아카데미 이미지를 쓸지 ('text'면 예전처럼 문구 알약) */
  logo?: WatermarkLogo
  /** 로고 너비 — 화면 너비 대비 % */
  size?: number
  /** 0~1 */
  opacity?: number
  /** 배경 배지: 투명 / 반투명 화이트 알약 */
  badge?: WatermarkBadge
  /** 배지 불투명도 0~1 */
  badgeOpacity?: number
  /** 어두운 영상에서도 읽히는 화이트 로고 */
  ink?: 'color' | 'light'
}

/** 세로 영상을 가로 프레임에 재해석하는 방식 */
export type LayoutMode = 'fit' | 'cover' | 'blur-fill' | 'side-card'

export interface LayoutSettings {
  mode: LayoutMode
  /** 사이드 카드가 놓이는 쪽 (영상은 반대쪽) */
  side: 'left' | 'right'
  /** 블러 세기 (1920 기준 px) */
  blur: number
  /** 블러 배경 어둡게 (%) */
  darken: number
  /** 크리스프 영상의 기준 비율 */
  stageAspect: '9:16' | '4:5' | '1:1' | 'auto'
  /** 사이드 카드 제목 (비우면 프로젝트 이름/배너 제목) */
  cardTitle: string
  /** 사이드 카드 부제 (비우면 배너 서브 문구) */
  cardSubtitle: string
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
  banner?: Banner
  /** 가로(16:9) 재해석 레이아웃 — 없으면 기본값 */
  layout?: LayoutSettings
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
