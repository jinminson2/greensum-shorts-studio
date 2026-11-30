import { useMemo, useRef, useState } from 'react'
import { Loader2, Monitor, Upload, X } from 'lucide-react'
import { importFontFile, importLocalFont, localFontsSupported, pickLocalFonts } from '../lib/localFonts'

interface Props {
  open: boolean
  onClose: () => void
  onPick: (family: string) => void
}

interface PcFont {
  family: string
  fullName: string
  style: string
  blob: () => Promise<Blob>
}

export default function LocalFontModal({ open, onClose, onPick }: Props) {
  const [fonts, setFonts] = useState<PcFont[] | null>(null)
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const families = useMemo(() => {
    if (!fonts) return []
    const seen = new Set<string>()
    const out: PcFont[] = []
    for (const font of fonts) {
      if (seen.has(font.family)) continue
      seen.add(font.family)
      out.push(font)
    }
    const keyword = filter.trim().toLowerCase()
    return (keyword ? out.filter((f) => f.family.toLowerCase().includes(keyword)) : out).slice(0, 200)
  }, [fonts, filter])

  if (!open) return null

  const loadPcFonts = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const list = await pickLocalFonts()
      setFonts(list as unknown as PcFont[])
      setStatus(`PC에 설치된 폰트 ${new Set(list.map((f) => f.family)).size}종을 찾았습니다.`)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'PC 폰트를 불러오지 못했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const choose = async (font: PcFont) => {
    setBusy(true)
    try {
      const imported = await importLocalFont(font)
      onPick(imported.family)
      onClose()
    } catch {
      setStatus('이 폰트는 불러올 수 없습니다. 다른 폰트를 선택해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-[520px] overflow-hidden rounded-xl border border-studio-line2 bg-studio-panel shadow-[0_30px_80px_rgba(0,0,0,0.7)]">
        <div className="flex items-center justify-between border-b border-studio-line px-4 py-3">
          <h2 className="flex items-center gap-2 text-[13.5px] font-bold">
            <Monitor size={15} className="text-studio-green" /> 내 PC 폰트 불러오기
          </h2>
          <button className="btn-icon" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="space-y-2 px-4 py-3">
          <p className="text-[10.5px] leading-relaxed text-studio-dim">
            PC에 설치된 폰트를 그대로 자막에 쓸 수 있습니다. 불러온 폰트는 캔버스 미리보기와 내보내기
            영상에 똑같이 적용됩니다.
          </p>

          <div className="flex gap-2">
            <button className="btn flex-1" onClick={loadPcFonts} disabled={busy || !localFontsSupported()}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Monitor size={13} />}
              {fonts ? '목록 다시 불러오기' : 'PC 폰트 목록 보기'}
            </button>
            <button className="btn flex-1" onClick={() => fileRef.current?.click()}>
              <Upload size={13} /> 폰트 파일 올리기
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".ttf,.otf,.woff,.woff2"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                setBusy(true)
                try {
                  const font = await importFontFile(file)
                  onPick(font.family)
                  onClose()
                } catch {
                  setStatus('폰트 파일을 읽지 못했습니다. ttf/otf/woff2 파일인지 확인해 주세요.')
                } finally {
                  setBusy(false)
                }
              }}
            />
          </div>

          {!localFontsSupported() && (
            <p className="rounded-md border border-studio-amber/25 bg-studio-amber/[0.07] p-2 text-[10px] leading-relaxed text-[#f0d6a6]">
              이 브라우저는 PC 폰트 목록 API를 지원하지 않습니다. Chrome/Edge(Windows·Mac)에서 열거나
              폰트 파일(.ttf/.otf)을 직접 올려 주세요.
            </p>
          )}

          {status && <p className="text-[10.5px] leading-relaxed text-studio-dim">{status}</p>}

          {fonts && (
            <>
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="폰트 이름 검색 (예: 고딕, 명조, 산스)"
                className="field"
              />
              <div className="max-h-64 overflow-y-auto rounded-lg border border-studio-line bg-[#0b0e12] p-1.5">
                {families.length === 0 && <p className="p-2 text-[10.5px] text-studio-dim">검색 결과가 없습니다.</p>}
                {families.map((font) => (
                  <button
                    key={font.family}
                    className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left transition-colors hover:bg-[#1a2129]"
                    onClick={() => void choose(font)}
                  >
                    <span
                      className="truncate text-[12px]"
                      style={{ fontFamily: `"${font.family}", sans-serif` }}
                    >
                      {font.family}
                    </span>
                    <span className="shrink-0 text-[9px] text-studio-dim">{font.style}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
