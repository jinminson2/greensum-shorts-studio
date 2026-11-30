import type { Clip, Project, TrackId } from '../types'
import type { MediaElement } from './media'
import { subtitleFontStack } from './fonts'
import { renderKeyed } from './chroma'
import { isLandscape, resolveLayout, resolveWatermark, stageAspectValue } from './layout'
import type { LayoutSettings } from '../types'
import { logoImage } from './logos'
import type { LogoId } from './logos'

export const FONT_STACK =
  '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif'

export interface DrawOptions {
  project: Project
  time: number
  /** resolve the media element for a clip (null when the media is missing) */
  elementFor: (clip: Clip) => MediaElement | null
  showSafeZone?: boolean
  /** preview only: draw a subtle "no media" hint on placeholders */
  hints?: boolean
}

export function clipsAt(project: Project, track: TrackId, time: number): Clip[] {
  return project.clips.filter(
    (c) => c.track === track && time >= c.start - 1e-6 && time < c.start + c.duration - 1e-6,
  )
}

export function projectDuration(project: Project): number {
  return project.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0)
}

function parsePair(pair: string | undefined, fallback: [string, string]): [string, string] {
  if (!pair) return fallback
  const parts = pair.split('|')
  if (parts.length === 2) return [parts[0], parts[1]]
  return fallback
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  const n = parseInt(full || '000000', 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return `rgba(${r},${g},${b},${alpha})`
}

function mediaReady(el: MediaElement): boolean {
  if (el instanceof HTMLImageElement) return el.complete && el.naturalWidth > 0
  if (el instanceof HTMLVideoElement) return el.readyState >= 2 && el.videoWidth > 0
  return true
}

/* ------------------------------------------------------------------ */
/* 가로(16:9) 재해석 레이아웃 도우미                                    */
/* ------------------------------------------------------------------ */

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** 비율을 유지한 채 프레임을 가득 채우는 사각형 (넘치는 부분은 잘림) */
function coverRect(aspect: number, W: number, H: number, overscan = 1): Rect {
  let w = W
  let h = W / aspect
  if (h < H) {
    h = H
    w = H * aspect
  }
  w *= overscan
  h *= overscan
  return { x: (W - w) / 2, y: (H - h) / 2, w, h }
}

/** 비율을 유지한 채 프레임 안에 들어가는 사각형 (남는 곳은 레터박스) */
function containRect(aspect: number, W: number, H: number): Rect {
  let w = W
  let h = W / aspect
  if (h > H) {
    h = H
    w = H * aspect
  }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h }
}

let stageCanvas: HTMLCanvasElement | null = null
let baseCanvas: HTMLCanvasElement | null = null

function sizedCanvas(current: HTMLCanvasElement | null, w: number, h: number): HTMLCanvasElement {
  const canvas = current ?? document.createElement('canvas')
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  return canvas
}

/** 현재 재생 헤드에 보이는 V1 원본의 비율 (없으면 null) */
function sourceAspectAt(
  project: Project,
  elementFor: (clip: Clip) => MediaElement | null,
  time: number,
): number | null {
  const clip = clipsAt(project, 'V1', time)[0]
  if (!clip) return null
  const el = clip.mediaId ? elementFor(clip) : null
  if (el instanceof HTMLImageElement && el.naturalWidth > 0) return el.naturalWidth / el.naturalHeight
  if (el instanceof HTMLVideoElement && el.videoWidth > 0) return el.videoWidth / el.videoHeight
  return null
}

function stageAspectOf(
  project: Project,
  layout: LayoutSettings,
  elementFor: (clip: Clip) => MediaElement | null,
  time: number,
): number {
  const source = sourceAspectAt(project, elementFor, time)
  if (layout.stageAspect === 'auto') return source ?? project.width / project.height
  const fixed = stageAspectValue(layout.stageAspect) ?? 9 / 16
  // 가로로 찍은 소스는 세로 틀에 억지로 넣지 않는다.
  if (source && source > 1.05) return source
  return fixed
}

