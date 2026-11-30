/**
 * AI 타임라인 지시창 — 자연어 한국어 명령을 바로 타임라인 편집으로 실행한다.
 * API 키 없이 즉시 동작하고, 모든 변경은 실행 취소(Ctrl+Z)로 되돌릴 수 있다.
 */
import { useEditor } from '../store'
import type { Clip, FaceCoverMode, LayoutMode, RegenTool, TrackId, Watermark, WatermarkPosition } from '../types'
import { buildFacePrivacyPrompt, buildRegenPrompt } from './regenPrompt'
import { LAYOUT_LABELS, isLandscape, resolveLayout, resolveWatermark } from './layout'
import { round } from './utils'

export type StudioPanel = 'stt' | 'bgm' | 'insert'

export interface CommandOutcome {
  ok: boolean
  message: string
  open?: StudioPanel
  range?: { start: number; end: number }
}

const COLORS: Array<{ test: RegExp; color: string; label: string }> = [
  { test: /노란|노랑|옐로/, color: '#FFD400', label: '노란색' },
  { test: /빨간|빨강|레드/, color: '#FF4D4F', label: '빨간색' },
  { test: /파란|파랑|블루/, color: '#4D9BFF', label: '파란색' },
  { test: /초록|그린/, color: '#3DDC84', label: '초록색' },
  { test: /주황|오렌지/, color: '#FF9F43', label: '주황색' },
  { test: /보라|퍼플/, color: '#B388FF', label: '보라색' },
  { test: /분홍|핑크/, color: '#FF7AB6', label: '분홍색' },
  { test: /흰색|하양|화이트/, color: '#FFFFFF', label: '흰색' },
  { test: /검정|검은|블랙/, color: '#101010', label: '검정색' },
]

export function parseRange(text: string): { start: number; end: number } | null {
  const t = text.replace(/,/g, '.').replace(/（/g, '(').replace(/）/g, ')')
  const m = t.match(/(\d+(?:\.\d+)?)\s*(?:초|s|sec)?\s*(?:~|〜|–|-|부터|에서|에서부터)\s*(\d+(?:\.\d+)?)\s*(?:초|s|sec)?/)
  if (!m) return null
  const a = Number(m[1])
  const b = Number(m[2])
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  if (a === b) return null
  return { start: Math.min(a, b), end: Math.max(a, b) }
}

function findTool(text: string): RegenTool | null {
  if (/힉스필드|힉스|higgsfield/i.test(text)) return 'higgsfield'
  if (/제미나이|제미니|gemini|이미지\s*(생성|다시)/i.test(text)) return 'gemini'
  if (/일레븐|eleven|나레이션\s*(다시|생성)/i.test(text)) return 'elevenlabs'
  return null
}

function clipsInRange(range: { start: number; end: number }, tracks?: TrackId[]): Clip[] {
  const { project } = useEditor.getState()
  return project.clips.filter(
    (c) =>
      (!tracks || tracks.includes(c.track)) &&
      c.start < range.end - 0.01 &&
      c.start + c.duration > range.start + 0.01,
  )
}

function clipAtPlayhead(tracks: TrackId[]): Clip | null {
  const { project, currentTime } = useEditor.getState()
  const hit = project.clips.find(
    (c) => tracks.includes(c.track) && currentTime >= c.start - 1e-6 && currentTime < c.start + c.duration - 1e-6,
  )
  return hit ?? null
}

function faceTargets(range: { start: number; end: number } | null): Clip[] {
  const { project, selection } = useEditor.getState()
  if (range) {
    const inRange = clipsInRange(range, ['V1'])
    if (inRange.length) return inRange
  }
  const selected = project.clips.find((c) => c.id === selection)
  if (selected && (selected.track === 'V1' || selected.track === 'V2') && !isTextClip(selected)) return [selected]
  return project.clips.filter((c) => c.track === 'V1')
}

function isTextClip(clip: Clip): boolean {
  return Boolean(clip.text && !clip.mediaId)
}

function applyToClips(ids: string[], patch: Partial<Clip>): void {
  if (!ids.length) return
  const store = useEditor.getState()
  store.beginHistory()
  ids.forEach((id) => store.updateClip(id, patch, { history: false }))
}

