import { useEffect, useMemo, useRef, useState } from 'react'
import { Film, Image as ImageIcon, Music, Plus, Replace, Upload, X } from 'lucide-react'
import { useEditor } from '../store'
import { ingestFiles } from '../lib/ingest'
import { shortTime } from '../lib/utils'
import { TRACK_META } from '../types'
import type { TrackId } from '../types'

interface Props {
  open: boolean
  range?: { start: number; end: number }
  onClose: () => void
}

export default function InsertMediaModal({ open, range, onClose }: Props) {
  const media = useEditor((s) => s.media)
  const currentTime = useEditor((s) => s.currentTime)
  const insertMediaAt = useEditor((s) => s.insertMediaAt)
  const toastMsg = useEditor((s) => s.toastMsg)

  const [mediaId, setMediaId] = useState('')
  const [track, setTrack] = useState<TrackId>('V1')
  const [start, setStart] = useState('0')
  const [end, setEnd] = useState('')
  const [mode, setMode] = useState<'replace' | 'insert'>('replace')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setMediaId((prev) => (media.some((m) => m.id === prev) ? prev : media[0]?.id ?? ''))
    setStart((range?.start ?? currentTime).toFixed(1))
    setEnd(range ? range.end.toFixed(1) : '')
    setMode(range ? 'replace' : 'insert')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, range?.start, range?.end])

  const selected = useMemo(() => media.find((m) => m.id === mediaId) ?? null, [media, mediaId])

  if (!open) return null

  const apply = () => {
    if (!selected) {
      toastMsg('넣을 미디어를 선택해 주세요', 'error')
      return
    }
    const from = Math.max(0, Number(start) || 0)
    const to = mode === 'replace' ? Math.max(from + 0.2, Number(end) || 0) : undefined
    if (mode === 'replace' && !to) return
    insertMediaAt(selected.id, track, from, to)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-[560px] overflow-hidden rounded-xl border border-studio-line2 bg-studio-panel shadow-[0_30px_80px_rgba(0,0,0,0.7)]">
        <div className="flex items-center justify-between border-b border-studio-line px-4 py-3">
          <h2 className="flex items-center gap-2 text-[13.5px] font-bold">
            <Film size={15} className="text-studio-green" /> 구간에 미디어 넣기 · 교체
          </h2>
          <button className="btn-icon" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="max-h-[72vh] space-y-3 overflow-y-auto px-4 py-3">
          <div>
            <span className="label">미디어 선택</span>
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-studio-line bg-[#0b0e12] p-1.5">
              {media.length === 0 && (
                <p className="p-2 text-[10.5px] text-studio-dim">미디어 함이 비어 있습니다. 아래에서 파일을 올려 주세요.</p>
              )}
              {media.map((asset) => (
                <button
                  key={asset.id}
                  onClick={() => {
                    setMediaId(asset.id)
                    setTrack(asset.kind === 'audio' ? 'A1' : 'V1')
                  }}
                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left transition-colors ${
                    mediaId === asset.id ? 'bg-studio-green/15 ring-1 ring-studio-green/40' : 'hover:bg-[#1a2129]'
                  }`}
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded bg-black/40 text-studio-dim">
                    {asset.kind === 'video' ? <Film size={11} /> : asset.kind === 'image' ? <ImageIcon size={11} /> : <Music size={11} />}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[11px]">{asset.name}</span>
                  <span className="shrink-0 text-[9px] text-studio-dim">{shortTime(asset.duration)}</span>
                </button>
              ))}
            </div>
            <button className="btn mt-1.5 w-full" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Upload size={13} /> {busy ? '올리는 중…' : '새 파일 올리기'}
            </button>
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              accept="video/mp4,video/quicktime,video/webm,image/*,audio/mpeg,audio/wav,audio/mp4,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp,.mp3,.wav,.m4a"
              onChange={async (e) => {
                const files = e.target.files
                e.target.value = ''
                if (!files?.length) return
                setBusy(true)
                const before = useEditor.getState().media.map((m) => m.id)
                const result = await ingestFiles(files)
                setBusy(false)
                if (result.errors.length) toastMsg(result.errors[0], 'error')
                const added = useEditor.getState().media.find((m) => !before.includes(m.id))
                if (added) {
                  setMediaId(added.id)
                  setTrack(added.kind === 'audio' ? 'A1' : 'V1')
                }
              }}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="label">트랙</span>
              <select value={track} onChange={(e) => setTrack(e.target.value as TrackId)} className="field">
                {(['V1', 'V2', 'A1', 'A2'] as TrackId[]).map((id) => (
                  <option key={id} value={id}>
                    {TRACK_META[id].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <span className="label">모드</span>
              <select value={mode} onChange={(e) => setMode(e.target.value as 'replace' | 'insert')} className="field">
                <option value="replace">구간 교체 (그 길이만큼)</option>
                <option value="insert">재생 헤드에 삽입</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="label">시작 (초)</span>
              <input value={start} onChange={(e) => setStart(e.target.value.replace(/[^\d.]/g, ''))} className="field tabular-nums" />
            </div>
            <div>
              <span className="label">끝 (초)</span>
              <input
                value={end}
                onChange={(e) => setEnd(e.target.value.replace(/[^\d.]/g, ''))}
                className="field tabular-nums"
                disabled={mode !== 'replace'}
                placeholder={mode === 'replace' ? '예: 6.5' : '삽입 모드'}
              />
            </div>
          </div>

          <button className="btn btn-primary h-9 w-full" onClick={apply} disabled={!selected}>
            {mode === 'replace' ? <Replace size={14} /> : <Plus size={14} />}
            {mode === 'replace'
              ? `${Number(start).toFixed(1)}~${Number(end || 0).toFixed(1)}초를 ${selected?.name ?? '미디어'}(으)로 교체`
              : `${Number(start).toFixed(1)}초에 ${selected?.name ?? '미디어'} 삽입`}
          </button>
          <p className="text-[9.5px] leading-relaxed text-studio-dim/80">
            교체 모드는 해당 구간의 기존 클립을 지우고 그 길이만큼 새 미디어를 채웁니다. 삽입 모드는 뒤 클립을
            밀어내고 끼워 넣습니다. 둘 다 실행 취소(Ctrl+Z)로 되돌릴 수 있습니다.
          </p>
        </div>
      </div>
    </div>
  )
}
