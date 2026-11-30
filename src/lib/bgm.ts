/**
 * 인스타·유튜브에서 저작권 걱정 없는 BGM 라이브러리.
 * 모든 음원을 브라우저에서 직접 합성하므로(외부 음원 사용 없음) 저작권 클레임 대상이 아닙니다.
 */
import { encodeWav, makeRandom, noteHz, normalise } from './wav'

export interface BgmTrack {
  id: string
  title: string
  mood: string
  description: string
  bpm: number
  seconds: number
  accent: string
  build: (sr: number, seconds: number) => Float32Array
}

const SR = 32000

/* ------------------------------- drums -------------------------------- */

function kick(buf: Float32Array, sr: number, at: number, amp = 0.9) {
  const dur = 0.34
  const n = Math.floor(dur * sr)
  const start = Math.floor(at * sr)
  for (let i = 0; i < n && start + i < buf.length; i++) {
    const t = i / sr
    const env = Math.exp(-t * 12)
    const freq = 130 * Math.exp(-t * 26) + 42
    buf[start + i] += Math.sin(2 * Math.PI * freq * t) * env * amp
  }
}

function hat(buf: Float32Array, sr: number, at: number, amp = 0.22, dur = 0.05) {
  const n = Math.floor(dur * sr)
  const start = Math.floor(at * sr)
  const rnd = makeRandom(Math.floor(at * 1000) + 7)
  let prev = 0
  for (let i = 0; i < n && start + i < buf.length; i++) {
    const noise = rnd() * 2 - 1
    const hp = noise - prev
    prev = noise
    buf[start + i] += hp * Math.exp(-(i / sr) * 70) * amp
  }
}

function clap(buf: Float32Array, sr: number, at: number, amp = 0.5) {
  const rnd = makeRandom(Math.floor(at * 777) + 13)
  for (let k = 0; k < 3; k++) {
    const start = Math.floor((at + k * 0.012) * sr)
    const n = Math.floor(0.09 * sr)
    for (let i = 0; i < n && start + i < buf.length; i++) {
      buf[start + i] += (rnd() * 2 - 1) * Math.exp(-(i / sr) * 55) * amp * (k === 0 ? 1 : 0.6)
    }
  }
}

/* ------------------------------- tones -------------------------------- */

interface VoiceOptions {
  attack?: number
  decay?: number
  sustain?: number
  release?: number
  shape?: 'sine' | 'tri' | 'pluck' | 'pad'
  detune?: number
}

function voice(buf: Float32Array, sr: number, at: number, dur: number, freq: number, amp: number, opts: VoiceOptions = {}) {
  const { attack = 0.01, decay = 0.6, sustain = 0.25, release = 0.4, shape = 'sine', detune = 0 } = opts
  const total = dur + release
  const n = Math.floor(total * sr)
  const start = Math.floor(at * sr)
  for (let i = 0; i < n && start + i < buf.length; i++) {
    const t = i / sr
    let env: number
    if (t < attack) env = t / attack
    else if (t < dur) env = sustain + (1 - sustain) * Math.exp(-(t - attack) / decay)
    else env = sustain * Math.max(0, 1 - (t - dur) / release)
    let s: number
    if (shape === 'tri') {
      const ph = (t * freq) % 1
      s = 4 * Math.abs(ph - 0.5) - 1
    } else if (shape === 'pluck') {
      s = Math.sin(2 * Math.PI * freq * t) * 0.7 + Math.sin(4 * Math.PI * freq * t) * 0.2 + Math.sin(6 * Math.PI * freq * t) * 0.1
      env *= Math.exp(-t * 3.2)
    } else if (shape === 'pad') {
      s =
        Math.sin(2 * Math.PI * freq * t) * 0.6 +
        Math.sin(2 * Math.PI * freq * 1.004 * t) * 0.25 +
        Math.sin(2 * Math.PI * freq * 0.996 * t) * 0.25
    } else {
      s = Math.sin(2 * Math.PI * freq * t + Math.sin(2 * Math.PI * 4 * t) * 0.05)
    }
    if (detune) s += Math.sin(2 * Math.PI * freq * (1 + detune) * t) * 0.35
    buf[start + i] += s * env * amp
  }
}

/** Karplus–Strong plucked string (bright acoustic feel). */
function pluck(buf: Float32Array, sr: number, at: number, freq: number, amp: number, damp = 0.996, dur = 1.6) {
  const len = Math.max(2, Math.round(sr / freq))
  const delay = new Float32Array(len)
  const rnd = makeRandom(Math.floor(freq * 31))
  for (let i = 0; i < len; i++) delay[i] = rnd() * 2 - 1
  const n = Math.floor(dur * sr)
  const start = Math.floor(at * sr)
  let idx = 0
  for (let i = 0; i < n && start + i < buf.length; i++) {
    const cur = delay[idx]
    const next = delay[(idx + 1) % len]
    delay[idx] = (cur + next) * 0.5 * damp
    idx = (idx + 1) % len
    buf[start + i] += cur * amp
  }
}

