import { useRef, useState } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeftToLine,
  Copy,
  Film,
  Image as ImageIcon,
  Monitor,
  Music,
  Replace,
  Trash2,
  Type,
} from 'lucide-react'
import { useEditor } from '../store'
import { TRACK_META } from '../types'
import type { Clip, FaceCoverMode, LayoutMode, WatermarkBadge, WatermarkLogo, WatermarkPosition } from '../types'
import { clamp, round, shortTime } from '../lib/utils'
import { probeFile } from '../lib/media'
import { projectDuration } from '../lib/render'
import { SUBTITLE_FONTS, SUBTITLE_PRESETS, subtitleFontStack } from '../lib/fonts'
import { REGEN_PRESETS, buildFacePrivacyPrompt, buildRegenPrompt, regenToolName } from '../lib/regenPrompt'
import { listCustomFonts } from '../lib/localFonts'
import { LAYOUT_HINTS, LAYOUT_LABELS, isLandscape, resolveLayout, resolveWatermark } from '../lib/layout'
import { logoUrl } from '../lib/logos'
import LocalFontModal from './LocalFontModal'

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
  const setLayout = useEditor((s) => s.setLayout)
  const setAspect = useEditor((s) => s.setAspect)
  const setBanner = useEditor((s) => s.setBanner)
  const setTime = useEditor((s) => s.setTime)
  const toastMsg = useEditor((s) => s.toastMsg)
  const beginHistory = useEditor((s) => s.beginHistory)
  const addMedia = useEditor((s) => s.addMedia)

  const replaceRef = useRef<HTMLInputElement>(null)
  const [fontModalOpen, setFontModalOpen] = useState(false)
  const [customFonts, setCustomFonts] = useState(() => listCustomFonts())
  const clip = project.clips.find((c) => c.id === selection) ?? null
  const asset = clip?.mediaId ? media.find((m) => m.id === clip.mediaId) : null
  const wm = resolveWatermark(project.watermark)
  const layout = resolveLayout(project)
  const landscape = isLandscape(project)
  const previewIds = wm.logo === 'both' ? (['greensum', 'anisum'] as const) : wm.logo === 'anisum' ? (['anisum'] as const) : (['greensum'] as const)

  if (!clip) {
    const duration = projectDuration(project)
    return (
      <aside className="flex w-[318px] shrink-0 flex-col overflow-y-auto border-l border-studio-line bg-studio-panel">
        <div className="panel-head">
          <span>프로젝트 설정</span>
          <span className="text-[9.5px] normal-case text-studio-dim/70">{shortTime(duration)}</span>
        </div>
        <Section title="아카데미 로고 워터마크">
          <Row label="표시">
            <select
              value={project.watermark.enabled ? wm.logo : 'off'}
              onChange={(e) => {
                const value = e.target.value
                if (value === 'off') {
                  setWatermark({ enabled: false })
                  return
                }
                setWatermark({ enabled: true, logo: value as WatermarkLogo })
              }}
              className="field"
            >
              <option value="greensum">그린섬미술학원</option>
              <option value="anisum">애니섬만화학원</option>
              <option value="both">그린섬 + 애니섬 둘 다</option>
              <option value="text">텍스트만</option>
              <option value="off">끄기</option>
            </select>
          </Row>

          {project.watermark.enabled && wm.logo !== 'text' && (
            <>
              <div
                className={`flex items-center justify-center gap-2 rounded-md border border-studio-line bg-[#0b1210] px-2 py-2 ${
                  wm.badge === 'pill' ? '' : ''
                }`}
              >
                <div
                  className={`flex max-w-full items-center justify-center gap-2 ${
                    wm.badge === 'pill' ? 'rounded-full bg-white/90 px-3 py-1.5' : ''
                  }`}
                >
                  {previewIds.map((id) => (
                    <img
                      key={id}
                      src={logoUrl(id, wm.ink === 'light' ? 'light' : 'color')}
                      alt={id}
                      className="h-4 w-auto max-w-[120px] object-contain"
                    />
                  ))}
                </div>
              </div>

              <Row label={`크기 ${Math.round(wm.size)}%`}>
                <input
                  type="range"
                  min={12}
                  max={80}
                  value={Math.round(wm.size)}
                  onChange={(e) => setWatermark({ size: Number(e.target.value) })}
                />
              </Row>
              <Row label={`투명도 ${Math.round(wm.opacity * 100)}%`}>
                <input
                  type="range"
                  min={20}
                  max={100}
                  value={Math.round(wm.opacity * 100)}
                  onChange={(e) => setWatermark({ opacity: Number(e.target.value) / 100 })}
                />
              </Row>

              <div>
                <span className="label">위치</span>
                <div className="grid grid-cols-4 gap-1">
                  {([
                    ['top-left', '좌상'],
                    ['top-right', '우상'],
                    ['bottom-left', '좌하'],
                    ['bottom-right', '우하'],
                  ] as Array<[WatermarkPosition, string]>).map(([value, label]) => (
                    <button
                      key={value}
                      className={`btn h-7 px-1 text-[10px] ${
                        wm.position === value ? 'border-studio-green/60 text-studio-green' : ''
                      }`}
                      onClick={() => setWatermark({ position: value })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="label">배경 배지</span>
                <div className="grid grid-cols-2 gap-1">
                  {([
                    ['none', '투명'],
                    ['pill', '반투명 화이트 알약'],
                  ] as Array<[WatermarkBadge, string]>).map(([value, label]) => (
                    <button
                      key={value}
                      className={`btn h-7 px-1 text-[10px] ${
                        wm.badge === value ? 'border-studio-green/60 text-studio-green' : ''
                      }`}
                      onClick={() => setWatermark({ badge: value })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {wm.badge === 'pill' && (
                <Row label={`배지 농도 ${Math.round(wm.badgeOpacity * 100)}%`}>
                  <input
                    type="range"
                    min={30}
                    max={100}
                    value={Math.round(wm.badgeOpacity * 100)}
                    onChange={(e) => setWatermark({ badgeOpacity: Number(e.target.value) / 100 })}
                  />
                </Row>
              )}

              <Row label="로고 색">
                <select
                  value={wm.ink}
                  onChange={(e) => setWatermark({ ink: e.target.value as 'color' | 'light' })}
                  className="field"
                >
                  <option value="color">원본 (어두운 글자)</option>
                  <option value="light">화이트 (어두운 영상용)</option>
                </select>
              </Row>
              <p className="text-[9px] leading-relaxed text-studio-dim/80">
                로고는 투명 PNG라서 영상 위에 그대로 얹힙니다. 어두운 영상이라면 <b>화이트 알약</b> 배지나{' '}
                <b>화이트 로고</b>를 고르면 글자가 또렷하게 보입니다.
              </p>
            </>
          )}

          {project.watermark.enabled && wm.logo === 'text' && (
            <>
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
                  onChange={(e) => setWatermark({ position: e.target.value as WatermarkPosition })}
                  className="field"
                >
                  <option value="top-left">왼쪽 위</option>
                  <option value="top-right">오른쪽 위</option>
                  <option value="bottom-left">왼쪽 아래</option>
                  <option value="bottom-right">오른쪽 아래</option>
                </select>
              </Row>
            </>
          )}
        </Section>

        <Section title="가로(16:9) 레이아웃 재해석">
          {!landscape ? (
            <>
              <p className="text-[10px] leading-relaxed text-studio-dim">
                지금은 세로 {project.width}×{project.height} 프로젝트입니다. 16:9로 바꾸면 세로 영상을
                <b> 블러 배경</b>이나 <b>사이드 카드</b>로 다시 배치할 수 있습니다.
              </p>
              <button className="btn h-7 w-full text-[10.5px]" onClick={() => setAspect(1920, 1080)}>
                <Monitor size={12} /> 16:9 유튜브(1920×1080)로 바꾸기
              </button>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1">
                {(['fit', 'cover', 'blur-fill', 'side-card'] as LayoutMode[]).map((mode) => (
                  <button
                    key={mode}
                    className={`btn h-8 px-1 text-[10px] ${
                      layout.mode === mode ? 'border-studio-green/60 text-studio-green' : ''
                    }`}
                    onClick={() => setLayout({ mode })}
                  >
                    {mode === 'blur-fill' ? '블러 배경 채움' : mode === 'side-card' ? '사이드 카드' : LAYOUT_LABELS[mode]}
                  </button>
                ))}
              </div>
              <p className="text-[9px] leading-relaxed text-studio-dim/80">{LAYOUT_HINTS[layout.mode]}</p>

              {layout.mode === 'side-card' && (
                <Row label="카드 위치">
                  <select
                    value={layout.side}
                    onChange={(e) => setLayout({ side: e.target.value as 'left' | 'right' })}
                    className="field"
                  >
                    <option value="left">왼쪽 (영상은 오른쪽)</option>
                    <option value="right">오른쪽 (영상은 왼쪽)</option>
                  </select>
                </Row>
              )}

              {layout.mode === 'blur-fill' && (
                <>
                  <Row label={`블러 ${Math.round(layout.blur)}`}>
                    <input
                      type="range"
                      min={4}
                      max={80}
                      value={Math.round(layout.blur)}
                      onChange={(e) => setLayout({ blur: Number(e.target.value) })}
                    />
                  </Row>
                  <Row label={`배경 어둡게 ${Math.round(layout.darken)}%`}>
                    <input
                      type="range"
                      min={0}
                      max={70}
                      value={Math.round(layout.darken)}
                      onChange={(e) => setLayout({ darken: Number(e.target.value) })}
                    />
                  </Row>
                </>
              )}

              <Row label="영상 틀">
                <select
                  value={layout.stageAspect}
                  onChange={(e) => setLayout({ stageAspect: e.target.value as typeof layout.stageAspect })}
                  className="field"
                >
                  <option value="9:16">9:16 세로</option>
                  <option value="4:5">4:5 피드</option>
                  <option value="1:1">1:1 정사각</option>
                  <option value="auto">원본 비율 따름</option>
                </select>
              </Row>

              {layout.mode === 'side-card' && (
                <>
                  <div>
                    <span className="label">카드 제목 (비우면 배너 제목)</span>
                    <input
                      value={layout.cardTitle}
                      onChange={(e) => setLayout({ cardTitle: e.target.value })}
                      className="field"
                      placeholder={project.banner?.title || project.name}
                    />
                  </div>
                  <div>
                    <span className="label">카드 부제 (비우면 배너 서브 문구)</span>
                    <input
                      value={layout.cardSubtitle}
                      onChange={(e) => setLayout({ cardSubtitle: e.target.value })}
                      className="field"
                      placeholder={project.banner?.subtitle || '2026 합격자 인터뷰'}
                    />
                  </div>
                  <p className="text-[9px] leading-relaxed text-studio-dim/80">
                    카드에는 아래 워터마크에서 고른 학원 로고가 함께 들어갑니다.
                  </p>
                </>
              )}
            </>
          )}
        </Section>

        <Section title="상·하단 타이틀 바 (릴스 배너)">
          <label className="flex items-center justify-between text-[11px] text-studio-text">
            타이틀 바 표시
            <input
              type="checkbox"
              checked={Boolean(project.banner?.enabled)}
              onChange={(e) => setBanner({ enabled: e.target.checked })}
              className="h-4 w-4 accent-[#22c55e]"
            />
          </label>
          {project.banner?.enabled && (
            <>
              <Row label={`상단 높이 ${Math.round(project.banner.topPct)}%`}>
                <input
                  type="range"
                  min={0}
                  max={30}
                  value={Math.round(project.banner.topPct)}
                  onPointerDown={beginHistory}
                  onChange={(e) => setBanner({ topPct: Number(e.target.value) })}
                />
              </Row>
              <Row label={`하단 높이 ${Math.round(project.banner.bottomPct)}%`}>
                <input
                  type="range"
                  min={0}
                  max={35}
                  value={Math.round(project.banner.bottomPct)}
                  onPointerDown={beginHistory}
                  onChange={(e) => setBanner({ bottomPct: Number(e.target.value) })}
                />
              </Row>
              <Row label="바 색">
                <div className="flex items-center gap-2">
                  <input type="color" value={project.banner.color} onChange={(e) => setBanner({ color: e.target.value })} />
                  <span className="text-[9.5px] text-studio-dim">{project.banner.color}</span>
                </div>
              </Row>
              <div>
                <span className="label">상단 제목</span>
                <input
                  value={project.banner.title}
                  onChange={(e) => setBanner({ title: e.target.value })}
                  className="field"
                  placeholder="목동 그린섬 미술학원"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-1.5 text-[10px] text-studio-dim">
                  글자색
                  <input type="color" value={project.banner.titleColor} onChange={(e) => setBanner({ titleColor: e.target.value })} />
                </label>
                <NumField
                  value={project.banner.titleSize}
                  step={2}
                  min={16}
                  max={120}
                  onChange={(v) => setBanner({ titleSize: v })}
                  onFocusStart={beginHistory}
                  suffix="px"
                />
              </div>
              <div>
                <span className="label">하단 서브 문구</span>
                <input
                  value={project.banner.subtitle}
                  onChange={(e) => setBanner({ subtitle: e.target.value })}
                  className="field"
                  placeholder="2026 합격자 인터뷰"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-1.5 text-[10px] text-studio-dim">
                  글자색
                  <input type="color" value={project.banner.subtitleColor} onChange={(e) => setBanner({ subtitleColor: e.target.value })} />
                </label>
                <NumField
                  value={project.banner.subtitleSize}
                  step={2}
                  min={12}
                  max={90}
                  onChange={(v) => setBanner({ subtitleSize: v })}
                  onFocusStart={beginHistory}
                  suffix="px"
                />
              </div>
              <div>
                <span className="label">바 폰트</span>
                <select
                  value={project.banner.titleFont ?? ''}
                  onChange={(e) => setBanner({ titleFont: e.target.value || undefined })}
                  className="field"
                  style={{ fontFamily: subtitleFontStack(project.banner.titleFont) }}
                >
                  <option value="">프리텐다드 (기본)</option>
                  {SUBTITLE_FONTS.filter((f) => f.id !== 'pretendard').map((font) => (
                    <option key={font.id} value={font.family}>
                      {font.label}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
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

  const isText = clip.track === 'V2' && !clip.mediaId
  const isAudioTrack = clip.track === 'A1' || clip.track === 'A2'
  const acceptsMedia = !isText
  const faceCover = clip.faceCover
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

      {acceptsMedia && (
        <Section title="색감 · 크로마키">
          <div className="grid grid-cols-2 gap-1">
            <button
              className="btn h-6 px-1 text-[9.5px]"
              onClick={() => patch({ brightness: 108, contrast: 106, saturation: 112 }, true)}
              title="인터뷰·작품 사진을 화사하게"
            >
              ✨ 인터뷰 화사하게
            </button>
            <button
              className="btn h-6 px-1 text-[9.5px]"
              onClick={() => patch({ brightness: 102, contrast: 118, saturation: 104, sharpness: 160 }, true)}
              title="데생·그림 타임랩스처럼 선을 살릴 때"
            >
              ✏️ 그림 또렷하게
            </button>
            <button
              className="btn col-span-2 h-6 px-1 text-[9.5px]"
              onClick={() => patch({ brightness: 100, contrast: 100, saturation: 100, sharpness: 100 }, true)}
            >
              보정 초기화
            </button>
          </div>
          <Row label={`밝기 ${Math.round(clip.brightness ?? 100)}%`}>
            <input
              type="range"
              min={40}
              max={170}
              value={Math.round(clip.brightness ?? 100)}
              onPointerDown={beginHistory}
              onChange={(e) => patch({ brightness: Number(e.target.value) })}
            />
          </Row>
          <Row label={`대비 ${Math.round(clip.contrast ?? 100)}%`}>
            <input
              type="range"
              min={40}
              max={180}
              value={Math.round(clip.contrast ?? 100)}
              onPointerDown={beginHistory}
              onChange={(e) => patch({ contrast: Number(e.target.value) })}
            />
          </Row>
          <Row label={`채도 ${Math.round(clip.saturation ?? 100)}%`}>
            <input
              type="range"
              min={0}
              max={200}
              value={Math.round(clip.saturation ?? 100)}
              onPointerDown={beginHistory}
              onChange={(e) => patch({ saturation: Number(e.target.value) })}
            />
          </Row>
          <Row label={`선명도 ${Math.round(clip.sharpness ?? 100)}%`}>
            <input
              type="range"
              min={100}
              max={220}
              value={Math.round(clip.sharpness ?? 100)}
              onPointerDown={beginHistory}
              onChange={(e) => patch({ sharpness: Number(e.target.value) })}
            />
          </Row>

          <label className="flex items-center justify-between rounded-md border border-studio-line2 bg-[#0e1216] px-2 py-1.5 text-[10.5px]">
            <span className="flex items-center gap-1.5">
              🟩 크로마키 (그린스크린 제거)
            </span>
            <input
              type="checkbox"
              checked={Boolean(clip.chromaKey?.enabled)}
              onChange={(e) =>
                patch({ chromaKey: { enabled: e.target.checked, color: clip.chromaKey?.color ?? '#00B140', tolerance: clip.chromaKey?.tolerance ?? 35 } }, true)
              }
              className="h-4 w-4 accent-[#22c55e]"
            />
          </label>
          {clip.chromaKey?.enabled && (
            <>
              <Row label={`민감도 ${Math.round(clip.chromaKey.tolerance ?? 35)}%`}>
                <input
                  type="range"
                  min={5}
                  max={90}
                  value={Math.round(clip.chromaKey.tolerance ?? 35)}
                  onPointerDown={beginHistory}
                  onChange={(e) =>
                    patch({ chromaKey: { ...clip.chromaKey!, enabled: true, tolerance: Number(e.target.value) } })
                  }
                />
              </Row>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-studio-dim">키 색</span>
                {[
                  { label: '초록', color: '#00B140' },
                  { label: '파랑', color: '#0047BB' },
                ].map((c) => (
                  <button
                    key={c.label}
                    className={`h-5 w-10 rounded border ${ (clip.chromaKey?.color ?? '#00B140') === c.color ? 'border-white' : 'border-black/40'}`}
                    style={{ backgroundColor: c.color }}
                    title={c.label}
                    onClick={() => patch({ chromaKey: { ...clip.chromaKey!, enabled: true, color: c.color } }, true)}
                  />
                ))}
              </div>
            </>
          )}
          <p className="text-[9px] leading-relaxed text-studio-dim/80">
            초록 천 뒤에서 찍은 인터뷰를 <b>V2</b>에 올리면 아래 V1(작품·학원 배경) 위로 투명하게 합성됩니다.
            민감도를 올릴수록 초록이 더 많이 지워집니다.
          </p>
        </Section>
      )}

      {acceptsMedia && clip.mediaId && (clip.track === 'V1' || clip.track === 'V2') && (
        <Section title="얼굴 가리기 (개인정보)">
          <div className="grid grid-cols-4 gap-1">
            {([
              ['off', '없음'],
              ['blur', '흐리게'],
              ['mosaic', '모자이크'],
              ['sticker', '캐릭터'],
            ] as Array<[FaceCoverMode | 'off', string]>).map(([mode, label]) => {
              const active = mode === 'off' ? !faceCover : faceCover?.mode === mode
              return (
                <button
                  key={mode}
                  className={`btn h-7 px-1 text-[10px] ${active ? 'border-studio-green/60 text-studio-green' : ''}`}
                  onClick={() => {
                    if (mode === 'off') {
                      patch({ faceCover: undefined }, true)
                      return
                    }
                    patch(
                      {
                        faceCover: {
                          mode,
                          x: faceCover?.x ?? 0.5,
                          y: faceCover?.y ?? 0.34,
                          w: faceCover?.w ?? 0.42,
                          h: faceCover?.h ?? 0.42,
                          strength: faceCover?.strength ?? 18,
                        },
                      },
                      true,
                    )
                  }}
                >
                  {label}
                </button>
              )
            })}
          </div>
          {faceCover && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Row label={`가로 ${Math.round(faceCover.x * 100)}%`}>
                  <input
                    type="range"
                    min={5}
                    max={95}
                    value={Math.round(faceCover.x * 100)}
                    onPointerDown={beginHistory}
                    onChange={(e) => patch({ faceCover: { ...faceCover, x: Number(e.target.value) / 100 } })}
                  />
                </Row>
                <Row label={`세로 ${Math.round(faceCover.y * 100)}%`}>
                  <input
                    type="range"
                    min={5}
                    max={95}
                    value={Math.round(faceCover.y * 100)}
                    onPointerDown={beginHistory}
                    onChange={(e) => patch({ faceCover: { ...faceCover, y: Number(e.target.value) / 100 } })}
                  />
                </Row>
              </div>
              <Row label={`크기 ${Math.round(faceCover.w * 100)}%`}>
                <input
                  type="range"
                  min={10}
                  max={90}
                  value={Math.round(faceCover.w * 100)}
                  onPointerDown={beginHistory}
                  onChange={(e) => {
                    const ratio = Number(e.target.value) / 100
                    patch({ faceCover: { ...faceCover, w: ratio, h: ratio } })
                  }}
                />
              </Row>
              {faceCover.mode !== 'sticker' && (
                <Row label={`강도 ${Math.round(faceCover.strength)}`}>
                  <input
                    type="range"
                    min={6}
                    max={40}
                    value={Math.round(faceCover.strength)}
                    onPointerDown={beginHistory}
                    onChange={(e) => patch({ faceCover: { ...faceCover, strength: Number(e.target.value) } })}
                  />
                </Row>
              )}
            </>
          )}
          <button
            className="btn h-7 w-full text-[10px]"
            onClick={() => {
              updateClip(
                clip.id,
                {
                  regen: {
                    tool: 'higgsfield',
                    prompt: buildFacePrivacyPrompt(clip, project),
                    at: Date.now(),
                    duration: clip.duration,
                    kind: 'face-privacy',
                  },
                  faceCover: undefined,
                },
                { history: true },
              )
              toastMsg('이 컷을 "HF 재생성 (얼굴 캐릭터화)"로 표시했습니다 — 아래 프롬프트를 복사해 Higgsfield에 넣으세요', 'success')
            }}
          >
            🫥 힉스필드로 얼굴 캐릭터화 요청
          </button>
          <p className="text-[9px] leading-relaxed text-studio-dim/80">
            흐리게·모자이크·캐릭터 스티커는 내보내기 MP4에도 그대로 들어갑니다. 위치·크기를 학생 얼굴에 맞춰 주세요.
            얼굴 자체를 애니 캐릭터로 바꾸려면 위 버튼으로 <b>Higgsfield 재생성</b>을 쓰고, 완성본은 <b>새 파일로 교체</b>로 넣습니다.
          </p>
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
          <div>
            <span className="label">폰트 (무료 상업용)</span>
            <select
              value={clip.fontFamily ?? ''}
              onChange={(e) => {
                const family = e.target.value || undefined
                patch({ fontFamily: family }, true)
                if (family) {
                  document.fonts
                    .load(`700 52px "${family}"`)
                    .then(() => window.dispatchEvent(new Event('studio:redraw')))
                    .catch(() => undefined)
                }
              }}
              className="field"
              style={{ fontFamily: subtitleFontStack(clip.fontFamily) }}
            >
              <option value="">프리텐다드 (기본)</option>
              <optgroup label="귀여운 · 아기자기">
                {SUBTITLE_FONTS.filter((f) => f.vibe === 'cute').map((font) => (
                  <option key={font.id} value={font.family}>
                    {font.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="임팩트 · 후킹">
                {SUBTITLE_FONTS.filter((f) => f.vibe === 'impact').map((font) => (
                  <option key={font.id} value={font.family}>
                    {font.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="깔끔 · 차분">
                {SUBTITLE_FONTS.filter((f) => f.vibe === 'clean' || f.vibe === 'calm').map((font) => (
                  <option key={font.id} value={font.family}>
                    {font.label}
                  </option>
                ))}
              </optgroup>
              {customFonts.length > 0 && (
                <optgroup label="내 PC 폰트">
                  {customFonts.map((font) => (
                    <option key={font.family} value={font.family}>
                      {font.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            <div className="mt-1 flex gap-1">
              <button className="btn h-6 flex-1 px-1 text-[9.5px]" onClick={() => setFontModalOpen(true)}>
                <Monitor size={10} /> 내 PC 폰트 불러오기
              </button>
              <span className="flex h-6 items-center rounded border border-studio-line2 px-1.5 text-[9px] text-studio-dim">
                {SUBTITLE_FONTS.length + customFonts.length}종
              </span>
            </div>
          </div>

          <div>
            <span className="label">스타일 프리셋 (1탭)</span>
            <div className="grid grid-cols-2 gap-1">
              {SUBTITLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  className="btn h-7 justify-start px-1.5 text-[9.5px]"
                  onClick={() => {
                    patch(preset.patch as Partial<Clip>, true)
                    const family = preset.patch.fontFamily as string | undefined
                    if (family) {
                      document.fonts
                        .load(`700 52px "${family}"`)
                        .then(() => window.dispatchEvent(new Event('studio:redraw')))
                        .catch(() => undefined)
                    }
                  }}
                >
                  <span>{preset.emoji}</span> {preset.label}
                </button>
              ))}
            </div>
          </div>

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
            <button
              className={`btn h-7 flex-1 text-[10px] ${clip.shadow ? 'border-studio-green/60 text-studio-green' : ''}`}
              onClick={() => patch({ shadow: !clip.shadow }, true)}
            >
              그림자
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

      {clip.regen && (
        <Section
          title={
            clip.regen.kind === 'face-privacy'
              ? 'HF 재생성 · 얼굴 캐릭터화'
              : `AI 재생성 · ${regenToolName(clip.regen.tool)}`
          }
        >
          <div className="flex flex-wrap gap-1">
            {REGEN_PRESETS.map((preset) => (
              <button
                key={preset.id}
                className="btn h-6 px-1.5 text-[9px]"
                title={`${preset.instruction.slice(0, 90)}…`}
                onClick={() => {
                  const next = buildRegenPrompt(clip, project, clip.regen!.tool, preset.id)
                  updateClip(clip.id, { regen: { ...clip.regen!, prompt: next, at: Date.now() } }, { history: true })
                  toastMsg(`프롬프트를 "${preset.label}" 버전으로 바꿨습니다`, 'success')
                }}
              >
                {preset.emoji} {preset.label}
              </button>
            ))}
          </div>
          <textarea
            value={clip.regen.prompt}
            onChange={(e) => updateClip(clip.id, { regen: { ...clip.regen!, prompt: e.target.value } }, { history: false })}
            rows={7}
            className="field resize-none font-mono text-[9.5px] leading-relaxed"
            spellCheck={false}
          />
          <div className="flex gap-1.5">
            <button
              className="btn flex-1"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(clip.regen!.prompt)
                  toastMsg('프롬프트를 복사했습니다 — Higgsfield에 붙여넣으세요', 'success')
                } catch {
                  toastMsg('복사 권한이 없습니다. 프롬프트를 직접 선택해 복사해 주세요.', 'error')
                }
              }}
            >
              <Copy size={12} /> 프롬프트 복사
            </button>
            <button className="btn flex-1" onClick={() => replaceRef.current?.click()}>
              <Replace size={12} /> 새 파일로 교체
            </button>
          </div>
          <p className="text-[9px] leading-relaxed text-studio-dim/80">
            {clip.regen.duration?.toFixed(1)}초 · {project.width}×{project.height} 기준으로 만든 프롬프트입니다.
            Higgsfield에서 이 프롬프트로 다시 만들고, 완성 파일을 <b>새 파일로 교체</b>로 넣으면 구간·자막은 그대로 유지됩니다.
          </p>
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

      <LocalFontModal
        open={fontModalOpen}
        onClose={() => setFontModalOpen(false)}
        onPick={(family) => {
          setCustomFonts(listCustomFonts())
          patch({ fontFamily: family }, true)
          window.dispatchEvent(new Event('studio:redraw'))
        }}
      />
    </aside>
  )
}
