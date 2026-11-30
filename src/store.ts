import { create } from 'zustand'
import type { Clip, MediaAsset, Project, TrackId, Watermark } from './types'
import { TRACK_IDS, TRACK_META } from './types'
import { clamp, round, uid } from './lib/utils'
import { idb, LAST_PROJECT_KEY } from './lib/db'
import { forgetMedia } from './lib/media'
import { projectDuration } from './lib/render'

export type ToastKind = 'info' | 'success' | 'error'

export interface Toast {
  id: string
  kind: ToastKind
  message: string
}

export function createEmptyProject(): Project {
  const now = Date.now()
  return {
    version: 2,
    id: uid('p'),
    name: '그린섬 새 프로젝트',
    width: 1080,
    height: 1920,
    fps: 30,
    tracks: {
      V2: { label: TRACK_META.V2.label, muted: false, hidden: false },
      V1: { label: TRACK_META.V1.label, muted: false, hidden: false },
      A1: { label: TRACK_META.A1.label, muted: false, hidden: false },
      A2: { label: TRACK_META.A2.label, muted: false, hidden: false },
    },
    clips: [],
    watermark: { enabled: true, text: '그린섬', position: 'top-right' },
    createdAt: now,
    updatedAt: now,
  }
}

interface EditorState {
  project: Project
  media: MediaAsset[]
  selection: string | null
  currentTime: number
  playing: boolean
  pxPerSec: number
  showSafeZone: boolean
  hydrated: boolean
  exporting: boolean
  savedAt: number | null
  saving: boolean
  past: Project[]
  future: Project[]
  toast: Toast | null

  toastMsg: (message: string, kind?: ToastKind) => void
  clearToast: () => void

  beginHistory: () => void
  undo: () => void
  redo: () => void

  setProjectName: (name: string) => void
  setAspect: (width: number, height: number) => void
  setWatermark: (patch: Partial<Watermark>) => void
  setTrackState: (track: TrackId, patch: Partial<{ muted: boolean; hidden: boolean }>) => void

  addMedia: (assets: MediaAsset[], blobs: Record<string, Blob>) => Promise<void>
  removeMedia: (id: string) => Promise<void>

  addClipFromMedia: (mediaId: string, track?: TrackId, start?: number) => void
  addTextClip: (start?: number, text?: string) => void
  updateClip: (id: string, patch: Partial<Clip>, opts?: { history?: boolean }) => void
  deleteClip: (id: string) => void
  duplicateClip: (id: string) => void
  splitAtPlayhead: () => void
  selectClip: (id: string | null) => void

  setTime: (t: number) => void
  setPlaying: (playing: boolean) => void
  togglePlay: () => void
  setZoom: (pxPerSec: number) => void
  toggleSafeZone: () => void

  loadProject: (project: Project, media: MediaAsset[], opts?: { keepHistory?: boolean }) => void
  markSaved: () => void
  setSaving: (saving: boolean) => void
  setExporting: (exporting: boolean) => void
}

const HISTORY_LIMIT = 60