/* ------------------------------ library ------------------------------- */

const CHORD = {
  Cmaj7: [60, 64, 67, 71],
  G: [55, 59, 62, 67],
  Am: [57, 60, 64, 67],
  Fmaj7: [53, 57, 60, 64],
  Em: [52, 55, 59, 64],
  Dm: [50, 53, 57, 62],
  Am7: [57, 60, 64, 67],
} as const

function pianoBallad(sr: number, seconds: number): Float32Array {
  const buf = new Float32Array(Math.floor(seconds * sr))
  const prog = [CHORD.Cmaj7, CHORD.G, CHORD.Am, CHORD.Fmaj7]
  const barLen = 3
  for (let bar = 0; bar * barLen < seconds; bar++) {
    const chord = prog[bar % prog.length]
    const t0 = bar * barLen
    voice(buf, sr, t0, barLen - 0.2, noteHz(chord[0] - 12), 0.32, { shape: 'pad', attack: 0.15, decay: 2, sustain: 0.5, release: 1.1 })
    chord.slice(1).forEach((n, i) => {
      pluck(buf, sr, t0 + 0.1 + i * 0.16, noteHz(n), 0.28, 0.994, 1.8)
    })
    for (let step = 0; step < 4; step++) {
      const n = chord[(step + 1) % chord.length]
      pluck(buf, sr, t0 + 1.3 + step * 0.4, noteHz(n + 12), 0.16, 0.99, 1.1)
    }
  }
  return normalise(buf, 0.65)
}

function lofiBeat(sr: number, seconds: number): Float32Array {
  const buf = new Float32Array(Math.floor(seconds * sr))
  const beat = 60 / 80
  const prog = [CHORD.Fmaj7, CHORD.Em, CHORD.Dm, CHORD.Cmaj7]
  const rnd = makeRandom(41)
  for (let bar = 0; bar * 4 * beat < seconds; bar++) {
    const chord = prog[bar % prog.length]
    const t0 = bar * 4 * beat
    chord.forEach((n) => voice(buf, sr, t0, 4 * beat - 0.1, noteHz(n), 0.12, { shape: 'pad', attack: 0.25, decay: 1.6, sustain: 0.6, release: 0.7 }))
    voice(buf, sr, t0, 4 * beat, noteHz(chord[0] - 24), 0.3, { shape: 'sine', attack: 0.02, decay: 1.2, sustain: 0.35, release: 0.6 })
    for (let b = 0; b < 4; b++) {
      if (b % 2 === 0) kick(buf, sr, t0 + b * beat, 0.75)
      clap(buf, sr, t0 + b * beat + beat / 2, 0.16)
      hat(buf, sr, t0 + b * beat + beat / 2, 0.12)
      hat(buf, sr, t0 + b * beat + beat / 4, 0.06)
    }
    // vinyl crackle
    for (let i = 0; i < 4 * beat * sr; i++) {
      const idx = Math.floor(t0 * sr) + i
      if (idx < buf.length && rnd() > 0.9993) buf[idx] += (rnd() * 2 - 1) * 0.25
    }
  }
  return normalise(buf, 0.68)
}

function upbeatHiphop(sr: number, seconds: number): Float32Array {
  const buf = new Float32Array(Math.floor(seconds * sr))
  const beat = 60 / 100
  const roots = [45, 45, 48, 43]
  for (let bar = 0; bar * 4 * beat < seconds; bar++) {
    const t0 = bar * 4 * beat
    const root = roots[bar % roots.length]
    // 808 with glide
    const n = Math.floor(2 * beat * sr)
    const start = Math.floor(t0 * sr)
    for (let i = 0; i < n && start + i < buf.length; i++) {
      const t = i / sr
      const f = noteHz(root) * (1 + 0.7 * Math.exp(-t * 30))
      buf[start + i] += Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 1.6) * 0.55
    }
    for (let b = 0; b < 4; b++) {
      kick(buf, sr, t0 + b * beat, 0.55)
      if (b % 2 === 1) clap(buf, sr, t0 + b * beat, 0.4)
      for (let s = 0; s < 4; s++) hat(buf, sr, t0 + b * beat + (s * beat) / 4, s === 2 ? 0.1 : 0.05, 0.035)
    }
    // stab
    voice(buf, sr, t0 + 2 * beat, 0.22, noteHz(root + 24), 0.18, { shape: 'tri', attack: 0.005, decay: 0.15, sustain: 0.1, release: 0.2 })
  }
  return normalise(buf, 0.7)
}

function minimalTension(sr: number, seconds: number): Float32Array {
  const buf = new Float32Array(Math.floor(seconds * sr))
  const step = 60 / 96 / 4
  const seq = [57, 60, 64, 67, 64, 60]
  for (let i = 0; i * step < seconds; i++) {
    const t = i * step
    const n = seq[i % seq.length] + (i % 8 === 0 ? 12 : 0)
    const amp = 0.16 * (0.6 + 0.4 * Math.sin((i / 24) * Math.PI))
    voice(buf, sr, t, step * 0.9, noteHz(n), amp, { shape: 'pluck', attack: 0.004, decay: 0.12, sustain: 0.05, release: 0.2 })
    if (i % 8 === 0) {
      voice(buf, sr, t, 2, noteHz(33), 0.3, { shape: 'sine', attack: 0.05, decay: 0.7, sustain: 0.25, release: 0.8 })
      kick(buf, sr, t, 0.4)
    }
  }
  return normalise(buf, 0.6)
}

