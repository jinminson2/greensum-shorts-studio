import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Captions, Eye, EyeOff, Plus, Scissors, Trash2, Volume2, VolumeX, ZoomIn } from 'lucide-react'
import { useEditor } from '../store'
import { TRACK_IDS, TRACK_META } from '../types'
import type { Clip, TrackId } from '../types'
import { clamp, round, shortTime } from '../lib/utils'
import { projectDuration } from '../lib/render'

const HEADER_W = 138
const RULER_H = 26

interface DragState {
  mode: 'move' | 'left' | 'right'
  id: string
  startX: number
  start: number
  duration: number
  inPoint: number
  maxDuration?: number
}

function tickStep(pxPerSec: number): number {
  const steps = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60]
  return steps.find((s) => s * pxPerSec >= 64) ?? 120
}

function Bars({ count, color }: { count: number; color: string }) {
  return (
    <div className="flex h-full items-center gap-[2px] overflow-hidden px-2 opacity-60">
      {Array.from({ length: count }).map((_, i) => (
        <span
          key={i}
          className="w-[2px] shrink-0 rounded-full"
          style={{ height: `${30 + ((i * 37) % 60)}%`, backgroundColor: color }}
        />
      ))}
    </div>
  )
}

export default function Timeline() {
  const project = useEditor((s) => s.project)
  const media = useEditor((s) => s.media)
  const selection = useEditor((s) => s.selection)
  const currentTime = useEditor((s) => s.currentTime)
  const playing = useEditor((s) => s.playing)
  const pxPerSec = useEditor((s) => s.pxPerSec)
  const setZoom = useEditor((s) => s.setZoom)
  const setTime = useEditor((s) => s.setTime)
  const selectClip = useEditor((s) => s.selectClip)
  const updateClip = useEditor((s) => s.updateClip)
  const deleteClip = useEditor((s) => s.deleteClip)
  const splitAtPlayhead = useEditor((s) => s.splitAtPlayhead)
  const setTrackState = useEditor((s) => s.setTrackState)
  const addTextClip = useEditor((s) => s.addTextClip)
  const addClipFromMedia = useEditor((s) => s.addClipFromMedia)
  const beginHistory = useEditor((s) => s.beginHistory)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [snap, setSnap] = useState(true)
  const [dropTrack, setDropTrack] = useState<TrackId | null>(null)
  const dragRef = useRef<DragState | null>(null)

  const duration = projectDuration(project)
  const contentSeconds = Math.max(24, Math.ceil((duration + 6) / 5) * 5)
  const contentWidth = contentSeconds * pxPerSec

  const boundaries = useMemo(() => {
    const list: number[] = [0, round(currentTime, 3)]
    for (const clip of project.clips) {
      list.push(round(clip.start, 3), round(clip.start + clip.duration, 3))
    }
    return list
  }, [project.clips, currentTime])

  const snapTime = useCallback(
    (value: number, ignoreClip?: string): number => {
      if (!snap) return Math.max(0, round(value, 2))
      const threshold = 7 / pxPerSec
      let best = value
      let bestDist = threshold
      for (const b of boundaries) {
        const d = Math.abs(value - b)
        if (d < bestDist) {
          bestDist = d
          best = b
        }
      }
      for (const clip of project.clips) {
        if (clip.id === ignoreClip) continue
        const edges = [clip.start, clip.start + clip.duration]
        for (const edge of edges) {
          const d = Math.abs(value - edge)
          if (d < bestDist) {
            bestDist = d
            best = edge
          }
        }
      }
      return Math.max(0, round(best, 3))
    },
    [boundaries, project.clips, pxPerSec, snap],
  )

  const timeAtClientX = useCallback(
    (clientX: number): number => {
      const el = scrollRef.current
      if (!el) return 0
      const rect = el.getBoundingClientRect()
      const x = clientX - rect.left + el.scrollLeft
      return Math.max(0, x / pxPerSec)
    },
    [pxPerSec],
  )

  /* ------------------------------- dragging ------------------------------- */
  const startDrag = (event: React.PointerEvent, clip: Clip, mode: DragState['mode']) => {
    event.stopPropagation()
    event.preventDefault()
    selectClip(clip.id)
    const asset = clip.mediaId ? media.find((m) => m.id === clip.mediaId) : undefined
    dragRef.current = {
      mode,
      id: clip.id,
      startX: event.clientX,
      start: clip.start,
      duration: clip.duration,
      inPoint: clip.inPoint,
      maxDuration: asset && asset.kind !== 'image' ? Math.max(0.2, asset.duration - clip.inPoint) : undefined,
    }
    let historyPushed = false
    const pushHistoryOnce = () => {
      if (historyPushed) return
      historyPushed = true
      beginHistory()
    }

    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return
      if (!historyPushed) pushHistoryOnce()
      const dx = (e.clientX - drag.startX) / pxPerSec
      const clipNow = useEditor.getState().project.clips.find((c) => c.id === drag.id)
      if (!clipNow) return

      if (drag.mode === 'move') {
        const target = Math.max(0, drag.start + dx)
        updateClip(drag.id, { start: snapTime(target, drag.id) }, { history: false })
      } else if (drag.mode === 'right') {
        const asset = drag.id ? useEditor.getState().media.find((m) => m.id === clipNow.mediaId) : undefined
        const limit = asset && asset.kind !== 'image' ? Math.max(0.2, asset.duration - clipNow.inPoint) : undefined
        const raw = drag.duration + dx
        const next = clamp(raw, 0.2, limit ?? 3600)
        const endSnap = snapTime(drag.start + next, drag.id)
        const snappedDuration = clamp(endSnap - drag.start, 0.2, limit ?? 3600)
        updateClip(drag.id, { duration: round(snappedDuration, 3) }, { history: false })
      } else {
        const minDelta = -drag.start
        const maxDelta = drag.duration - 0.2
        let delta = clamp(dx, minDelta, maxDelta)
        if (snap) {
          const snappedStart = snapTime(drag.start + delta, drag.id)
          delta = clamp(snappedStart - drag.start, minDelta, maxDelta)
        }
        const asset = useEditor.getState().media.find((m) => m.id === clipNow.mediaId)
        const nextIn = drag.inPoint + delta
        if (asset && asset.kind !== 'image' && nextIn < 0) {
          delta = -drag.inPoint
        }
        updateClip(
          drag.id,
          {
            start: round(drag.start + delta, 3),
            duration: round(drag.duration - delta, 3),
            inPoint: Math.max(0, round(drag.inPoint + delta, 3)),
          },
          { history: false },
        )
      }
    }
    const onUp = () => {
      dragRef.current = null
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  /* ------------------------------ ruler scrub ----------------------------- */
  const scrub = (event: React.PointerEvent) => {
    const update = (clientX: number) => setTime(timeAtClientX(clientX))
    update(event.clientX)
    const onMove = (e: PointerEvent) => update(e.clientX)
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  /* auto-follow the playhead while playing */
  useEffect(() => {
    if (!playing) return
    const el = scrollRef.current
    if (!el) return
    const x = currentTime * pxPerSec
    if (x < el.scrollLeft + 20 || x > el.scrollLeft + el.clientWidth - 60) {
      el.scrollLeft = Math.max(0, x - 80)
    }
  }, [currentTime, playing, pxPerSec])

  const step = tickStep(pxPerSec)
  const ticks: number[] = []
  for (let t = 0; t <= contentSeconds; t += step) ticks.push(t)

  const playheadX = currentTime * pxPerSec
  const totalRows = TRACK_IDS.reduce((sum, id) => sum + TRACK_META[id].height, 0) + RULER_H

  return (
    <section className="flex h-[290px] shrink-0 flex-col border-t border-studio-line bg-studio-panel">
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-studio-line px-2">
        <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-studio-dim">타임라인</span>

        <button className="btn h-7 px-2 text-[11px]" onClick={splitAtPlayhead} title="재생 헤드에서 자르기 (S)">
          <Scissors size={12} /> 자르기
        </button>
        <button
          className="btn h-7 px-2 text-[11px] text-[#ff9b9b]"
          onClick={() => selection && deleteClip(selection)}
          disabled={!selection}
          title="선택 클립 삭제 (Delete)"
        >
          <Trash2 size={12} /> 삭제
        </button>
        <button className="btn h-7 px-2 text-[11px]" onClick={() => addTextClip()} title="재생 헤드에 자막 클립 추가">
          <Plus size={12} /> 자막
        </button>
        <button
          className="btn h-7 px-2 text-[11px]"
          onClick={() => window.dispatchEvent(new CustomEvent('studio:open', { detail: { panel: 'stt' } }))}
          title="음성 → 자막 자동 생성"
        >
          <Captions size={12} /> 자막 자동
        </button>

        <div className="mx-1 h-5 w-px bg-studio-line" />

        <label className="flex cursor-pointer items-center gap-1 text-[10.5px] text-studio-dim">
          <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} className="h-3 w-3 accent-[#22c55e]" />
          스냅
        </label>

        <div className="ml-auto flex items-center gap-2">
          <span className="font-mono text-[10.5px] tabular-nums text-studio-dim">{shortTime(duration)}</span>
          <div className="flex items-center gap-1.5">
            <ZoomIn size={12} className="text-studio-dim" />
            <input
              type="range"
              min={12}
              max={240}
              value={pxPerSec}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-28"
              title="타임라인 확대/축소"
            />
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* track headers */}
        <div className="shrink-0 border-r border-studio-line bg-[#0e1116]" style={{ width: HEADER_W }}>
          <div className="flex items-end justify-between border-b border-studio-line px-2 pb-1" style={{ height: RULER_H }}>
            <span className="text-[9px] font-semibold uppercase tracking-wider text-studio-dim/70">트랙</span>
            <span className="text-[9px] text-studio-dim/50">M / 표시</span>
          </div>
          {TRACK_IDS.map((trackId) => {
            const meta = TRACK_META[trackId]
            const state = project.tracks[trackId]
            const isAudio = meta.kind === 'audio'
            return (
              <div
                key={trackId}
                className="flex items-center justify-between border-b border-studio-line/70 px-2"
                style={{ height: meta.height }}
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-1 text-[10.5px] font-bold" style={{ color: meta.color }}>
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
                    {trackId}
                  </p>
                  <p className="truncate text-[9px] text-studio-dim">{state.label.split('·')[1]?.trim() ?? meta.label}</p>
                </div>
                <div className="flex items-center gap-0.5">
                  <button
                    className={`flex h-5 w-5 items-center justify-center rounded text-[9px] font-bold ${state.muted ? 'bg-studio-red/20 text-[#ff9b9b]' : 'text-studio-dim hover:text-studio-text'}`}
                    onClick={() => setTrackState(trackId, { muted: !state.muted })}
                    title={isAudio ? '음소거' : '영상 소리 음소거'}
                  >
                    {isAudio ? state.muted ? <VolumeX size={11} /> : <Volume2 size={11} /> : 'M'}
                  </button>
                  {!isAudio && (
                    <button
                      className={`flex h-5 w-5 items-center justify-center rounded ${state.hidden ? 'bg-studio-amber/20 text-studio-amber' : 'text-studio-dim hover:text-studio-text'}`}
                      onClick={() => setTrackState(trackId, { hidden: !state.hidden })}
                      title="트랙 숨기기"
                    >
                      {state.hidden ? <EyeOff size={11} /> : <Eye size={11} />}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* scrollable lanes */}
        <div ref={scrollRef} className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden">
          <div className="relative" style={{ width: contentWidth, height: totalRows }}>
            {/* ruler */}
            <div
              className="sticky top-0 z-20 cursor-ew-resize select-none border-b border-studio-line bg-[#0e1116]"
              style={{ height: RULER_H }}
              onPointerDown={scrub}
            >
              {ticks.map((t) => (
                <div key={t} className="absolute top-0 h-full" style={{ left: t * pxPerSec }}>
                  <div className="h-2 w-px bg-studio-line2" />
                  <span className="absolute left-1 top-1 whitespace-nowrap font-mono text-[9px] text-studio-dim/80">
                    {shortTime(t)}
                  </span>
                </div>
              ))}
            </div>

            {/* lanes */}
            <div>
              {TRACK_IDS.map((trackId) => {
                const meta = TRACK_META[trackId]
                const state = project.tracks[trackId]
                const clips = project.clips.filter((c) => c.track === trackId)
                return (
                  <div
                    key={trackId}
                    className={`relative border-b border-studio-line/70 transition-colors ${dropTrack === trackId ? 'bg-studio-green/[0.07]' : ''}`}
                    style={{
                      height: meta.height,
                      backgroundImage:
                        'repeating-linear-gradient(90deg, rgba(255,255,255,0.035) 0 1px, transparent 1px ' +
                        Math.max(8, pxPerSec) +
                        'px)',
                    }}
                    onPointerDown={(e) => {
                      if (e.target === e.currentTarget) selectClip(null)
                    }}
                    onDragOver={(e) => {
                      if (e.dataTransfer.types.includes('application/x-greensum-media')) {
                        e.preventDefault()
                        e.dataTransfer.dropEffect = 'copy'
                        setDropTrack(trackId)
                      }
                    }}
                    onDragLeave={() => setDropTrack(null)}
                    onDrop={(e) => {
                      const id = e.dataTransfer.getData('application/x-greensum-media')
                      setDropTrack(null)
                      if (!id) return
                      e.preventDefault()
                      addClipFromMedia(id, trackId, Math.max(0, timeAtClientX(e.clientX)))
                    }}
                  >
                    {clips.map((clip) => {
                      const asset = clip.mediaId ? media.find((m) => m.id === clip.mediaId) : undefined
                      const selected = clip.id === selection
                      const width = Math.max(10, clip.duration * pxPerSec)
                      const isText = trackId === 'V2' && !clip.mediaId
                      return (
                        <div
                          key={clip.id}
                          className={`group absolute top-1 overflow-hidden rounded-[5px] border ${
                            selected ? 'z-10 border-white/80 shadow-[0_0_0_1px_rgba(255,255,255,0.55),0_0_14px_rgba(34,197,94,0.35)]' : 'border-black/50'
                          } ${state.hidden || state.muted ? 'opacity-45' : ''}`}
                          style={{
                            left: clip.start * pxPerSec,
                            width,
                            height: meta.height - 8,
                            background: isText
                              ? 'linear-gradient(180deg, #4a3a12, #3a2d0c)'
                              : asset?.kind === 'audio' || trackId === 'A1' || trackId === 'A2'
                                ? 'linear-gradient(180deg, #16324e, #102437)'
                                : `linear-gradient(90deg, ${(clip.bg ?? '#123').split('|')[0]}, ${(clip.bg ?? '#123').split('|')[1] ?? '#123'})`,
                          }}
                          onPointerDown={(e) => startDrag(e, clip, 'move')}
                          title={`${clip.name} · ${clip.duration.toFixed(2)}초`}
                        >
                          {/* clip face */}
                          <div className="pointer-events-none flex h-full flex-col justify-between">
                            <div className="flex items-center gap-1 px-1.5 pt-0.5">
                              <span
                                className="shrink-0 rounded-sm px-1 text-[8px] font-bold"
                                style={{
                                  backgroundColor: isText ? 'rgba(245,181,68,0.25)' : 'rgba(0,0,0,0.35)',
                                  color: isText ? '#f5d79a' : '#d6f5e1',
                                }}
                              >
                                {trackId}
                              </span>
                              <span className="truncate text-[10px] font-semibold text-white/90 drop-shadow">
                                {isText ? clip.text?.replace(/\n/g, ' ') || clip.name : clip.name}
                              </span>
                            </div>

                            {asset?.thumbnail && width > 40 ? (
                              <div className="absolute inset-y-0 left-0 -z-0 w-full opacity-40">
                                <img src={asset.thumbnail} alt="" className="h-full w-auto max-w-none object-cover" />
                              </div>
                            ) : null}

                            {(trackId === 'A1' || trackId === 'A2') && width > 30 && (
                              <Bars count={Math.min(60, Math.max(4, Math.floor(width / 6)))} color="#7cc7ff" />
                            )}

                            <div className="flex items-center justify-between px-1 pb-0.5">
                              <span className="font-mono text-[8.5px] text-white/60">{clip.duration.toFixed(1)}s</span>
                              {clip.regen && (
                                <span className="rounded bg-studio-amber/85 px-1 text-[7.5px] font-bold text-[#1a1206]">
                                  {clip.regen.tool === 'higgsfield' ? 'HF' : clip.regen.tool === 'gemini' ? 'GEM' : 'EL'} 재생성
                                </span>
                              )}
                              {clip.kenBurns !== 'none' && !isText && (
                                <span className="rounded bg-black/40 px-1 text-[7.5px] font-semibold uppercase text-emerald-200/80">
                                  {clip.kenBurns.replace('-', ' ')}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* trim handles */}
                          <div
                            className="absolute inset-y-0 left-0 w-1.5 cursor-w-resize bg-white/0 transition-colors group-hover:bg-white/40"
                            onPointerDown={(e) => startDrag(e, clip, 'left')}
                          />
                          <div
                            className="absolute inset-y-0 right-0 w-1.5 cursor-e-resize bg-white/0 transition-colors group-hover:bg-white/40"
                            onPointerDown={(e) => startDrag(e, clip, 'right')}
                          />
                          {isText && null}
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>

            {/* playhead */}
            <div className="pointer-events-none absolute top-0 z-30" style={{ left: playheadX, transform: 'translateX(-1px)' }}>
              <div className="h-[9px] w-[11px] -translate-x-[4px] rounded-b-sm bg-[#ff5a5a]" style={{ clipPath: 'polygon(0 0, 100% 0, 50% 100%)' }} />
              <div className="w-[2px] bg-[#ff5a5a]" style={{ height: totalRows - 9 }} />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