function drawPlaceholder(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  project: Project,
  index: number,
  hints: boolean,
) {
  const W = project.width
  const H = project.height
  const [from, to] = parsePair(clip.bg, ['#0b1f16', '#123c2a'])
  const g = ctx.createLinearGradient(0, 0, W, H)
  g.addColorStop(0, from)
  g.addColorStop(1, to)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)

  // soft light blob
  const blob = ctx.createRadialGradient(W * 0.78, H * 0.18, 0, W * 0.78, H * 0.18, W * 0.75)
  blob.addColorStop(0, 'rgba(255,255,255,0.10)')
  blob.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = blob
  ctx.fillRect(0, 0, W, H)

  // faint grid
  ctx.strokeStyle = 'rgba(255,255,255,0.05)'
  ctx.lineWidth = Math.max(1, W / 1080)
  const step = W / 6
  for (let x = step; x < W; x += step) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, H)
    ctx.stroke()
  }

  const accent = clip.accent || '#8ef0b0'
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'

  // index
  ctx.fillStyle = hexToRgba(accent, 0.9)
  ctx.font = `800 ${Math.round(W * 0.16)}px ${FONT_STACK}`
  ctx.fillText(String(index + 1).padStart(2, '0'), W * 0.08, H * 0.26)

  // label
  const label = clip.label || clip.name || '장면'
  ctx.fillStyle = '#f2f6f3'
  const maxWidth = W * 0.84
  let fontSize = Math.round(W * 0.062)
  ctx.font = `700 ${fontSize}px ${FONT_STACK}`
  while (ctx.measureText(label).width > maxWidth && fontSize > 20) {
    fontSize -= 2
    ctx.font = `700 ${fontSize}px ${FONT_STACK}`
  }
  ctx.fillText(label, W * 0.08, H * 0.26 + Math.round(W * 0.1))

  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.font = `500 ${Math.round(W * 0.03)}px ${FONT_STACK}`
  ctx.fillText(hints ? '빈 자리 — 미디어 함에서 이 클립만 교체할 수 있어요' : '그린섬 쇼츠 스튜디오', W * 0.08, H * 0.3 + Math.round(W * 0.12))

  // corner tag
  ctx.fillStyle = 'rgba(0,0,0,0.28)'
  roundRect(ctx, W * 0.08, H * 0.86, W * 0.34, H * 0.052, H * 0.026)
  ctx.fill()
  ctx.fillStyle = hexToRgba(accent, 0.95)
  ctx.font = `600 ${Math.round(W * 0.024)}px ${FONT_STACK}`
  ctx.fillText('SHOT · 미술학원 숏폼', W * 0.1, H * 0.895)
  ctx.restore()
}

