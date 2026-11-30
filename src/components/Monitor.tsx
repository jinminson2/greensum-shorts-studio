import { useCallback, useEffect, useRef } from 'react'
import {
  Maximize,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SquareDashed,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useEditor } from '../store'
import { drawFrame, projectDuration } from '../lib/render'
import { LAYOUT_LABELS, isLandscape, resolveLayout } from '../lib/layout'
import { getMediaElement } from '../lib/media'
import type { MediaElement } from '../lib/media'
import { pauseAll, syncPlayback } from '../lib/playback'
import { resumeAudio, setElementGain } from '../lib/audio'
import { timecode } from '../lib/utils'
import type { Clip } from '../types'

export default function Monitor() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dirtyRef = useRef(true)
  const seekUntilRef = useRef(0)
  const wasPlayingRef = useRef(false)
  const wallRef = useRef(0)

  const project = useEditor((s) => s.project)
  const currentTime = useEditor((s) => s.currentTime)
  const playing = useEditor((s) => s.playing)
  const showSafeZone = useEditor((s) => s.showSafeZone)
  const toggleSafeZone = useEditor((s) => s.toggleSafeZone)
  const togglePlay = useEditor((s) => s.togglePlay)
  const setTime = useEditor((s) => s.setTime)
  const setWatermark = useEditor((s) => s.setWatermark)

  const duration = projectDuration(project)

  const elementFor = useCallback((clip: Clip): MediaElement | null => {
    const state = useEditor.getState()
    const asset = state.media.find((m) => m.id === clip.mediaId)
    if (!asset) return null
    return getMediaElement(asset)
  }, [])

  /* main render + playback loop */
  useEffect(() => {
    let raf = 0
    const loop = () => {
      const canvas = canvasRef.current
      const state = useEditor.getState()
      const ctx = canvas?.getContext('2d')
      if (canvas) {
        if (canvas.width !== state.project.width) canvas.width = state.project.width
        if (canvas.height !== state.project.height) canvas.height = state.project.height
      }
      if (ctx) {
        const total = projectDuration(state.project)
        if (state.exporting) {
          // the exporter owns the media elements and its own canvas while recording
          raf = requestAnimationFrame(loop)
          return
        }
        if (state.playing) {
          if (!wasPlayingRef.current) {
            wasPlayingRef.current = true
            wallRef.current = performance.now() - state.currentTime * 1000
            void resumeAudio()
          }
          const t = Math.min(total, (performance.now() - wallRef.current) / 1000)
          state.setTime(t)
          syncPlayback({
            project: state.project,
            time: t,
            playing: true,
            elementFor,
            setGain: setElementGain,
          })
          drawFrame(ctx, {
            project: state.project,
            time: t,
            elementFor,
            showSafeZone: state.showSafeZone,
          })
          dirtyRef.current = false
          if (t >= total - 0.002) {
            state.setPlaying(false)
            state.setTime(total)
          }
        } else {
          if (wasPlayingRef.current) {
            wasPlayingRef.current = false
            pauseAll(state.media, elementFor, state.project.clips)
            syncPlayback({
              project: state.project,
              time: state.currentTime,
              playing: false,
              elementFor,
              setGain: setElementGain,
            })
            dirtyRef.current = true
          }
          const dragging = performance.now() < seekUntilRef.current
          if (dirtyRef.current || dragging) {
            syncPlayback({
              project: state.project,
              time: state.currentTime,
              playing: false,
              elementFor,
              setGain: setElementGain,
            })
            drawFrame(ctx, {
              project: state.project,
              time: state.currentTime,
              elementFor,
              showSafeZone: state.showSafeZone,
            })
            dirtyRef.current = false
          }
        }
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [elementFor])

  /* mark canvas dirty whenever anything it shows changes */
  useEffect(() => {
    dirtyRef.current = true
    seekUntilRef.current = performance.now() + 320
  }, [project, currentTime, showSafeZone])

  /* a webfont finished downloading — repaint with the real glyphs */
  useEffect(() => {
    const repaint = () => {
      dirtyRef.current = true
      seekUntilRef.current = performance.now() + 500
    }
    window.addEventListener('studio:redraw', repaint)
    document.fonts?.ready.then(repaint).catch(() => undefined)
    return () => window.removeEventListener('studio:redraw', repaint)
  }, [])

  const totalFrames = Math.round((duration || 0) * project.fps)
  const frame = Math.round(currentTime * project.fps)

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0a0c0f]">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-studio-line bg-studio-panel px-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-studio-dim">프로그램 모니터</span>
        <span className="chip">{project.width}×{project.height}</span>
        <span className="chip">{project.fps} fps</span>
        {isLandscape(project) && (
          <span className="chip border-studio-green/40 text-studio-green" title="가로 재해석 레이아웃">
            {LAYOUT_LABELS[resolveLayout(project).mode]}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <button
            className={`btn h-6 px-2 text-[10.5px] ${showSafeZone ? 'border-studio-amber/60 text-studio-amber' : ''}`}
            onClick={toggleSafeZone}
            title="릴스 안전 영역 표시 (미리보기에만 적용)"
          >
            <SquareDashed size={12} /> 안전 영역
          </button>
          <button
            className={`btn h-6 px-2 text-[10.5px] ${project.watermark.enabled ? 'border-studio-green/50 text-studio-green' : ''}`}
            onClick={() => setWatermark({ enabled: !project.watermark.enabled })}
            title="아카데미 워터마크 (내보내기에 포함)"
          >
            워터마크
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
        <div
          className="absolute inset-0 opacity-40"
          style={{
            background:
              'radial-gradient(60% 50% at 50% 40%, rgba(34,197,94,0.10), transparent 70%), radial-gradient(50% 40% at 80% 90%, rgba(90,169,255,0.07), transparent 70%)',
          }}
        />
        <canvas
          ref={canvasRef}
          className="relative max-h-full max-w-full rounded-md bg-black shadow-[0_18px_60px_rgba(0,0,0,0.65)] ring-1 ring-white/10"
          style={{ aspectRatio: `${project.width} / ${project.height}`, width: 'auto', height: '100%' }}
        />
        {!project.clips.length && (
          <div className="pointer-events-none absolute inset-x-0 bottom-5 text-center text-[11px] text-studio-dim">
            타임라인이 비어 있습니다 · 상단 <span className="text-studio-green">데모</span>를 눌러 3컷 예시를 열어 보세요
          </div>
        )}
      </div>

      <div className="flex h-12 shrink-0 items-center gap-2 border-t border-studio-line bg-studio-panel px-3">
        <div className="flex items-center gap-0.5">
          <button className="btn-icon" onClick={() => setTime(0)} title="처음으로">
            <SkipBack size={15} />
          </button>
          <button className="btn-icon" onClick={() => setTime(currentTime - 1)} title="1초 뒤로">
            <StepBack size={15} />
          </button>
          <button
            className={`mx-0.5 flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
              playing ? 'bg-studio-green text-[#04180c]' : 'bg-studio-green/90 text-[#04180c] hover:bg-studio-green'
            }`}
            onClick={() => {
              void resumeAudio()
              togglePlay()
            }}
            title="재생/일시정지 (Space)"
          >
            {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" className="ml-0.5" />}
          </button>
          <button className="btn-icon" onClick={() => setTime(currentTime + 1)} title="1초 앞으로">
            <StepForward size={15} />
          </button>
          <button className="btn-icon" onClick={() => setTime(duration)} title="끝으로">
            <SkipForward size={15} />
          </button>
        </div>

        <div className="ml-2 flex items-baseline gap-1 font-mono text-[12.5px] tabular-nums">
          <span className="text-studio-text">{timecode(currentTime, project.fps)}</span>
          <span className="text-studio-dim/60">/</span>
          <span className="text-studio-dim">{timecode(duration, project.fps)}</span>
        </div>
        <span className="chip ml-1 font-mono tabular-nums">
          {frame} / {totalFrames} f
        </span>

        <div className="ml-auto flex items-center gap-1">
          <button
            className={`btn-icon ${project.tracks.A1.muted && project.tracks.A2.muted ? 'text-studio-red' : ''}`}
            title="모든 오디오 음소거"
            onClick={() => {
              const muted = project.tracks.A1.muted && project.tracks.A2.muted && project.tracks.V1.muted
              useEditor.getState().setTrackState('A1', { muted: !muted })
              useEditor.getState().setTrackState('A2', { muted: !muted })
              useEditor.getState().setTrackState('V1', { muted: !muted })
            }}
          >
            {project.tracks.A1.muted && project.tracks.A2.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <button
            className="btn-icon"
            title="모니터 전체 화면"
            onClick={() => canvasRef.current?.requestFullscreen?.().catch(() => undefined)}
          >
            <Maximize size={14} />
          </button>
        </div>
      </div>
    </section>
  )
}
