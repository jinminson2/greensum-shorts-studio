import type { Clip, Project, RegenTool } from '../types'

const CAMERA: Record<string, string> = {
  none: 'static locked-off shot, subtle handheld breathing',
  'zoom-in': 'slow push-in (dolly in) toward the subject',
  'zoom-out': 'slow pull-back reveal of the room',
  'pan-left': 'smooth lateral pan to the left',
  'pan-right': 'smooth lateral pan to the right',
}

const TOOL_LABEL: Record<RegenTool, string> = {
  higgsfield: 'Higgsfield',
  gemini: 'Gemini (Imagen)',
  elevenlabs: 'ElevenLabs',
}

export function toolLabel(tool: RegenTool): string {
  return TOOL_LABEL[tool]
}

/**
 * 해당 컷을 다시 만들 때 바로 붙여넣을 수 있는 프롬프트.
 * Higgsfield = image-to-video(motion), Gemini = 스틸 이미지, ElevenLabs = 나레이션.
 */
export interface RegenPreset {
  id: string
  label: string
  emoji: string
  instruction: string
}

/** Higgsfield 자주 쓰는 요청 프리셋 */
export const REGEN_PRESETS: RegenPreset[] = [
  {
    id: 'character-face',
    label: '얼굴만 캐릭터화',
    emoji: '🧑‍🎨',
    instruction:
      '얼굴만 애니/3D 캐릭터처럼 스타일화(스튜디오 지브리풍 3D 애니메이션 느낌), 옷·배경·작품은 실제 촬영 그대로 유지. 피부는 매끈하게, 눈은 크게, 원본 인물의 특징(헤어·안경·표정)은 유지. Style: only the face becomes a stylized 3D anime character, keep clothing, artwork and background photoreal, identity preserved.',
  },
  {
    id: 'artwork-motion',
    label: '작품 움직임 (모션)',
    emoji: '🖌️',
    instruction:
      '정지한 작품/데생 위로 연필선이 스스로 그려지는 모션, 종이 질감 유지, 카메라 천천히 push-in. Motion: pencil strokes drawing themselves on the artwork, subtle paper texture, slow push-in, no morphing of the drawing.',
  },
  {
    id: 'pass-intro',
    label: '합격자 릴스 인트로',
    emoji: '🎉',
    instruction:
      '합격자 인터뷰 인트로용: 밝고 따뜻한 자연광, 얕은 심도, 미소, 합격증/작품을 살짝 보여주는 구도, 첫 1초에 시선을 끄는 에너지. Intro energy: warm natural light, shallow depth of field, confident smile, artwork or acceptance letter softly in frame, high hook in the first second.',
  },
]

function presetBlock(presetId?: string): string {
  const preset = REGEN_PRESETS.find((p) => p.id === presetId)
  if (!preset) return ''
  return `\n\n[요청] ${preset.label}\n${preset.instruction}`
}

export function buildRegenPrompt(clip: Clip, project: Project, tool: RegenTool, presetId?: string): string {
  const seconds = Math.max(1, Math.round(clip.duration * 10) / 10)
  const scene = (clip.label || clip.name || '미술학원 수업 장면').replace(/\s+/g, ' ').trim()
  const camera = CAMERA[clip.kenBurns] ?? CAMERA.none
  const vertical = project.height >= project.width

  if (tool === 'gemini') {
    return [
      `[Gemini 이미지 생성] ${seconds}초 컷에 쓸 세로 이미지`,
      '',
      `Prompt: ${scene}, ${vertical ? 'vertical 9:16 composition' : '16:9 composition'}, Korean art academy classroom, natural window light, teenage students drawing at easels, warm cinematic color grade, shallow depth of field, editorial photography, high detail, no text, no watermark, no logo, clean negative space at top and bottom for subtitles.`,
      '',
      `Aspect ratio: ${project.width}:${project.height} (${project.width}x${project.height})`,
      `장면 메모: ${scene}`,
    ].join('\n') + presetBlock(presetId)
  }

  if (tool === 'elevenlabs') {
    return [
      `[ElevenLabs 나레이션] ${seconds}초 분량`,
      '',
      `한국어 원장 톤, 차분하고 신뢰감 있게, ${seconds}초에 맞춰 1~2문장(약 ${Math.round(seconds * 4.2)}자 이내).`,
      `장면: ${scene}`,
      `과장·최상급 표현 없이, 학부모가 안심할 수 있는 담백한 말투로.`,
      '',
      '읽을 대본:',
      '(여기에 대본을 적으면 ElevenLabs에서 그대로 음성으로 만들어집니다)',
    ].join('\n') + presetBlock(presetId)
  }

  return [
    `[Higgsfield image-to-video] ${seconds}s · ${vertical ? '9:16' : '16:9'} · ${project.width}x${project.height}`,
    '',
    `Prompt: Cinematic vertical shot of ${scene}. Korean art academy, natural window light, students at easels, chalk dust in the air, painterly textures. ${camera}. Gentle ambient motion, slow natural pacing, filmic grain, warm greens and soft shadows, shallow depth of field. No on-screen text, no watermark, no logos.`,
    '',
    `Motion: ${camera}; keep composition stable for subtitle space at the bottom third.`,
    `Duration: ${seconds}s · Frame rate: 30fps · Aspect: ${vertical ? '9:16 vertical' : '16:9 horizontal'}`,
    'Negative: text, subtitles, watermark, distorted hands, extra fingers, warped faces, flicker, fast cuts.',
    '',
    `Tip: 이 컷의 시작 프레임(스틸)을 먼저 Gemini로 만들고, Higgsfield에 "Image to Video"로 넣으면 구도가 유지됩니다.`,
  ].join('\n') + presetBlock(presetId)
}

/** 재생성 대기 표시에 쓰는 짧은 이름 */
export function regenToolName(tool: RegenTool): string {
  return tool === 'higgsfield' ? 'Higgsfield' : tool === 'gemini' ? 'Gemini' : 'ElevenLabs'
}