export const useEditor = create<EditorState>((set, get) => ({
  project: createEmptyProject(),
  media: [],
  selection: null,
  currentTime: 0,
  playing: false,
  pxPerSec: 64,
  showSafeZone: false,
  hydrated: false,
  exporting: false,
  savedAt: null,
  saving: false,
  past: [],
  future: [],
  toast: null,

  toastMsg: (message, kind = 'info') => {
    const toast = { id: uid('t'), kind, message }
    set({ toast })
    window.setTimeout(() => {
      if (get().toast?.id === toast.id) set({ toast: null })
    }, 4200)
  },
  clearToast: () => set({ toast: null }),

  beginHistory: () => {
    const { project, past } = get()
    set({ past: [...past, project].slice(-HISTORY_LIMIT), future: [] })
  },

  undo: () => {
    const { past, future, project } = get()
    if (!past.length) return
    const previous = past[past.length - 1]
    set({
      project: previous,
      past: past.slice(0, -1),
      future: [project, ...future].slice(0, HISTORY_LIMIT),
      selection: previous.clips.some((c) => c.id === get().selection) ? get().selection : null,
    })
    get().setTime(get().currentTime)
  },

  redo: () => {
    const { future, past, project } = get()
    if (!future.length) return
    const next = future[0]
    set({
      project: next,
      future: future.slice(1),
      past: [...past, project].slice(-HISTORY_LIMIT),
      selection: next.clips.some((c) => c.id === get().selection) ? get().selection : null,
    })
  },

  setProjectName: (name) => {
    get().beginHistory()
    set({ project: { ...get().project, name, updatedAt: Date.now() } })
  },

  setAspect: (width, height) => {
    const { project } = get()
    if (project.width === width && project.height === height) return
    get().beginHistory()
    set({ project: { ...project, width, height, updatedAt: Date.now() } })
    get().toastMsg(`화면 비율을 ${width}×${height}로 바꿨습니다`, 'info')
  },

  setWatermark: (patch) => {
    const { project } = get()
    set({
      project: {
        ...project,
        watermark: { ...project.watermark, ...patch },
        updatedAt: Date.now(),
      },
    })
  },

  setTrackState: (track, patch) => {
    const { project } = get()
    set({
      project: {
        ...project,
        tracks: { ...project.tracks, [track]: { ...project.tracks[track], ...patch } },
        updatedAt: Date.now(),
      },
    })
  },

  addMedia: async (assets, blobs) => {
    if (!assets.length) return
    for (const asset of assets) {
      const blob = blobs[asset.id]
      if (blob) await idb.putMedia(asset.id, blob).catch(() => undefined)
    }
    set({ media: [...get().media, ...assets] })
  },

  removeMedia: async (id) => {
    const { media, project, selection } = get()
    get().beginHistory()
    const clips = project.clips.filter((c) => c.mediaId !== id)
    const removedIds = new Set(project.clips.filter((c) => c.mediaId === id).map((c) => c.id))
    set({
      media: media.filter((m) => m.id !== id),
      project: { ...project, clips, updatedAt: Date.now() },
      selection: selection && removedIds.has(selection) ? null : selection,
    })
    forgetMedia(id)
    await idb.deleteMedia(id).catch(() => undefined)
  },

  addClipFromMedia: (mediaId, track, start) => {
    const { media, project, currentTime } = get()
    const asset = media.find((m) => m.id === mediaId)
    if (!asset) return
    const target: TrackId = track ?? (asset.kind === 'audio' ? 'A1' : 'V1')
    if (!TRACK_META[target].accepts.includes(asset.kind)) {
      get().toastMsg(`${TRACK_META[target].label} 트랙에는 ${asset.kind === 'audio' ? '오디오' : '영상/이미지'}만 올릴 수 있습니다`, 'error')
      return
    }

    get().beginHistory()
    const duration = asset.kind === 'image' ? 4 : Math.max(0.2, round(asset.duration, 3))
    const clip: Clip = {
      id: uid('c'),
      track: target,
      name: asset.name,
      mediaId: asset.id,
      start: round(start ?? currentTime, 2),
      duration,
      inPoint: 0,
      fit: 'cover',
      scale: 100,
      offsetX: 0,
      offsetY: 0,
      kenBurns: asset.kind === 'image' ? 'zoom-in' : 'none',
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      label: asset.name,
    }
    set({ project: { ...project, clips: [...project.clips, clip], updatedAt: Date.now() }, selection: clip.id })
  },

  addTextClip: (start, text) => {
    const { project, currentTime } = get()
    get().beginHistory()
    const clip: Clip = {
      id: uid('c'),
      track: 'V2',
      name: text ? text.slice(0, 18) : '새 자막',
      mediaId: null,
      start: round(start ?? currentTime, 2),
      duration: 3,
      inPoint: 0,
      fit: 'cover',
      scale: 100,
      offsetX: 0,
      offsetY: 0,
      kenBurns: 'none',
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      text: text ?? '여기에 자막을 입력하세요',
      fontSize: 52,
      textColor: '#ffffff',
      boxColor: '#000000',
      boxOpacity: 0.72,
      posY: 0.8,
      align: 'center',
      bold: true,
      outline: false,
    }
    set({ project: { ...project, clips: [...project.clips, clip], updatedAt: Date.now() }, selection: clip.id })
  },

  updateClip: (id, patch, opts) => {
    const { project } = get()
    if (opts?.history !== false) get().beginHistory()
    const clips = project.clips.map((c) => (c.id === id ? { ...c, ...patch } : c))
    set({ project: { ...project, clips, updatedAt: Date.now() } })
  },

  deleteClip: (id) => {
    const { project, selection } = get()
    if (!project.clips.some((c) => c.id === id)) return
    get().beginHistory()
    set({
      project: { ...project, clips: project.clips.filter((c) => c.id !== id), updatedAt: Date.now() },
      selection: selection === id ? null : selection,
    })
  },

  duplicateClip: (id) => {
    const { project } = get()
    const source = project.clips.find((c) => c.id === id)
    if (!source) return
    get().beginHistory()
    const clone: Clip = { ...source, id: uid('c'), start: round(source.start + source.duration, 2) }
    set({ project: { ...project, clips: [...project.clips, clone], updatedAt: Date.now() }, selection: clone.id })
  },

  splitAtPlayhead: () => {
    const { project, currentTime, selection } = get()
    const t = round(currentTime, 3)
    const selected = project.clips.find((c) => c.id === selection)
    const onlySelected = selected && t > selected.start + 0.05 && t < selected.start + selected.duration - 0.05

    const targets = project.clips.filter((c) =>
      onlySelected
        ? c.id === selected!.id
        : t > c.start + 0.05 && t < c.start + c.duration - 0.05,
    )
    if (!targets.length) {
      get().toastMsg('재생 헤드 위치에 자를 클립이 없습니다', 'error')
      return
    }

    get().beginHistory()
    const clips: Clip[] = []
    for (const c of project.clips) {
      if (!targets.some((x) => x.id === c.id)) {
        clips.push(c)
        continue
      }
      const offset = t - c.start
      const left: Clip = { ...c, duration: round(offset, 3) }
      const right: Clip = {
        ...c,
        id: uid('c'),
        start: t,
        duration: round(c.duration - offset, 3),
        inPoint: round(c.inPoint + offset, 3),
      }
      clips.push(left, right)
    }
    set({ project: { ...project, clips, updatedAt: Date.now() }, selection: null })
    get().toastMsg(`${targets.length}개 클립을 잘랐습니다`, 'success')
  },

  selectClip: (id) => set({ selection: id }),

  setTime: (t) => {
    const duration = Math.max(projectDuration(get().project), 0.1)
    set({ currentTime: clamp(t, 0, duration) })
  },

  setPlaying: (playing) => set({ playing }),
  togglePlay: () => {
    const { playing, currentTime, project } = get()
    const duration = projectDuration(project)
    if (!playing && currentTime >= duration - 0.03) set({ currentTime: 0 })
    set({ playing: !playing })
  },

  setZoom: (pxPerSec) => set({ pxPerSec: clamp(pxPerSec, 12, 260) }),
  toggleSafeZone: () => set({ showSafeZone: !get().showSafeZone }),

  loadProject: (project, media, opts) => {
    if (!opts?.keepHistory) set({ past: [], future: [] })
    set({
      project,
      media,
      selection: null,
      currentTime: 0,
      playing: false,
    })
  },

  markSaved: () => set({ savedAt: Date.now(), saving: false }),
  setSaving: (saving) => set({ saving }),
  setExporting: (exporting) => set({ exporting }),
}))

/* ------------------------------------------------------------------ */
/* Autosave: project JSON + last-project pointer                       */
/* ------------------------------------------------------------------ */

let saveTimer: number | null = null

export function scheduleAutosave(): void {
  if (saveTimer) window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(async () => {
    const { project, media } = useEditor.getState()
    try {
      // media metadata rides along so a reload can re-link the stored blobs
      await idb.putProject({ ...project, media })
      await idb.setMeta(LAST_PROJECT_KEY, project.id)
      useEditor.getState().markSaved()
    } catch {
      /* storage full or private mode — the app still works in memory */
    }
  }, 700)
}

export function selectTrackForKind(kind: MediaAsset['kind']): TrackId {
  return kind === 'audio' ? 'A1' : 'V1'
}

export function clipsSorted(project: Project): Clip[] {
  return [...project.clips].sort((a, b) => a.start - b.start)
}

export function usedTracks(project: Project): TrackId[] {
  return TRACK_IDS.filter((t) => project.clips.some((c) => c.track === t))
}
