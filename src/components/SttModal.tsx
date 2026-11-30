import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Captions, Loader2, Mic, Sparkles, Wand2, X } from 'lucide-react'
import { useEditor } from '../store'
import { idb } from '../lib/db'
import {
  decodeAudioBlob,
  detectSpeechSegments,
  getStoredKey,
  setStoredKey,
  speechRecognitionCtor,
  transcribeElevenLabs,
  transcribeOpenAI,
  type SpeechRecognitionLike,
  type SttProvider,
  type SttSegment,
} from '../lib/stt'
import { round, shortTime, uid } from '../lib/utils'
import type { Clip } from '../types'

interface Props {
  open: boolean
  range?: { start: number; end: number }
  onClose: () => void
}

const PROVIDERS: Array<{ id: SttProvider; label: string; hint: string }> = [
  { id: 'local', label: '무료 · 음성 구간 자동 감지', hint: 'API 키 없이 말소리 타이밍만 잡습니다' },
  { id: 'openai', label: 'OpenAI Whisper', hint: 'OpenAI API 키 필요 (브라우저에만 저장)' },
  { id: 'elevenlabs', label: 'ElevenLabs Scribe', hint: 'ElevenLabs API 키 필요' },
]

function subtitleClip(segment: SttSegment, text: string): Clip {
  return {
    id: uid('c'),
    track: 'V2',
    name: (text || '자막').replace(/\n/g, ' ').slice(0, 18),
    mediaId: null,
    start: round(segment.start, 3),
    duration: round(Math.max(0.5, segment.end - segment.start - 0.05), 3),
    inPoint: 0,
    fit: 'cover',
    scale: 100,
    offsetX: 0,
    offsetY: 0,
    kenBurns: 'none',
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    text,
    fontSize: 52,
    textColor: '#ffffff',
    boxColor: '#08150f',
    boxOpacity: 0.74,
    posY: 0.79,
    align: 'center',
    bold: true,
    outline: false,
  }
}

