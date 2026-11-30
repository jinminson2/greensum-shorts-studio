import { useRef } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeftToLine,
  Copy,
  Film,
  Image as ImageIcon,
  Music,
  Replace,
  Trash2,
  Type,
} from 'lucide-react'
import { useEditor } from '../store'
import { TRACK_META } from '../types'
import type { Clip } from '../types'
import { clamp, round, shortTime } from '../lib/utils'
import { probeFile } from '../lib/media'
import { projectDuration } from '../lib/render'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-studio-line px-3 py-2.5">
      <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-studio-dim/80">{title}</p>
      <div className="space-y-2">{children}</div>
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-[74px] shrink-0 text-[10.5px] text-studio-dim">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

function NumField({
  value,
  onChange,
  step = 0.1,
  min = 0,
  max,
  suffix,
  onFocusStart,
}: {
  value: number
  onChange: (v: number) => void
  step?: number
  min?: number
  max?: number
  suffix?: string
  onFocusStart?: () => void
}) {
  return (
    <div className="relative">
      <input
        type="number"
        value={Number.isFinite(value) ? round(value, 2) : 0}
        step={step}
        min={min}
        max={max}
        onFocus={onFocusStart}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (Number.isFinite(v)) onChange(clamp(v, min, max ?? Number.POSITIVE_INFINITY))
        }}
        className="field pr-7 tabular-nums"
      />
      {suffix && (
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[9.5px] text-studio-dim">
          {suffix}
        </span>
      )}
    </div>
  )
}

const PRESETS: Array<[string, string]> = [
  ['#0b2418', '#17583c'],
  ['#141a2b', '#2f4a7a'],
  ['#2a170f', '#6b3a20'],
  ['#1c1224', '#4a2a63'],
  ['#0f1c24', '#20505f'],
]

