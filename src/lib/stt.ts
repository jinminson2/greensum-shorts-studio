/**
 * 음성 → 자막.
 * 1) 무료: 오디오 파형에서 말소리 구간만 감지해 자막 타이밍을 만든다(키 불필요).
 * 2) OpenAI Whisper / ElevenLabs Scribe: 브라우저 localStorage의 키로 실제 텍스트까지 받아온다.
 */

export interface SttSegment {
  start: number
  end: number
  text: string
}

export type SttProvider = 'local' | 'openai' | 'elevenlabs'

const KEY_STORAGE: Record<Exclude<SttProvider, 'local'>, string> = {
  openai: 'greensum.sttKey.openai',
  elevenlabs: 'greensum.sttKey.elevenlabs',
}

export function getStoredKey(provider: Exclude<SttProvider, 'local'>): string {
  try {
    return localStorage.getItem(KEY_STORAGE[provider]) ?? ''
  } catch {
    return ''
  }
}

export function setStoredKey(provider: Exclude<SttProvider, 'local'>, value: string): void {
  try {
    if (value) localStorage.setItem(KEY_STORAGE[provider], value)
    else localStorage.removeItem(KEY_STORAGE[provider])
  } catch {
    /* private mode */
  }
}

export async function decodeAudioBlob(blob: Blob): Promise<AudioBuffer> {
  const Ctor =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  const ctx = new Ctor!()
  try {
    const buffer = await blob.arrayBuffer()
    const decoded = await ctx.decodeAudioData(buffer.slice(0))
    return decoded
  } finally {
    void ctx.close().catch(() => undefined)
  }
}

/**
 * 파형 기반 말소리 구간 감지: 20ms 창 RMS → 잡음 바닥 대비 문턱값 → 병합/패딩.
 * 텍스트는 비워 두고, 타이밍만 정확히 잡아 준다.
 */
export function detectSpeechSegments(buffer: AudioBuffer, opts?: { minSilence?: number; minSpeech?: number }): SttSegment[] {
  const minSilence = opts?.minSilence ?? 0.32
  const minSpeech = opts?.minSpeech ?? 0.35
  const win = 0.02
  const sr = buffer.sampleRate
  const winSamples = Math.max(1, Math.floor(win * sr))
  const frames = Math.floor(buffer.length / winSamples)
  const rms = new Float32Array(frames)

  const channels = Math.min(2, buffer.numberOfChannels)
  const data: Float32Array[] = []
  for (let c = 0; c < channels; c++) data.push(buffer.getChannelData(c))

  for (let f = 0; f < frames; f++) {
    let sum = 0
    const start = f * winSamples
    for (let i = 0; i < winSamples; i++) {
      let v = 0
      for (let c = 0; c < channels; c++) v += data[c][start + i]
      v /= channels
      sum += v * v
    }
    rms[f] = Math.sqrt(sum / winSamples)
  }

  // 잡음 바닥: 하위 25% 값
  const sorted = Array.from(rms).sort((a, b) => a - b)
  const floor = sorted[Math.floor(sorted.length * 0.25)] ?? 0
  const peak = sorted[Math.floor(sorted.length * 0.98)] ?? 0
  if (peak < 0.004) return []
  const threshold = Math.max(floor * 2.2, peak * 0.12, 0.006)

  const segments: SttSegment[] = []
  let inSpeech = false
  let startFrame = 0
  let silenceFrames = 0
  const silenceLimit = Math.round(minSilence / win)

  for (let f = 0; f < frames; f++) {
    const loud = rms[f] > threshold
    if (loud) {
      silenceFrames = 0
      if (!inSpeech) {
        inSpeech = true
        startFrame = f
      }
    } else if (inSpeech) {
      silenceFrames++
      if (silenceFrames >= silenceLimit) {
        const endFrame = f - silenceFrames
        const start = Math.max(0, startFrame * win - 0.08)
        const end = Math.min(buffer.duration, endFrame * win + 0.16)
        if (end - start >= minSpeech) segments.push({ start, end, text: '' })
        inSpeech = false
      }
    }
  }
  if (inSpeech) {
    const end = Math.min(buffer.duration, (frames - 1) * win + 0.16)
    if (end - startFrame * win >= minSpeech) segments.push({ start: Math.max(0, startFrame * win - 0.08), end, text: '' })
  }

  return mergeShortGaps(segments, 0.28)
}

function mergeShortGaps(segments: SttSegment[], maxGap: number): SttSegment[] {
  const out: SttSegment[] = []
  for (const seg of segments) {
    const last = out[out.length - 1]
    if (last && seg.start - last.end < maxGap) {
      last.end = Math.max(last.end, seg.end)
      last.text = [last.text, seg.text].filter(Boolean).join(' ')
    } else {
      out.push({ ...seg })
    }
  }
  return out
}

/** OpenAI Whisper (verbose_json) — 키는 브라우저에만 저장된다. */
export async function transcribeOpenAI(blob: Blob, apiKey: string, language = 'ko'): Promise<SttSegment[]> {
  const form = new FormData()
  form.append('file', blob, 'audio.webm')
  form.append('model', 'whisper-1')
  form.append('language', language)
  form.append('response_format', 'verbose_json')

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`OpenAI 오류 (${res.status}) ${detail.slice(0, 160)}`)
  }
  const data = (await res.json()) as {
    segments?: Array<{ start: number; end: number; text: string }>
    text?: string
  }
  if (Array.isArray(data.segments) && data.segments.length) {
    return data.segments.map((s) => ({ start: s.start, end: s.end, text: s.text.trim() })).filter((s) => s.text)
  }
  if (data.text) return [{ start: 0, end: 0, text: data.text.trim() }]
  throw new Error('인식된 문장이 없습니다.')
}

/** ElevenLabs Scribe — 단어 타임스탬프를 문장 단위로 묶는다. */
export async function transcribeElevenLabs(blob: Blob, apiKey: string, language = 'ko'): Promise<SttSegment[]> {
  const form = new FormData()
  form.append('file', blob, 'audio.webm')
  form.append('model_id', 'scribe_v1')
  form.append('language_code', language)

  const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    headers: { 'xi-api-key': apiKey },
    body: form,
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`ElevenLabs 오류 (${res.status}) ${detail.slice(0, 160)}`)
  }
  const data = (await res.json()) as {
    text?: string
    words?: Array<{ text: string; start: number; end: number; type?: string }>
  }
  const words = (data.words ?? []).filter((w) => (w.type ? w.type === 'word' : true) && w.text.trim())
  if (!words.length) {
    if (data.text) return [{ start: 0, end: 0, text: data.text.trim() }]
    throw new Error('인식된 문장이 없습니다.')
  }

  const segments: SttSegment[] = []
  let current: SttSegment | null = null
  for (const word of words) {
    if (!current) {
      current = { start: word.start, end: word.end, text: word.text }
      continue
    }
    if (word.start - current.end > 0.45 || current.text.length > 28) {
      segments.push({ ...current, text: current.text.trim() })
      current = { start: word.start, end: word.end, text: word.text }
    } else {
      current.end = word.end
      current.text = `${current.text} ${word.text}`
    }
  }
  if (current) segments.push({ ...current, text: current.text.trim() })
  return segments
}

/** 브라우저 음성인식(마이크) 지원 여부 */
export function speechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike
    webkitSpeechRecognition?: new () => SpeechRecognitionLike
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  stop(): void
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
}

export interface SpeechRecognitionEventLike {
  resultIndex: number
  results: {
    length: number
    [index: number]: { isFinal: boolean; 0: { transcript: string }; length: number }
  }
}