export default function SttModal({ open, range, onClose }: Props) {
  const project = useEditor((s) => s.project)
  const media = useEditor((s) => s.media)
  const toastMsg = useEditor((s) => s.toastMsg)
  const addTextClip = useEditor((s) => s.addTextClip)
  const setTime = useEditor((s) => s.setTime)
  const setPlaying = useEditor((s) => s.setPlaying)

  const sources = useMemo(
    () =>
      project.clips.filter((c) => {
        if (!c.mediaId) return false
        if (c.track !== 'A1' && c.track !== 'V1') return false
        const asset = media.find((m) => m.id === c.mediaId)
        return Boolean(asset && (asset.kind === 'audio' || asset.kind === 'video'))
      }),
    [project.clips, media],
  )

  const [sourceId, setSourceId] = useState<string>('')
  const [provider, setProvider] = useState<SttProvider>('local')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [segments, setSegments] = useState<SttSegment[] | null>(null)
  const [drafts, setDrafts] = useState<string[]>([])
  const [listening, setListening] = useState(false)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)

  const micSupported = Boolean(speechRecognitionCtor())

  useEffect(() => {
    if (!open) return
    setSegments(null)
    setDrafts([])
    setStatus(null)
    setBusy(false)
    setSourceId((prev) => (sources.some((c) => c.id === prev) ? prev : sources[0]?.id ?? ''))
    setKey(provider === 'local' ? '' : getStoredKey(provider as 'openai' | 'elevenlabs'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (provider === 'local') setKey('')
    else setKey(getStoredKey(provider as 'openai' | 'elevenlabs'))
  }, [provider])

  if (!open) return null

  const sourceClip = sources.find((c) => c.id === sourceId) ?? null

  const run = async () => {
    if (!sourceClip || !sourceClip.mediaId) {
      toastMsg('자막을 만들 오디오나 영상 클립을 먼저 선택해 주세요', 'error')
      return
    }
    const asset = media.find((m) => m.id === sourceClip.mediaId)
    if (!asset) return
    setBusy(true)
    setSegments(null)
    setStatus('오디오를 불러오는 중…')
    try {
      const blob = await idb.getMedia(asset.id)
      if (!blob) throw new Error('원본 파일을 찾지 못했습니다. 미디어를 다시 올려 주세요.')

      let found: SttSegment[]
      if (provider === 'local') {
        setStatus('말소리 구간을 분석하는 중…')
        const buffer = await decodeAudioBlob(blob)
        found = detectSpeechSegments(buffer)
        if (!found.length) throw new Error('말소리 구간을 찾지 못했습니다. 음량이 너무 작거나 무음일 수 있어요.')
      } else {
        setStatus(provider === 'openai' ? 'Whisper로 받아쓰는 중…' : 'Scribe로 받아쓰는 중…')
        if (!key.trim()) throw new Error('API 키를 입력해 주세요.')
        setStoredKey(provider as 'openai' | 'elevenlabs', key.trim())
        found =
          provider === 'openai'
            ? await transcribeOpenAI(blob, key.trim())
            : await transcribeElevenLabs(blob, key.trim())
        if (!found.length) throw new Error('인식된 문장이 없습니다.')
      }

      // A1 클립이 0초보다 뒤에서 시작해도 타임라인 위치가 맞도록 보정
      const offset = sourceClip.start - sourceClip.inPoint
      const shifted = found
        .map((s) => ({ ...s, start: Math.max(0, s.start + offset), end: Math.max(0, s.end + offset) }))
        .filter((s) => s.end > s.start + 0.2)
        .sort((a, b) => a.start - b.start)
      setSegments(shifted)
      setDrafts(shifted.map((s) => s.text))
      setStatus(`${shifted.length}개 구간을 찾았습니다. 문구를 다듬고 배치하세요.`)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : '자막 생성에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const place = () => {
    if (!segments || !segments.length) return
    const store = useEditor.getState()
    store.beginHistory()
    const clips = segments.map((segment, index) => subtitleClip(segment, (drafts[index] ?? segment.text ?? '').trim()))
    useEditor.setState({
      project: {
        ...store.project,
        clips: [...store.project.clips, ...clips],
        updatedAt: Date.now(),
      },
      selection: clips[0]?.id ?? null,
    })
    toastMsg(`V2에 자막 ${clips.length}개를 배치했습니다`, 'success')
    onClose()
  }

  const startMic = () => {
    const Ctor = speechRecognitionCtor()
    if (!Ctor) return
    const recognition = new Ctor()
    recognition.lang = 'ko-KR'
    recognition.continuous = true
    recognition.interimResults = false
    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (!result.isFinal) continue
        const text = result[0].transcript.trim()
        if (!text) continue
        const at = useEditor.getState().currentTime
        addTextClip(at, text)
        setTime(at + Math.max(1.4, Math.min(5, text.length / 4.5)))
      }
    }
    recognition.onerror = (event) => {
      setStatus(`마이크 인식 오류: ${event.error}`)
      setListening(false)
    }
    recognition.onend = () => setListening(false)
    recognition.start()
    recognitionRef.current = recognition
    setListening(true)
    setPlaying(false)
    setStatus('마이크로 받아쓰는 중… 재생 헤드를 옮기며 말하면 그 위치에 자막이 생깁니다.')
  }

  const stopMic = () => {
    recognitionRef.current?.stop()
    recognitionRef.current = null
    setListening(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-[620px] overflow-hidden rounded-xl border border-studio-line2 bg-studio-panel shadow-[0_30px_80px_rgba(0,0,0,0.7)]">
        <div className="flex items-center justify-between border-b border-studio-line px-4 py-3">
          <div className="flex items-center gap-2">
            <Captions size={16} className="text-studio-green" />
            <h2 className="text-[13.5px] font-bold">음성 → 자막 자동 생성</h2>
            {range && (
              <span className="chip">
                {range.start.toFixed(1)}~{range.end.toFixed(1)}s
              </span>
            )}
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="max-h-[70vh] space-y-3 overflow-y-auto px-4 py-3">
          {sources.length === 0 ? (
            <p className="rounded-lg border border-studio-amber/30 bg-studio-amber/10 p-3 text-[11.5px] leading-relaxed text-[#f0d6a6]">
              A1(나레이션)나 V1(영상)에 미디어가 있는 클립이 없습니다. ElevenLabs 나레이션이나 영상을 먼저 올려 주세요.
            </p>
          ) : (
            <div>
              <span className="label">자막을 만들 대상</span>
              <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className="field">
                {sources.map((clip) => {
                  const asset = media.find((m) => m.id === clip.mediaId)
                  return (
                    <option key={clip.id} value={clip.id}>
                      {clip.track} · {asset?.name ?? clip.name} ({shortTime(clip.start)}~{shortTime(clip.start + clip.duration)})
                    </option>
                  )
                })}
              </select>
            </div>
          )}

          <div>
            <span className="label">인식 방법</span>
            <div className="space-y-1.5">
              {PROVIDERS.map((p) => (
                <label
                  key={p.id}
                  className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 transition-colors ${
                    provider === p.id ? 'border-studio-green/60 bg-studio-green/[0.07]' : 'border-studio-line bg-[#0e1216]'
                  }`}
                >
                  <input
                    type="radio"
                    checked={provider === p.id}
                    onChange={() => setProvider(p.id)}
                    className="mt-0.5 h-3.5 w-3.5 accent-[#22c55e]"
                  />
                  <span className="min-w-0">
                    <span className="block text-[11.5px] font-semibold text-studio-text">{p.label}</span>
                    <span className="block text-[10px] text-studio-dim">{p.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {provider !== 'local' && (
            <div>
              <span className="label">{provider === 'openai' ? 'OpenAI API 키' : 'ElevenLabs API 키'}</span>
              <input
                type="password"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={provider === 'openai' ? 'sk-...' : 'xi-...'}
                className="field font-mono text-[11px]"
                autoComplete="off"
              />
              <p className="mt-1 text-[9.5px] leading-relaxed text-studio-dim/80">
                키는 이 브라우저(localStorage)에만 저장되고 서버로 전송되지 않습니다. 인식 요청만 해당 서비스로 직접 갑니다.
              </p>
            </div>
          )}

          <div className="flex gap-2">
            <button className="btn btn-primary flex-1" onClick={run} disabled={busy || !sources.length}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />}
              {busy ? '분석 중…' : provider === 'local' ? '말소리 구간 감지' : '받아쓰기 시작'}
            </button>
            {micSupported && (
              <button className={`btn ${listening ? 'border-studio-red/60 text-[#ff9b9b]' : ''}`} onClick={listening ? stopMic : startMic}>
                <Mic size={14} /> {listening ? '중지' : '마이크 받아쓰기'}
              </button>
            )}
          </div>

          {status && (
            <p className={`flex items-start gap-1.5 rounded-md border p-2 text-[10.5px] leading-relaxed ${
              segments ? 'border-studio-green/30 bg-studio-green/10 text-[#b6f0c9]' : 'border-studio-line bg-[#0e1216] text-studio-dim'
            }`}>
              {segments ? <Sparkles size={12} className="mt-0.5 shrink-0" /> : <AlertTriangle size={12} className="mt-0.5 shrink-0" />}
              {status}
            </p>
          )}

          {segments && segments.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="label mb-0">구간 {segments.length}개 · 문구 수정 가능</span>
                <span className="text-[9.5px] text-studio-dim">비워두면 타이밍만 남습니다</span>
              </div>
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-studio-line bg-[#0b0e12] p-1.5">
                {segments.map((segment, index) => (
                  <div key={`${segment.start}-${index}`} className="flex items-center gap-2 rounded bg-[#10141a] px-2 py-1">
                    <span className="w-[92px] shrink-0 font-mono text-[9.5px] text-studio-dim">
                      {segment.start.toFixed(1)}~{segment.end.toFixed(1)}s
                    </span>
                    <input
                      value={drafts[index] ?? ''}
                      onChange={(e) => {
                        const next = [...drafts]
                        next[index] = e.target.value
                        setDrafts(next)
                      }}
                      placeholder="자막 문구 입력"
                      className="h-6 flex-1 rounded border border-transparent bg-transparent px-1 text-[11px] outline-none hover:border-studio-line2 focus:border-studio-green/60"
                    />
                  </div>
                ))}
              </div>
              <button className="btn btn-primary w-full" onClick={place}>
                <Captions size={14} /> V2에 자막 {segments.length}개 배치
              </button>
            </div>
          )}

          <p className="text-[9.5px] leading-relaxed text-studio-dim/80">
            무료 모드는 말이 있는 구간만 찾아 타이밍을 만들어 줍니다(내용은 직접 입력하거나 Claude로 채우세요).
            문장까지 자동으로 받으려면 Whisper·Scribe 키를 넣으면 됩니다.
          </p>
        </div>
      </div>
    </div>
  )
}
