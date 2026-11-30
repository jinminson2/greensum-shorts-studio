/**
 * 그린스크린(크로마키) 합성 — WebGL 프래그먼트 셰이더로 초록 배경을 투명하게 뺀다.
 * 같은 셰이더에서 밝기·대비·채도 보정까지 처리하므로 미리보기와 내보내기가 동일하다.
 */

let canvas: HTMLCanvasElement | null = null
let gl: WebGLRenderingContext | null = null
let texture: WebGLTexture | null = null
const loc: Record<string, WebGLUniformLocation | null> = {}

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2((aPos.x + 1.0) * 0.5, 1.0 - (aPos.y + 1.0) * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

const FRAG = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec3 uKey;
uniform float uTol;
uniform float uSoft;
uniform float uBright;
uniform float uContrast;
uniform float uSat;
uniform float uSharp;
uniform float uKeyOn;
uniform vec2 uTexel;

void main() {
  vec4 c = texture2D(uTex, vUv);
  float raw = length(c.rgb - uKey);
  float alpha = mix(1.0, smoothstep(uTol, uTol + uSoft, raw), uKeyOn);

  if (uSharp > 1.001) {
    vec3 blur = (
      texture2D(uTex, vUv + vec2(uTexel.x, 0.0)).rgb +
      texture2D(uTex, vUv - vec2(uTexel.x, 0.0)).rgb +
      texture2D(uTex, vUv + vec2(0.0, uTexel.y)).rgb +
      texture2D(uTex, vUv - vec2(0.0, uTexel.y)).rgb
    ) * 0.25;
    c.rgb = clamp(c.rgb + (c.rgb - blur) * (uSharp - 1.0), 0.0, 1.0);
  }
  // 초록 번짐(despill): 남는 영역의 과한 초록을 주변색으로 눌러 준다
  float spill = clamp(1.0 - alpha, 0.0, 1.0);
  float grey = (c.r + c.b) * 0.5;
  c.rgb = mix(c.rgb, vec3(c.r, grey, c.b), spill * 0.85);

  c.rgb = clamp((c.rgb - 0.5) * uContrast + 0.5, 0.0, 1.0);
  c.rgb *= uBright;
  float luma = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  c.rgb = mix(vec3(luma), c.rgb, uSat);
  gl_FragColor = vec4(clamp(c.rgb, 0.0, 1.0), alpha);
}
`

function init(): boolean {
  if (gl) return true
  try {
    const c = document.createElement('canvas')
    const context = c.getContext('webgl', { premultipliedAlpha: false, alpha: true })
    if (!context) return false
    const vs = context.createShader(context.VERTEX_SHADER)!
    context.shaderSource(vs, VERT)
    context.compileShader(vs)
    const fs = context.createShader(context.FRAGMENT_SHADER)!
    context.shaderSource(fs, FRAG)
    context.compileShader(fs)
    const prog = context.createProgram()!
    context.attachShader(prog, vs)
    context.attachShader(prog, fs)
    context.linkProgram(prog)
    if (!context.getProgramParameter(prog, context.LINK_STATUS)) return false

    context.useProgram(prog)
    const buffer = context.createBuffer()
    context.bindBuffer(context.ARRAY_BUFFER, buffer)
    context.bufferData(context.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), context.STATIC_DRAW)
    const aPos = context.getAttribLocation(prog, 'aPos')
    context.enableVertexAttribArray(aPos)
    context.vertexAttribPointer(aPos, 2, context.FLOAT, false, 0, 0)

    const tex = context.createTexture()
    context.bindTexture(context.TEXTURE_2D, tex)
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE)
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE)
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR)
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR)
    context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, 1)

    for (const name of ['uTex', 'uKey', 'uTol', 'uSoft', 'uBright', 'uContrast', 'uSat', 'uSharp', 'uKeyOn', 'uTexel']) {
      loc[name] = context.getUniformLocation(prog, name)
    }
    context.uniform1i(loc.uTex, 0)

    canvas = c
    gl = context
    texture = tex
    return true
  } catch {
    return false
  }
}

export interface KeyOptions {
  keyColor?: string
  /** 0~100 */
  tolerance?: number
  softness?: number
  brightness?: number
  contrast?: number
  saturation?: number
  /** 100 = 원본, 200 = 강한 샤프닝 */
  sharpness?: number
  /** false면 키잉 없이 보정/샤프닝만 적용 */
  keyEnabled?: boolean
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map((ch) => ch + ch).join('') : clean
  const n = parseInt(full || '00B140', 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/**
 * 소스를 키잉/보정해 WebGL 캔버스에 그린다. 실패하면 null(호출부는 원본을 그대로 그린다).
 */
export function renderKeyed(
  source: CanvasImageSource,
  width: number,
  height: number,
  options: KeyOptions,
): HTMLCanvasElement | null {
  if (!init() || !gl || !canvas || !texture) return null
  const ctx = gl
  try {
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    ctx.viewport(0, 0, width, height)
    ctx.clearColor(0, 0, 0, 0)
    ctx.clear(ctx.COLOR_BUFFER_BIT)
    ctx.bindTexture(ctx.TEXTURE_2D, texture)
    ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, source as TexImageSource)
    const [r, g, b] = hexToRgb(options.keyColor ?? '#00B140')
    ctx.uniform3f(loc.uKey, r, g, b)
    ctx.uniform1f(loc.uTol, Math.max(0.02, Math.min(0.9, (options.tolerance ?? 35) / 100)))
    ctx.uniform1f(loc.uSoft, Math.max(0.02, (options.softness ?? 12) / 100))
    ctx.uniform1f(loc.uBright, (options.brightness ?? 100) / 100)
    ctx.uniform1f(loc.uContrast, (options.contrast ?? 100) / 100)
    ctx.uniform1f(loc.uSat, (options.saturation ?? 100) / 100)
    ctx.uniform1f(loc.uSharp, Math.max(1, (options.sharpness ?? 100) / 100))
    ctx.uniform1f(loc.uKeyOn, options.keyEnabled === false ? 0 : 1)
    ctx.uniform2f(loc.uTexel, 1 / width, 1 / height)
    ctx.drawArrays(ctx.TRIANGLE_STRIP, 0, 4)
    return canvas
  } catch {
    return null
  }
}