function targetForText(preferRange?: { start: number; end: number } | null): Clip[] {
  const { project, selection } = useEditor.getState()
  if (preferRange) {
    const inRange = clipsInRange(preferRange)
    const subtitles = inRange.filter((c) => c.track === 'V2')
    if (subtitles.length) return subtitles
    return inRange
  }
  const selected = project.clips.find((c) => c.id === selection)
  if (selected) return [selected]
  const hit = clipAtPlayhead(['V2', 'V1'])
  return hit ? [hit] : []
}

/** 선택/재생 헤드 기준으로 다시 만들 구간을 잘라내고 재생성 대기 표시를 붙인다. */
function markRegeneration(tool: RegenTool, range: { start: number; end: number } | null): CommandOutcome {
  const store = useEditor.getState()
  let ids: string[] = []
  let label = ''

  if (range) {
    store.splitAtTimes([range.start, range.end], ['V1'])
    ids = clipsInRange(range, ['V1'])
      .filter((c) => c.start >= range.start - 0.03 && c.start + c.duration <= range.end + 0.03)
      .map((c) => c.id)
    label = `${range.start.toFixed(1)}~${range.end.toFixed(1)}초`
  } else {
    const target = targetForText(null)[0]
    if (target) ids = [target.id]
    label = target ? `${target.start.toFixed(1)}초 컷` : ''
  }

  if (!ids.length) {
    if (range) {
      return { ok: false, message: `${label} 구간에 V1 영상 컷이 없습니다. 먼저 영상을 배치해 주세요.` }
    }
    return { ok: false, message: '다시 만들 컷을 먼저 선택하거나 "3초~6초"처럼 구간을 알려주세요.' }
  }

  const project = useEditor.getState().project
  store.beginHistory()
  for (const id of ids) {
    const clip = project.clips.find((c) => c.id === id)
    if (!clip) continue
    const prompt = buildRegenPrompt(clip, project, tool)
    useEditor.getState().updateClip(
      id,
      { regen: { tool, prompt, at: Date.now(), duration: clip.duration } },
      { history: false },
    )
  }
  const toolName = tool === 'higgsfield' ? 'Higgsfield' : tool === 'gemini' ? 'Gemini' : 'ElevenLabs'
  return {
    ok: true,
    message: `${label} ${ids.length}개 컷을 "${toolName} 재생성 대기"로 표시했습니다. 클립을 선택하면 프롬프트를 복사할 수 있어요.`,
  }
}

function applyKenBurns(ids: string[], mode: Clip['kenBurns'], label: string): CommandOutcome {
  const clips = useEditor.getState().project.clips.filter((c) => ids.includes(c.id))
  const visual = clips.filter((c) => c.track === 'V1' || c.track === 'V2')
  if (!visual.length) return { ok: false, message: '모션을 넣을 영상/이미지 클립이 없습니다.' }
  applyToClips(
    visual.map((c) => c.id),
    { kenBurns: mode },
  )
  return { ok: true, message: `${label} 효과를 ${visual.length}개 컷에 적용했습니다.` }
}

