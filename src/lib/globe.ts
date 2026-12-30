import { RAD, merc, type Camera } from './camera'
import { STRIDE, type Fill, type Lines } from './mesh'

/**
 * Dibujo del mapa. Las posiciones geográficas se guardan una vez en la tarjeta gráfica, que las proyecta
 * en cada fotograma: girar o acercar el mapa no obliga a recalcular contornos.
 */
export type Rgba = [number, number, number, number]
const parsed = new Map<string, Rgba>()
let probe: CanvasRenderingContext2D | null
/** Color CSS a componentes de 0 a 1. */
export function rgba(css: string): Rgba {
  let c = parsed.get(css)
  if (!c) {
    probe ??= document.createElement('canvas').getContext('2d')!
    probe.fillStyle = '#000'; probe.fillStyle = css
    const s = probe.fillStyle as string
    c = s[0] === '#' ? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255).concat(1) as Rgba : (s.match(/[\d.]+/g) ?? []).map((n, i) => (i < 3 ? +n / 255 : +n)) as Rgba
    parsed.set(css, c)
  }
  return c
}
export interface LineStyle { color: string; width: number; alpha?: number; dash?: [on: number, off: number]; /** Clase máxima que se dibuja. */ max?: number }
export interface FillStyle { color?: string; /** Un color por clase, en lugar de uno solo. */ palette?: string[]; alpha?: number; /** Solo estos elementos. */ items?: Set<number> }
/** Rejilla de una imagen: posiciones relativas al origen, en radianes, y coordenadas de textura. */
export interface Patch { data: Float32Array<ArrayBuffer>; index: Uint16Array<ArrayBuffer> }

const PROJECT = `#version 300 es
precision highp float;
uniform vec4 d; uniform vec4 v; uniform vec2 half_; uniform float flat_;
vec3 project(vec2 a){
  float dl=(a.x+d.x)+d.y, dp=(a.y+d.z)+d.w;
  if(flat_>.5){ dp=clamp(v.x+dp,-1.569,1.569)-v.x; float t=sin(dp*.5)/cos(v.x+dp*.5); return vec3(dl, log((1.+t)/(1.-t)), 1.); }
  float c=cos(v.x+dp), s=sin(dl*.5), q=2.*s*s;
  return vec3(c*sin(dl), sin(dp)+v.y*c*q, cos(dp)-v.z*c*q);
}`
// El borde del globo se suaviza por distancia al centro; lo que queda detrás se descarta.
const EDGE = `#version 300 es
precision highp float;
uniform vec4 v; uniform vec2 half_; uniform float flat_; out vec4 o;
float edge(){ return flat_>.5 ? 1. : clamp(v.w-length(gl_FragCoord.xy-half_)+.5,0.,1.); }`
const SHADERS = {
  fill: [`${PROJECT} in vec2 a; in float k; uniform vec4 pal[8]; out vec4 c; out float f; void main(){ vec3 p=project(a); f=p.z; c=pal[int(k)]; gl_Position=vec4(p.xy*v.w/half_,0.,1.); }`,
    `${EDGE} in vec4 c; in float f; void main(){ if(f<0.) discard; o=c*edge(); }`],
  line: [`${PROJECT} in vec4 a; in float k; uniform float w; out float f; out float s; void main(){ vec3 p=project(a.xy), q=project(a.zw); vec2 A=p.xy*v.w, B=q.xy*v.w, e=B-A; float l=length(e); e=l>1e-6?e/l:vec2(1.,0.);
    float t=float(gl_VertexID>>1), n=float(gl_VertexID&1)*2.-1.; vec2 P=mix(A,B,t)+e*(t*2.-1.)*w*.35+vec2(-e.y,e.x)*n*w*.5; f=mix(p.z,q.z,t); s=k*v.w+l*t; gl_Position=vec4(P/half_,0.,1.); }`,
    `${EDGE} in float f; in float s; uniform vec4 color; uniform vec2 dash; void main(){ if(f<0.||(dash.y>0.&&mod(s,dash.x+dash.y)>dash.x)) discard; o=color*edge(); }`],
  image: [`${PROJECT} in vec4 a; uniform vec3 uv; out vec2 t; out float f; void main(){ vec3 p=project(a.xy); f=p.z; t=uv.xy+a.zw*uv.z; gl_Position=vec4(p.xy*v.w/half_,0.,1.); }`,
    `${EDGE} in vec2 t; in float f; uniform sampler2D img; uniform float alpha; void main(){ if(f<0.) discard; o=texture(img,t)*alpha*edge(); }`],
  disc: [`#version 300 es
    void main(){ gl_Position=vec4(vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.,0.,1.); }`, `${EDGE} uniform vec4 color; void main(){ o=color*edge(); }`],
  sprite: [`#version 300 es
    precision highp float; in vec4 a; uniform vec2 size; uniform float px; out vec2 t; void main(){ t=a.zw/px; gl_Position=vec4(a.x/size.x*2.-1.,1.-a.y/size.y*2.,0.,1.); }`,
    `#version 300 es
    precision highp float; in vec2 t; uniform sampler2D img; out vec4 o; void main(){ o=texture(img,t); }`],
} as const
interface Program { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }
interface Sprite { page: number; x: number; y: number; w: number; h: number }
type Paint = (g: CanvasRenderingContext2D) => void
const PAGE = 2048