function drawMediaClip(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  el: MediaElement,
  project: Project,
  time: number,
) {
  const W = project.width
  const H = project.height
  const iw = el instanceof HTMLImageElement ? el.naturalWidth : (el as HTMLVideoElement).videoWidth
  const ih = el instanceof HTMLImageElement ? el.naturalHeight : (el as HTMLVideoElement).videoHeight
  if (!iw || !ih) return

  const p = clip.duration > 0 ? Math.min(1, Math.max(0, (time - clip.start) / clip.duration)) : 0
  let kenScale = 1
  let kx = 0
  let ky = 0
  switch (clip.kenBurns) {
    case 'zoom-in':
      kenScale = 1 + 0.1 * p
      break
    case 'zoom-out':
      kenScale = 1.1 - 0.1 * p
      break
    case 'pan-left':
      kenScale = 1.08
      kx = (0.5 - p) * 0.07 * W
      break
    case 'pan-right':
      kenScale = 1.08
      kx = (p - 0.5) * 0.07 * W
      break
    case 'none':
    default:
      kenScale = 1
  }

  const base = clip.fit === 'contain' ? Math.min(W / iw, H / ih) : Math.max(W / iw, H / ih)
  const s = base * (clip.scale / 100) * kenScale
  const dw = iw * s
  const dh = ih * s
  const cx = W / 2 + (clip.offsetX / 100) * W + kx
  const cy = H / 2 + (clip.offsetY / 100) * H + ky

  const brightness = clip.brightness ?? 100
  const contrast = clip.contrast ?? 100
  const saturation = clip.saturation ?? 100
  const sharpness = clip.sharpness ?? 100
  const graded = brightness !== 100 || contrast !== 100 || saturation !== 100
  const key = clip.chromaKey
  let source: CanvasImageSource = el as CanvasImageSource
  let keyed = false
  if (key?.enabled || sharpness !== 100) {
    const keyedCanvas = renderKeyed(el as CanvasImageSource, iw, ih, {
      keyColor: key?.color,
      tolerance: key?.tolerance,
      brightness,
      contrast,
      saturation,
      sharpness,
      keyEnabled: Boolean(key?.enabled),
    })
    if (keyedCanvas) {
      source = keyedCanvas
      keyed = true
    }
  }

  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, W, H)
  ctx.clip()
  if (!keyed && graded) {
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`
  }
  if (clip.fadeIn > 0 || clip.fadeOut > 0) {
    const rel = Math.max(0, time - clip.start)
    let alpha = 1
    if (clip.fadeIn > 0 && rel < clip.fadeIn) alpha *= rel / clip.fadeIn
    const remain = clip.duration - rel
    if (clip.fadeOut > 0 && remain < clip.fadeOut) alpha *= Math.max(0, remain / clip.fadeOut)
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
  }
  ctx.drawImage(source, cx - dw / 2, cy - dh / 2, dw, dh)
  if (!keyed && graded) ctx.filter = 'none'
  drawFaceCover(ctx, clip, source, iw, ih, cx - dw / 2, cy - dh / 2, dw, dh)
  ctx.restore()
}

let mosaicCanvas: HTMLCanvasElement | null = null

/** 캐릭터 스티커(간단한 애니풍 얼굴) */
function drawStickerFace(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const cx = x + w / 2
  const cy = y + h / 2
  const r = Math.max(4, Math.min(w, h) / 2)
  ctx.fillStyle = '#FFE3BF'
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
  // 머리카락
  ctx.fillStyle = '#33241C'
  ctx.beginPath()
  ctx.arc(cx, cy - r * 0.08, r * 0.97, Math.PI * 1.02, Math.PI * 1.98)
  ctx.fill()
  // 눈
  ctx.fillStyle = '#241A14'
  ctx.beginPath()
  ctx.arc(cx - r * 0.32, cy + r * 0.1, r * 0.1, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cx + r * 0.32, cy + r * 0.1, r * 0.1, 0, Math.PI * 2)
  ctx.fill()
  // 미소
  ctx.strokeStyle = '#241A14'
  ctx.lineWidth = Math.max(1.5, r * 0.075)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(cx, cy + r * 0.18, r * 0.28, Math.PI * 0.18, Math.PI * 0.82)
  ctx.stroke()
}

/** 얼굴 가리기 — 블러 / 모자이크 / 캐릭터 스티커 */
function drawFaceCover(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  source: CanvasImageSource,
  iw: number,
  ih: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  const fc = clip.faceCover
  if (!fc) return
  const rw = Math.min(1, Math.max(0.05, fc.w ?? 0.42))
  const rh = Math.min(1, Math.max(0.05, fc.h ?? 0.42))
  const rx = Math.min(1, Math.max(0, fc.x ?? 0.5))
  const ry = Math.min(1, Math.max(0, fc.y ?? 0.34))
  const boxW = rw * dw
  const boxH = rh * dh
  if (boxW < 3 || boxH < 3) return
  const x = dx + rx * dw - boxW / 2
  const y = dy + ry * dh - boxH / 2
  const sx = Math.max(0, Math.min(iw, (rx - rw / 2) * iw))
  const sy = Math.max(0, Math.min(ih, (ry - rh / 2) * ih))
  const sw = Math.min(iw - sx, rw * iw)
  const sh = Math.min(ih - sy, rh * ih)
  const strength = Math.max(2, fc.strength ?? 18)

  ctx.save()
  const radius = Math.min(boxW, boxH) * (fc.mode === 'sticker' ? 0.5 : 0.16)
  roundRect(ctx, x, y, boxW, boxH, radius)
  ctx.clip()

  if (fc.mode === 'sticker') {
    ctx.fillStyle = 'rgba(9,18,13,0.30)'
    ctx.fillRect(x, y, boxW, boxH)
    drawStickerFace(ctx, x + boxW * 0.06, y + boxH * 0.06, boxW * 0.88, boxH * 0.88)
  } else if (sw > 0 && sh > 0) {
    if (fc.mode === 'blur') {
      ctx.filter = `blur(${Math.max(2, (strength * boxW) / 220)}px)`
      ctx.drawImage(source, sx, sy, sw, sh, x, y, boxW, boxH)
      ctx.filter = 'none'
    } else {
      const block = Math.max(4, (strength * Math.max(boxW, boxH)) / 400)
      const small = sizedCanvas(
        mosaicCanvas,
        Math.max(2, Math.min(160, Math.round(boxW / block))),
        Math.max(2, Math.min(160, Math.round(boxH / block))),
      )
      mosaicCanvas = small
      const sctx = small.getContext('2d')
      if (sctx) {
        sctx.imageSmoothingEnabled = true
        sctx.clearRect(0, 0, small.width, small.height)
        sctx.drawImage(source, sx, sy, sw, sh, 0, 0, small.width, small.height)
        const prev = ctx.imageSmoothingEnabled
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(small, 0, 0, small.width, small.height, x, y, boxW, boxH)
        ctx.imageSmoothingEnabled = prev
      }
    }
  }
  ctx.restore()
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.split('\n')
  const lines: string[] = []
  for (const para of paragraphs) {
    const words = para.split(/(\s+)/)
    let current = ''
    for (const word of words) {
      const next = current + word
      if (ctx.measureText(next).width <= maxWidth || current === '') {
        current = next
      } else {
        lines.push(current.trimEnd())
        current = word.trimStart()
        // a single word longer than the line: break by characters
        while (ctx.measureText(current).width > maxWidth && current.length > 1) {
          let cut = current.length - 1
          while (cut > 1 && ctx.measureText(current.slice(0, cut)).width > maxWidth) cut--
          lines.push(current.slice(0, cut))
          current = current.slice(cut)
        }
      }
    }
    lines.push(current.trimEnd())
  }
  return lines.filter((l, i, arr) => l.length > 0 || (i > 0 && i < arr.length - 1))
}

function drawTextClip(ctx: CanvasRenderingContext2D, clip: Clip, project: Project) {
  const W = project.width
  const H = project.height
  const text = (clip.text ?? '').trim()
  if (!text) return

  const unit = W / 1080
  const fontSize = (clip.fontSize ?? 52) * unit
  const bold = clip.bold ?? true
  const maxWidth = W * 0.86
  const fontStack = subtitleFontStack(clip.fontFamily)
  ctx.save()
  ctx.font = `${bold ? 800 : 600} ${fontSize}px ${fontStack}`
  ctx.textBaseline = 'middle'
  ctx.textAlign = clip.align === 'left' ? 'left' : clip.align === 'right' ? 'right' : 'center'

  const lines = wrapText(ctx, text, maxWidth)
  const lineHeight = fontSize * 1.32
  const blockHeight = lines.length * lineHeight

  const posY = clip.posY ?? 0.8
  const centerY = H * posY
  const anchorX = clip.align === 'left' ? W * 0.07 : clip.align === 'right' ? W * 0.93 : W / 2

  const boxOpacity = clip.boxOpacity ?? 0.72
  if (boxOpacity > 0.02) {
    const padX = fontSize * 0.5
    const padY = fontSize * 0.34
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width))
    const boxW = Math.min(W * 0.96, widest + padX * 2)
    const boxH = blockHeight + padY * 2
    const boxX = anchorX - boxW / 2 + (clip.align === 'left' ? boxW / 2 - boxW / 2 : 0)
    const x = clip.align === 'left' ? W * 0.07 - padX : clip.align === 'right' ? W * 0.93 - boxW + padX : boxX
    const y = centerY - boxH / 2
    ctx.fillStyle = hexToRgba(clip.boxColor ?? '#000000', boxOpacity)
    roundRect(ctx, x, y, boxW, boxH, fontSize * 0.3)
    ctx.fill()
  }

  ctx.fillStyle = clip.textColor ?? '#ffffff'
  if (clip.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.75)'
    ctx.shadowBlur = fontSize * 0.4
    ctx.shadowOffsetY = fontSize * 0.08
  }
  if (clip.outline) {
    ctx.strokeStyle = 'rgba(0,0,0,0.72)'
    ctx.lineWidth = Math.max(2, fontSize * 0.09)
    ctx.lineJoin = 'round'
  }
  lines.forEach((line, i) => {
    const y = centerY - blockHeight / 2 + lineHeight * (i + 0.5)
    if (clip.outline) ctx.strokeText(line, anchorX, y)
    ctx.fillText(line, anchorX, y)
  })
  ctx.restore()
}

function drawTextWatermarkPill(ctx: CanvasRenderingContext2D, project: Project, text: string) {
  const W = project.width
  const H = project.height
  const unit = W / 1080
  const fontSize = 26 * unit
  const padX = 18 * unit
  const padY = 11 * unit

  ctx.font = `700 ${fontSize}px ${FONT_STACK}`
  const textW = ctx.measureText(text).width
  const dot = 9 * unit
  const boxW = textW + padX * 2 + dot * 2.2
  const boxH = fontSize + padY * 2
  const pos = project.watermark.position
  const margin = W * 0.045
  const x = pos.includes('left') ? margin : W - margin - boxW
  const y = pos.includes('top') ? margin : H - margin - boxH

  ctx.fillStyle = 'rgba(8,20,14,0.55)'
  roundRect(ctx, x, y, boxW, boxH, boxH / 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.16)'
  ctx.lineWidth = Math.max(1, unit)
  ctx.stroke()

  ctx.fillStyle = '#22c55e'
  ctx.beginPath()
  ctx.arc(x + padX + dot * 0.4, y + boxH / 2, dot, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#f4f7f5'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + padX + dot * 2.1, y + boxH / 2 + unit)
}

/** 워터마크 박스를 화면 네 모서리 중 하나에 붙인다. */
function watermarkOrigin(
  position: string,
  W: number,
  H: number,
  boxW: number,
  boxH: number,
): { x: number; y: number } {
  const margin = W * 0.045
  return {
    x: position.includes('left') ? margin : W - margin - boxW,
    y: position.includes('top') ? margin : H - margin - boxH,
  }
}

function drawWatermark(ctx: CanvasRenderingContext2D, project: Project) {
  const wm = resolveWatermark(project.watermark)
  if (!wm.enabled) return
  const W = project.width
  const H = project.height

  ctx.save()
  ctx.globalAlpha = Math.max(0, Math.min(1, wm.opacity))

  if (wm.logo === 'text') {
    drawTextWatermarkPill(ctx, project, wm.text || '그린섬')
    ctx.restore()
    return
  }

  const ids: LogoId[] = wm.logo === 'both' ? ['greensum', 'anisum'] : [wm.logo as LogoId]
  const ink = wm.ink === 'light' ? 'light' : 'color'
  const images = ids.map((id) => logoImage(id, ink))
  // 이미지가 아직 준비되지 않았으면 이번 프레임은 건너뛰고 다음에 그린다.
  if (images.some((img) => !img)) {
    ctx.restore()
    return
  }

  const targetW = Math.max(80, (wm.size / 100) * W)
  const heights = images.map((img) => (targetW * img!.naturalHeight) / img!.naturalWidth)
  const gap = targetW * 0.03
  const totalH = heights.reduce((a, b) => a + b, 0) + gap * (images.length - 1)
  const { x, y } = watermarkOrigin(wm.position, W, H, targetW, totalH)

  if (wm.badge === 'pill') {
    const padX = targetW * 0.05
    const padY = Math.min(heights[0], totalH) * 0.36
    const bx = x - padX
    const by = y - padY
    const bw = targetW + padX * 2
    const bh = totalH + padY * 2
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.30)'
    ctx.shadowBlur = W * 0.014
    ctx.shadowOffsetY = W * 0.0035
    ctx.fillStyle = `rgba(255,255,255,${Math.max(0, Math.min(1, wm.badgeOpacity))})`
    roundRect(ctx, bx, by, bw, bh, bh / 2)
    ctx.fill()
    ctx.restore()
    ctx.strokeStyle = 'rgba(10,22,16,0.12)'
    ctx.lineWidth = Math.max(1, W / 1400)
    roundRect(ctx, bx, by, bw, bh, bh / 2)
    ctx.stroke()
  }

  let cursor = y
  images.forEach((img, index) => {
    const h = heights[index]
    ctx.drawImage(img!, x, cursor, targetW, h)
    cursor += h + gap
  })
  ctx.restore()
}

function drawBanner(ctx: CanvasRenderingContext2D, project: Project) {
  const b = project.banner
  if (!b?.enabled) return
  const W = project.width
  const H = project.height
  const unit = W / 1080
  const topH = Math.max(0, (b.topPct / 100) * H)
  const botH = Math.max(0, (b.bottomPct / 100) * H)
  if (topH + botH <= 0) return

  ctx.save()
  ctx.fillStyle = b.color
  if (topH > 0) ctx.fillRect(0, 0, W, topH)
  if (botH > 0) ctx.fillRect(0, H - botH, W, botH)

  const accent = 3 * unit
  ctx.fillStyle = 'rgba(34,197,94,0.85)'
  if (topH > accent) ctx.fillRect(0, topH - accent, W, accent)
  if (botH > accent) ctx.fillRect(0, H - botH, W, accent)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  if (b.title && topH > 20) {
    let size = b.titleSize * unit
    ctx.font = `800 ${size}px ${subtitleFontStack(b.titleFont)}`
    while (ctx.measureText(b.title).width > W * 0.9 && size > 14) {
      size -= 2
      ctx.font = `800 ${size}px ${subtitleFontStack(b.titleFont)}`
    }
    ctx.fillStyle = b.titleColor
    ctx.fillText(b.title, W / 2, topH / 2)
  }

  if (b.subtitle && botH > 20) {
    let size = b.subtitleSize * unit
    ctx.font = `700 ${size}px ${subtitleFontStack(b.titleFont)}`
    while (ctx.measureText(b.subtitle).width > W * 0.9 && size > 12) {
      size -= 1.5
      ctx.font = `700 ${size}px ${subtitleFontStack(b.titleFont)}`
    }
    ctx.fillStyle = b.subtitleColor
    ctx.fillText(b.subtitle, W / 2, H - botH / 2)
  }
  ctx.restore()
}

function drawSafeZone(ctx: CanvasRenderingContext2D, project: Project) {
  const W = project.width
  const H = project.height
  const unit = W / 1080
  ctx.save()
  // dim top/bottom UI areas
  ctx.fillStyle = 'rgba(0,0,0,0.34)'
  ctx.fillRect(0, 0, W, H * 0.12)
  ctx.fillRect(0, H * 0.83, W, H * 0.17)
  ctx.strokeStyle = 'rgba(245,181,68,0.9)'
  ctx.setLineDash([12 * unit, 10 * unit])
  ctx.lineWidth = 3 * unit
  ctx.strokeRect(W * 0.06, H * 0.12, W * 0.88, H * 0.71)
  ctx.setLineDash([])
  ctx.fillStyle = 'rgba(245,181,68,0.95)'
  ctx.font = `700 ${22 * unit}px ${FONT_STACK}`
  ctx.fillText('릴스 안전 영역', W * 0.075, H * 0.145)
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.font = `500 ${19 * unit}px ${FONT_STACK}`
  ctx.fillText('상단 12% · 하단 17%는 앱 UI에 가려집니다', W * 0.075, H * 0.81)
  ctx.restore()
}

/** V1(바탕) → 배너 → V2(자막·오버레이) 순서로 한 화면을 그린다. */
function drawStageContent(
  ctx: CanvasRenderingContext2D,
  project: Project,
  time: number,
  elementFor: (clip: Clip) => MediaElement | null,
  hints: boolean,
  layers: 'all' | 'base',
): void {
  const v1 = clipsAt(project, 'V1', time)
  const v2 = clipsAt(project, 'V2', time)

  // Number placeholder cards by scene (split halves of one cut keep the same number).
  const sceneIndex = (clip: Clip) => {
    const scenes = project.clips.filter((c) => c.track === 'V1').sort((a, b) => a.start - b.start)
    const order: string[] = []
    for (const c of scenes) {
      const key = c.label || c.name
      if (!order.includes(key)) order.push(key)
    }
    return Math.max(0, order.indexOf(clip.label || clip.name))
  }

  const paint = (clip: Clip) => {
    const el = clip.mediaId ? elementFor(clip) : null
    const isText = Boolean(clip.text && !clip.mediaId)
    if (isText) {
      drawTextClip(ctx, clip, project)
      return
    }
    if (el && mediaReady(el)) {
      drawMediaClip(ctx, clip, el, project, time)
      return
    }
    if (clip.track === 'V1') {
      drawPlaceholder(ctx, clip, project, Math.max(0, sceneIndex(clip)), hints)
    } else if (clip.text) {
      drawTextClip(ctx, clip, project)
    }
  }

  for (const clip of v1) paint(clip)
  if (layers === 'base') return
  drawBanner(ctx, project)
  for (const clip of v2) paint(clip)
}

function drawBlurBackdrop(
  ctx: CanvasRenderingContext2D,
  project: Project,
  layout: LayoutSettings,
  aspect: number,
  time: number,
  elementFor: (clip: Clip) => MediaElement | null,
): void {
  const W = project.width
  const H = project.height
  const bgW = 420
  const bgH = Math.max(2, Math.round(bgW / aspect))
  const bg = sizedCanvas(baseCanvas, bgW, bgH)
  baseCanvas = bg
  const bctx = bg.getContext('2d')
  if (bctx) {
    bctx.setTransform(1, 0, 0, 1, 0, 0)
    bctx.fillStyle = '#05070a'
    bctx.fillRect(0, 0, bgW, bgH)
    const smallProject: Project = { ...project, width: bgW, height: bgH }
    drawStageContent(bctx, smallProject, time, elementFor, false, 'base')
  }

  const cover = coverRect(aspect, W, H, 1.24)
  ctx.save()
  ctx.filter = `blur(${Math.max(2, (layout.blur * W) / 1920)}px) brightness(0.82) saturate(1.1)`
  ctx.drawImage(bg, cover.x, cover.y, cover.w, cover.h)
  ctx.restore()

  const darken = Math.max(0, Math.min(0.85, layout.darken / 100))
  if (darken > 0.005) {
    ctx.fillStyle = `rgba(3,8,6,${darken})`
    ctx.fillRect(0, 0, W, H)
  }
  const glow = ctx.createRadialGradient(W * 0.5, H * 0.5, H * 0.2, W * 0.5, H * 0.5, W * 0.75)
  glow.addColorStop(0, 'rgba(34,197,94,0.06)')
  glow.addColorStop(1, 'rgba(0,0,0,0.18)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)
}

function drawSideBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number): void {
  const base = ctx.createLinearGradient(0, 0, W, H)
  base.addColorStop(0, '#08120c')
  base.addColorStop(0.55, '#050b08')
  base.addColorStop(1, '#0a1710')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W * 0.18, H * 0.1, 0, W * 0.18, H * 0.1, W * 0.7)
  glow.addColorStop(0, 'rgba(34,197,94,0.12)')
  glow.addColorStop(1, 'rgba(34,197,94,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)
}

/** 영상이 놓이는 사각형 — 카드는 반대편에 놓인다. */
function sideCardBox(aspect: number, cardSide: 'left' | 'right', W: number, H: number): Rect {
  const pad = Math.min(W, H) * 0.045
  let h = H - pad * 2
  let w = h * aspect
  const maxW = W * 0.52
  if (w > maxW) {
    w = maxW
    h = w / aspect
  }
  const x = cardSide === 'left' ? W - pad - w : pad
  return { x, y: (H - h) / 2, w, h }
}

function cardRectFor(box: Rect, cardSide: 'left' | 'right', W: number, H: number): Rect {
  const pad = Math.min(W, H) * 0.045
  const gap = Math.min(W, H) * 0.028
  const full = H - pad * 2
  const available =
    cardSide === 'left' ? box.x - gap - pad : W - pad - (box.x + box.w + gap)
  const w = Math.min(available, full * 1.05)
  const x = cardSide === 'left' ? pad + Math.max(0, (available - w) / 2) : box.x + box.w + gap + Math.max(0, (available - w) / 2)
  return { x, y: pad, w, h: full }
}

interface TextPlan {
  size: number
  lines: string[]
  lineHeight: number
  height: number
}

function planBlock(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontSize: number,
  maxLines: number,
  weight: number,
  lineHeightRatio = 1.26,
): TextPlan {
  let size = fontSize
  let lines: string[] = []
  for (let i = 0; i < 16; i++) {
    ctx.font = `${weight} ${Math.round(size)}px ${FONT_STACK}`
    lines = wrapText(ctx, text, maxWidth)
    if (lines.length <= maxLines || size <= 14) break
    size *= 0.93
  }
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines)
    const last = lines[maxLines - 1]
    if (last.length > 2) lines[maxLines - 1] = `${last.slice(0, last.length - 1)}…`
  }
  const lineHeight = size * lineHeightRatio
  return { size, lines, lineHeight, height: lines.length * lineHeight }
}

function paintBlock(
  ctx: CanvasRenderingContext2D,
  plan: TextPlan,
  x: number,
  top: number,
  weight: number,
  color: string,
): void {
  ctx.fillStyle = color
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `${weight} ${Math.round(plan.size)}px ${FONT_STACK}`
  plan.lines.forEach((line, i) => ctx.fillText(line, x, top + plan.lineHeight * (i + 0.78)))
}

function drawSideCard(
  ctx: CanvasRenderingContext2D,
  project: Project,
  layout: LayoutSettings,
  card: Rect,
): void {
  const wm = resolveWatermark(project.watermark)
  const banner = project.banner
  const title = (layout.cardTitle || banner?.title || project.name || '그린섬 쇼츠 스튜디오').trim()
  const subtitle = (layout.cardSubtitle || banner?.subtitle || '').trim()
  const radius = card.h * 0.032

  ctx.save()
  const grad = ctx.createLinearGradient(card.x, card.y, card.x + card.w, card.y + card.h)
  grad.addColorStop(0, 'rgba(20,52,36,0.97)')
  grad.addColorStop(0.55, 'rgba(11,30,21,0.97)')
  grad.addColorStop(1, 'rgba(6,16,11,0.97)')
  roundRect(ctx, card.x, card.y, card.w, card.h, radius)
  ctx.fillStyle = grad
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.10)'
  ctx.lineWidth = Math.max(1, card.w / 620)
  ctx.stroke()

  ctx.save()
  roundRect(ctx, card.x, card.y, card.w, card.h, radius)
  ctx.clip()
  const glow = ctx.createRadialGradient(
    card.x + card.w * 0.92,
    card.y + card.h * 0.04,
    0,
    card.x + card.w * 0.92,
    card.y + card.h * 0.04,
    card.w * 1.1,
  )
  glow.addColorStop(0, 'rgba(34,197,94,0.20)')
  glow.addColorStop(1, 'rgba(34,197,94,0)')
  ctx.fillStyle = glow
  ctx.fillRect(card.x, card.y, card.w, card.h)
  ctx.restore()

  const padX = card.w * 0.085
  const innerW = card.w - padX * 2
  const left = card.x + padX

  // 하단 로고 블록 먼저 계산
  const logoIds: LogoId[] =
    wm.logo === 'anisum' ? ['anisum'] : wm.logo === 'both' ? ['greensum', 'anisum'] : ['greensum']
  const logoImages = logoIds.map((id) => logoImage(id, 'light'))
  const logoW = innerW * (logoIds.length > 1 ? 0.58 : 0.7)
  const logoHeights = logoImages.map((img) =>
    img ? (logoW * img.naturalHeight) / img.naturalWidth : logoW / 7,
  )
  const logoGap = logoW * 0.04
  const logoBlockH = logoHeights.reduce((a, b) => a + b, 0) + logoGap * (logoIds.length - 1)

  // 글자 블록과 로고를 한 덩어리로 보고 카드 안에서 세로 가운데에 둔다.
  const eyebrowSize = card.w * 0.030
  const titlePlan = planBlock(ctx, title, innerW, card.w * 0.088, 3, 800)
  const subtitlePlan = subtitle ? planBlock(ctx, subtitle, innerW, card.w * 0.040, 3, 600) : null
  const accentH = Math.max(3, card.h * 0.006)
  const gapEyebrow = card.h * 0.058
  const gapTitle = card.h * 0.038
  const gapSubtitle = card.h * 0.042
  const gapLogo = card.h * 0.085
  const textBlockH =
    eyebrowSize +
    gapEyebrow +
    titlePlan.height +
    gapTitle +
    accentH +
    gapSubtitle +
    (subtitlePlan ? subtitlePlan.height : 0)
  const groupH = textBlockH + gapLogo + logoBlockH
  const topLimit = card.y + card.h * 0.11
  const bottomLimit = card.y + card.h - card.h * 0.085 - groupH
  let cursor = Math.max(topLimit, topLimit + (bottomLimit - topLimit) * 0.5)
  const logoY = cursor + textBlockH + gapLogo

  // eyebrow
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = `700 ${Math.round(eyebrowSize)}px ${FONT_STACK}`
  ctx.fillStyle = '#8ef0b0'
  ctx.fillText('목동 그린섬 · 애니섬', left, cursor + eyebrowSize * 0.5)
  cursor += eyebrowSize + gapEyebrow

  paintBlock(ctx, titlePlan, left, cursor, 800, '#f4f8f5')
  cursor += titlePlan.height + gapTitle

  // accent bar
  ctx.fillStyle = '#22c55e'
  roundRect(ctx, left, cursor, innerW * 0.14, accentH, accentH / 2)
  ctx.fill()
  cursor += accentH + gapSubtitle

  if (subtitlePlan) {
    paintBlock(ctx, subtitlePlan, left, cursor, 600, '#b9f5ce')
    cursor += subtitlePlan.height
  }

  // 로고 (카드가 어두우므로 화이트 버전)
  let logoCursor = logoY
  logoImages.forEach((img, index) => {
    const h = logoHeights[index]
    if (img) ctx.drawImage(img, left, logoCursor, logoW, h)
    else {
      ctx.fillStyle = 'rgba(255,255,255,0.8)'
      ctx.font = `700 ${Math.round(card.w * 0.034)}px ${FONT_STACK}`
      ctx.textBaseline = 'middle'
      ctx.fillText(logoIds[index] === 'anisum' ? '애니섬만화학원' : '그린섬미술학원', left, logoCursor + h / 2)
    }
    logoCursor += h + logoGap
  })
  ctx.restore()
}

/** Draws one composited frame of the project at `time` (seconds). */
export function drawFrame(ctx: CanvasRenderingContext2D, opts: DrawOptions): void {
  const { project, time, elementFor, showSafeZone, hints = true } = opts
  const W = project.width
  const H = project.height
  const layout = resolveLayout(project)

  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.filter = 'none'
  ctx.fillStyle = '#05070a'
  ctx.fillRect(0, 0, W, H)

  if (!isLandscape(project)) {
    drawStageContent(ctx, project, time, elementFor, hints, 'all')
  } else {
    const aspect = stageAspectOf(project, layout, elementFor, time)
    const stageW = aspect <= 1 ? 1080 : 1920
    const stageH = Math.max(2, Math.round(stageW / aspect))
    const stage = sizedCanvas(stageCanvas, stageW, stageH)
    stageCanvas = stage
    const stageProject: Project = { ...project, width: stageW, height: stageH }
    const sctx = stage.getContext('2d')
    if (sctx) {
      sctx.setTransform(1, 0, 0, 1, 0, 0)
      sctx.clearRect(0, 0, stageW, stageH)
      sctx.fillStyle = '#0a0f0c'
      sctx.fillRect(0, 0, stageW, stageH)
      drawStageContent(sctx, stageProject, time, elementFor, hints, 'all')
      if (showSafeZone) drawSafeZone(sctx, stageProject)
    }

    if (layout.mode === 'blur-fill') {
      drawBlurBackdrop(ctx, project, layout, aspect, time, elementFor)
    } else if (layout.mode === 'side-card') {
      drawSideBackdrop(ctx, W, H)
    }

    let box: Rect
    if (layout.mode === 'cover') box = coverRect(aspect, W, H)
    else if (layout.mode === 'side-card') box = sideCardBox(aspect, layout.side, W, H)
    else box = containRect(aspect, W, H)

    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    if (layout.mode === 'side-card') {
      const radius = Math.min(box.w, box.h) * 0.035
      ctx.save()
      ctx.shadowColor = 'rgba(0,0,0,0.55)'
      ctx.shadowBlur = H * 0.04
      ctx.shadowOffsetY = H * 0.012
      roundRect(ctx, box.x, box.y, box.w, box.h, radius)
      ctx.fillStyle = '#000000'
      ctx.fill()
      ctx.restore()
      ctx.save()
      roundRect(ctx, box.x, box.y, box.w, box.h, radius)
      ctx.clip()
      ctx.drawImage(stage, box.x, box.y, box.w, box.h)
      ctx.restore()
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'
      ctx.lineWidth = Math.max(1, W / 1800)
      roundRect(ctx, box.x, box.y, box.w, box.h, radius)
      ctx.stroke()
    } else {
      ctx.drawImage(stage, box.x, box.y, box.w, box.h)
    }
    ctx.restore()

    if (layout.mode === 'side-card') {
      drawSideCard(ctx, project, layout, cardRectFor(box, layout.side, W, H))
    }
  }

  if (project.watermark.enabled) drawWatermark(ctx, project)
  if (showSafeZone && !isLandscape(project)) drawSafeZone(ctx, project)
  ctx.restore()
}

/** Poster for a clip (used by timeline / media strip). */
export function drawClipPoster(
  canvas: HTMLCanvasElement,
  clip: Clip,
  project: Project,
  elementFor: (clip: Clip) => MediaElement | null,
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = canvas.width
  const h = canvas.height
  const scale = w / project.width
  ctx.save()
  ctx.clearRect(0, 0, w, h)
  ctx.scale(scale, scale)
  const el = clip.mediaId ? elementFor(clip) : null
  if (el && mediaReady(el)) {
    drawMediaClip(ctx, clip, el, project, clip.start)
  } else if (clip.text) {
    ctx.fillStyle = '#1b2430'
    ctx.fillRect(0, 0, project.width, project.height)
    ctx.fillStyle = '#f5b544'
    ctx.font = `800 ${52 * (project.width / 1080)}px ${FONT_STACK}`
    ctx.textAlign = 'center'
    ctx.fillText('자막', project.width / 2, project.height / 2)
  } else {
    drawPlaceholder(ctx, clip, project, 0, false)
  }
  ctx.restore()
  void h
}
