import { create } from 'zustand'
import type { Banner, Clip, LayoutSettings, MediaAsset, Project, TrackId, Watermark } from './types'
import { TRACK_IDS, TRACK_META } from './types'
import { clamp, round, uid } from './lib/utils'
import { idb, LAST_PROJECT_KEY } from './lib/db'
import { forgetMedia } from './lib/media'
import { projectDuration } from './lib/render'
import { LAYOUT_DEFAULTS } from './lib/layout'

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
    watermark: {
      enabled: true,
      text: '그린섬',
      position: 'top-right',
      logo: 'greensum',
      size: 34,
      opacity: 1,
      badge: 'pill',
      badgeOpacity: 0.92,
      ink: 'color',
    },
    layout: { ...LAYOUT_DEFAULTS },
    banner: {
      enabled: false,
      topPct: 10,
      bottomPct: 14,
      color: '#0B120E',
      title: '목동 그린섬 미술학원',
      titleColor: '#FFFFFF',
      titleSize: 54,
      subtitle: '2026 합격자 인터뷰',
      subtitleColor: '#B9F5CE',
      subtitleSize: 38,
    },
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
  setLayout: (patch: Partial<LayoutSettings>) => void
  setBanner: (patch: Partial<Banner>) => void
  setTrackState: (track: TrackId, patch: Partial<{ muted: boolean; hidden: boolean }>) => void

  addMedia: (assets: MediaAsset[], blobs: Record<string, Blob>) => Promise<void>
  removeMedia: (id: string) => Promise<void>

  addClipFromMedia: (mediaId: string, track?: TrackId, start?: number) => void
  addTextClip: (start?: number, text?: string) => void
  updateClip: (id: string, patch: Partial<Clip>, opts?: { history?: boolean }) => void
  deleteClip: (id: string) => void
  duplicateClip: (id: string) => void
  splitAtPlayhead: () => void
  splitAtTimes: (times: number[], tracks?: TrackId[]) => void
  deleteRange: (start: number, end: number, opts?: { ripple?: boolean; tracks?: TrackId[] }) => void
  insertMediaAt: (mediaId: string, track: TrackId, start: number, end?: number) => void
  markRegen: (ids: string[], payload: NonNullable<Clip['regen']>) => void
  clearRegen: (ids: string[]) => void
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
    const layout = { ...LAYOUT_DEFAULTS, ...(project.layout ?? {}) }
    const landscape = height > 0 && width / height > 1.15
    let nextLayout = layout
    let note = ''
    if (landscape && (layout.mode === 'cover' || layout.mode === 'fit')) {
      // 세로 영상을 가로로 옮길 때 검은 여백 대신 블러 배경을 기본으로 깐다.
      nextLayout = { ...layout, mode: 'blur-fill' }
      note = ' · 블러 배경 채움 적용'
    }
    set({ project: { ...project, width, height, layout: nextLayout, updatedAt: Date.now() } })
    get().toastMsg(`화면 비율을 ${width}×${height}로 바꿨습니다${note}`, 'info')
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

  setLayout: (patch) => {
    const { project } = get()
    set({
      project: {
        ...project,
        layout: { ...LAYOUT_DEFAULTS, ...(project.layout ?? {}), ...patch },
        updatedAt: Date.now(),
      },
    })
  },

  setBanner: (patch) => {
    const { project } = get()
    const base = project.banner ?? {
      enabled: true,
      topPct: 10,
      bottomPct: 14,
      color: '#0B120E',
      title: '목동 그린섬 미술학원',
      titleColor: '#FFFFFF',
      titleSize: 54,
      subtitle: '',
      subtitleColor: '#B9F5CE',
      subtitleSize: 38,
    }
    set({ project: { ...project, banner: { ...base, ...patch }, updatedAt: Date.now() } })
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

  splitAtTimes: (times, tracks) => {
    const { project } = get()
    const sorted = [...new Set(times.map((t) => round(t, 3)))].filter((t) => t > 0).sort((a, b) => a - b)
    if (!sorted.length) return
    const targetTracks = tracks ?? TRACK_IDS
    let clips: Clip[] = [...project.clips]
    let changed = 0
    for (const t of sorted) {
      const next: Clip[] = []
      for (const clip of clips) {
        const inTrack = targetTracks.includes(clip.track)
        const inside = t > clip.start + 0.02 && t < clip.start + clip.duration - 0.02
        if (!inTrack || !inside) {
          next.push(clip)
          continue
        }
        const offset = t - clip.start
        next.push({ ...clip, duration: round(offset, 3) })
        next.push({
          ...clip,
          id: uid('c'),
          start: t,
          duration: round(clip.duration - offset, 3),
          inPoint: round(clip.inPoint + offset, 3),
        })
        changed++
      }
      clips = next
    }
    if (!changed) return
    get().beginHistory()
    set({ project: { ...project, clips, updatedAt: Date.now() } })
  },

  deleteRange: (start, end, opts) => {
    const { selection } = get()
    const from = round(Math.max(0, Math.min(start, end)), 3)
    const to = round(Math.max(start, end), 3)
    if (to - from < 0.05) {
      get().toastMsg('삭제 구간이 너무 짧습니다', 'error')
      return
    }
    const tracks = opts?.tracks ?? TRACK_IDS
    const ripple = opts?.ripple ?? true
    const state = get()
    state.splitAtTimes([from, to], tracks)

    const current = get().project
    const keep: Clip[] = []
    let removed = 0
    for (const clip of current.clips) {
      const inTrack = tracks.includes(clip.track)
      const clipEnd = clip.start + clip.duration
      const covered = inTrack && clip.start >= from - 0.02 && clipEnd <= to + 0.02
      if (covered) {
        removed++
        continue
      }
      keep.push(clip)
    }
    const shift = ripple ? to - from : 0
    const shifted = keep.map((clip) =>
      ripple && clip.start >= to - 0.02 ? { ...clip, start: round(Math.max(0, clip.start - shift), 3) } : clip,
    )
    get().beginHistory()
    set({
      project: { ...current, clips: shifted, updatedAt: Date.now() },
      selection: shifted.some((c) => c.id === selection) ? selection : null,
    })
    get().toastMsg(
      `${from.toFixed(1)}~${to.toFixed(1)}초 ${removed}개 클립을 삭제했습니다${ripple ? ' (뒤 구간 당김)' : ''}`,
      'success',
    )
  },

  insertMediaAt: (mediaId, track, start, end) => {
    const { media, project, currentTime } = get()
    const asset = media.find((m) => m.id === mediaId)
    if (!asset) return
    if (!TRACK_META[track].accepts.includes(asset.kind)) {
      get().toastMsg(`${TRACK_META[track].label} 트랙에 올릴 수 없는 형식입니다`, 'error')
      return
    }
    const at = round(Math.max(0, start ?? currentTime), 3)
    const replaceEnd = end !== undefined ? round(Math.max(at + 0.15, end), 3) : undefined
    const natural = asset.kind === 'image' ? Math.max(1.2, replaceEnd ? replaceEnd - at : 4) : asset.duration || 4
    const duration = replaceEnd ? round(Math.max(0.2, Math.min(natural, replaceEnd - at)), 3) : round(Math.min(natural, 60), 3)

    if (replaceEnd) {
      get().splitAtTimes([at, replaceEnd], [track])
      const current = get().project
      const kept = current.clips.filter(
        (c) => !(c.track === track && c.start >= at - 0.02 && c.start + c.duration <= replaceEnd + 0.02),
      )
      const clip: Clip = {
        id: uid('c'),
        track,
        name: asset.name,
        mediaId: asset.id,
        start: at,
        duration,
        inPoint: 0,
        fit: 'cover',
        scale: 100,
        offsetX: 0,
        offsetY: 0,
        kenBurns: 'none',
        volume: 1,
        fadeIn: 0,
        fadeOut: 0,
        label: asset.name,
      }
      set({
        project: { ...current, clips: [...kept, clip], updatedAt: Date.now() },
        selection: clip.id,
      })
      get().toastMsg(`${at.toFixed(1)}~${replaceEnd.toFixed(1)}초 구간을 ${asset.name}(으)로 교체했습니다`, 'success')
      return
    }

    get().beginHistory()
    const clip: Clip = {
      id: uid('c'),
      track,
      name: asset.name,
      mediaId: asset.id,
      start: at,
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
    const pushed = project.clips.map((c) =>
      c.track === track && c.start >= at - 0.02 ? { ...c, start: round(c.start + duration, 3) } : c,
    )
    set({ project: { ...project, clips: [...pushed, clip], updatedAt: Date.now() }, selection: clip.id })
    get().toastMsg(`${at.toFixed(1)}초에 ${asset.name}을(를) 삽입했습니다`, 'success')
  },

  markRegen: (ids, payload) => {
    const { project } = get()
    if (!ids.length) return
    get().beginHistory()
    set({
      project: {
        ...project,
        clips: project.clips.map((c) => (ids.includes(c.id) ? { ...c, regen: payload } : c)),
        updatedAt: Date.now(),
      },
    })
  },

  clearRegen: (ids) => {
    const { project } = get()
    get().beginHistory()
    set({
      project: {
        ...project,
        clips: project.clips.map((c) => (ids.includes(c.id) ? { ...c, regen: undefined } : c)),
        updatedAt: Date.now(),
      },
    })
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
