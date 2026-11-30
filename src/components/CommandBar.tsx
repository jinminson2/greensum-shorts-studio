import { useState } from 'react'
import { CornerDownLeft, Sparkles, Wand2, X } from 'lucide-react'
import { useEditor } from '../store'
import { executeCommand, type CommandOutcome } from '../lib/commands'
import { projectDuration } from '../lib/render'
import { shortTime } from '../lib/utils'

interface Props {
  onOpenPanel: (panel: NonNullable<CommandOutcome['open']>, range?: { start: number; end: number }) => void
}

const QUICK = [
  '자막 자동 생성',
  '여긴 삭제',
  '힉스필드로 다시 만들어줘',
  '자막 노란색으로 크게',
  '여기에 줌인',
  'BGM 볼륨 30%로',
]

export default function CommandBar({ onOpenPanel }: Props) {
  const project = useEditor((s) => s.project)
  const selection = useEditor((s) => s.selection)
  const currentTime = useEditor((s) => s.currentTime)
  const toastMsg = useEditor((s) => s.toastMsg)

  const [text, setText] = useState('')
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const selected = project.clips.find((c) => c.id === selection)
  const duration = projectDuration(project)
  const rangeReady = from !== '' && to !== '' && Number(from) < Number(to)
  const range = rangeReady ? { start: Number(from), end: Number(to) } : null

  const run = (raw?: string) => {
    let command = (raw ?? text).trim()
    if (!command) return
    if (range && !/\d+\s*(?:초|s)?\s*(?:~|부터|-)/.test(command)) {
      command = `${range.start.toFixed(1)}초~${range.end.toFixed(1)}초 ${command}`
    }
    const outcome = executeCommand(command)
    setResult({ ok: outcome.ok, message: outcome.message })
    if (!outcome.ok) toastMsg(outcome.message, 'error')
    if (outcome.open) onOpenPanel(outcome.open, outcome.range ?? range ?? undefined)
    if (outcome.ok && !raw) setText('')
  }

  return (
    <div className="shrink-0 border-t border-studio-line bg-[#0d1116] px-3 py-2">
      <div className="flex items-center gap-2">
        <span className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-studio-green">
          <Wand2 size={13} /> AI 타임라인 지시
        </span>

        <span className="chip max-w-[260px] truncate normal-case">
          {selected
            ? `선택: ${selected.track} · ${(selected.text ?? selected.name).replace(/\n/g, ' ').slice(0, 18)} · ${selected.duration.toFixed(1)}s`
            : `재생 헤드 ${shortTime(currentTime)} · ${project.clips.length}개 클립`}
        </span>

        <div className="ml-auto flex items-center gap-1 text-[10px] text-studio-dim">
          <span>구간</span>
          <input
            value={from}
            onChange={(e) => setFrom(e.target.value.replace(/[^\d.]/g, ''))}
            placeholder="시작"
            className="h-6 w-12 rounded border border-studio-line2 bg-[#0a0d11] px-1 text-center text-[10.5px] tabular-nums outline-none focus:border-studio-green/60"
            aria-label="구간 시작(초)"
          />
          <span>~</span>
          <input
            value={to}
            onChange={(e) => setTo(e.target.value.replace(/[^\d.]/g, ''))}
            placeholder="끝"
            className="h-6 w-12 rounded border border-studio-line2 bg-[#0a0d11] px-1 text-center text-[10.5px] tabular-nums outline-none focus:border-studio-green/60"
            aria-label="구간 끝(초)"
          />
          <span className="mr-1">초</span>
          {rangeReady && (
            <span className="rounded bg-studio-green/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-studio-green">
              {range!.start.toFixed(1)}~{range!.end.toFixed(1)}s 적용
            </span>
          )}
          <span className="mx-1 text-studio-dim/50">총 {shortTime(duration)}</span>
          {(from || to) && (
            <button
              className="text-studio-dim hover:text-studio-text"
              onClick={() => {
                setFrom('')
                setTo('')
              }}
              title="구간 초기화"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      <div className="mt-1.5 flex items-center gap-2">
        <div className="relative flex-1">
          <Sparkles size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-studio-green/70" />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                run()
              }
            }}
            placeholder={'예: "3초~5초 삭제해줘" · "3~6초 힉스필드로 다시 만들어줘" · "여긴 자막 노란색으로 크게" · "여기에 줌인"'}
            className="h-8 w-full rounded-md border border-studio-line2 bg-[#0a0d11] pl-8 pr-20 text-[11.5px] outline-none transition-colors placeholder:text-studio-dim/60 focus:border-studio-green/60"
            aria-label="AI 타임라인 지시 입력"
          />
          <button
            className="absolute right-1 top-1 flex h-6 items-center gap-1 rounded bg-studio-green px-2 text-[10.5px] font-bold text-[#04180c] hover:bg-[#2fdd74]"
            onClick={() => run()}
          >
            실행 <CornerDownLeft size={11} />
          </button>
        </div>

        <div className="hidden items-center gap-1 xl:flex">
          {QUICK.map((q) => (
            <button
              key={q}
              className="rounded-full border border-studio-line2 px-2 py-1 text-[9.5px] text-studio-dim transition-colors hover:border-studio-green/50 hover:text-studio-green"
              onClick={() => run(q)}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {result && (
        <p
          className={`mt-1 truncate text-[10px] ${result.ok ? 'text-studio-dim' : 'text-[#ff9b9b]'}`}
          title={result.message}
        >
          {result.message}
        </p>
      )}
    </div>
  )
}
