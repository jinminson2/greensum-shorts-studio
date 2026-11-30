import type { Clip, Project } from '../types'
import type { MediaElement } from './media'

export interface ExportOptions {
  project: Project
  elementFor: (clip: Clip) => MediaElement | null
  canvas: HTMLCanvasElement
  fps: number
  bitrate: number
  onProgress: (progress: number, elapsed: number, note?: string) => void
  signal: AbortSignal
  drawFrame: (ctx: CanvasRenderingContext2D, time: number) => void
}

export interface ExportResult {
  blob: Blob
  mimeType: string
  extension: 'mp4' | 'webm'
  duration: number
  /** which engine produced the file, shown in the UI */
  engine: 'webcodecs' | 'mediarecorder'
}
