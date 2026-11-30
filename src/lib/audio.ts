/**
 * Web Audio graph for preview + export.
 * Every media element's sound is routed through a GainNode so clip volume / fades
 * and the export mix are controlled in one place.
 */
let ctx: AudioContext | null = null
let exportDest: MediaStreamAudioDestinationNode | null = null
const exportGains = new Map<GainNode, MediaStreamAudioDestinationNode>()
const sources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>()
const gains = new WeakMap<HTMLMediaElement, GainNode>()

export function getAudioContext(): AudioContext {
  if (!ctx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    ctx = new Ctor!()
  }
  return ctx
}

export async function resumeAudio(): Promise<void> {
  const c = getAudioContext()
  if (c.state === 'suspended') await c.resume().catch(() => undefined)
}

export function getGain(el: HTMLMediaElement): GainNode {
  const existing = gains.get(el)
  if (existing) return existing
  const c = getAudioContext()
  let src = sources.get(el)
  if (!src) {
    src = c.createMediaElementSource(el)
    sources.set(el, src)
  }
  const gain = c.createGain()
  gain.gain.value = 0
  src.connect(gain)
  gain.connect(c.destination)
  gains.set(el, gain)
  return gain
}

export function setElementGain(el: HTMLMediaElement, value: number): void {
  const gain = gains.get(el)
  if (!gain) return
  gain.gain.value = Math.max(0, value)
}

export function hasGain(el: HTMLMediaElement): boolean {
  return gains.has(el)
}

export function startExportMix(): MediaStreamAudioDestinationNode {
  const c = getAudioContext()
  stopExportMix()
  exportDest = c.createMediaStreamDestination()
  return exportDest
}

export function connectGainToExport(el: HTMLMediaElement): void {
  if (!exportDest) return
  const gain = getGain(el)
  try {
    gain.connect(exportDest)
    exportGains.set(gain, exportDest)
  } catch {
    /* already connected */
  }
}

export function stopExportMix(): void {
  for (const [gain, dest] of exportGains) {
    try {
      gain.disconnect(dest)
    } catch {
      /* already disconnected */
    }
  }
  exportGains.clear()
  exportDest = null
}

export function audioContextState(): string {
  return ctx?.state ?? 'closed'
}
