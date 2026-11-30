import type { LayoutMode, LayoutSettings, Project, Watermark, WatermarkLogo } from '../types'

export const LAYOUT_DEFAULTS: LayoutSettings = {
  mode: 'cover',
  side: 'left',
  blur: 34,
  darken: 24,
  stageAspect: '9:16',
  cardTitle: '',
  cardSubtitle: '',
}

export const LAYOUT_LABELS: Record<LayoutMode, string> = {
  fit: '기본 (맞추기)',
  cover: '꽉 채우기',
  'blur-fill': '블러 배경 채움',
  'side-card': '사이드 카드',
}

export const LAYOUT_HINTS: Record<LayoutMode, string> = {
  fit: '세로 영상을 화면 안에 그대로 넣고 남는 곳은 검정으로 둡니다.',
  cover: '세로 영상으로 화면을 가득 채우고 위·아래를 잘라냅니다.',
  'blur-fill': '같은 영상을 흐리게 깔고 가운데에 또렷한 세로 영상을 올립니다.',
  'side-card': '한쪽에 세로 영상, 다른 쪽에 학원 로고가 들어간 정보 카드를 놓습니다.',
}

export function resolveLayout(project: Pick<Project, 'layout'>): LayoutSettings {
  return { ...LAYOUT_DEFAULTS, ...(project.layout ?? {}) }
}

export type ResolvedWatermark = Required<Watermark>

export const WATERMARK_DEFAULTS: Omit<ResolvedWatermark, 'enabled' | 'text' | 'position'> = {
  logo: 'text' as WatermarkLogo,
  size: 34,
  opacity: 1,
  badge: 'pill',
  badgeOpacity: 0.92,
  ink: 'color',
}

export function resolveWatermark(watermark: Watermark | undefined): ResolvedWatermark {
  return {
    enabled: watermark?.enabled ?? true,
    text: watermark?.text ?? '그린섬',
    position: watermark?.position ?? 'top-right',
    logo: watermark?.logo ?? WATERMARK_DEFAULTS.logo,
    size: watermark?.size ?? WATERMARK_DEFAULTS.size,
    opacity: watermark?.opacity ?? WATERMARK_DEFAULTS.opacity,
    badge: watermark?.badge ?? WATERMARK_DEFAULTS.badge,
    badgeOpacity: watermark?.badgeOpacity ?? WATERMARK_DEFAULTS.badgeOpacity,
    ink: watermark?.ink ?? WATERMARK_DEFAULTS.ink,
  }
}

export const WATERMARK_LOGO_LABELS: Record<WatermarkLogo, string> = {
  greensum: '그린섬미술학원',
  anisum: '애니섬만화학원',
  both: '그린섬 + 애니섬 둘 다',
  text: '텍스트만',
}

/** 가로 프레임에서만 재해석 레이아웃을 씁니다. */
export function isLandscape(project: Pick<Project, 'width' | 'height'>): boolean {
  return project.height > 0 && project.width / project.height > 1.15
}

export function stageAspectValue(setting: LayoutSettings['stageAspect']): number | null {
  switch (setting) {
    case '9:16':
      return 9 / 16
    case '4:5':
      return 4 / 5
    case '1:1':
      return 1
    default:
      return null
  }
}
