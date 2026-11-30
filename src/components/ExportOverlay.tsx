import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Download, Film, Loader2, X } from 'lucide-react'
import { useEditor } from '../store'
import { exportVideo, canEncodeH264, type ExportResult } from '../lib/export'
import { drawFrame, projectDuration } from '../lib/render'
import { getMediaElement } from '../lib/media'
import type { MediaElement } from '../lib/media'
import type { Clip } from '../types'
import { downloadBlob, formatBytes, safeFileName, shortTime } from '../lib/utils'

interface Props {
  open: boolean
  onClose: () => void
}

type Stage = 'setup' | 'running' | 'done' | 'error'

const QUALITIES = [
  { id: 'high', label: '높음 (권장)', bitrate: 14_000_000 },
  { id: 'medium', label: '보통', bitrate: 9_000_000 },
  { id: 'low', label: '가볍게', bitrate: 5_000_000 },
]

export default function ExportOverlay({ open, onClose }: Props) {
  const project = useEditor((s) => s.project)
  const media = useEditor((s) => s.media)
  const setPlaying = useEditor((s) => s.setPlaying)
  const setExporting = useEditor((s) => s.setExporting)
  const toastMsg = useEditor((s) => s.toastMsg)

  const [stage, setStage] = useState<Stage>('setup')
  const [fps, setFps] = useState(30)
  const [quality, setQuality] = useState('high')
  const [progress, setProgress] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ExportResult | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [mp4Capable, setMp4Capable] = useState<boolean | null>(null)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const duration = projectDuration(project)
  const bitrate = QUALITIES.find((q) => q.id === quality)?.bitrate ?? 12_000_000
  const estimate = (bitrate / 8) * duration
  const hasEmptyCuts = project.clips.some((c) => c.track === 'V1' && !c.mediaId)
  const missingMedia = project.clips.filter((c) => c.mediaId && !media.some((m) => m.id === c.mediaId)).length

  useEffect(() => {
    let alive = true
    setMp4Capable(null)
    canEncodeH264(project.width, project.height, fps, bitrate).then((ok) => {
      if (alive) setMp4Capable(ok)
    })
    return () => {
      alive = false
    }
  }, [project.width, project.height, fps, bitrate])

  const elementFor = (clip: Clip): MediaElement | null => {
    const asset = media.find((m) => m.id === clip.mediaId)
    return asset ? getMediaElement(asset) : null
  }

  useEffect(() => {
    if (stage !== 'running') return
    const limit = (duration + 45) * 1000
    const timer = window.setTimeout(() => {
      abortRef.current?.abort()
      setError('내보내기가 예상보다 오래 걸려 중단했습니다. 다시 시도하거나 화질을 낮춰 주세요.')
      setStage('error')
    }, limit)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, duration])

  useEffect(() => {
    if (!open) return
    setStage('setup')
    setProgress(0)
    setElapsed(0)
    setError(null)
    setResult(null)
    setPreviewUrl(null)
  }, [open])

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  const run = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    setPlaying(false)
    setExporting(true)
    setStage('running')
    setProgress(0)
    setElapsed(0)
    setError(null)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const out = await exportVideo({
        project,
        elementFor,
        canvas,
        fps,
        bitrate,
        signal: controller.signal,
        onProgress: (p, t, n) => {
          setProgress(p)
          setElapsed(t)
          if (n) setNote(n)
        },
        drawFrame: (ctx, time) => {
          drawFrame(ctx, {
            project,
            time,
            elementFor,
            showSafeZone: false,
            hints: false,
          })
        },
      })
      const url = URL.createObjectURL(out.blob)
      setPreviewUrl(url)
      setResult(out)
      setStage('done')
      toastMsg(`${out.extension.toUpperCase()} 내보내기가 완료되었습니다`, 'success')
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setStage('setup')
        setProgress(0)
        return
      }
      setError(e instanceof Error ? e.message : '내보내기에 실패했습니다.')
      setStage('error')
    } finally {
      setExporting(false)
      abortRef.current = null
    }
  }

  if (!open) return null

  const fileName = safeFileName(project.name, result?.extension ?? (mp4Capable ? 'mp4' : 'webm'))

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-[560px] overflow-hidden rounded-xl border border-studio-line2 bg-studio-panel shadow-[0_30px_80px_rgba(0,0,0,0.7)]">
        <div className="flex items-center justify-between border-b border-studio-line px-4 py-3">
          <div className="flex items-center gap-2">
            <Film size={16} className="text-studio-green" />
            <h2 className="text-[13.5px] font-bold">영상 내보내기</h2>
            <span className="chip">
              {mp4Capable === null ? '코덱 확인 중…' : mp4Capable ? 'MP4 · H.264' : 'WebM · VP9'}
            </span>
          </div>
          <button
            className="btn-icon"
            onClick={() => {
              if (stage === 'running') abortRef.current?.abort()
              onClose()
            }}
          >
            <X size={15} />
          </button>
        </div>

        {stage === 'setup' && (
          <div className="space-y-3 px-4 py-4">
            <div className="rounded-lg border border-studio-line bg-[#0e1216] p-3 text-[11.5px]">
              <div className="flex items-center justify-between">
                <span className="text-studio-dim">해상도</span>
                <span className="font-mono tabular-nums">{project.width}×{project.height}</span>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-studio-dim">길이</span>
                <span className="font-mono tabular-nums">{shortTime(duration)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-studio-dim">예상 용량</span>
                <span className="font-mono tabular-nums">≈ {formatBytes(estimate)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-studio-dim">자막·워터마크</span>
                <span>{project.watermark.enabled ? '워터마크 포함' : '자막만 포함'}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="label">프레임 레이트</span>
                <select value={fps} onChange={(e) => setFps(Number(e.target.value))} className="field">
                  <option value={30}>30 fps (릴스 권장)</option>
                  <option value={60}>60 fps</option>
                  <option value={24}>24 fps (시네마)</option>
                </select>
              </div>
              <div>
                <span className="label">화질</span>
                <select value={quality} onChange={(e) => setQuality(e.target.value)} className="field">
                  {QUALITIES.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="rounded-lg border border-studio-amber/25 bg-studio-amber/[0.07] p-2.5 text-[10.5px] leading-relaxed text-[#f0d6a6]">
              <b>실시간 녹화</b>로 내보냅니다 — {shortTime(duration)}짜리 영상은 약 {shortTime(duration)} 동안
              탭을 켜 두세요. 다른 탭으로 전환하면 브라우저가 렌더링을 늦춰 화질·싱크가 흔들릴 수 있습니다.
              {hasEmptyCuts && ' 빈 V1 컷은 장면 안내 카드로 렌더됩니다.'}
              {missingMedia > 0 && ` 원본이 없는 클립 ${missingMedia}개도 안내 카드로 대체됩니다.`}
            </div>

            <button className="btn btn-primary h-10 w-full text-[13px] font-bold" onClick={run} disabled={duration <= 0}>
              <Download size={15} /> {mp4Capable === false ? 'WebM' : 'MP4'}로 내보내기 시작
            </button>
            <p className="text-[9.5px] leading-relaxed text-studio-dim/80">
              내보낸 파일은 이 브라우저로 다운로드됩니다. 필요하면 <b>프로젝트 저장(.json)</b>도 함께 해 두세요.
              {mp4Capable === false &&
                ' 이 브라우저는 H.264 인코딩을 지원하지 않아 WebM(VP9)으로 저장합니다. 인스타 업로드용으로는 MP4를 권장합니다.'}
            </p>
          </div>
        )}

        {stage === 'running' && (
          <div className="space-y-3 px-4 py-6">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="flex items-center gap-1.5 text-studio-text">
                <Loader2 size={13} className="animate-spin text-studio-green" />{' '}
                {progress >= 1 ? (note ?? '마무리 중… 파일을 쓰고 있어요') : (note ?? '녹화 중… 탭을 닫지 마세요')}
              </span>
              <span className="font-mono tabular-nums text-studio-dim">
                {shortTime(elapsed)} / {shortTime(duration)}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-[#0a0d11] ring-1 ring-studio-line">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#16a34a] to-[#4ade80] transition-[width] duration-150"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] text-studio-dim">
              <span>{Math.round(progress * 100)}%</span>
              <button
                className="btn h-7 px-2 text-[10.5px]"
                onClick={() => {
                  abortRef.current?.abort()
                }}
              >
                취소
              </button>
            </div>
            <p className="text-[10px] leading-relaxed text-studio-dim/80">
              미리보기와 같은 합성기로 그 프레임을 그대로 녹화합니다. 자막·켄번즈·페이드가 모두 포함됩니다.
            </p>
          </div>
        )}

        {stage === 'error' && (
          <div className="space-y-3 px-4 py-5">
            <p className="rounded-lg border border-studio-red/30 bg-studio-red/10 p-3 text-[11.5px] leading-relaxed text-[#ffb4b4]">
              {error ?? '내보내기에 실패했습니다.'}
            </p>
            <p className="text-[10.5px] leading-relaxed text-studio-dim">
              Chrome 최신 버전에서 다시 시도해 보세요. 브라우저가 백그라운드 탭이면 녹화가 멈출 수 있습니다.
            </p>
            <button className="btn w-full" onClick={() => setStage('setup')}>
              설정으로 돌아가기
            </button>
          </div>
        )}

        {stage === 'done' && result && (
          <div className="space-y-3 px-4 py-4">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[#9cf2bf]">
                <CheckCircle2 size={15} /> 내보내기 완료 · {formatBytes(result.blob.size)}
              </p>
              <span className="chip">
                {result.engine === 'webcodecs'
                  ? `MP4 · H.264 / ${result.audioCodec === 'aac' ? 'AAC' : 'Opus'}`
                  : `${result.extension.toUpperCase()} · VP9 / Opus`}
              </span>
            </div>
            {previewUrl && (
              <video
                src={previewUrl}
                controls
                playsInline
                className="max-h-[280px] w-full rounded-lg bg-black ring-1 ring-studio-line"
              />
            )}
            <div className="flex gap-2">
              <button
                className="btn btn-primary flex-1"
                onClick={() => downloadBlob(result.blob, fileName)}
              >
                <Download size={14} /> {fileName}
              </button>
              <button className="btn" onClick={() => setStage('setup')}>
                다시 내보내기
              </button>
            </div>
            <p className="text-[9.5px] leading-relaxed text-studio-dim/80">
              인스타 릴스·유튜브 쇼츠는 MP4(H.264)를 가장 안정적으로 받습니다.
              {result.audioCodec === 'opus' &&
                ' 이 브라우저에는 AAC 인코더가 없어 소리는 Opus로 담겼습니다 — 업로드는 그대로 되고, 일부 편집 앱에서만 소리 변환이 필요할 수 있습니다.'}
              {result.engine === 'mediarecorder' &&
                ' WebM은 휴대폰(아이폰 사진 앱)에서 재생이 안 될 수 있으니, 필요하면 CapCut 등에서 MP4로 한 번 변환해 업로드하세요.'}
            </p>
          </div>
        )}

        <canvas
          ref={canvasRef}
          className="pointer-events-none fixed left-[-10000px] top-0 opacity-0"
          width={project.width}
          height={project.height}
        />
      </div>
    </div>
  )
}
