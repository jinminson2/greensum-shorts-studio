import { useEffect, useRef, useState } from 'react'
import { Music2, Pause, Play, Plus, ShieldCheck } from 'lucide-react'
import { BGM_LIBRARY, renderBgmBlob, type BgmTrack } from '../lib/bgm'
import { useEditor } from '../store'
import { projectDuration } from '../lib/render'
import { clamp, round, uid } from '../lib/utils'
import type { MediaAsset } from '../types'

export default function BgmPanel() {
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const urlRef = useRef<string | null>(null)

  const addMedia = useEditor((s) => s.addMedia)
  const addClipFromMedia = useEditor((s) => s.addClipFromMedia)
  const currentTime = useEditor((s) => s.currentTime)
  const toastMsg = useEditor((s) => s.toastMsg)

  const stop = () => {
    const audio = audioRef.current
    if (audio) {
      audio.pause()
      audio.src = ''
    }
    audioRef.current = null
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
    setPlayingId(null)
  }

  useEffect(() => stop, [])

  const toggle = (track: BgmTrack) => {
    if (playingId === track.id) {
      stop()
      return
    }
    stop()
    try {
      const blob = renderBgmBlob(track.id)
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      audio.volume = 0.75
      audio.onended = () => stop()
      urlRef.current = url
      audioRef.current = audio
      void audio.play()
      setPlayingId(track.id)
    } catch {
      toastMsg('미리듣기를 만들지 못했습니다', 'error')
    }
  }

  const addToTimeline = async (track: BgmTrack) => {
    setBusyId(track.id)
    try {
      const blob = renderBgmBlob(track.id)
      const asset: MediaAsset = {
        id: uid('m'),
        name: `${track.title}.wav`,
        kind: 'audio',
        mimeType: 'audio/wav',
        duration: track.seconds,
        width: 0,
        height: 0,
        createdAt: Date.now(),
        synthetic: true,
      }
      await addMedia([asset], { [asset.id]: blob })

      const project = useEditor.getState().project
      const total = projectDuration(project)
      const start = total > 0.5 ? clamp(currentTime, 0, Math.max(0, total - 0.5)) : 0
      const remaining = total > 0.5 ? Math.max(2, total - start) : track.seconds
      const duration = round(Math.min(track.seconds, remaining), 2)

      addClipFromMedia(asset.id, 'A2', start)
      const created = useEditor.getState().selection
      if (created) {
        useEditor.getState().updateClip(created, { duration, volume: 0.45, fadeIn: 0.6, fadeOut: Math.min(1.8, duration / 4) }, { history: false })
      }
      toastMsg(`A2에 "${track.title}" BGM을 추가했습니다`, 'success')
    } catch (error) {
      toastMsg(error instanceof Error ? error.message : 'BGM을 추가하지 못했습니다', 'error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3">
      <div className="mt-3 rounded-lg border border-studio-green/25 bg-studio-green/[0.06] p-3">
        <p className="flex items-center gap-1.5 text-[11.5px] font-bold text-studio-green">
          <ShieldCheck size={13} /> 저작권 프리 BGM
        </p>
        <p className="mt-1 text-[10.5px] leading-relaxed text-studio-dim">
          모두 이 브라우저에서 직접 합성한 음원이라 인스타·유튜브 저작권 클레임 대상이 아닙니다.
          미리듣고 A2에 한 번에 깔아 보세요.
        </p>
      </div>

      <div className="mt-2 space-y-1.5">
        {BGM_LIBRARY.map((track) => (
          <div key={track.id} className="rounded-lg border border-studio-line bg-[#10141a] p-2">
            <div className="flex items-center gap-2">
              <button
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${playingId === track.id ? 'bg-studio-green text-[#04180c]' : 'bg-[#1b222b] text-studio-text hover:bg-[#243040]'}`}
                onClick={() => toggle(track)}
                title={playingId === track.id ? '미리듣기 정지' : '미리듣기'}
              >
                {playingId === track.id ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" className="ml-0.5" />}
              </button>

              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1 truncate text-[11.5px] font-semibold">
                  <Music2 size={11} style={{ color: track.accent }} />
                  {track.title}
                </p>
                <p className="truncate text-[9.5px] text-studio-dim">
                  {track.mood} · {track.bpm} BPM · {track.seconds}초
                </p>
              </div>

              <button
                className="btn h-6 shrink-0 px-2 text-[9.5px]"
                onClick={() => void addToTimeline(track)}
                disabled={busyId === track.id}
                title="A2 트랙에 BGM 추가"
              >
                <Plus size={11} /> {busyId === track.id ? '추가 중' : 'A2 추가'}
              </button>
            </div>
            <p className="mt-1 text-[9.5px] leading-relaxed text-studio-dim/80">{track.description}</p>
          </div>
        ))}
      </div>

      <p className="mt-3 rounded-md border border-studio-line bg-[#0e1216] p-2 text-[9.5px] leading-relaxed text-studio-dim/80">
        더 다양한 음악이 필요하면 Instagram 오디오 라이브러리나 Pixabay Music(pixabay.com/music)에서
        "royalty free" 라이선스를 확인하고 내려받아 미디어 함에 올리면 됩니다.
      </p>
    </div>
  )
}