export function executeCommand(raw: string): CommandOutcome {
  const text = raw.trim()
  if (!text) return { ok: false, message: '명령을 입력해 주세요.' }
  const store = useEditor.getState()
  const range = parseRange(text)

  /* ---------- 상·하단 타이틀 바 ---------- */
  if (/타이틀\s*바|배너|상단\s*바|하단\s*바|위아래\s*바|타이틀|서브\s*문구/.test(text)) {
    const quoted = text.match(/['"“”‘’]([^'"“”‘’]+)['"“”‘’]/)
    const banner = store.project.banner ?? {
      enabled: true,
      topPct: 10,
      bottomPct: 14,
      color: '#0B120E',
      title: '',
      titleColor: '#FFFFFF',
      titleSize: 54,
      subtitle: '',
      subtitleColor: '#B9F5CE',
      subtitleSize: 38,
    }
    const patch: Record<string, unknown> = {}
    const notes: string[] = []

    if (quoted && /제목|타이틀/.test(text) && !/서브|문구/.test(text)) {
      patch.title = quoted[1]
      patch.enabled = true
      notes.push(`상단 제목 → "${quoted[1]}"`)
    } else if (quoted && /(서브|아래|하단)\s*(문구|글|텍스트)/.test(text)) {
      patch.subtitle = quoted[1]
      patch.enabled = true
      notes.push(`하단 문구 → "${quoted[1]}"`)
    }

    if (/길게|크게|늘려|두껍|넓게/.test(text)) {
      const step = /조금|살짝|약간/.test(text) ? 2 : 4
      const topOnly = /(상단|위)\s*바/.test(text) && !/위아래|하단|아래/.test(text)
      const bottomOnly = /(하단|아래)\s*바/.test(text) && !/위아래|상단/.test(text)
      patch.enabled = true
      patch.topPct = topOnly ? Math.min(30, banner.topPct + step) : bottomOnly ? banner.topPct : Math.min(30, banner.topPct + step)
      patch.bottomPct = bottomOnly ? Math.min(35, banner.bottomPct + step) : topOnly ? banner.bottomPct : Math.min(35, banner.bottomPct + step)
      notes.push(`바 높이 ${step}%p 확대`)
    } else if (/짧게|줄여|얇게/.test(text)) {
      patch.enabled = true
      patch.topPct = Math.max(0, banner.topPct - 3)
      patch.bottomPct = Math.max(0, banner.bottomPct - 3)
      notes.push('바 높이 축소')
    }

    if (/꺼|빼|숨|없애|해제/.test(text)) {
      patch.enabled = false
      notes.push('타이틀 바 끔')
    } else if (!notes.length && /켜|넣|보이|표시|추가/.test(text)) {
      patch.enabled = true
      notes.push('타이틀 바 켬')
    }

    const colorHit = COLORS.find((c) => c.test.test(text))
    if (colorHit && /색|컬러/.test(text)) {
      patch.color = colorHit.color
      patch.enabled = true
      notes.push(`바 색 → ${colorHit.label}`)
    }

    if (Object.keys(patch).length) {
      store.setBanner(patch)
      return { ok: true, message: `타이틀 바: ${notes.join(' · ')}` }
    }
  }

  /* ---------- 가로(16:9) 재해석 레이아웃 ---------- */
  const wantsPortrait = /9\s*[:x×]\s*16|세로\s*(사이즈|비율|버전|영상|로)/.test(text)
  const wantsLandscape =
    !wantsPortrait &&
    /16\s*[:x×]\s*9|가로\s*(사이즈|비율|버전|영상|로|로\s*다시)|유튜브\s*(사이즈|비율|용|영상|로)|와이드|landscape/i.test(text)
  const wantsBlur = /블러|blur|흐리게|흐린\s*배경|배경\s*흐/.test(text)
  const wantsCard = /사이드\s*카드|옆\s*카드|정보\s*카드|카드\s*레이아웃|카드\s*버전/.test(text)
  const wantsFill = /꽉\s*채|가득\s*채|크롭|잘라서\s*채/.test(text) && !/블러/.test(text)
  const wantsFit = /맞추기|레터박스|원래\s*비율로|기본\s*레이아웃/.test(text)

  if (wantsBlur || wantsCard || wantsLandscape || wantsFill || wantsFit) {
    const currentLayout = resolveLayout(store.project)
    let mode: LayoutMode = currentLayout.mode
    if (wantsCard) mode = 'side-card'
    else if (wantsBlur) mode = 'blur-fill'
    else if (wantsFill) mode = 'cover'
    else if (wantsFit) mode = 'fit'

    if (!isLandscape(store.project)) store.setAspect(1920, 1080)
    store.setLayout({ mode })
    const cardNote = mode === 'side-card' ? ' (카드 위치·제목은 오른쪽 인스펙터에서)' : ''
    return {
      ok: true,
      message: `16:9 유튜브(1920×1080) · ${LAYOUT_LABELS[mode]} 레이아웃으로 바꿨습니다${cardNote}.`,
    }
  }

  /* ---------- 아카데미 로고 워터마크 ---------- */
  if (/워터마크|로고/i.test(text)) {
    const current = resolveWatermark(store.project.watermark)
    const patch: Partial<Watermark> = {}
    const notes: string[] = []

    if (/끄|빼|숨|없애|해제|지워/.test(text)) {
      patch.enabled = false
      notes.push('워터마크 끔')
    } else {
      if (/둘\s*다|둘다|두\s*개|모두/.test(text)) {
        patch.enabled = true
        patch.logo = 'both'
        notes.push('그린섬 + 애니섬 둘 다')
      } else if (/애니섬|애니\s*섬/.test(text)) {
        patch.enabled = true
        patch.logo = 'anisum'
        notes.push('애니섬만화학원 로고')
      } else if (/그린섬/.test(text)) {
        patch.enabled = true
        patch.logo = 'greensum'
        notes.push('그린섬미술학원 로고')
      } else if (/텍스트|글자/.test(text)) {
        patch.enabled = true
        patch.logo = 'text'
        notes.push('텍스트 워터마크')
      } else if (/워터마크|로고/.test(text)) {
        patch.enabled = true
        notes.push('워터마크 켬')
      }
    }

    if (/알약|배지|흰\s*배경|화이트\s*배지|가독/.test(text)) {
      patch.badge = 'pill'
      notes.push('화이트 알약 배지')
    } else if (/투명/.test(text) && /배지|배경/.test(text)) {
      patch.badge = 'none'
      notes.push('투명 배지')
    }
    if (/화이트\s*로고|흰\s*로고|하얀\s*로고/.test(text)) {
      patch.ink = 'light'
      notes.push('화이트 로고')
    } else if (/원본\s*로고|원래\s*색|컬러\s*로고/.test(text)) {
      patch.ink = 'color'
      notes.push('원본 컬러 로고')
    }
    if (/크게|키워/.test(text)) {
      patch.size = Math.min(80, current.size + 6)
      notes.push(`크기 ${patch.size}%`)
    } else if (/작게|줄여/.test(text)) {
      patch.size = Math.max(12, current.size - 6)
      notes.push(`크기 ${patch.size}%`)
    }
    if (/위|아래|상단|하단/.test(text) && /좌|왼|우|오른/.test(text)) {
      const top = /위|상단/.test(text)
      const left = /좌|왼/.test(text)
      patch.position = `${top ? 'top' : 'bottom'}-${left ? 'left' : 'right'}` as WatermarkPosition
      notes.push(top ? (left ? '좌상단' : '우상단') : left ? '좌하단' : '우하단')
    }

    if (Object.keys(patch).length) {
      store.setWatermark(patch)
      return { ok: true, message: `아카데미 워터마크: ${notes.join(' · ')}` }
    }
  }

  /* ---------- 얼굴 가리기 / 캐릭터화 ---------- */
  if (/얼굴/.test(text) && /가려|가리|가림|숨|모자이크|블러|픽셀|캐릭터|변경|바꿔|지워|처리|보호/.test(text)) {
    const tool = findTool(text)
    const wantsCharacter =
      tool === 'higgsfield' || /캐릭터|애니|만화|힉스|higgs|변경|바꿔|캐릭터화/i.test(text)
    const targets = faceTargets(range)
    if (!targets.length) {
      return { ok: false, message: '얼굴을 가릴 V1 영상 컷이 없습니다. 먼저 영상을 배치해 주세요.' }
    }

    if (wantsCharacter) {
      store.beginHistory()
      for (const clip of targets) {
        const prompt = buildFacePrivacyPrompt(clip, store.project)
        useEditor.getState().updateClip(
          clip.id,
          {
            regen: {
              tool: 'higgsfield',
              prompt,
              at: Date.now(),
              duration: clip.duration,
              kind: 'face-privacy',
            },
            faceCover: undefined,
          },
          { history: false },
        )
      }
      return {
        ok: true,
        message: `${targets.length}개 컷을 "HF 재생성 (얼굴 캐릭터화)"로 표시했습니다. 컷을 선택하면 프롬프트 복사 → Higgsfield에서 생성 → "새 파일로 교체"로 바로 넣을 수 있습니다. 내보내기 전에 바로 가리려면 "얼굴 모자이크"라고 하세요.`,
      }
    }

    const mode: FaceCoverMode = /모자이크|픽셀/.test(text)
      ? 'mosaic'
      : /스티커|이모지/.test(text)
        ? 'sticker'
        : 'blur'
    store.beginHistory()
    for (const clip of targets) {
      const base = clip.faceCover
      useEditor.getState().updateClip(
        clip.id,
        {
          faceCover: {
            mode,
            x: base?.x ?? 0.5,
            y: base?.y ?? 0.34,
            w: base?.w ?? 0.42,
            h: base?.h ?? 0.42,
            strength: base?.strength ?? 18,
          },
        },
        { history: false },
      )
    }
    const label = mode === 'mosaic' ? '모자이크' : mode === 'sticker' ? '캐릭터 스티커' : '블러'
    return {
      ok: true,
      message: `${targets.length}개 컷 얼굴을 ${label}(으)로 가렸습니다. 클립을 선택해 인스펙터에서 위치·크기를 얼굴에 맞게 조정하세요.`,
    }
  }

  /* ---------- 음성 → 자막 ---------- */
  if (/(자막|텍스트).*(자동|생성|뽑|만들)|음성.*자막|받아쓰기|stt/i.test(text)) {
    return { ok: true, message: '음성 → 자막 도구를 엽니다.', open: 'stt' }
  }

  /* ---------- BGM ---------- */
  if (/bgm|비지엠|배경음악|음악/i.test(text) && /추가|넣|골라|깔아|라이브러리/i.test(text)) {
    return { ok: true, message: '저작권 프리 BGM 라이브러리를 엽니다.', open: 'bgm' }
  }

  /* ---------- 구간 삭제 ---------- */
  if (/삭제|지워|지우|빼|없애|커트/.test(text) && !/자막|텍스트/.test(text)) {
    if (range) {
      store.deleteRange(range.start, range.end, { ripple: true })
      return { ok: true, message: `${range.start.toFixed(1)}~${range.end.toFixed(1)}초를 삭제하고 뒤 구간을 당겼습니다.` }
    }
    const target = targetForText(null)[0]
    if (!target) return { ok: false, message: '삭제할 클립을 선택하거나 "3초~5초 삭제"처럼 구간을 알려주세요.' }
    store.deleteClip(target.id)
    return { ok: true, message: '선택한 클립을 삭제했습니다.' }
  }

  /* ---------- 재생성 (Higgsfield/Gemini/ElevenLabs) ---------- */
  const tool = findTool(text)
  if (tool && /다시|재생성|새로|생성|뽑|만들|변환|바꿔/.test(text)) {
    return markRegeneration(tool, range)
  }

  /* ---------- 삽입 / 교체 ---------- */
  if (/(삽입|끼워|교체|바꿔|넣어|추가)/.test(text) && /(미디어|영상|사진|파일|이거|컷)/.test(text)) {
    const at = range ? range.start : store.currentTime
    return {
      ok: true,
      message: range
        ? `${range.start.toFixed(1)}~${range.end.toFixed(1)}초에 넣을 파일을 고르세요.`
        : `${at.toFixed(1)}초(재생 헤드)에 넣을 파일을 고르세요.`,
      open: 'insert',
      range: range ?? undefined,
    }
  }

  /* ---------- 자르기 ---------- */
  if (/자르|컷내|나눠|분할|split/i.test(text)) {
    if (range) {
      store.splitAtTimes([range.start, range.end])
      return { ok: true, message: `${range.start.toFixed(1)}초와 ${range.end.toFixed(1)}초에서 잘랐습니다.` }
    }
    store.splitAtPlayhead()
    return { ok: true, message: '재생 헤드 위치에서 잘랐습니다.' }
  }

  /* ---------- 볼륨 ---------- */
  const volume = text.match(/볼륨\s*(?:을|를)?\s*(\d{1,3})\s*%?|소리\s*(?:를)?\s*(\d{1,3})\s*%?/)
  if (volume) {
    const value = Number(volume[1] ?? volume[2])
    const ratio = Math.max(0, Math.min(1.5, value / 100))
    const targets = targetForText(range)
    const audioTargets = targets.filter((c) => c.track === 'A1' || c.track === 'A2' || c.track === 'V1')
    if (/bgm|비지엠|배경/.test(text)) {
      const hit = clipAtPlayhead(['A2']) ?? useEditor.getState().project.clips.find((c) => c.track === 'A2')
      if (!hit) return { ok: false, message: 'A2에 BGM 클립이 없습니다. BGM 라이브러리에서 추가해 주세요.' }
      applyToClips([hit.id], { volume: ratio })
      return { ok: true, message: `BGM 볼륨을 ${value}%로 조정했습니다.` }
    }
    if (!audioTargets.length) return { ok: false, message: '볼륨을 바꿀 오디오/영상 클립을 선택해 주세요.' }
    applyToClips(
      audioTargets.map((c) => c.id),
      { volume: ratio },
    )
    return { ok: true, message: `${audioTargets.length}개 클립 볼륨을 ${value}%로 조정했습니다.` }
  }

  /* ---------- 페이드 ---------- */
  if (/페이드|fade/i.test(text)) {
    const targets = targetForText(range)
    if (!targets.length) return { ok: false, message: '페이드를 넣을 클립을 선택해 주세요.' }
    const out = /아웃|out/i.test(text)
    const value = text.match(/(\d+(?:\.\d+)?)\s*초/)
    const fade = value ? Math.min(Number(value[1]), 5) : 0.8
    applyToClips(
      targets.map((c) => c.id),
      out ? { fadeOut: fade } : { fadeIn: fade },
    )
    return { ok: true, message: `페이드 ${out ? '아웃' : '인'} ${fade}초를 적용했습니다.` }
  }

  /* ---------- 길이 ---------- */
  const duration = text.match(/(?:길이|재생\s*시간)?\s*(?:를|로)?\s*(\d+(?:\.\d+)?)\s*초(?:로|간)?/)
  if (/길이|초로|늘려|줄여/.test(text) && duration) {
    const value = Math.max(0.2, Number(duration[1]))
    const targets = targetForText(range)
    if (!targets.length) return { ok: false, message: '길이를 바꿀 클립을 선택해 주세요.' }
    applyToClips(
      targets.map((c) => c.id),
      { duration: round(value, 3) },
    )
    return { ok: true, message: `길이를 ${value}초로 바꿨습니다.` }
  }

  /* ---------- 색상 ---------- */
  const colorHit = COLORS.find((c) => c.test.test(text))
  if (colorHit && /색|컬러|color/.test(text)) {
    const targets = targetForText(range).filter((c) => c.track === 'V2')
    if (!targets.length) return { ok: false, message: '색을 바꿀 자막(V2) 클립이 없습니다. 자막을 먼저 선택해 주세요.' }
    applyToClips(
      targets.map((c) => c.id),
      { textColor: colorHit.color },
    )
    return { ok: true, message: `자막 ${targets.length}개를 ${colorHit.label}으로 바꿨습니다.` }
  }

  /* ---------- 글씨 크기 ---------- */
  const px = text.match(/(\d{2,3})\s*(?:px|픽셀|폰트|글씨)/i) || text.match(/(?:글씨|폰트|자막)\s*(?:를)?\s*(\d{2,3})/)
  if (px) {
    const size = Math.max(16, Math.min(140, Number(px[1])))
    const targets = targetForText(range).filter((c) => c.track === 'V2')
    if (!targets.length) return { ok: false, message: '크기를 바꿀 자막 클립을 선택해 주세요.' }
    applyToClips(
      targets.map((c) => c.id),
      { fontSize: size },
    )
    return { ok: true, message: `자막 글씨를 ${size}px로 키웠습니다.` }
  }
  if (/크게|키워|확대/.test(text) && /글씨|폰트|자막/.test(text)) {
    const targets = targetForText(range).filter((c) => c.track === 'V2')
    if (!targets.length) return { ok: false, message: '크기를 바꿀 자막 클립을 선택해 주세요.' }
    applyToClips(
      targets.map((c) => c.id),
      { fontSize: Math.min(140, (targets[0].fontSize ?? 52) + 10) },
    )
    return { ok: true, message: '자막 글씨를 크게 키웠습니다.' }
  }
  if (/작게|줄여/.test(text) && /글씨|폰트|자막/.test(text)) {
    const targets = targetForText(range).filter((c) => c.track === 'V2')
    if (!targets.length) return { ok: false, message: '크기를 바꿀 자막 클립을 선택해 주세요.' }
    applyToClips(
      targets.map((c) => c.id),
      { fontSize: Math.max(16, (targets[0].fontSize ?? 52) - 8) },
    )
    return { ok: true, message: '자막 글씨를 작게 줄였습니다.' }
  }

  /* ---------- 정렬 / 위치 ---------- */
  if (/가운데|중앙|센터/.test(text)) {
    const targets = targetForText(range).filter((c) => c.track === 'V2')
    if (!targets.length) return { ok: false, message: '정렬할 자막 클립을 선택해 주세요.' }
    applyToClips(
      targets.map((c) => c.id),
      { align: 'center' },
    )
    return { ok: true, message: '자막을 가운데로 정렬했습니다.' }
  }
  if (/왼쪽/.test(text)) {
    const targets = targetForText(range).filter((c) => c.track === 'V2')
    if (targets.length) {
      applyToClips(
        targets.map((c) => c.id),
        { align: 'left' },
      )
      return { ok: true, message: '자막을 왼쪽으로 정렬했습니다.' }
    }
  }
  if (/오른쪽/.test(text)) {
    const targets = targetForText(range).filter((c) => c.track === 'V2')
    if (targets.length) {
      applyToClips(
        targets.map((c) => c.id),
        { align: 'right' },
      )
      return { ok: true, message: '자막을 오른쪽으로 정렬했습니다.' }
    }
  }
  if (/위로|위쪽|올려/.test(text)) {
    const targets = targetForText(range)
    const subs = targets.filter((c) => c.track === 'V2')
    if (subs.length) {
      applyToClips(
        subs.map((c) => c.id),
        { posY: Math.max(0.05, (subs[0].posY ?? 0.8) - 0.05) },
      )
      return { ok: true, message: '자막을 위로 올렸습니다.' }
    }
  }
  if (/아래로|아래쪽|내려/.test(text)) {
    const targets = targetForText(range)
    const subs = targets.filter((c) => c.track === 'V2')
    if (subs.length) {
      applyToClips(
        subs.map((c) => c.id),
        { posY: Math.min(0.95, (subs[0].posY ?? 0.8) + 0.05) },
      )
      return { ok: true, message: '자막을 아래로 내렸습니다.' }
    }
  }

  /* ---------- 모션 ---------- */
  if (/줌\s*인|줌인|줌\s*당|확대\s*(효과|모션)/.test(text)) {
    const ids = targetForText(range).map((c) => c.id)
    return applyKenBurns(ids.length ? ids : clipsInRange(range ?? { start: 0, end: 1e9 }).map((c) => c.id), 'zoom-in', '줌인')
  }
  if (/줌\s*아웃|줌아웃|줌\s*빼/.test(text)) {
    const ids = targetForText(range).map((c) => c.id)
    return applyKenBurns(ids.length ? ids : clipsInRange(range ?? { start: 0, end: 1e9 }).map((c) => c.id), 'zoom-out', '줌아웃')
  }
  if (/패닝|좌로|우로|옆으로/.test(text)) {
    const mode: Clip['kenBurns'] = /우로|오른/.test(text) ? 'pan-right' : 'pan-left'
    const ids = targetForText(range).map((c) => c.id)
    return applyKenBurns(ids.length ? ids : clipsInRange(range ?? { start: 0, end: 1e9 }).map((c) => c.id), mode, mode === 'pan-left' ? '좌측 패닝' : '우측 패닝')
  }

  /* ---------- 복제 ---------- */
  if (/복제|복사|한\s*번\s*더/.test(text)) {
    const target = targetForText(range)[0]
    if (!target) return { ok: false, message: '복제할 클립을 선택해 주세요.' }
    store.duplicateClip(target.id)
    return { ok: true, message: '클립을 복제했습니다.' }
  }

  /* ---------- 자막 추가 ---------- */
  const addText = text.match(/자막\s*(?:추가|넣)[:：]?\s*(.+)$/)
  if (addText) {
    const content = addText[1].replace(/^["'“”]|["'“”]$/g, '').trim()
    store.addTextClip(range ? range.start : useEditor.getState().currentTime, content)
    return { ok: true, message: `자막 "${content.slice(0, 20)}"을(를) 추가했습니다.` }
  }

  if (range) {
    return {
      ok: false,
      message: `${range.start.toFixed(1)}~${range.end.toFixed(1)}초를 인식했습니다. "삭제", "힉스필드로 다시", "여기에 파일 추가"처럼 무엇을 할지 함께 적어 주세요.`,
    }
  }

  return {
    ok: false,
    message:
      '명령을 이해하지 못했어요. 예) "여긴 삭제", "3초~5초 삭제해줘", "3~6초 힉스필드로 다시 만들어줘", "자막 노란색으로 크게", "여기에 줌인", "BGM 볼륨 30%로", "자막 자동 생성"',
  }
}
