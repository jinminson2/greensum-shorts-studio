import { useEditor } from '../store'
import { kindOf, probeFile } from './media'
import type { MediaAsset } from '../types'

/** Reads dropped/picked files into the media bin (shared by the panel and the window drop zone). */
export async function ingestFiles(files: FileList | File[]): Promise<{ added: number; errors: string[] }> {
  const all = Array.from(files)
  const list = all.filter((f) => kindOf(f))
  const errors: string[] = []
  if (!list.length) {
    errors.push('영상(mp4·mov·webm), 이미지, 오디오(mp3·wav·m4a) 파일을 올려 주세요')
    return { added: 0, errors }
  }
  const assets: MediaAsset[] = []
  const blobs: Record<string, Blob> = {}
  for (const file of list) {
    try {
      const { asset, blob } = await probeFile(file)
      assets.push(asset)
      blobs[asset.id] = blob
    } catch (error) {
      errors.push(error instanceof Error ? error.message : `${file.name} 을(를) 읽지 못했습니다`)
    }
  }
  if (assets.length) await useEditor.getState().addMedia(assets, blobs)
  if (all.length > list.length) errors.push(`${all.length - list.length}개 파일은 지원하지 않는 형식이라 건너뛰었습니다`)
  return { added: assets.length, errors }
}
