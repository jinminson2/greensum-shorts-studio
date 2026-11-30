import { useMemo, useState } from 'react'
import { Check, ClipboardCopy, ClipboardPaste, Sparkles, Wand2 } from 'lucide-react'
import { useEditor } from '../store'
import { CLAUDE_PROMPT, buildClipsFromScenes, parseClaudeJSON } from '../lib/claude'
import { projectDuration } from '../lib/render'

const SAMPLE = `{
  "title": "중3 실기 3개월 변화",
  "scenes": [
    { "duration": 3.8, "visual": "미술실 전경, 아침 자연광", "narration": "3개월 전, 이 학생의 데생은 형태가 무너져 있었습니다.", "subtitle": "3개월 전,\\n형태가 무너졌던 데생" },
    { "duration": 4.2, "visual": "학생 데생 클로즈업, 손 클로즈업", "narration": "매주 원장 피드백으로 비율과 명암을 잡으면서 달라졌습니다.", "subtitle": "원장 피드백 12회,\\n비율과 명암을 잡았습니다" },
    { "duration": 3.6, "visual": "완성작 앞에서 웃는 학생", "narration": "지금은 실기 시험 3주 전, 포트폴리오를 마무리합니다.", "subtitle": "실기 3주 전,\\n포트폴리오 마무리" },
    { "duration": 3.2, "visual": "학원 로고와 상담 안내 화면", "narration": "12월 상담 예약은 그린섬으로 문의해 주세요.", "subtitle": "12월 상담 예약\\n그린섬 미술학원" }
  ]
}`

export default function AIPanel() {
  const [topic, setTopic] = useState('')
  const [json, setJson] = useState('')
  const [copied, setCopied] = useState(false)
  const [result, setResult] = useState<string | null>(null)

  const project = useEditor((s) => s.project)
  const toastMsg = useEditor((s) => s.toastMsg)
  const loadProject = useEditor((s) => s.loadProject)

  const duration = projectDuration(project)

  const prompt = useMemo(() => {
    if (!topic.trim()) return CLAUDE_PROMPT
    return CLAUDE_PROMPT.replace(
      '- 주제: (여기에 이번 영상 주제를 적어줘 — 예: 중3 실기 준비 3개월 변화)',
      `- 주제: ${topic.trim()}`,
    )
  }, [topic])

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
      toastMsg('Claude 프롬프트를 복사했습니다 — Claude에 붙여넣고 주제만 채워 주세요', 'success')
    } catch {
      toastMsg('복사 권한이 없습니다. 아래 프롬프트를 직접 선택해 복사해 주세요.', 'error')
    }
  }

  const apply = (mode: 'append' | 'replace') => {
    try {
      const parsed = parseClaudeJSON(json)
      const startAt = mode === 'replace' || !project.clips.length ? 0 : Math.max(0, duration + 0.15)
      const { clips } = buildClipsFromScenes({ project, title: parsed.title, scenes: parsed.scenes, startAt })
      const base = mode === 'replace' ? [] : project.clips
      const nextProject = {
        ...project,
        name: parsed.title && (!project.clips.length || mode === 'replace') ? parsed.title : project.name,
        clips: [...base, ...clips],
        updatedAt: Date.now(),
      }
      useEditor.getState().beginHistory()
      loadProject(nextProject, useEditor.getState().media)
      const subs = clips.filter((c) => c.track === 'V2').length
      setResult(
        `${parsed.scenes.length}개 장면 · 자막 ${subs}개를 배치했습니다. V1의 빈 컷을 미디어로 교체해 주세요.`,
      )
      toastMsg('Claude JSON을 타임라인에 배치했습니다', 'success')
    } catch (error) {
      setResult(null)
      toastMsg(error instanceof Error ? error.message : 'JSON을 읽지 못했습니다', 'error')
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3">
      <div className="mt-3 rounded-lg border border-studio-green/25 bg-studio-green/[0.06] p-3">
        <p className="flex items-center gap-1.5 text-[11.5px] font-bold text-studio-green">
          <Sparkles size={13} /> Claude로 대본·자막 한 번에
        </p>
        <p className="mt-1 text-[10.5px] leading-relaxed text-studio-dim">
          API 키 없이, 지금 쓰는 Claude(Pro) 채팅으로 만듭니다. 프롬프트를 복사해 주제를 적고 보내면,
          장면·자막 JSON이 나옵니다.
        </p>
        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="이번 영상 주제 (예: 중3 실기 3개월 변화)"
          className="field mt-2"
        />
        <button className="btn btn-primary mt-2 w-full" onClick={copyPrompt}>
          {copied ? <Check size={14} /> : <ClipboardCopy size={14} />}
          {copied ? '복사됨!' : 'Claude 프롬프트 복사'}
        </button>
      </div>

      <details className="mt-2 rounded-lg border border-studio-line bg-[#0e1216] px-2.5 py-2">
        <summary className="cursor-pointer text-[10.5px] font-semibold text-studio-dim">프롬프트 미리보기</summary>
        <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap text-[9.5px] leading-relaxed text-studio-dim/90">
          {prompt}
        </pre>
      </details>

      <div className="mt-3">
        <div className="mb-1 flex items-center justify-between">
          <label className="text-[10.5px] font-semibold uppercase tracking-wider text-studio-dim">
            Claude JSON 붙여넣기
          </label>
          <button className="text-[10px] font-medium text-studio-blue hover:underline" onClick={() => setJson(SAMPLE)}>
            예시 넣기
          </button>
        </div>
        <textarea
          value={json}
          onChange={(e) => setJson(e.target.value)}
          placeholder={'{ "scenes": [ { "duration": 4, "visual": "...", "narration": "...", "subtitle": "..." } ] }'}
          className="field h-40 resize-none font-mono text-[10.5px] leading-relaxed"
          spellCheck={false}
        />
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <button className="btn btn-primary" onClick={() => apply('append')} disabled={!json.trim()}>
            <ClipboardPaste size={13} /> 타임라인에 추가
          </button>
          <button
            className="btn"
            onClick={() => {
              if (window.confirm('기존 클립을 모두 지우고 이 JSON으로 새로 배치할까요?')) apply('replace')
            }}
            disabled={!json.trim() || !project.clips.length}
          >
            <Wand2 size={13} /> 비우고 배치
          </button>
        </div>
        {result && (
          <p className="mt-2 rounded-md border border-studio-green/30 bg-studio-green/10 p-2 text-[10.5px] leading-relaxed text-[#b6f0c9]">
            {result}
          </p>
        )}
        <p className="mt-2 text-[9.5px] leading-relaxed text-studio-dim/80">
          V1에는 장면 설명이 적힌 빈 컷이, V2에는 한국어 자막이 자동으로 들어갑니다. 빈 컷은 타임라인에서
          선택한 뒤 인스펙터의 <span className="text-studio-text">"이 클립만 교체"</span>로 실제 영상·이미지를 넣으세요.
        </p>
      </div>
    </div>
  )
}
