/**
 * 자막용 상업용 무료 한글 폰트 — 전부 눈누(noonnu)·Google Fonts·jsDelivr에서 무료 배포되는
 * 상업적 사용 가능 폰트입니다. (영상 자막·광고 사용 허용)
 */
export interface SubtitleFont {
  id: string
  label: string
  family: string
  hint: string
  weight: number
  vibe: 'cute' | 'impact' | 'clean' | 'calm'
}

export const SUBTITLE_FONTS: SubtitleFont[] = [
  { id: 'pretendard', label: '프리텐다드 (기본)', family: 'Pretendard Variable', hint: '가독성 좋은 기본 고딕', weight: 700, vibe: 'clean' },
  { id: 'cafe24', label: '카페24 써라운드 · 귀여움', family: 'Cafe24 Ssurround', hint: '둥글둥글 아기자기한 느낌', weight: 700, vibe: 'cute' },
  { id: 'jua', label: '주아체 · 귀여움', family: 'Jua', hint: '손글씨 같은 친근한 자막', weight: 400, vibe: 'cute' },
  { id: 'bmhanna', label: '배민 한나체 Pro · 귀여움', family: 'BM HANNA Pro', hint: '통통 튀는 학원 홍보 자막', weight: 400, vibe: 'cute' },
  { id: 'dongle', label: '동글체 · 귀여움', family: 'Dongle', hint: '동글동글 말랑한 느낌', weight: 700, vibe: 'cute' },
  { id: 'cookie', label: '쿠키런 · 귀여움', family: 'CookieRun', hint: '게임 같은 발랄한 임팩트', weight: 400, vibe: 'cute' },
  { id: 'gmarket', label: '지마켓 산스 Bold · 임팩트', family: 'Gmarket Sans', hint: '깔끔하고 강한 정보형 자막', weight: 700, vibe: 'impact' },
  { id: 'blackhan', label: '검은고딕 · 임팩트', family: 'Black Han Sans', hint: '3초 후킹용 굵은 자막', weight: 400, vibe: 'impact' },
  { id: 'dohyeon', label: '도현체 · 임팩트', family: 'Do Hyeon', hint: '큼직하고 또렷한 자막', weight: 400, vibe: 'impact' },
  { id: 'ohsquare', label: '카페24 아네모네 · 임팩트', family: 'Cafe24 Ohsquare', hint: '각진 레트로 임팩트', weight: 400, vibe: 'impact' },
  { id: 'noto', label: 'Noto Sans KR · 깔끔', family: 'Noto Sans KR', hint: '안정적인 정보 전달', weight: 700, vibe: 'clean' },
  { id: 'myeongjo', label: '나눔명조 · 차분', family: 'Nanum Myeongjo', hint: '원장 코멘트·설명에 차분하게', weight: 700, vibe: 'calm' },
  { id: 'gowun', label: '고운돋움 · 차분', family: 'Gowun Dodum', hint: '부드러운 손글씨 느낌', weight: 400, vibe: 'calm' },
]

const DEFAULT_STACK =
  '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif'

export function subtitleFontStack(family?: string): string {
  if (!family) return DEFAULT_STACK
  return `"${family}", ${DEFAULT_STACK}`
}

export function fontLabel(family?: string): string {
  return SUBTITLE_FONTS.find((f) => f.family === family)?.label ?? family ?? '프리텐다드 (기본)'
}

/** 한 번에 스타일을 바꾸는 자막 프리셋 (폰트 + 색 + 박스) */
export interface SubtitlePreset {
  id: string
  label: string
  emoji: string
  patch: Record<string, unknown>
}

export const SUBTITLE_PRESETS: SubtitlePreset[] = [
  {
    id: 'yellow-impact',
    label: '노랑 임팩트',
    emoji: '⚡',
    patch: {
      fontFamily: 'Black Han Sans',
      fontSize: 62,
      textColor: '#FFE14D',
      boxColor: '#000000',
      boxOpacity: 0.82,
      bold: true,
      outline: false,
      shadow: true,
      posY: 0.8,
      align: 'center',
    },
  },
  {
    id: 'cute-pink',
    label: '귀여운 핑크',
    emoji: '🎀',
    patch: {
      fontFamily: 'Cafe24 Ssurround',
      fontSize: 56,
      textColor: '#FF5FA2',
      boxColor: '#FFFFFF',
      boxOpacity: 0.92,
      bold: true,
      outline: false,
      shadow: false,
      posY: 0.78,
      align: 'center',
    },
  },
  {
    id: 'black-box',
    label: '블랙박스 깔끔',
    emoji: '⬛',
    patch: {
      fontFamily: 'Gmarket Sans',
      fontSize: 52,
      textColor: '#FFFFFF',
      boxColor: '#0B120E',
      boxOpacity: 0.86,
      bold: true,
      outline: false,
      shadow: false,
      posY: 0.79,
      align: 'center',
    },
  },
  {
    id: 'white-outline',
    label: '외곽선 또렷',
    emoji: '✏️',
    patch: {
      fontFamily: 'Jua',
      fontSize: 58,
      textColor: '#FFFFFF',
      boxOpacity: 0,
      bold: true,
      outline: true,
      shadow: false,
      posY: 0.8,
      align: 'center',
    },
  },
]

/** 캔버스에서 쓰기 전에 해당 폰트를 실제로 내려받아 둔다. */
export async function preloadSubtitleFonts(): Promise<void> {
  if (!('fonts' in document)) return
  await Promise.all(
    SUBTITLE_FONTS.map((font) =>
      document.fonts.load(`${font.weight} 52px "${font.family}"`).catch(() => undefined),
    ),
  )
}
