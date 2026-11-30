import { useEffect, useRef, useState } from 'react'
import {
  Clapperboard,
  Film,
  Image as ImageIcon,
  Music,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react'
import { useEditor } from '../store'
import { ACCEPT_ATTR } from '../lib/media'
import { shortTime } from '../lib/utils'
import { ingestFiles } from '../lib/ingest'
import AIPanel from './AIPanel'
import BgmPanel from './BgmPanel'
import type { MediaAsset } from '../types'

const kindIcon = (kind: MediaAsset['kind']) =>
  kind === 'video' ? <Film size={12} /> : kind === 'image' ? <ImageIcon size={12} /> : <Music size={12} />

export default function MediaPanel() {
  const [tab, setTab] = useState<'media' | 'ai' | 'bgm'>('media')
  const [busy, setBusy] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const media = useEditor((s) => s.media)
  const removeMedia = useEditor((s) => s.removeMedia)
  const addClipFromMedia = useEditor((s) => s.addClipFromMedia)
  const toastMsg = useEditor((s) => s.toastMsg)
  const currentTime = useEditor((s) => s.currentTime)

  const inputRef = useRef<HTMLInputElement>(null)

  // 다른 패널(명령창 등)에서 특정 탭을 열 수 있게 한다
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: string }>).detail
      if (detail?.tab === 'bgm' || detail?.tab === 'ai' || detail?.tab === 'media') setTab(detail.tab)
    }
    window.addEventListener('studio:tab', handler)
    return () => window.removeEventListener('studio:tab', handler)
  }, [])

  const ingest = async (files: FileList | File[]) => {
    setBusy(true)
    try {
      const { added, errors } = await ingestFiles(files)
      if (added) toastMsg(`${added}개 미디어를 추가했습니다`, 'success')
      errors.slice(0, 2).forEach((message) => toastMsg(message, 'error'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <aside className="flex w-[312px] shrink-0 flex-col border-r border-studio-line bg-studio-panel">
      <div className="flex border-b border-studio-line">
        <button className={`tab ${tab === 'media' ? 'tab-active' : ''}`} onClick={() => setTab('media')}>
          미디어 함
        </button>
        <button className={`tab ${tab === 'ai' ? 'tab-active' : ''}`} onClick={() => setTab('ai')}>
          AI 컷 구성
        </button>
        <button className={`tab ${tab === 'bgm' ? 'tab-active' : ''}`} onClick={() => setTab('bgm')}>
          BGM
          <span className="ml-1 rounded bg-studio-amber/20 px-1 py-px text-[9px] font-bold text-studio-amber">무료</span>
        </button>
      </div>

      {tab === 'ai' ? (
        <AIPanel />
      ) : tab === 'bgm' ? (
        <BgmPanel />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div
            className={`m-3 shrink-0 rounded-lg border border-dashed p-3 text-center transition-colors ${
              dragOver ? 'border-studio-green bg-studio-green/10' : 'border-studio-line2 bg-[#0e1216]'
            }`}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragOver(false)
              void ingest(e.dataTransfer.files)
            }}
          >
            <Upload size={18} className="mx-auto mb-1 text-studio-dim" />
            <p className="text-[11.5px] font-semibold text-studio-text">파일을 끌어다 놓기</p>
            <p className="mt-0.5 text-[10px] leading-relaxed text-studio-dim">
              MP4 · MOV · WebM / JPG · PNG · WebP
              <br />
              MP3 · WAV · M4A (ElevenLabs 보이스)
            </p>
            <button
              className="btn mt-2 w-full"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
            >
              <Plus size={13} /> {busy ? '읽는 중…' : '파일 선택'}
            </button>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={ACCEPT_ATTR}
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void ingest(e.target.files)
                e.target.value = ''
              }}
            />
          </div>

          <div className="flex items-center justify-between px-3 pb-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-studio-dim">
              미디어 {media.length}개
            </span>
            <span className="text-[10px] text-studio-dim/70">클릭하면 재생 헤드에 추가</span>
          </div>

          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
            {media.length === 0 && (
              <div className="mt-6 rounded-lg border border-studio-line bg-[#0e1216] p-3 text-[11px] leading-relaxed text-studio-dim">
                <p className="mb-1 font-semibold text-studio-text">아직 미디어가 없습니다</p>
                ChatGPT·Gemini 이미지, Higgsfield 영상, ElevenLabs 나레이션을 여기에 올린 뒤 타임라인에 배치하세요.
                <p className="mt-2 text-studio-dim/80">데모로 먼저 둘러보려면 상단의 <span className="text-studio-green">데모</span> 버튼을 누르세요.</p>
              </div>
            )}

            {media.map((asset) => (
              <div
                key={asset.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-greensum-media', asset.id)
                  e.dataTransfer.effectAllowed = 'copy'
                }}
                className="group flex cursor-grab items-center gap-2 rounded-lg border border-studio-line bg-[#10141a] p-1.5 transition-colors hover:border-studio-line2 active:cursor-grabbing"
              >
                <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md bg-[#0a0d11] ring-1 ring-black/40">
                  {asset.thumbnail ? (
                    <img src={asset.thumbnail} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-studio-dim">
                      {asset.kind === 'audio' ? <Music size={16} /> : <ImageIcon size={16} />}
                    </div>
                  )}
                  <span className="absolute bottom-0 right-0 rounded-tl bg-black/75 px-1 text-[8.5px] font-semibold tabular-nums text-white/85">
                    {asset.kind === 'image' ? 'IMG' : shortTime(asset.duration)}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] font-medium leading-tight" title={asset.name}>
                    {asset.name}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-[9.5px] uppercase tracking-wide text-studio-dim">
                    {kindIcon(asset.kind)} {asset.kind}
                    {asset.width ? <span className="tabular-nums">· {asset.width}×{asset.height}</span> : null}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-0.5 opacity-70 transition-opacity group-hover:opacity-100">
                  <button
                    className="btn-icon h-6 w-6"
                    title="재생 헤드 위치에 타임라인 추가"
                    onClick={() => addClipFromMedia(asset.id, undefined, currentTime)}
                  >
                    <Plus size={13} />
                  </button>
                  <button
                    className="btn-icon h-6 w-6 hover:text-[#ff8b8b]"
                    title="미디어 삭제"
                    onClick={() => {
                      if (window.confirm(`"${asset.name}" 을(를) 삭제할까요? 이 미디어를 쓰는 클립도 함께 사라집니다.`))
                        void removeMedia(asset.id)
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="shrink-0 border-t border-studio-line px-3 py-2 text-[9.5px] leading-relaxed text-studio-dim/80">
            <Clapperboard size={10} className="mr-1 inline" />
            미디어는 이 브라우저(IndexedDB)에만 저장됩니다. 외부 서버·Supabase 없음.
          </div>
        </div>
      )}
    </aside>
  )
}
