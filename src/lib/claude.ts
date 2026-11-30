import type { Clip, Project } from '../types'
import { clamp, round, uid } from './utils'

export const CLAUDE_PROMPT = `너는 목동 그린섬 미술학원의 인스타 릴스·유튜브 쇼츠(9:16 세로) 대본 작가야. 아래 형식의 JSON만 출력해줘. 설명 문장, 코드블록 표시(\`\`\`), 주석은 절대 쓰지 마.

[출력 형식]
{
  "title": "영상 제목 (20자 이내)",
  "scenes": [
    {
      "duration": 4,
      "visual": "이 장면에 들어갈 영상/이미지 설명 (예: 미술실 전경, 학생이 데생 중)",
      "narration": "나레이션 대본 (한국어, 자연스러운 구어체, 1~2문장)",
      "subtitle": "화면에 띄울 자막 (한국어, 한 줄 17자 이내, 최대 2줄, \\n으로 줄바꿈)"
    }
  ]
}

[규칙]
- 전체 20~30초, scenes는 4~6개, 각 duration은 3~5초(숫자, 초 단위).
- 첫 장면은 후킹(질문/반전), 마지막 장면은 상담·방문 유도 CTA로 끝낸다.
- 자막은 소리 없이 봐도 이해되게, 나레이션을 그대로 옮기지 말고 핵심만 짧게.
- 학원 홍보 톤: 과장·최상급 표현 금지, 학부모가 안심할 수 있는 담백한 말투.
- visual은 촬영/생성 가이드로 쓸 수 있게 구체적으로 적는다.
- 숫자·기간은 실제로 확인된 것만 쓴다(모르면 쓰지 않는다).

[주제/자료]
- 주제: (여기에 이번 영상 주제를 적어줘 — 예: 중3 실기 준비 3개월 변화)
- 사용할 자료: (ChatGPT·Gemini로 만든 이미지, Higgsfield 영상, ElevenLabs 나레이션 등 있으면 설명)
- 타깃: 목동·양천 지역 중·고등 미술 입시 준비생 학부모`

const PALETTE: Array<[string, string]> = [
  ['#0b2418', '#17583c'],
  ['#141a2b', '#2f4a7a'],
  ['#2a170f', '#6b3a20'],
  ['#111a16', '#2a5a44'],
  ['#1c1224', '#4a2a63'],
  ['#0f1c24', '#20505f'],
]

function asNumber(value: unknown, fallback: number): number {
  const n = typeof value === 'string' ? Number(value.replace(/[^0-9.]/g, '')) : Number(value)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

function pickString(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const v = obj[key]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return undefined
}

export interface ParsedScript {
  title?: string
  scenes: Array<{ duration: number; visual: string; narration: string; subtitle: string }>
}

/** Accepts Claude's JSON (raw, in a code fence, or a bare array) and normalises it. */
export function parseClaudeJSON(raw: string): ParsedScript {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  let text = (fenced ? fenced[1] : trimmed).trim()

  if (!text) throw new Error('붙여넣은 내용이 비어 있습니다.')

  // Find the outermost object/array when there is stray prose around it.
  if (!text.startsWith('{') && !text.startsWith('[')) {
    const startObj = text.indexOf('{')
    const startArr = text.indexOf('[')
    const start = startObj === -1 ? startArr : startArr === -1 ? startObj : Math.min(startObj, startArr)
    const endObj = text.lastIndexOf('}')
    const endArr = text.lastIndexOf(']')
    const end = Math.max(endObj, endArr)
    if (start >= 0 && end > start) text = text.slice(start, end + 1)
  }

  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('JSON을 읽지 못했습니다. Claude가 준 JSON 전체를 그대로 붙여넣어 주세요.')
  }

  let title: string | undefined
  let list: unknown[]
  if (Array.isArray(data)) {
    list = data
  } else if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>
    title = pickString(obj, ['title', 'projectName', 'name'])
    const key = ['scenes', 'cuts', 'shots', 'timeline', 'clips', 'storyboard'].find((k) => Array.isArray(obj[k]))
    if (!key) throw new Error('JSON 안에 scenes 배열이 없습니다.')
    list = obj[key] as unknown[]
  } else {
    throw new Error('JSON 형식이 아닙니다.')
  }

  if (!list.length) throw new Error('scenes 배열이 비어 있습니다.')

  const scenes = list.slice(0, 40).map((item, index) => {
    const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
    const rawNarration = pickString(obj, ['narration', 'script', 'voice', 'voiceover', 'narrationText']) ?? ''
    const rawSubtitle = pickString(obj, ['subtitle', 'caption', 'text', 'subtitleText', 'onScreenText']) ?? ''
    const visual =
      pickString(obj, ['visual', 'imagePrompt', 'visualPrompt', 'image', 'shot', 'description', 'visualNote']) ??
      `장면 ${index + 1}`
    const subtitle = rawSubtitle || rawNarration
    const duration = clamp(asNumber(obj.duration ?? obj.seconds ?? obj.length, 4), 0.8, 20)
    return { duration, visual, narration: rawNarration, subtitle }
  })

  return { title, scenes }
}