function brightAcoustic(sr: number, seconds: number): Float32Array {
  const buf = new Float32Array(Math.floor(seconds * sr))
  const prog = [CHORD.G, CHORD.Cmaj7, CHORD.Dm, CHORD.Em]
  const barLen = 3
  for (let bar = 0; bar * barLen < seconds; bar++) {
    const chord = prog[bar % prog.length]
    const t0 = bar * barLen
    chord.forEach((n) => voice(buf, sr, t0, barLen - 0.2, noteHz(n), 0.09, { shape: 'pad', attack: 0.2, decay: 1.5, sustain: 0.4, release: 0.9 }))
    for (let i = 0; i < 6; i++) {
      const n = chord[i % chord.length] + (i > 2 ? 12 : 0)
      pluck(buf, sr, t0 + i * 0.42, noteHz(n), 0.26, 0.995, 1.5)
    }
    hat(buf, sr, t0 + 1.5, 0.05, 0.04)
    hat(buf, sr, t0 + 2.25, 0.05, 0.04)
  }
  return normalise(buf, 0.62)
}

function ambientOutro(sr: number, seconds: number): Float32Array {
  const buf = new Float32Array(Math.floor(seconds * sr))
  const prog = [CHORD.Cmaj7, CHORD.Am7, CHORD.Fmaj7, CHORD.G]
  const section = seconds / prog.length
  prog.forEach((chord, i) => {
    const t0 = i * section
    chord.forEach((n, k) => {
      voice(buf, sr, t0, section - 0.4, noteHz(n), 0.12 - k * 0.01, {
        shape: 'pad',
        attack: 1.2,
        decay: 3,
        sustain: 0.75,
        release: 2.2,
        detune: 0.004,
      })
    })
    voice(buf, sr, t0, section, noteHz(chord[0] - 24), 0.2, { shape: 'sine', attack: 1.4, decay: 3, sustain: 0.6, release: 2 })
  })
  return normalise(buf, 0.55)
}

export const BGM_LIBRARY: BgmTrack[] = [
  {
    id: 'bgm-piano',
    title: '감성 피아노',
    mood: '합격·브이로그',
    description: '합격 소식, 수업 브이로그, 원장 인사말에 잘 맞는 따뜻한 피아노.',
    bpm: 84,
    seconds: 24,
    accent: '#8ef0b0',
    build: pianoBallad,
  },
  {
    id: 'bgm-lofi',
    title: '트렌디 로파이 비트',
    mood: '일상·릴스',
    description: '학생 작품 소개, 하루 일과 릴스에 어울리는 느린 비트.',
    bpm: 80,
    seconds: 24,
    accent: '#9db7ff',
    build: lofiBeat,
  },
  {
    id: 'bgm-hiphop',
    title: '업비트 힙합',
    mood: '임팩트·오프닝',
    description: '3초 후킹 오프닝, 실기 합격 발표에 쓰는 강한 비트.',
    bpm: 100,
    seconds: 20,
    accent: '#ffb066',
    build: upbeatHiphop,
  },
  {
    id: 'bgm-tension',
    title: '미니멀 텐션',
    mood: '집중·분석',
    description: '작품 분석, 실기 포인트 설명처럼 차분하게 집중시킬 때.',
    bpm: 96,
    seconds: 24,
    accent: '#c4a6ff',
    build: minimalTension,
  },
  {
    id: 'bgm-acoustic',
    title: '밝은 어쿠스틱',
    mood: '수업·일상',
    description: '수업 현장, 신입생 환영, 학원 소개에 밝고 편안한 기타.',
    bpm: 92,
    seconds: 24,
    accent: '#ffd479',
    build: brightAcoustic,
  },
  {
    id: 'bgm-ambient',
    title: '차분한 엠비언트',
    mood: '엔딩·CTA',
    description: '상담 안내·마무리 CTA에 여운을 남기는 패드.',
    bpm: 60,
    seconds: 24,
    accent: '#7fe3d4',
    build: ambientOutro,
  },
]

const cache = new Map<string, Blob>()

export function renderBgmBlob(id: string): Blob {
  const hit = cache.get(id)
  if (hit) return hit
  const track = BGM_LIBRARY.find((t) => t.id === id)
  if (!track) throw new Error('BGM을 찾을 수 없습니다')
  const samples = track.build(SR, track.seconds)
  const blob = encodeWav(samples, SR)
  cache.set(id, blob)
  return blob
}

export function bgmTrack(id: string): BgmTrack | undefined {
  return BGM_LIBRARY.find((t) => t.id === id)
}