export default function Inspector() {
  const project = useEditor((s) => s.project)
  const media = useEditor((s) => s.media)
  const selection = useEditor((s) => s.selection)
  const updateClip = useEditor((s) => s.updateClip)
  const deleteClip = useEditor((s) => s.deleteClip)
  const duplicateClip = useEditor((s) => s.duplicateClip)
  const setWatermark = useEditor((s) => s.setWatermark)
  const setTime = useEditor((s) => s.setTime)
  const toastMsg = useEditor((s) => s.toastMsg)
  const beginHistory = useEditor((s) => s.beginHistory)
  const addMedia = useEditor((s) => s.addMedia)

  const replaceRef = useRef<HTMLInputElement>(null)
  const clip = project.clips.find((c) => c.id === selection) ?? null
  const asset = clip?.mediaId ? media.find((m) => m.id === clip.mediaId) : null

  if (!clip) {
    const duration = projectDuration(project)
    return (
      <aside className="flex w-[318px] shrink-0 flex-col overflow-y-auto border-l border-studio-line bg-studio-panel">
        <div className="panel-head">
          <span>프로젝트 설정</span>
          <span className="text-[9.5px] normal-case text-studio-dim/70">{shortTime(duration)}</span>
        </div>
        <Section title="아카데미 워터마크">
          <label className="flex items-center justify-between text-[11px] text-studio-text">
            내보내기에 표시
            <input
              type="checkbox"
              checked={project.watermark.enabled}
              onChange={(e) => setWatermark({ enabled: e.target.checked })}
              className="h-4 w-4 accent-[#22c55e]"
            />
          </label>
          <Row label="문구">
            <input
              value={project.watermark.text}
              onChange={(e) => setWatermark({ text: e.target.value })}
              className="field"
              maxLength={16}
            />
          </Row>
          <Row label="위치">
            <select
              value={project.watermark.position}
              onChange={(e) => setWatermark({ position: e.target.value as typeof project.watermark.position })}
              className="field"
            >
              <option value="top-left">왼쪽 위</option>
              <option value="top-right">오른쪽 위</option>
              <option value="bottom-left">왼쪽 아래</option>
              <option value="bottom-right">오른쪽 아래</option>
            </select>
          </Row>
        </Section>

        <Section title="타임라인">
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-md border border-studio-line bg-[#0e1216] p-2">
              <p className="text-[9.5px] uppercase tracking-wide text-studio-dim">길이</p>
              <p className="mt-0.5 font-mono text-[13px] tabular-nums">{shortTime(duration)}</p>
            </div>
            <div className="rounded-md border border-studio-line bg-[#0e1216] p-2">
              <p className="text-[9.5px] uppercase tracking-wide text-studio-dim">클립</p>
              <p className="mt-0.5 font-mono text-[13px] tabular-nums">{project.clips.length}개</p>
            </div>
          </div>
        </Section>

        <div className="px-3 py-3 text-[10.5px] leading-relaxed text-studio-dim">
          <p className="mb-1 font-semibold text-studio-text">사용법</p>
          <ol className="list-decimal space-y-1 pl-4">
            <li>왼쪽 <b>미디어 함</b>에 영상·이미지·보이스를 올립니다.</li>
            <li>미디어를 클릭하거나 타임라인으로 끌어다 놓습니다.</li>
            <li>클립을 선택하면 여기서 자르기·자막·모션을 조정합니다.</li>
            <li><b>영상 내보내기</b>로 MP4(또는 WebM)를 저장합니다.</li>
          </ol>
          <p className="mt-2 text-studio-dim/80">
            단축키: Space 재생 · S 자르기 · Delete 삭제 · Ctrl+Z 실행 취소 · ←/→ 1초 이동
          </p>
        </div>
      </aside>
    )
  }

  const isText = clip.track === 'V2' && (clip.text !== undefined || !clip.mediaId)
  const isAudioTrack = clip.track === 'A1' || clip.track === 'A2'
  const acceptsMedia = !isText
  const maxDuration = asset && asset.kind !== 'image' ? Math.max(0.2, asset.duration - clip.inPoint) : undefined

  const patch = (p: Partial<Clip>, history = false) => updateClip(clip.id, p, { history })

  const replaceMedia = async (file: File) => {
    try {
      const { asset: next, blob } = await probeFile(file)
      if (clip.track === 'A1' || clip.track === 'A2') {
        if (next.kind !== 'audio') throw new Error('오디오 트랙에는 오디오 파일만 넣을 수 있습니다.')
      } else if (next.kind === 'audio') {
        throw new Error('영상 트랙에는 영상이나 이미지를 넣어 주세요. (오디오는 A1/A2)')
      }
      await addMedia([next], { [next.id]: blob })
      const duration =
        next.kind === 'image' ? clip.duration : Math.min(clip.duration, Math.max(0.3, next.duration))
      updateClip(
        clip.id,
        { mediaId: next.id, name: next.name, label: next.name, duration: round(duration, 2), inPoint: 0 },
        { history: true },
      )
      toastMsg('이 클립의 미디어를 교체했습니다', 'success')
    } catch (error) {
      toastMsg(error instanceof Error ? error.message : '교체에 실패했습니다', 'error')
    }
  }

  return (
    <aside className="flex w-[318px] shrink-0 flex-col overflow-y-auto border-l border-studio-line bg-studio-panel">
      <div className="panel-head">
        <span className="flex items-center gap-1.5 normal-case tracking-normal">
          <span
            className="rounded px-1.5 py-0.5 text-[9.5px] font-bold"
            style={{
              backgroundColor: `${TRACK_META[clip.track].color}22`,
              color: TRACK_META[clip.track].color,
            }}
          >
            {clip.track}
          </span>
          <span className="max-w-[150px] truncate text-[11.5px] font-semibold text-studio-text">{clip.name}</span>
        </span>
        <span className="flex items-center gap-0.5">
          <button className="btn-icon h-6 w-6" title="복제" onClick={() => duplicateClip(clip.id)}>
            <Copy size={12} />
          </button>
          <button className="btn-icon h-6 w-6 hover:text-[#ff8b8b]" title="삭제 (Delete)" onClick={() => deleteClip(clip.id)}>
            <Trash2 size={12} />
          </button>
        </span>
      </div>

      <Section title="타이밍">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <span className="label">시작</span>
            <NumField value={clip.start} onChange={(v) => patch({ start: v })} onFocusStart={beginHistory} suffix="초" />
          </div>
          <div>
            <span className="label">길이</span>
            <NumField
              value={clip.duration}
              onChange={(v) => patch({ duration: Math.max(0.2, v) })}
              min={0.2}
              max={maxDuration}
              onFocusStart={beginHistory}
              suffix="초"
            />
          </div>
        </div>
        <div className="flex gap-1.5">
          <button className="btn h-6 flex-1 text-[10px]" onClick={() => patch({ start: round(useEditor.getState().currentTime, 2) })}>
            <ArrowLeftToLine size={11} /> 재생 헤드로 이동
          </button>
          <button className="btn h-6 flex-1 text-[10px]" onClick={() => setTime(clip.start)}>
            클립 시작으로
          </button>
        </div>
        {asset && asset.kind !== 'image' && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="label">트림 IN</span>
              <NumField
                value={clip.inPoint}
                step={0.05}
                min={0}
                max={Math.max(0, asset.duration - 0.3)}
                onChange={(v) => patch({ inPoint: round(v, 3) })}
                onFocusStart={beginHistory}
                suffix="초"
              />
            </div>
            <div>
              <span className="label">원본 길이</span>
              <div className="field text-studio-dim tabular-nums">{shortTime(asset.duration)}</div>
            </div>
          </div>
        )}
      </Section>

      {acceptsMedia && (
        <Section title="화면 · 모션">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="label">맞춤</span>
              <select value={clip.fit} onChange={(e) => patch({ fit: e.target.value as Clip['fit'] }, true)} className="field">
                <option value="cover">채우기 (Fill)</option>
                <option value="contain">맞추기 (Fit)</option>
              </select>
            </div>
            <div>
              <span className="label">켄 번즈</span>
              <select
                value={clip.kenBurns}
                onChange={(e) => patch({ kenBurns: e.target.value as Clip['kenBurns'] }, true)}
                className="field"
              >
                <option value="none">없음</option>
                <option value="zoom-in">줌인</option>
                <option value="zoom-out">줌아웃</option>
                <option value="pan-left">좌로 패닝</option>
                <option value="pan-right">우로 패닝</option>
              </select>
            </div>
          </div>
          <Row label={`크기 ${Math.round(clip.scale)}%`}>
            <input
              type="range"
              min={50}
              max={200}
              value={clip.scale}
              onPointerDown={beginHistory}
              onChange={(e) => patch({ scale: Number(e.target.value) })}
            />
          </Row>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="label">가로 위치</span>
              <NumField value={clip.offsetX} step={1} min={-100} max={100} onChange={(v) => patch({ offsetX: v })} onFocusStart={beginHistory} suffix="%" />
            </div>
            <div>
              <span className="label">세로 위치</span>
              <NumField value={clip.offsetY} step={1} min={-100} max={100} onChange={(v) => patch({ offsetY: v })} onFocusStart={beginHistory} suffix="%" />
            </div>
          </div>
          {!clip.mediaId && (
            <div>
              <span className="label">빈 컷 배경 톤</span>
              <div className="flex gap-1.5">
                {PRESETS.map(([from, to]) => (
                  <button
                    key={from}
                    className={`h-6 w-8 rounded border ${clip.bg === `${from}|${to}` ? 'border-studio-green' : 'border-black/40'}`}
                    style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
                    onClick={() => patch({ bg: `${from}|${to}` }, true)}
                    title="배경색"
                  />
                ))}
              </div>
            </div>
          )}
        </Section>
      )}

      {isText && (
        <Section title="자막">
          <textarea
            value={clip.text ?? ''}
            onChange={(e) => patch({ text: e.target.value, name: e.target.value.slice(0, 18) || '자막' })}
            onFocus={beginHistory}
            rows={3}
            className="field resize-none text-[12px] leading-relaxed"
            placeholder="자막 내용 (Enter로 줄바꿈)"
          />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="label">글자 크기</span>
              <NumField value={clip.fontSize ?? 52} step={2} min={16} max={140} onChange={(v) => patch({ fontSize: v })} onFocusStart={beginHistory} />
            </div>
            <div>
              <span className="label">세로 위치 {Math.round((clip.posY ?? 0.8) * 100)}%</span>
              <input
                type="range"
                min={5}
                max={95}
                value={Math.round((clip.posY ?? 0.8) * 100)}
                onPointerDown={beginHistory}
                onChange={(e) => patch({ posY: Number(e.target.value) / 100 })}
                className="mt-2"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex flex-1 items-center gap-1.5 text-[10.5px] text-studio-dim">
              글자색
              <input type="color" value={clip.textColor ?? '#ffffff'} onChange={(e) => patch({ textColor: e.target.value })} onFocus={beginHistory} />
            </label>
            <label className="flex flex-1 items-center gap-1.5 text-[10.5px] text-studio-dim">
              박스색
              <input type="color" value={clip.boxColor ?? '#000000'} onChange={(e) => patch({ boxColor: e.target.value })} onFocus={beginHistory} />
            </label>
          </div>
          <Row label={`박스 투명도 ${Math.round((clip.boxOpacity ?? 0.72) * 100)}%`}>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round((clip.boxOpacity ?? 0.72) * 100)}
              onPointerDown={beginHistory}
              onChange={(e) => patch({ boxOpacity: Number(e.target.value) / 100 })}
            />
          </Row>
          <div className="flex items-center gap-1.5">
            {(['left', 'center', 'right'] as const).map((align) => (
              <button
                key={align}
                className={`btn-icon h-7 w-8 ${clip.align === align ? 'border-studio-green/60 text-studio-green' : ''}`}
                onClick={() => patch({ align }, true)}
                title={`${align} 정렬`}
              >
                {align === 'left' ? <AlignLeft size={13} /> : align === 'right' ? <AlignRight size={13} /> : <AlignCenter size={13} />}
              </button>
            ))}
            <button
              className={`btn h-7 flex-1 text-[10px] ${clip.bold ? 'border-studio-green/60 text-studio-green' : ''}`}
              onClick={() => patch({ bold: !clip.bold }, true)}
            >
              <b>B</b> 굵게
            </button>
            <button
              className={`btn h-7 flex-1 text-[10px] ${clip.outline ? 'border-studio-green/60 text-studio-green' : ''}`}
              onClick={() => patch({ outline: !clip.outline }, true)}
            >
              외곽선
            </button>
          </div>
        </Section>
      )}

      {(isAudioTrack || clip.track === 'V1') && (
        <Section title={isAudioTrack ? '오디오' : '오디오 (영상 소리)'}>
          <Row label={`볼륨 ${Math.round(clip.volume * 100)}%`}>
            <input
              type="range"
              min={0}
              max={150}
              value={Math.round(clip.volume * 100)}
              onPointerDown={beginHistory}
              onChange={(e) => patch({ volume: Number(e.target.value) / 100 })}
            />
          </Row>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="label">페이드 인</span>
              <NumField value={clip.fadeIn} step={0.1} min={0} max={clip.duration} onChange={(v) => patch({ fadeIn: v })} onFocusStart={beginHistory} suffix="초" />
            </div>
            <div>
              <span className="label">페이드 아웃</span>
              <NumField value={clip.fadeOut} step={0.1} min={0} max={clip.duration} onChange={(v) => patch({ fadeOut: v })} onFocusStart={beginHistory} suffix="초" />
            </div>
          </div>
        </Section>
      )}

      <Section title="미디어">
        <div className="flex items-center gap-2 rounded-md border border-studio-line bg-[#0e1216] p-2">
          <div className="flex h-8 w-8 items-center justify-center rounded bg-black/40 text-studio-dim">
            {clip.track === 'A1' || clip.track === 'A2' ? <Music size={14} /> : asset?.kind === 'image' ? <ImageIcon size={14} /> : clip.mediaId ? <Film size={14} /> : <Type size={14} />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-medium">{asset?.name ?? (clip.mediaId ? '원본 없음' : '빈 컷 (미디어 없음)')}</p>
            <p className="text-[9.5px] text-studio-dim">{asset ? `${asset.kind} · ${shortTime(asset.duration)}` : '교체로 실제 파일을 넣으세요'}</p>
          </div>
        </div>
        <button className="btn w-full" onClick={() => replaceRef.current?.click()}>
          <Replace size={13} /> 이 클립만 교체
        </button>
        <input
          ref={replaceRef}
          type="file"
          className="hidden"
          accept={isAudioTrack ? 'audio/mpeg,audio/wav,audio/mp4,audio/x-m4a,.mp3,.wav,.m4a' : 'video/mp4,video/quicktime,video/webm,image/*,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp'}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void replaceMedia(f)
            e.target.value = ''
          }}
        />
        <p className="text-[9.5px] leading-relaxed text-studio-dim/80">
          교체해도 시작 위치·자막·모션 설정은 그대로 유지됩니다.
        </p>
      </Section>
    </aside>
  )
}
