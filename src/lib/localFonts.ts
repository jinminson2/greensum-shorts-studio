/**
 * 내 PC 폰트 불러오기.
 *  - Chrome/Edge(Windows/Mac): Local Font Access API(window.queryLocalFonts)
 *  - 그 외: .ttf/.otf/.woff2 파일 업로드 → FontFace API
 * 등록한 폰트는 IndexedDB에 보관해 다음에 열어도 그대로 쓸 수 있습니다(캔버스/내보내기 동일 적용).
 */
import { idb } from './db'

export interface CustomFont {
  family: string
  label: string
  source: 'local' | 'file'
}

const LIST_KEY = 'greensum.customFonts'

interface FontDataLike {
  family: string
  fullName: string
  style: string
  blob(): Promise<Blob>
}

interface QueryLocalFontsWindow {
  queryLocalFonts?: (options?: { postscriptNames?: string[] }) => Promise<FontDataLike[]>
}

export function localFontsSupported(): boolean {
  return typeof (window as unknown as QueryLocalFontsWindow).queryLocalFonts === 'function'
}

export function listCustomFonts(): CustomFont[] {
  try {
    const raw = localStorage.getItem(LIST_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as CustomFont[]
    return Array.isArray(parsed) ? parsed.filter((f) => f && f.family) : []
  } catch {
    return []
  }
}

function saveList(fonts: CustomFont[]): void {
  try {
    localStorage.setItem(LIST_KEY, JSON.stringify(fonts))
  } catch {
    /* private mode */
  }
}

async function registerFace(family: string, blob: Blob): Promise<void> {
  const buffer = await blob.arrayBuffer()
  const face = new FontFace(family, buffer)
  await face.load()
  document.fonts.add(face)
  window.dispatchEvent(new Event('studio:redraw'))
}

function addToList(font: CustomFont): void {
  const list = listCustomFonts().filter((f) => f.family !== font.family)
  list.push(font)
  saveList(list)
}

/** 선택한 PC 폰트를 앱에 등록하고 목록에 추가 */
export async function importLocalFont(fontData: FontDataLike): Promise<CustomFont> {
  const family = fontData.family
  const blob = await fontData.blob()
  await registerFace(family, blob)
  await idb.setMeta(`font:${family}`, blob).catch(() => undefined)
  const font: CustomFont = { family, label: `${family} (내 PC)`, source: 'local' }
  addToList(font)
  return font
}

export async function pickLocalFonts(): Promise<FontDataLike[]> {
  const api = (window as unknown as QueryLocalFontsWindow).queryLocalFonts
  if (!api) throw new Error('이 브라우저는 PC 폰트 불러오기를 지원하지 않습니다. Chrome/Edge에서 사용해 주세요.')
  const fonts = await api()
  return fonts
}

/** .ttf/.otf/.woff/.woff2 파일을 등록 */
export async function importFontFile(file: File): Promise<CustomFont> {
  const base = file.name.replace(/\.(ttf|otf|woff2?|TTF|OTF|WOFF2?)$/, '')
  const family = base.replace(/[^\w가-힣\s-]/g, ' ').trim() || '내 폰트'
  await registerFace(family, file)
  await idb.setMeta(`font:${family}`, file).catch(() => undefined)
  const font: CustomFont = { family, label: `${family} (업로드)`, source: 'file' }
  addToList(font)
  return font
}

/** 앱 시작 시 이전에 등록한 폰트를 다시 붙인다. */
export async function restoreCustomFonts(): Promise<CustomFont[]> {
  const list = listCustomFonts()
  const alive: CustomFont[] = []
  for (const font of list) {
    try {
      const blob = await idb.getMeta<Blob>(`font:${font.family}`)
      if (!blob) continue
      await registerFace(font.family, blob)
      alive.push(font)
    } catch {
      /* skip broken entry */
    }
  }
  if (alive.length !== list.length) saveList(alive)
  return alive
}
