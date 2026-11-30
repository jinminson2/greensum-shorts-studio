import type { Clip, Project, TrackId } from '../types'
import type { MediaElement } from './media'
import { subtitleFontStack } from './fonts'
import { renderKeyed } from './chroma'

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

function drawWatermark(ctx: CanvasRenderingContext2D, project: Project) {
  const W = project.width
  const H = project.height
  const unit = W / 1080
  const text = project.watermark.text || '그린섬'
  const fontSize = 26 * unit
  const padX = 18 * unit
  const padY = 11 * unit
  const margin = W * 0.045

  ctx.save()
  ctx.font = `700 ${fontSize}px ${FONT_STACK}`
  const textW = ctx.measureText(text).width
  const dot = 9 * unit
  const boxW = textW + padX * 2 + dot * 2.2
  const boxH = fontSize + padY * 2
  const pos = project.watermark.position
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

/** Draws one composited frame of the project at `time` (seconds). */
export function drawFrame(ctx: CanvasRenderingContext2D, opts: DrawOptions): void {
  const { project, time, elementFor, showSafeZone, hints = true } = opts
  const W = project.width
  const H = project.height
  ctx.save()
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, W, H)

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
      // fade in/out for visual clips (quick dip to black on cut)
      return
    }
    if (clip.track === 'V1') {
      drawPlaceholder(ctx, clip, project, Math.max(0, sceneIndex(clip)), hints)
    } else if (clip.text) {
      drawTextClip(ctx, clip, project)
    }
  }

  for (const clip of v1) paint(clip)
  drawBanner(ctx, project)
  for (const clip of v2) paint(clip)

  if (project.watermark.enabled) drawWatermark(ctx, project)
  if (showSafeZone) drawSafeZone(ctx, project)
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