function splitSubtitle(text: string, maxChars = 17, maxLines = 2): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  if (clean.includes('\n')) {
    return [clean.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, maxLines).join('\n')]
  }
  const sentences = clean.split(/(?<=[.!?…])\s+|(?<=다\.)\s*/).filter(Boolean)
  const chunks: string[] = []
  for (const sentence of sentences) {
    if (sentence.length <= maxChars) {
      chunks.push(sentence)
      continue
    }
    let rest = sentence
    while (rest.length > maxChars * maxLines) {
      let cut = rest.lastIndexOf(' ', maxChars)
      if (cut < 6) cut = maxChars
      chunks.push(rest.slice(0, cut).trim())
      rest = rest.slice(cut).trim()
    }
    if (rest) chunks.push(rest)
  }
  return chunks.map((c) => {
    if (c.length <= maxChars) return c
    const mid = c.lastIndexOf(' ', maxChars)
    const cut = mid > 6 ? mid : maxChars
    return `${c.slice(0, cut).trim()}\n${c.slice(cut).trim()}`
  })
}

export interface BuildOptions {
  project: Project
  title?: string
  scenes: ParsedScript['scenes']
  startAt?: number
  gap?: number
}

/** Turns parsed scenes into V1 placeholder cuts + V2 Korean subtitle clips. */
export function buildClipsFromScenes({ project, scenes, startAt = 0 }: BuildOptions): { clips: Clip[]; title?: string } {
  const clips: Clip[] = []
  let cursor = startAt

  scenes.forEach((scene, index) => {
    const [from, to] = PALETTE[index % PALETTE.length]
    const videoClip: Clip = {
      id: uid('c'),
      track: 'V1',
      name: scene.visual.slice(0, 24),
      mediaId: null,
      start: round(cursor, 2),
      duration: round(scene.duration, 2),
      inPoint: 0,
      fit: 'cover',
      scale: 100,
      offsetX: 0,
      offsetY: 0,
      kenBurns: index % 3 === 0 ? 'zoom-in' : index % 3 === 1 ? 'pan-left' : 'zoom-out',
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      bg: `${from}|${to}`,
      label: scene.visual,
      accent: '#9cf2bf',
    }
    clips.push(videoClip)

    const chunks = splitSubtitle(scene.subtitle)
    if (chunks.length) {
      const each = Math.max(0.9, round(scene.duration / chunks.length, 2))
      chunks.forEach((chunk, i) => {
        const isLast = i === chunks.length - 1
        const start = round(cursor + each * i, 2)
        const duration = isLast ? round(scene.duration - each * i, 2) : each
        if (duration < 0.4) return
        clips.push({
          id: uid('c'),
          track: 'V2',
          name: chunk.replace(/\n/g, ' ').slice(0, 18),
          mediaId: null,
          start,
          duration: round(duration - 0.08, 2),
          inPoint: 0,
          fit: 'cover',
          scale: 100,
          offsetX: 0,
          offsetY: 0,
          kenBurns: 'none',
          volume: 1,
          fadeIn: 0,
          fadeOut: 0,
          text: chunk,
          fontSize: 52,
          textColor: '#ffffff',
          boxColor: '#08150f',
          boxOpacity: 0.74,
          posY: 0.79,
          align: 'center',
          bold: true,
          outline: false,
        })
      })
    }

    cursor += scene.duration
  })

  void project
  return { clips, title: undefined }
}
