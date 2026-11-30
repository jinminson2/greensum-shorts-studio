/* Minimal WebCodecs + MediaStreamTrackProcessor typings (not in TS's lib.dom yet). */

interface VideoEncoderConfig {
  codec: string
  width: number
  height: number
  bitrate?: number
  framerate?: number
  latencyMode?: 'quality' | 'realtime'
  avc?: { format?: 'annexb' | 'avc' }
  hardwareAcceleration?: 'no-preference' | 'prefer-hardware' | 'prefer-software'
}

interface EncodedVideoChunkMetadata {
  decoderConfig?: {
    codec: string
    description?: BufferSource
    codedWidth?: number
    codedHeight?: number
  }
  svc?: unknown
}

interface EncodedAudioChunkMetadata {
  decoderConfig?: {
    codec: string
    description?: BufferSource
    sampleRate?: number
    numberOfChannels?: number
  }
}

interface AudioEncoderConfig {
  codec: string
  sampleRate?: number
  numberOfChannels?: number
  bitrate?: number
}

declare class EncodedVideoChunk {
  readonly type: 'key' | 'delta'
  readonly timestamp: number
  readonly duration: number | null
  readonly byteLength: number
  copyTo(destination: BufferSource): void
}

declare class EncodedAudioChunk {
  readonly type: 'key' | 'delta'
  readonly timestamp: number
  readonly duration: number | null
  readonly byteLength: number
  copyTo(destination: BufferSource): void
}

declare class VideoEncoder {
  constructor(init: {
    output: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void
    error: (error: DOMException) => void
  })
  readonly state: 'unconfigured' | 'configured' | 'closed'
  readonly encodeQueueSize: number
  static isConfigSupported(config: VideoEncoderConfig): Promise<{ supported: boolean; config?: VideoEncoderConfig }>
  configure(config: VideoEncoderConfig): void
  encode(frame: VideoFrame, options?: { keyFrame?: boolean }): void
  flush(): Promise<void>
  reset(): void
  close(): void
}

declare class AudioEncoder {
  constructor(init: {
    output: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void
    error: (error: DOMException) => void
  })
  readonly state: 'unconfigured' | 'configured' | 'closed'
  readonly encodeQueueSize: number
  static isConfigSupported(config: AudioEncoderConfig): Promise<{ supported: boolean; config?: AudioEncoderConfig }>
  configure(config: AudioEncoderConfig): void
  encode(data: AudioData): void
  flush(): Promise<void>
  reset(): void
  close(): void
}

interface AudioDataInit {
  format: 'u8' | 's16' | 's32' | 'f32' | 'u8-planar' | 's16-planar' | 's32-planar' | 'f32-planar'
  sampleRate: number
  numberOfFrames: number
  numberOfChannels: number
  timestamp: number
  data: BufferSource
}

declare class AudioData {
  constructor(init: AudioDataInit)
  readonly format: string
  readonly sampleRate: number
  readonly numberOfFrames: number
  readonly numberOfChannels: number
  readonly duration: number
  readonly timestamp: number
  close(): void
}

interface VideoFrameInit {
  timestamp: number
  duration?: number
  alpha?: 'keep' | 'discard'
}

declare class VideoFrame {
  constructor(source: CanvasImageSource, init: VideoFrameInit)
  readonly timestamp: number
  readonly duration: number | null
  readonly codedWidth: number
  readonly codedHeight: number
  close(): void
}

declare class MediaStreamTrackProcessor<T = AudioData> {
  constructor(init: { track: MediaStreamTrack; maxBufferSize?: number })
  readonly readable: ReadableStream<T>
}
