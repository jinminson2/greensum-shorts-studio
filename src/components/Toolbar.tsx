import { useRef } from 'react'
import {
  Clapperboard,
  Download,
  Film,
  FolderOpen,
  Redo2,
  Save,
  Sparkles,
  Undo2,
  Upload,
} from 'lucide-react'
import { useEditor, createEmptyProject } from '../store'
import { createDemoProject } from '../lib/demo'
import { downloadBlob, safeFileName } from '../lib/utils'
import { projectToFile, fileToProject } from '../lib/projectIO'
import { projectDuration } from '../lib/render'
import { shortTime } from '../lib/utils'

interface Props {
  onOpenExport: () => void
}

const ASPECTS = [
  { id: '9:16', label: '9:16 쇼츠·릴스', width: 1080, height: 1920 },
  { id: '16:9', label: '16:9 유튜브', width: 1920, height: 1080 },
  { id: '1:1', label: '1:1 피드', width: 1080, height: 1080 },
]

export default function Toolbar({ onOpenExport }: Props) {
  const project = useEditor((s) => s.project)
  const past = useEditor((s) => s.past.length)
  const future = useEditor((s) => s.future.length)
  const savedAt = useEditor((s) => s.savedAt)
  const setProjectName = useEditor((s) => s.setProjectName)
  const setAspect = useEditor((s) => s.setAspect)
  const undo = useEditor((s) => s.undo)
  const redo = useEditor((s) => s.redo)
  const loadProject = useEditor((s) => s.loadProject)
  const addMedia = useEditor((s) => s.addMedia)
  const toastMsg = useEditor((s) => s.toastMsg)
  const setPlaying = useEditor((s) => s.setPlaying)

  const importRef = useRef<HTMLInputElement>(null)
  const aspectId =
    ASPECTS.find((a) => a.width === project.width && a.height === project.height)?.id ?? 'custom'

  const loadDemo = async () => {
    const demo = createDemoProject()
    setPlaying(false)
    await addMedia(demo.assets, demo.blobs)
    loadProject(demo.project, [...useEditor.getState().media])
    toastMsg('데모 프로젝트를 불러왔습니다 — 재생(스페이스)으로 확인해 보세요', 'success')
  }

  const newProject = () => {
    if (project.clips.length && !window.confirm('현재 타임라인을 비우고 새 프로젝트를 시작할까요? (자동 저장본은 덮어씁니다)')) return
    const fresh = createEmptyProject()
    setPlaying(false)
    loadProject(fresh, [])
    toastMsg('새 프로젝트를 시작했습니다', 'info')
  }

  const saveJson = () => {
    const file = projectToFile(project, useEditor.getState().media)
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })
    downloadBlob(blob, safeFileName(`${project.name}-프로젝트`, 'json'))
    toastMsg('프로젝트 .json을 저장했습니다', 'success')
  }

  const importJson = async (file: File) => {
    try {
      const { project: imported, media, missing } = await fileToProject(file)
      setPlaying(false)
      loadProject(imported, media)
      toastMsg(
        missing
          ? `프로젝트를 불러왔습니다. 미디어 ${missing}개는 이 브라우저에 원본이 없어 빈 자리로 표시됩니다.`
          : '프로젝트를 불러왔습니다',
        missing ? 'info' : 'success',
      )
    } catch (error) {
      toastMsg(error instanceof Error ? error.message : '불러오기에 실패했습니다', 'error')
    }
  }

  const duration = projectDuration(project)

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-studio-line bg-[#0e1116] px-3">
      <div className="flex items-center gap-2 pr-1">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#2fdd74] to-[#0f8a45] text-[#03130a] shadow-[0_0_18px_rgba(34,197,94,0.35)]">
          <Clapperboard size={17} strokeWidth={2.4} />
        </div>
        <div className="leading-tight">
          <div className="text-[13px] font-bold tracking-tight">그린섬 쇼츠 스튜디오</div>
          <div className="text-[9.5px] font-medium uppercase tracking-[0.16em] text-studio-dim">
            Premiere-style · local-first
          </div>
        </div>
      </div>

      <div className="h-7 w-px bg-studio-line" />

      <input
        value={project.name}
        onChange={(e) => setProjectName(e.target.value)}
        className="h-8 w-52 rounded-md border border-transparent bg-transparent px-2 text-[13px] font-semibold outline-none transition-colors hover:border-studio-line2 focus:border-studio-green/60 focus:bg-[#0b0e12]"
        placeholder="프로젝트 이름"
        aria-label="프로젝트 이름"
      />

      <select
        value={aspectId}
        onChange={(e) => {
          const next = ASPECTS.find((a) => a.id === e.target.value)
          if (next) setAspect(next.width, next.height)
        }}
        className="h-8 rounded-md border border-studio-line2 bg-studio-panel2 px-2 text-[11.5px] font-medium text-studio-text outline-none focus:border-studio-green/60"
        aria-label="화면 비율"
      >
        {ASPECTS.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
      </select>

      <div className="chip h-8 gap-1.5 px-2.5 tabular-nums">
        <Film size={12} /> {project.width}×{project.height} · {shortTime(duration)}
      </div>

      <div className="flex items-center gap-1">
        <button className="btn-icon" onClick={undo} disabled={!past} title="실행 취소 (Ctrl+Z)">
          <Undo2 size={15} />
        </button>
        <button className="btn-icon" onClick={redo} disabled={!future} title="다시 실행 (Ctrl+Shift+Z)">
          <Redo2 size={15} />
        </button>
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <span className="mr-1 hidden items-center gap-1.5 text-[10.5px] text-studio-dim lg:flex">
          <span className={`h-1.5 w-1.5 rounded-full ${savedAt ? 'bg-studio-green' : 'bg-studio-dim/50'}`} />
          {savedAt ? '브라우저에 자동 저장됨' : '자동 저장 대기'}
        </span>

        <button className="btn" onClick={loadDemo} title="3컷 데모 프로젝트 불러오기">
          <Sparkles size={14} className="text-studio-green" /> 데모
        </button>

        <button className="btn" onClick={saveJson} title="프로젝트를 .json 으로 저장">
          <Save size={14} /> 프로젝트 저장
        </button>
        <button className="btn" onClick={() => importRef.current?.click()} title=".json 프로젝트 불러오기">
          <FolderOpen size={14} /> 불러오기
        </button>
        <input
          ref={importRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void importJson(f)
            e.target.value = ''
          }}
        />

        <button className="btn" onClick={newProject} title="새 프로젝트">
          <Upload size={14} className="rotate-180" /> 새로
        </button>

        <button className="btn btn-primary ml-1 h-9 px-3.5 font-bold shadow-[0_0_22px_rgba(34,197,94,0.25)]" onClick={onOpenExport}>
          <Download size={15} /> 영상 내보내기
        </button>
      </div>
    </header>
  )
}
