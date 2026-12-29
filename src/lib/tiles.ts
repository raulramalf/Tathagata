import type { Pt } from './gestures'

/**
 * Teselas de imagen (satélite, relieve, calles) sobre el globo o el mapa plano.
 * Son lo único que se pide a internet; sin conexión se sigue viendo el mapa propio debajo.
 */
export interface Source { url: (z: number, x: number, y: number) => string; max: number; credit: string; link: string; relief?: boolean }
export const SOURCES = {
  satelite: { url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`, max: 18, credit: 'Imágenes: Esri, Maxar, Earthstar Geographics', link: 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9' },
  relieve: { url: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`, max: 14, relief: true, credit: 'Relieve: Terrain Tiles (Mapzen, SRTM, GMTED, ETOPO1)', link: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md' },
  calles: { url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`, max: 19, credit: '© colaboradores de OpenStreetMap', link: 'https://www.openstreetmap.org/copyright' },
  vias: { url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/${z}/${y}/${x}`, max: 18, credit: '', link: '' },
  rotulos: { url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`, max: 18, credit: '', link: '' },
} satisfies Record<string, Source>
export type Layer = keyof typeof SOURCES

export interface View { lon: number; lat: number; k: number; w: number; h: number; dpr: number; flat: boolean; locate: (p: Pt) => Pt | null }
interface Tile { img?: HTMLImageElement | HTMLCanvasElement; tex?: WebGLTexture; failed?: number; used: number }

const RAD = Math.PI / 180, LIMIT = 420
const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2))
export const tileX = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z
export const tileY = (lat: number, z: number) => (0.5 - merc(Math.max(-85.0511, Math.min(85.0511, lat))) / (2 * Math.PI)) * 2 ** z
export const tileLat = (y: number, z: number) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) / RAD

/** Nivel cuyas teselas se ven a tamaño natural con el aumento actual. */
export function tileZoom(v: Pick<View, 'lat' | 'k' | 'flat'>, max = 19) {
  return Math.max(1, Math.min(max, Math.round(Math.log2((2 * Math.PI * v.k * (v.flat ? 1 : Math.max(0.1, Math.cos(v.lat * RAD)))) / 256))))
}

/* ---------- Relieve ---------- */

const STEPS: [number, number, number, number][] = [[0, 172, 208, 165], [200, 200, 219, 170], [500, 233, 229, 178], [1000, 226, 200, 145], [2000, 196, 155, 107], [3000, 166, 124, 92], [4500, 190, 178, 170], [6000, 245, 245, 247]]
export const RELIEF_LEGEND = STEPS.map(([m, r, g, b]) => ({ m, color: `rgb(${r},${g},${b})` }))
/** Convierte la altitud codificada en colores por altura con sombreado de laderas. */
function shadeRelief(img: HTMLImageElement, z: number, y: number) {
  const n = 256, c = document.createElement('canvas')
  c.width = c.height = n
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0)
  const data = g.getImageData(0, 0, n, n), px = data.data, high = new Float32Array(n * n)
  for (let i = 0; i < n * n; i++) high[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768
  const metres = (40075016 * Math.cos(tileLat(y + 0.5, z) * RAD)) / (n * 2 ** z)
  const boost = 1.2 * Math.max(1, 2 ** ((11 - z) * 0.55)) // de lejos las pendientes se aplanan: se exageran
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const p = j * n + i, h = high[p], o = p * 4
    // La costa la dibuja el mapa propio: solo se pinta el mar profundo, y así las tierras bajo el nivel del mar no parecen agua.
    if (h < 0) { const deep = Math.min(1, Math.max(0, (-h - 450) / 5500)); px[o] = 88; px[o + 1] = 140; px[o + 2] = 190; px[o + 3] = h < -450 ? 70 + deep * 150 : 0; continue }
    const l = i ? p - 1 : p, r = i < n - 1 ? p + 1 : p, u = j ? p - n : p, d = j < n - 1 ? p + n : p
    const dx = ((high[r] - high[l]) / ((r - l) * metres)) * boost, dy = ((high[d] - high[u]) / (((d - u) / n) * metres)) * boost
    const light = Math.max(0.35, Math.min(1.18, (0.72 + 0.5 * dx + 0.5 * dy) / Math.sqrt(1 + dx * dx + dy * dy) + 0.28))
    let s = 0
    while (s < STEPS.length - 2 && h > STEPS[s + 1][0]) s++
    const a = STEPS[s], b = STEPS[s + 1], t = Math.min(1, (h - a[0]) / (b[0] - a[0]))
    for (let q = 0; q < 3; q++) px[o + q] = (a[q + 1] + (b[q + 1] - a[q + 1]) * t) * light
    px[o + 3] = 255
  }
  g.putImageData(data, 0, 0)
  return c
}

/* ---------- Globo ---------- */

/** Pinta triángulos con textura. El lienzo 2D no puede curvar imágenes con precisión. */
class Warp {
  canvas = document.createElement('canvas')
  gl = this.canvas.getContext('webgl', { premultipliedAlpha: true, antialias: true })
  private at = { pos: 0, uv: 0 }
  constructor() {
    const { gl } = this
    if (!gl) return
    const program = gl.createProgram()!
    for (const [type, code] of [
      [gl.VERTEX_SHADER, 'attribute vec2 p; attribute vec2 t; varying vec2 v; void main(){ v=t; gl_Position=vec4(p,0.,1.); }'],
      [gl.FRAGMENT_SHADER, 'precision mediump float; varying vec2 v; uniform sampler2D s; void main(){ gl_FragColor=texture2D(s,v); }'],
    ] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(program, s) }
    gl.linkProgram(program); gl.useProgram(program)
    this.at = { pos: gl.getAttribLocation(program, 'p'), uv: gl.getAttribLocation(program, 't') }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.enableVertexAttribArray(this.at.pos); gl.enableVertexAttribArray(this.at.uv)
    gl.vertexAttribPointer(this.at.pos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(this.at.uv, 2, gl.FLOAT, false, 16, 8)
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  }
  start(w: number, h: number) {
    const gl = this.gl!
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
  }
  texture(img: TexImageSource) {
    const gl = this.gl!, tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    return tex
  }
  draw(tex: WebGLTexture, mesh: number[]) {
    const gl = this.gl!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.STREAM_DRAW)
    gl.drawArrays(gl.TRIANGLES, 0, mesh.length / 4)
  }
}
let shared: Warp | undefined

export class TileLayer {
  private tiles = new Map<string, Tile>()
  private clock = 0
  private warp?: Warp
  readonly source: Source
  private onChange: () => void
  constructor(source: Source, onChange: () => void) { this.source = source; this.onChange = onChange }

  private get(z: number, x: number, y: number, ask: boolean): Tile | undefined {
    const key = `${z}/${x}/${y}`
    let t = this.tiles.get(key)
    if (t?.failed && ask && Date.now() - t.failed > 20_000) { this.tiles.delete(key); t = undefined }
    if (!t && ask) {
      const made: Tile = { used: 0 }, img = new Image()
      t = made
      this.tiles.set(key, made)
      img.crossOrigin = 'anonymous'
      img.onload = () => { try { made.img = this.source.relief ? shadeRelief(img, z, y) : img } catch { made.failed = Date.now() } this.onChange() }
      img.onerror = () => { made.failed = Date.now(); this.onChange() }
      img.src = this.source.url(z, x, y)
    }
    if (t) t.used = this.clock
    return t
  }

  private visible(v: View, z: number): [number, number, number][] {
    const n = 2 ** z, out = new Map<string, [number, number, number]>()
    // `x` puede salirse del mundo en el mapa plano: indica en qué repetición cae.
    const add = (x: number, y: number) => { if (y >= 0 && y < n) out.set(`${x}/${y}`, [x, y, Math.hypot(x + 0.5 - tileX(v.lon, z), y + 0.5 - tileY(v.lat, z))]) }
    if (v.flat) {
      const cx = tileX(v.lon, z), cy = tileY(v.lat, z), size = (2 * Math.PI * v.k) / n
      for (let x = Math.floor(cx - v.w / 2 / size); x <= cx + v.w / 2 / size; x++) for (let y = Math.floor(cy - v.h / 2 / size); y <= cy + v.h / 2 / size; y++) add(x, y)
    } else if (z <= 4) {
      const span = 200 / n
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const lat = tileLat(y + 0.5, z) * RAD, dl = ((x + 0.5) / n) * 2 * Math.PI - Math.PI - v.lon * RAD
        const c = Math.sin(v.lat * RAD) * Math.sin(lat) + Math.cos(v.lat * RAD) * Math.cos(lat) * Math.cos(dl)
        if (Math.acos(Math.max(-1, Math.min(1, c))) < Math.asin(Math.min(1, Math.hypot(v.w, v.h) / 2 / v.k)) + span * RAD * 1.3) add(x, y)
      }
    } else for (let i = 0; i <= v.w + 50; i += 50) for (let j = 0; j <= v.h + 50; j += 50) {
      const p = v.locate([Math.min(i, v.w), Math.min(j, v.h)])
      if (p) add((((Math.floor(tileX(p[0], z)) % n) + n) % n), Math.floor(tileY(p[1], z)))
    }
    return [...out.values()].sort((a, b) => a[2] - b[2])
  }

  /** Dibuja lo disponible y pide lo que falta. Devuelve qué parte de la vista está cubierta y si ha fallado la red. */
  draw(g: CanvasRenderingContext2D, v: View, ask: boolean): { ready: number; failed: boolean } {
    this.clock++
    if (!v.flat && !this.warp) this.warp = shared ??= new Warp()
    const gl = v.flat ? null : this.warp!.gl
    if (!v.flat && !gl) return { ready: 0, failed: false }
    if (gl) this.warp!.start(Math.round(v.w * v.dpr), Math.round(v.h * v.dpr))
    const z = tileZoom(v, this.source.max), n = 2 ** z, list = this.visible(v, z)
    let ready = 0, failed = 0
    for (const [wx, y] of list) {
      const x = ((wx % n) + n) % n, t = this.get(z, x, y, ask)
      if (t?.failed) failed++
      let use = t?.img ? t : undefined, up = 0
      if (use) ready++
      // Mientras llega, se amplía la parte correspondiente de una tesela más general.
      while (!use && up < Math.min(z - 1, 6)) { up++; const q = this.get(z - up, x >> up, y >> up, false); if (q?.img) use = q }
      if (!use) continue
      const f = 1 / 2 ** up, u = (x % 2 ** up) * f, w = (y % 2 ** up) * f
      if (v.flat) this.rect(g, v, use.img!, z, wx, y, u, w, f)
      else this.warp!.draw((use.tex ??= this.warp!.texture(use.img!)), this.mesh(v, z, x, y, u, w, f))
    }
    if (gl) g.drawImage(this.warp!.canvas, 0, 0, v.w, v.h)
    this.trim()
    return { ready: list.length ? ready / list.length : 0, failed: failed > 0 && failed >= list.length / 2 }
  }

  private rect(g: CanvasRenderingContext2D, v: View, img: HTMLImageElement | HTMLCanvasElement, z: number, x: number, y: number, u: number, w: number, f: number) {
    const size = (2 * Math.PI * v.k) / 2 ** z, side = img.width
    // Bordes ajustados al píxel para que no se vean juntas entre teselas.
    const snap = (a: number) => Math.round(a * v.dpr) / v.dpr
    const x0 = snap(v.w / 2 + (x - tileX(v.lon, z)) * size), x1 = snap(v.w / 2 + (x + 1 - tileX(v.lon, z)) * size)
    const y0 = snap(v.h / 2 + (y - tileY(v.lat, z)) * size), y1 = snap(v.h / 2 + (y + 1 - tileY(v.lat, z)) * size)
    g.drawImage(img, u * side, w * side, f * side, f * side, x0, y0, x1 - x0, y1 - y0)
  }

  private mesh(v: View, z: number, x: number, y: number, u: number, w: number, f: number) {
    const n = 2 ** z, div = z <= 2 ? 24 : z === 3 ? 14 : z <= 5 ? 8 : z <= 8 ? 4 : z <= 11 ? 2 : 1
    const s0 = Math.sin(v.lat * RAD), c0 = Math.cos(v.lat * RAD), points: number[][] = []
    for (let j = 0; j <= div; j++) for (let i = 0; i <= div; i++) {
      // Las teselas acaban en 85°: la primera y la última fila se estiran hasta el polo.
      const lat = (y === 0 && j === 0 ? 90 : y === n - 1 && j === div ? -90 : tileLat(y + j / div, z)) * RAD
      const dl = ((x + i / div) / n) * 2 * Math.PI - Math.PI - v.lon * RAD, s = Math.sin(lat), c = Math.cos(lat)
      let px = c * Math.sin(dl), py = c0 * s - s0 * c * Math.cos(dl)
      const front = s0 * s + c0 * c * Math.cos(dl)
      if (front < 0) { const m = Math.hypot(px, py) || 1; px /= m; py /= m } // detrás del horizonte: se pega al borde
      points.push([(px * v.k * 2) / v.w, (py * v.k * 2) / v.h, u + (i / div) * f, w + (j / div) * f, front])
    }
    const out: number[] = []
    for (let j = 0; j < div; j++) for (let i = 0; i < div; i++) {
      const a = points[j * (div + 1) + i], b = points[j * (div + 1) + i + 1], c = points[(j + 1) * (div + 1) + i], d = points[(j + 1) * (div + 1) + i + 1]
      if (Math.max(a[4], b[4], c[4], d[4]) <= 0) continue
      for (const p of [a, b, c, b, d, c]) out.push(p[0], p[1], p[2], p[3])
    }
    return out
  }

  private trim() {
    if (this.tiles.size <= LIMIT) return
    for (const [key, t] of [...this.tiles].sort((a, b) => a[1].used - b[1].used).slice(0, this.tiles.size - LIMIT)) {
      if (t.used === this.clock) break
      if (t.tex) this.warp?.gl?.deleteTexture(t.tex)
      this.tiles.delete(key)
    }
  }
}

const DIV = 24
const pictures = new Map<string, { img?: ImageBitmap; tex?: WebGLTexture }>()
/**
 * Dibuja una imagen curvada sobre el mapa. `where` da la posición en pantalla de cada punto de la imagen,
 * o nada si queda al otro lado del globo.
 */
export function drawPicture(g: CanvasRenderingContext2D, v: View, id: string, load: () => Promise<Blob | undefined>, alpha: number, where: (u: number, w: number) => Pt | null, onReady: () => void) {
  let p = pictures.get(id)
  if (!p) {
    const made: { img?: ImageBitmap; tex?: WebGLTexture } = p = {}
    pictures.set(id, made)
    load().then(async (blob) => {
      if (!blob) return
      const full = await createImageBitmap(blob), k = Math.min(1, 4096 / Math.max(full.width, full.height))
      made.img = k < 1 ? await createImageBitmap(full, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'high' }) : full
      onReady()
    }).catch(() => {})
  }
  const warp = shared ??= new Warp()
  if (!p.img || !warp.gl || alpha <= 0) return
  const grid: (Pt | null)[] = []
  for (let j = 0; j <= DIV; j++) for (let i = 0; i <= DIV; i++) grid.push(where(i / DIV, j / DIV))
  const mesh: number[] = [], far = v.flat ? Math.PI * v.k : Infinity
  for (let j = 0; j < DIV; j++) for (let i = 0; i < DIV; i++) {
    const o = j * (DIV + 1) + i, q = [o, o + 1, o + DIV + 1, o + DIV + 2], s = q.map((n) => grid[n])
    // En el plano, un cuadro que salta de un borde al otro cruzaría todo el mapa.
    if (s.some((x) => !x) || Math.max(...s.map((x) => x![0])) - Math.min(...s.map((x) => x![0])) > far) continue
    for (const n of [0, 1, 2, 1, 3, 2]) { const [x, y] = s[n]!; mesh.push((x / v.w) * 2 - 1, 1 - (y / v.h) * 2, (i + (n % 2)) / DIV, (j + (n >> 1)) / DIV) }
  }
  if (!mesh.length) return
  warp.start(Math.round(v.w * v.dpr), Math.round(v.h * v.dpr))
  warp.draw((p.tex ??= warp.texture(p.img)), mesh)
  g.globalAlpha = alpha
  g.drawImage(warp.canvas, 0, 0, v.w, v.h)
  g.globalAlpha = 1
}
export function dropPicture(id: string) {
  const p = pictures.get(id)
  if (p?.tex) shared?.gl?.deleteTexture(p.tex)
  p?.img?.close()
  pictures.delete(id)
}