/** Diferencia de ángulos partida en dos números de precisión simple: sin ella, el mapa temblaría de cerca. */
const parts = (x: number) => { const a = Math.fround(x); return [a, x - a] }

export class Globe {
  readonly canvas: HTMLCanvasElement
  /** Sin tarjeta gráfica compatible se dibuja de forma más sencilla, sin imágenes de satélite. */
  gl: WebGL2RenderingContext | null
  private g2: CanvasRenderingContext2D | null = null
  private programs!: Record<keyof typeof SHADERS, Program>
  private kept = new Map<object, { vao: WebGLVertexArrayObject; buffers: WebGLBuffer[] }>()
  private cam!: Camera
  private px = 1
  /** Densidad con la que se pintan los rótulos; no cambia aunque se reduzca la calidad del fondo. */
  private ink = 1
  private ref = 0
  /** Cambia si el navegador pierde la tarjeta gráfica: las texturas guardadas dejan de valer. */
  era = 0
  constructor(canvas: HTMLCanvasElement, onRestore: () => void) {
    this.canvas = canvas
    this.gl = canvas.getContext('webgl2', { alpha: true, antialias: true, stencil: true, depth: false, powerPreference: 'high-performance' })
    if (this.gl) {
      this.setup()
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.era++ })
      canvas.addEventListener('webglcontextrestored', () => { this.era++; this.setup(); onRestore() })
    } else this.g2 = canvas.getContext('2d')
  }
  private setup() {
    const gl = this.gl!
    this.kept.clear(); this.sprites.clear(); this.pages = []; this.shelf = { page: 0, x: 0, y: 0, h: 0 }; this.batch = [[], []]
    this.programs = Object.fromEntries(Object.entries(SHADERS).map(([name, codes]) => {
      const p = gl.createProgram()!
      codes.forEach((code, i) => { const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER)!; gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(p, s) })
      gl.bindAttribLocation(p, 0, 'a'); gl.bindAttribLocation(p, 1, 'k'); gl.linkProgram(p)
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) console.error(name, gl.getProgramInfoLog(p))
      const u: Program['u'] = {}
      for (let i = 0; i < (gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) ?? 0); i++) { const n = gl.getActiveUniform(p, i)!.name; u[n.replace('[0]', '')] = gl.getUniformLocation(p, n) }
      return [name, { p, u }]
    })) as typeof this.programs
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  }

  begin(cam: Camera, sea: string, dpr: number, quality = 1) {
    if (this.ink !== dpr) { this.forget(); this.ink = dpr }
    this.cam = cam; dpr *= quality; this.px = dpr
    const w = Math.max(1, Math.round(cam.w * dpr)), h = Math.max(1, Math.round(cam.h * dpr))
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h }
    const { gl, g2 } = this
    if (g2) {
      g2.setTransform(dpr, 0, 0, dpr, 0, 0); g2.clearRect(0, 0, cam.w, cam.h); g2.fillStyle = sea
      g2.beginPath(); if (cam.flat) g2.rect(0, 0, cam.w, cam.h); else g2.arc(cam.w / 2, cam.h / 2, cam.k, 0, 7); g2.fill()
      return
    }
    gl!.viewport(0, 0, w, h); gl!.clearColor(0, 0, 0, 0); gl!.clearStencil(0); gl!.clear(gl!.COLOR_BUFFER_BIT | gl!.STENCIL_BUFFER_BIT); this.ref = 0
    const u = this.use('disc')
    gl!.bindVertexArray(null); this.color(u.color, sea, 1); gl!.drawArrays(gl!.TRIANGLES, 0, 3)
  }
  private use(name: keyof typeof SHADERS) {
    const gl = this.gl!, { p, u } = this.programs[name], c = this.cam
    gl.useProgram(p)
    if (u.v) gl.uniform4f(u.v, c.lat * RAD, Math.sin(c.lat * RAD), Math.cos(c.lat * RAD), c.k * this.px)
    if (u.half_) gl.uniform2f(u.half_, this.canvas.width / 2, this.canvas.height / 2)
    if (u.flat_) gl.uniform1f(u.flat_, +c.flat)
    return u
  }
  private color(at: WebGLUniformLocation | null, css: string, alpha: number) { const [r, g, b, a] = rgba(css), m = a * alpha; this.gl!.uniform4f(at, r * m, g * m, b * m, m) }
  private shift(at: WebGLUniformLocation | null, lon: number, lat: number, copy = 0) {
    let dl = lon - this.cam.lon
    if (!this.cam.flat) dl = ((((dl + 180) % 360) + 360) % 360) - 180
    const [a, b] = parts(dl * RAD + copy * 2 * Math.PI), [c, d] = parts((lat - this.cam.lat) * RAD)
    this.gl!.uniform4f(at, a, b, c, d)
  }
  private seen(groups: Float64Array, i: number, copy: number) {
    const c = this.cam
    if (!c.flat) return groups[i + 7] <= -0.99 || groups[i + 4] * c.here[0] + groups[i + 5] * c.here[1] + groups[i + 6] * c.here[2] >= c.cosR * groups[i + 7] - c.sinR * groups[i + 8]
    const lat = groups[i + 10], m0 = merc(c.lat)
    return (Math.abs(groups[i + 9] + copy * 2 * Math.PI - c.lon * RAD) - groups[i + 11]) * c.k <= c.w / 2 + 20
      && (merc((lat - groups[i + 12]) / RAD) - m0) * c.k <= c.h / 2 + 20 && (m0 - merc((lat + groups[i + 12]) / RAD)) * c.k <= c.h / 2 + 20
  }
  /** Tramos seguidos de grupos a la vista, unidos para pedir pocos dibujos. */
  private runs(groups: Float64Array, copy: number, keep: (item: number, cls: number) => boolean): [number, number][] {
    const out: [number, number][] = []
    for (let i = 0; i < groups.length; i += STRIDE) {
      if (!keep(groups[i + 2], groups[i + 3]) || !this.seen(groups, i, copy)) continue
      const start = groups[i], count = groups[i + 1], last = out[out.length - 1]
      if (last && last[0] + last[1] === start) last[1] += count; else out.push([start, count])
    }
    return out
  }
  private copies() { return this.cam.flat ? [-1, 0, 1] : [0] }
  private keep(key: object, make: (gl: WebGL2RenderingContext) => WebGLBuffer[]) {
    let x = this.kept.get(key)
    if (x) { this.kept.delete(key); this.kept.set(key, x) } // la usada más recientemente, al final
    else {
      const gl = this.gl!, vao = gl.createVertexArray()!
      gl.bindVertexArray(vao); x = { vao, buffers: make(gl) }; this.kept.set(key, x)
      if (this.kept.size > 2500) for (const [k, old] of [...this.kept].slice(0, 300)) { gl.deleteVertexArray(old.vao); old.buffers.forEach((b) => gl.deleteBuffer(b)); this.kept.delete(k) }
    }
    return x
  }
  private buffer(data: AllowSharedBufferSource, target?: number) { const gl = this.gl!, b = gl.createBuffer()!; target ??= gl.ARRAY_BUFFER; gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b }
  /** Recuerda lo pintado para que un trazo transparente no se oscurezca donde se cruza consigo mismo. */
  private once(on: boolean) {
    const gl = this.gl!
    if (!on) { gl.disable(gl.STENCIL_TEST); return }
    if (this.ref === 255) { gl.clear(gl.STENCIL_BUFFER_BIT); this.ref = 0 }
    gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.NOTEQUAL, ++this.ref, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE)
  }

  fill(f: Fill, { color = '#000', palette, alpha = 1, items }: FillStyle) {
    if (!f.index.length || alpha <= 0) return
    const { gl } = this, keep = (item: number) => !items || items.has(item)
    if (!gl) return this.softFill(f, palette ?? [color], alpha, keep)
    let u: Program['u'] | null = null
    for (const copy of this.copies()) {
      const runs = this.runs(f.groups, copy, keep)
      if (!runs.length) continue
      if (!u) {
        u = this.use('fill')
        const colors = new Float32Array(32)
        for (let i = 0; i < 8; i++) { const [r, g, b, a] = rgba(palette ? palette[i] ?? palette[0] : color), m = a * alpha; colors.set([r * m, g * m, b * m, m], i * 4) }
        gl.uniform4fv(u.pal, colors)
        gl.bindVertexArray(this.keep(f, () => {
          const list = [this.buffer(f.verts)]
          gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
          list.push(this.buffer(f.cls)); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.UNSIGNED_BYTE, false, 0, 0)
          list.push(this.buffer(f.index, gl.ELEMENT_ARRAY_BUFFER))
          return list
        }).vao)
      }
      this.shift(u.d, f.origin[0], f.origin[1], copy)
      for (const [start, count] of runs) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, start * 4)
    }
  }
  line(l: Lines, { color, width, alpha = 1, dash, max = Infinity }: LineStyle) {
    if (!l.segs.length || alpha <= 0) return
    const { gl } = this, keep = (_: number, cls: number) => cls <= max
    if (!gl) return this.softLine(l, color, width, alpha, dash, keep)
    let u: Program['u'] | null = null, buffer: WebGLBuffer | null = null
    for (const copy of this.copies()) {
      const runs = this.runs(l.groups, copy, keep)
      if (!runs.length) continue
      if (!u) {
        u = this.use('line')
        this.color(u.color, color, alpha); gl.uniform1f(u.w, width * this.px); gl.uniform2f(u.dash, (dash?.[0] ?? 0) * this.px, (dash?.[1] ?? 0) * this.px)
        const x = this.keep(l, () => { const b = this.buffer(l.segs); for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1) } return [b] })
        gl.bindVertexArray(x.vao); buffer = x.buffers[0]; gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        this.once(alpha * rgba(color)[3] < 0.99)
      }
      this.shift(u.d, l.origin[0], l.origin[1], copy)
      for (const [start, count] of runs) {
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, start * 20); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, start * 20 + 16)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count)
      }
    }
    if (u) this.once(false)
  }

  /* ---------- Imágenes ---------- */
  texture(img: TexImageSource) {
    const gl = this.gl!, tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    return tex
  }
  drop(tex: WebGLTexture) { this.gl?.deleteTexture(tex) }
  /** Dibuja imágenes seguidas. `lon` y `lat` son el origen de cada rejilla; `uv`, la parte de la imagen que se usa. */
  images(list: { patch: Patch; tex: WebGLTexture; lon: number; lat: number; uv?: [number, number, number] }[], alpha = 1, repeat = false) {
    const { gl } = this
    if (!gl || !list.length || alpha <= 0) return
    const u = this.use('image')
    gl.uniform1i(u.img, 0); gl.uniform1f(u.alpha, alpha)
    for (const x of list) {
      gl.bindTexture(gl.TEXTURE_2D, x.tex)
      gl.bindVertexArray(this.keep(x.patch, () => { const b = [this.buffer(x.patch.data)]; gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); b.push(this.buffer(x.patch.index, gl.ELEMENT_ARRAY_BUFFER)); return b }).vao)
      gl.uniform3f(u.uv, ...(x.uv ?? [0, 0, 1]))
      for (const copy of repeat ? this.copies() : [0]) { this.shift(u.d, x.lon, x.lat, copy); gl.drawElements(gl.TRIANGLES, x.patch.index.length, gl.UNSIGNED_SHORT, 0) }
    }
  }

  /* ---------- Rótulos y símbolos: se pintan una vez y se reutilizan como imágenes pequeñas ---------- */
  private sprites = new Map<string, Sprite>()
  private pages: WebGLTexture[] = []
  private shelf = { page: 0, x: 0, y: 0, h: 0 }
  private batch: number[][] = [[], []]
  private pad: CanvasRenderingContext2D | null = null
  /** Tiempo límite para preparar rótulos nuevos en este fotograma; los que no quepan salen en el siguiente. */
  until = Infinity
  late = false
  sprite(key: string, x: number, y: number, w: number, h: number, paint: Paint) {
    const { gl, g2 } = this
    if (g2) { g2.save(); g2.translate(x, y); paint(g2); g2.restore(); return true }
    let s = this.sprites.get(key)
    if (!s || (s.page !== this.shelf.page && performance.now() < this.until)) {
      if (!s && performance.now() > this.until) { this.late = true; return false }
      s = this.bake(key, w, h, paint)
    }
    const q = this.px, x0 = Math.round((x - w / 2) * q) / q, y0 = Math.round((y - h / 2) * q) / q, x1 = x0 + s.w / this.ink, y1 = y0 + s.h / this.ink
    this.batch[s.page].push(x0, y0, s.x, s.y, x1, y0, s.x + s.w, s.y, x0, y1, s.x, s.y + s.h, x1, y0, s.x + s.w, s.y, x1, y1, s.x + s.w, s.y + s.h, x0, y1, s.x, s.y + s.h)
    void gl
    return true
  }
  private bake(key: string, w: number, h: number, paint: Paint): Sprite {
    const gl = this.gl!, W = Math.min(PAGE, Math.ceil(w * this.ink)), H = Math.ceil(h * this.ink), at = this.shelf
    if (at.x + W > PAGE) { at.x = 0; at.y += at.h + 1; at.h = 0 }
    if (at.y + H > PAGE) {
      // Página llena: se sigue en la otra, y lo que aún se use de esta se irá copiando.
      this.flush()
      at.page = 1 - at.page; at.x = at.y = at.h = 0
      for (const [k, s] of this.sprites) if (s.page === at.page) this.sprites.delete(k)
    }
    if (!this.pages[at.page]) {
      const t = this.pages[at.page] = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, PAGE, PAGE)
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    }
    const g = this.pad ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    if (g.canvas.width < W || g.canvas.height < H) { g.canvas.width = Math.max(g.canvas.width, W, 512); g.canvas.height = Math.max(g.canvas.height, H, 96) }
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.setTransform(this.ink, 0, 0, this.ink, W / 2, H / 2); paint(g)
    gl.bindTexture(gl.TEXTURE_2D, this.pages[at.page])
    gl.texSubImage2D(gl.TEXTURE_2D, 0, at.x, at.y, gl.RGBA, gl.UNSIGNED_BYTE, g.getImageData(0, 0, W, H))
    const s: Sprite = { page: at.page, x: at.x, y: at.y, w: W, h: H }
    at.x += W + 1; at.h = Math.max(at.h, H)
    this.sprites.set(key, s)
    return s
  }
  private quads: { vao: WebGLVertexArrayObject; b: WebGLBuffer; era: number } | null = null
  /** Envía los símbolos acumulados. Hay que llamarla al terminar, o antes de dibujar algo por encima. */
  flush() {
    const { gl } = this
    if (!gl || !(this.batch[0].length + this.batch[1].length)) return
    if (this.quads?.era !== this.era) { const vao = gl.createVertexArray()!, b = gl.createBuffer()!; gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); this.quads = { vao, b, era: this.era } }
    const u = this.use('sprite')
    gl.uniform2f(u.size, this.canvas.width / this.px, this.canvas.height / this.px); gl.uniform1f(u.px, PAGE); gl.uniform1i(u.img, 0)
    gl.bindVertexArray(this.quads!.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.quads!.b)
    this.batch.forEach((list, i) => {
      if (!list.length) return
      gl.bindTexture(gl.TEXTURE_2D, this.pages[i]); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list), gl.STREAM_DRAW); gl.drawArrays(gl.TRIANGLES, 0, list.length / 4)
      list.length = 0
    })
  }
  /** Olvida los rótulos pintados, por ejemplo cuando termina de cargar la letra. */
  forget() { this.sprites.clear(); this.shelf = { page: 0, x: 0, y: 0, h: 0 }; this.batch = [[], []] }
  /** Libera la copia en la tarjeta gráfica de una malla que ya no se va a usar. */
  discard(key: object | undefined) {
    const x = key && this.kept.get(key)
    if (x) { this.gl!.deleteVertexArray(x.vao); x.buffers.forEach((b) => this.gl!.deleteBuffer(b)); this.kept.delete(key) }
  }
  destroy() { this.forget(); setTimeout(() => { if (!this.canvas.isConnected) this.gl?.getExtension('WEBGL_lose_context')?.loseContext() }) }

  /* ---------- Sin tarjeta gráfica ---------- */
  private softFill(f: Fill, palette: string[], alpha: number, keep: (i: number) => boolean) {
    const g = this.g2!, c = this.cam, deg = 1 / RAD
    g.globalAlpha = alpha
    const byColor = new Map<string, Path2D>()
    for (let i = 0; i < f.groups.length; i += STRIDE) {
      if (!keep(f.groups[i + 2]) || ![-1, 0, 1].some((copy) => (c.flat || !copy) && this.seen(f.groups, i, copy))) continue
      const color = palette[f.groups[i + 3]] ?? palette[0], path = byColor.get(color) ?? new Path2D()
      byColor.set(color, path)
      for (let j = f.groups[i]; j < f.groups[i] + f.groups[i + 1]; j += 3) {
        const p = [0, 1, 2].map((q) => c.project([f.verts[f.index[j + q] * 2] * deg + f.origin[0], f.verts[f.index[j + q] * 2 + 1] * deg + f.origin[1]]))
        if (p.some((x) => !x) || (c.flat && Math.max(...p.map((x) => x![0])) - Math.min(...p.map((x) => x![0])) > Math.PI * c.k)) continue
        path.moveTo(...p[0]!); path.lineTo(...p[1]!); path.lineTo(...p[2]!); path.closePath()
      }
    }
    for (const [color, path] of byColor) { g.fillStyle = color; g.fill(path) }
    g.globalAlpha = 1
  }
  private softLine(l: Lines, color: string, width: number, alpha: number, dash: [number, number] | undefined, keep: (i: number, c: number) => boolean) {
    const g = this.g2!, c = this.cam, deg = 1 / RAD, [ox, oy] = l.origin
    g.beginPath()
    for (let i = 0; i < l.groups.length; i += STRIDE) if (keep(0, l.groups[i + 3]) && [-1, 0, 1].some((copy) => (c.flat || !copy) && this.seen(l.groups, i, copy))) for (let j = l.groups[i]; j < l.groups[i] + l.groups[i + 1]; j++) {
      const o = j * 5, a = c.project([l.segs[o] * deg + ox, l.segs[o + 1] * deg + oy]), b = c.project([l.segs[o + 2] * deg + ox, l.segs[o + 3] * deg + oy])
      if (a && b && Math.abs(a[0] - b[0]) < Math.PI * c.k) { g.moveTo(...a); g.lineTo(...b) }
    }
    g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.setLineDash(dash ?? []); g.stroke(); g.setLineDash([]); g.globalAlpha = 1
  }
}
