import type { Clip, MediaAsset, Project } from '../types'
import { TRACK_META } from '../types'
import { LAYOUT_DEFAULTS } from './layout'
import { uid } from './utils'

/* ------------------------------------------------------------------ */
/* A tiny synthesised BGM so the demo project has real audio to mix    */
/* ------------------------------------------------------------------ */

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
}

function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, samples.length * 2, true)
  let offset = 44
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(offset, Math.round(s * 32767), true)
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

function makeDemoBgm(seconds = 16.5, sampleRate = 22050): Blob {
  const total = Math.floor(seconds * sampleRate)
  const samples = new Float32Array(total)
  const sections = [
    [261.63, 329.63, 392.0, 493.88], // Cmaj7
    [220.0, 261.63, 329.63, 392.0], // Am7
    [174.61, 220.0, 261.63, 349.23], // Fmaj7
  ]
  const sectionLen = seconds / sections.length
  for (let i = 0; i < total; i++) {
    const t = i / sampleRate
    const section = Math.min(sections.length - 1, Math.floor(t / sectionLen))
    const localT = t - section * sectionLen
    const localP = localT / sectionLen
    const chord = sections[section]
    let value = 0
    chord.forEach((freq, idx) => {
      const detune = 1 + (idx - 1.5) * 0.0009
      const env = 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, localP * 1.05))
      value += Math.sin(2 * Math.PI * freq * detune * t) * env * (idx === 0 ? 0.5 : 0.3)
    })
    // slow shimmer + gentle pulse
    value *= 0.6 + 0.12 * Math.sin(2 * Math.PI * 0.35 * t)
    const fadeIn = Math.min(1, t / 1.6)
    const fadeOut = Math.min(1, (seconds - t) / 2.4)
    samples[i] = value * 0.16 * fadeIn * Math.max(0, fadeOut)
  }
  return encodeWav(samples, sampleRate)
}

/* ------------------------------------------------------------------ */
/* Demo project: 3-cut Greensum Reels                                  */
/* ------------------------------------------------------------------ */

const baseClip: Omit<Clip, 'id' | 'track' | 'name' | 'start' | 'duration' | 'bg' | 'label'> = {
  mediaId: null,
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

function scene(
  track: 'V1',
  name: string,
  start: number,
  duration: number,
  bg: string,
  label: string,
  kenBurns: Clip['kenBurns'],
): Clip {
  return { ...baseClip, id: uid('c'), track, name, start, duration, bg, label, kenBurns, accent: '#9cf2bf' }
}

function subtitle(start: number, duration: number, text: string, posY = 0.79): Clip {
  return {
    ...baseClip,
    id: uid('c'),
    track: 'V2',
    name: text.replace(/\n/g, ' ').slice(0, 18),
    start,
    duration,
    text,
    fontSize: 54,
    textColor: '#ffffff',
    boxColor: '#08150f',
    boxOpacity: 0.74,
    posY,
    align: 'center',
    bold: true,
    outline: false,
  }
}

export interface DemoBundle {
  project: Project
  assets: MediaAsset[]
  blobs: Record<string, Blob>
}

export function createDemoProject(): DemoBundle {
  const now = Date.now()
  const bgmId = uid('m')
  const bgmBlob = makeDemoBgm()
  const duration = 16.4

  const assets: MediaAsset[] = [
    {
      id: bgmId,
      name: '데모 BGM (그린섬 톤).wav',
      kind: 'audio',
      mimeType: 'audio/wav',
      duration,
      width: 0,
      height: 0,
      createdAt: now,
      synthetic: true,
    },
  ]

  const clips: Clip[] = [
    scene('V1', '미술실 전경', 0, 4.4, '#0b2418|#17583c', '미술실 전경 · 자연광 데생', 'zoom-in'),
    scene('V1', '학생 작품 클로즈업', 4.4, 4.8, '#141a2b|#2f4a7a', '학생 작품 클로즈업 · 3개월 변화', 'pan-left'),
    scene('V1', '원장 피드백', 9.2, 4.6, '#2a170f|#6b3a20', '원장 피드백 · 포트폴리오 점검', 'zoom-out'),
    scene('V1', '12월 상담 안내', 13.8, 2.6, '#111a16|#2a5a44', '12월 상담 예약 안내 (CTA)', 'zoom-in'),

    subtitle(0.35, 3.85, '그린섬 미술학원\n오늘의 수업 현장'),
    subtitle(4.75, 4.25, '중3 준비생, 3개월 만에\n포트폴리오가 달라졌습니다'),
    subtitle(9.55, 4.05, '실기 전 마지막 점검은\n원장 피드백으로 끝내세요'),
    subtitle(14.05, 2.1, '12월 상담 예약 받습니다', 0.76),

    {
      ...baseClip,
      id: uid('c'),
      track: 'A2',
      name: '데모 BGM (그린섬 톤).wav',
      mediaId: bgmId,
      start: 0,
      duration,
      volume: 0.5,
      fadeIn: 1.2,
      fadeOut: 2.0,
    },
  ]

  const project: Project = {
    version: 2,
    id: uid('p'),
    name: '그린섬 3컷 릴스 (데모)',
    width: 1080,
    height: 1920,
    fps: 30,
    tracks: {
      V2: { label: TRACK_META.V2.label, muted: false, hidden: false },
      V1: { label: TRACK_META.V1.label, muted: false, hidden: false },
      A1: { label: TRACK_META.A1.label, muted: false, hidden: false },
      A2: { label: TRACK_META.A2.label, muted: false, hidden: false },
    },
    clips,
    watermark: {
      enabled: true,
      text: '그린섬',
      position: 'top-right',
      logo: 'greensum',
      size: 36,
      opacity: 1,
      badge: 'pill',
      badgeOpacity: 0.92,
      ink: 'color',
    },
    layout: { ...LAYOUT_DEFAULTS },
    createdAt: now,
    updatedAt: now,
  }

  return { project, assets, blobs: { [bgmId]: bgmBlob } }
}
