import { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Info, UploadCloud } from 'lucide-react'
import Toolbar from './components/Toolbar'
import MediaPanel from './components/MediaPanel'
import Monitor from './components/Monitor'
import Inspector from './components/Inspector'
import Timeline from './components/Timeline'
import ExportOverlay from './components/ExportOverlay'
import CommandBar from './components/CommandBar'
import SttModal from './components/SttModal'
import InsertMediaModal from './components/InsertMediaModal'
import { scheduleAutosave, useEditor } from './store'
import { idb, LAST_PROJECT_KEY } from './lib/db'
import { hydrateMedia } from './lib/media'
import { ingestFiles } from './lib/ingest'
import { projectDuration } from './lib/render'
import { preloadSubtitleFonts } from './lib/fonts'
import { preloadLogos } from './lib/logos'
import { restoreCustomFonts } from './lib/localFonts'
import type { MediaAsset, Project } from './types'

export default function App() {
  const [exportOpen, setExportOpen] = useState(false)
  const [panel, setPanel] = useState<'stt' | 'insert' | null>(null)
  const [panelRange, setPanelRange] = useState<{ start: number; end: number } | undefined>(undefined)
  const [dropActive, setDropActive] = useState(false)
  const [hydrated, setHydrated] = useState(false)
  const dragCounter = useRef(0)

  const toast = useEditor((s) => s.toast)
  const clearToast = useEditor((s) => s.clearToast)

  /* restore the last project from IndexedDB */
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const lastId = await idb.getMeta<string>(LAST_PROJECT_KEY)
        if (lastId) {
          const record = await idb.getProject<Project & { media?: MediaAsset[] }>(lastId)
          if (record && !cancelled) {
            const storedMedia = Array.isArray(record.media) ? record.media : []
            const alive = await hydrateMedia(storedMedia, idb.getMedia)
            const { media: _storedMedia, ...project } = record
            void _storedMedia
            if (project.clips) {
              useEditor.getState().loadProject(project as Project, alive)
            }
          }
        }
      } catch {
        /* first run or storage blocked */
      } finally {
        if (!cancelled) setHydrated(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  /* webfonts for subtitles: built-in CDN fonts + fonts the user loaded previously */
  useEffect(() => {
    void preloadSubtitleFonts().then(() => window.dispatchEvent(new Event('studio:redraw')))
    void restoreCustomFonts().then(() => window.dispatchEvent(new Event('studio:redraw')))
    void preloadLogos(() => window.dispatchEvent(new Event('studio:redraw')))
  }, [])

  /* command bar / timeline can open panels from anywhere */
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ panel?: 'stt' | 'bgm' | 'insert'; range?: { start: number; end: number } }>).detail
      if (!detail?.panel) return
      if (detail.panel === 'bgm') {
        window.dispatchEvent(new CustomEvent('studio:tab', { detail: { tab: 'bgm' } }))
        return
      }
      setPanelRange(detail.range)
      setPanel(detail.panel)
    }
    window.addEventListener('studio:open', handler)
    return () => window.removeEventListener('studio:open', handler)
  }, [])

  /* autosave on every project/media change */
  useEffect(() => {
    const unsub = useEditor.subscribe((state, prev) => {
      if (state.project !== prev.project || state.media !== prev.media) scheduleAutosave()
    })
    return unsub
  }, [])

  /* keyboard shortcuts */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.closest('input, textarea, select, [contenteditable="true"]'))) return
      const state = useEditor.getState()
      const mod = event.metaKey || event.ctrlKey

      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) state.redo()
        else state.undo()
        return
      }
      if (mod && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        state.redo()
        return
      }
      if (event.code === 'Space') {
        event.preventDefault()
        state.togglePlay()
        return
      }
      if (event.key === 's' || event.key === 'S') {
        event.preventDefault()
        state.splitAtPlayhead()
        return
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (state.selection) {
          event.preventDefault()
          state.deleteClip(state.selection)
        }
        return
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        state.setTime(state.currentTime - (event.shiftKey ? 5 : 1))
        return
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        state.setTime(state.currentTime + (event.shiftKey ? 5 : 1))
        return
      }
      if (event.key === 'Home') {
        event.preventDefault()
        state.setTime(0)
        return
      }
      if (event.key === 'End') {
        event.preventDefault()
        state.setTime(projectDuration(state.project))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /* surface unexpected runtime errors to the user instead of failing silently */
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      useEditor.getState().toastMsg(`오류: ${event.message}`, 'error')
    }
    window.addEventListener('error', onError)
    return () => window.removeEventListener('error', onError)
  }, [])

  /* drop files anywhere to import them */
  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      dragCounter.current++
      setDropActive(true)
    }
    const onDragLeave = () => {
      dragCounter.current = Math.max(0, dragCounter.current - 1)
      if (dragCounter.current === 0) setDropActive(false)
    }
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    const onDrop = async (e: DragEvent) => {
      if (!e.dataTransfer?.files?.length) return
      e.preventDefault()
      dragCounter.current = 0
      setDropActive(false)
      const { added, errors } = await ingestFiles(e.dataTransfer.files)
      if (added) useEditor.getState().toastMsg(`${added}개 미디어를 추가했습니다`, 'success')
      errors.slice(0, 2).forEach((message) => useEditor.getState().toastMsg(message, 'error'))
    }
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-studio-bg text-studio-text">
      <Toolbar onOpenExport={() => setExportOpen(true)} />

      <div className="flex min-h-0 flex-1">
        <MediaPanel />
        <div className="flex min-w-0 flex-1 flex-col">
          <Monitor />
          <CommandBar
            onOpenPanel={(next, range) => {
              if (next === 'bgm') {
                window.dispatchEvent(new CustomEvent('studio:tab', { detail: { tab: 'bgm' } }))
                return
              }
              setPanelRange(range)
              setPanel(next)
            }}
          />
        </div>
        <Inspector />
      </div>

      <Timeline />

      {!hydrated && (
        <div className="pointer-events-none fixed bottom-3 left-3 z-40 rounded-md border border-studio-line bg-studio-panel px-2.5 py-1.5 text-[10.5px] text-studio-dim">
          브라우저 저장소 불러오는 중…
        </div>
      )}

      {dropActive && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-studio-green/70 bg-studio-panel/90 px-10 py-8">
            <UploadCloud size={30} className="text-studio-green" />
            <p className="text-[13px] font-bold">여기에 놓으면 미디어 함에 추가됩니다</p>
            <p className="text-[10.5px] text-studio-dim">MP4 · MOV · WebM · JPG · PNG · MP3 · WAV · M4A</p>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-[300px] left-1/2 z-50 -translate-x-1/2">
          <div
            className={`flex max-w-[520px] items-center gap-2 rounded-lg border px-3 py-2 text-[11.5px] shadow-xl backdrop-blur ${
              toast.kind === 'error'
                ? 'border-studio-red/50 bg-[#2a1113]/95 text-[#ffbcbc]'
                : toast.kind === 'success'
                  ? 'border-studio-green/50 bg-[#0f2419]/95 text-[#a9f0c2]'
                  : 'border-studio-line2 bg-[#14181e]/95 text-studio-text'
            }`}
          >
            {toast.kind === 'error' ? (
              <AlertCircle size={14} />
            ) : toast.kind === 'success' ? (
              <CheckCircle2 size={14} />
            ) : (
              <Info size={14} />
            )}
            <span className="leading-relaxed">{toast.message}</span>
            <button className="ml-1 text-[10px] text-studio-dim hover:text-studio-text" onClick={clearToast}>
              닫기
            </button>
          </div>
        </div>
      )}

      <ExportOverlay open={exportOpen} onClose={() => setExportOpen(false)} />
      <SttModal
        open={panel === 'stt'}
        range={panelRange}
        onClose={() => {
          setPanel(null)
          setPanelRange(undefined)
        }}
      />
      <InsertMediaModal
        open={panel === 'insert'}
        range={panelRange}
        onClose={() => {
          setPanel(null)
          setPanelRange(undefined)
        }}
      />
    </div>
  )
}
