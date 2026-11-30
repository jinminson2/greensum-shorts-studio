/**
 * 아카데미 로고 이미지 (투명 PNG).
 * tools/make_logos.py 가 흰 배경 JPG 에서 잘라 만든 결과물을 그대로 씁니다.
 *  - greensum.png      그린섬미술학원 (짙은 회색 글자 + 빨간 G)
 *  - greensum-light.png 어두운 영상용 화이트 버전
 *  - anisum.png / anisum-light.png  애니섬만화학원
 */
export type LogoId = 'greensum' | 'anisum'
export type LogoInk = 'color' | 'light'

export const LOGO_LABEL: Record<LogoId, string> = {
  greensum: '그린섬미술학원',
  anisum: '애니섬만화학원',
}

const BASE = import.meta.env.BASE_URL || './'

export function logoUrl(id: LogoId, ink: LogoInk): string {
  const file = ink === 'light' ? `${id}-light.png` : `${id}.png`
  return new URL(`${BASE}logos/${file}`, document.baseURI).href
}

const cache = new Map<string, HTMLImageElement>()
let preloaded = false

/** 로고 이미지 (아직 로딩 중이면 null — 다음 프레임에 그려집니다) */
export function logoImage(id: LogoId, ink: LogoInk = 'color'): HTMLImageElement | null {
  const key = `${id}-${ink}`
  let img = cache.get(key)
  if (!img) {
    img = new Image()
    img.decoding = 'async'
    img.src = logoUrl(id, ink)
    cache.set(key, img)
  }
  return img.complete && img.naturalWidth > 0 ? img : null
}

/** 원본 픽셀 비율 (로고 높이 계산용). 로딩 전에는 실측값으로 대체합니다. */
export function logoAspect(id: LogoId): number {
  const img = logoImage(id, 'color') ?? logoImage(id, 'light')
  if (img && img.naturalWidth > 0) return img.naturalWidth / img.naturalHeight
  return id === 'greensum' ? 896 / 112 : 719 / 118
}

/** 모든 변형을 미리 받아 두고, 준비되면 콜백으로 다시 그리게 합니다. */
export function preloadLogos(onReady?: () => void): Promise<void> {
  if (preloaded) {
    onReady?.()
    return Promise.resolve()
  }
  preloaded = true
  const jobs: Array<Promise<void>> = []
  for (const id of ['greensum', 'anisum'] as LogoId[]) {
    for (const ink of ['color', 'light'] as LogoInk[]) {
      const img = logoImage(id, ink)
      if (img) continue
      const entry = cache.get(`${id}-${ink}`)
      if (!entry) continue
      jobs.push(
        new Promise<void>((resolve) => {
          if (entry.complete) return resolve()
          entry.addEventListener('load', () => resolve(), { once: true })
          entry.addEventListener('error', () => resolve(), { once: true })
        }),
      )
    }
  }
  return Promise.all(jobs).then(() => {
    onReady?.()
  })
}
