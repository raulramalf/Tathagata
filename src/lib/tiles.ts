import type { Pt } from './gestures'
import { RAD, wrap, type Camera } from './camera'
import { STEPS, shadeRelief } from './relief'
import type { Globe, Patch } from './globe'
import { isDesktopApp } from './install'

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


const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2))
export const tileX = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z
export const tileY = (lat: number, z: number) => (0.5 - merc(Math.max(-85.0511, Math.min(85.0511, lat))) / (2 * Math.PI)) * 2 ** z
export const tileLat = (y: number, z: number) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) / RAD

/** Nivel cuyas teselas se ven a tamaño natural con el aumento actual. */
export function tileZoom(v: Pick<Camera, 'lat' | 'k' | 'flat'>, max = 19) {
  return Math.max(1, Math.min(max, Math.round(Math.log2((2 * Math.PI * v.k * (v.flat ? 1 : Math.max(0.1, Math.cos(v.lat * RAD)))) / 256))))
}
export const RELIEF_LEGEND = STEPS.map(([m, r, g, b]) => ({ m, color: `rgb(${r},${g},${b})` }))

/** Imágenes guardadas en memoria (unos 0,26 MB cada una): más en el programa de escritorio, menos en el móvil. */
let limit = isDesktopApp() ? 1400 : globalThis.matchMedia?.('(pointer: coarse)').matches ? 260 : 800
const AT_ONCE = 16

let shader: Worker | null | undefined, last = 0
const shading = new Map<number, (img?: ImageBitmap) => void>()
async function relief(blob: Blob, z: number, lat: number): Promise<ImageBitmap> {
  if (shader === undefined) {
    shader = 'OffscreenCanvas' in window ? new Worker(new URL('./relief.worker.ts', import.meta.url), { type: 'module' }) : null
    if (shader) {
      shader.onmessage = ({ data }) => { shading.get(data.id)?.(data.img); shading.delete(data.id) }
      shader.onerror = () => { shader = null; shading.forEach((f) => f()); shading.clear() }
    }
  }
  if (shader) { const w = shader, id = ++last, img = await new Promise<ImageBitmap | undefined>((ok) => { shading.set(id, ok); w.postMessage({ id, blob, z, lat }) }); if (img) return img }
  const src = await createImageBitmap(blob), n = src.width, g = Object.assign(document.createElement('canvas'), { width: n, height: n }).getContext('2d', { willReadFrequently: true })!
  g.drawImage(src, 0, 0)
  const data = g.getImageData(0, 0, n, n)
  shadeRelief(data.data, n, z, lat)
  return createImageBitmap(data)
}

/** Rejilla de una tesela relativa a su esquina: sirve para todas las de la misma fila. */
const patches = new Map<string, Patch>()
function patch(z: number, y: number): Patch {
  const key = `${z}/${y}`
  let p = patches.get(key)
  if (!p) {
    const n = 2 ** z, div = z <= 2 ? 24 : z === 3 ? 14 : z <= 5 ? 8 : z <= 8 ? 4 : z <= 11 ? 2 : 1, top = tileLat(y, z), w = (2 * Math.PI) / n
    const data = new Float32Array((div + 1) ** 2 * 4), index: number[] = [], over = 0.0015 // se solapan una pizca para que no asomen juntas
    for (let j = 0; j <= div; j++) for (let i = 0; i <= div; i++) {
      const u = i / div, v = j / div, fx = u + (i === 0 ? -over : i === div ? over : 0), fy = v + (j === 0 ? -over : j === div ? over : 0)
      // Las teselas acaban en 85°: la primera y la última fila se estiran hasta el polo.
      const lat = y === 0 && j === 0 ? 90 : y === n - 1 && j === div ? -90 : tileLat(y + fy, z)
      data.set([fx * w, (lat - top) * RAD, u, v], (j * (div + 1) + i) * 4)
      if (i < div && j < div) { const a = j * (div + 1) + i; index.push(a, a + 1, a + div + 1, a + 1, a + div + 2, a + div + 1) }
    }
    p = { data, index: new Uint16Array(index) }
    if (patches.size > 600) patches.clear()
    patches.set(key, p)
  }
  return p
}

interface Tile { img?: ImageBitmap; tex?: WebGLTexture; era?: number; failed?: number; busy?: boolean; used: number }
export class TileLayer {
  private tiles = new Map<string, Tile>()
  private clock = 0
  private open = 0
  private queue: [string, number, number, number][] = []
  readonly source: Source
  private onChange: () => void
  constructor(source: Source, onChange: () => void) { this.source = source; this.onChange = onChange }

  private pump() {
    while (this.open < AT_ONCE && this.queue.length) {
      const [key, z, x, y] = this.queue.shift()!, had = this.tiles.get(key)
      if (had && (had.busy || had.img || had.tex || had.failed)) continue
      const t: Tile = { used: this.clock, busy: true }
      this.tiles.set(key, t); this.open++
      fetch(this.source.url(z, x, y), { mode: 'cors', credentials: 'omit' }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.blob() })
        .then((b) => (this.source.relief ? relief(b, z, tileLat(y + 0.5, z)) : createImageBitmap(b)))
        .then((img) => { t.img = img }, () => { t.failed = Date.now() })
        .finally(() => { t.busy = false; this.open--; this.pump(); this.onChange() })
    }
  }

  private visible(v: Camera, z: number): [number, number, number][] {
    const n = 2 ** z, out = new Map<string, [number, number, number]>()
    // `x` puede salirse del mundo en el mapa plano: indica en qué repetición cae.
    const add = (x: number, y: number) => { if (y >= 0 && y < n) { const key = `${x}/${y}`; if (!out.has(key)) out.set(key, [x, y, Math.hypot(x + 0.5 - tileX(v.lon, z), y + 0.5 - tileY(v.lat, z))]) } }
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
  draw(globe: Globe, v: Camera, ask: boolean, uploads: number): { ready: number; failed: boolean; late: boolean } {
    if (!globe.gl) return { ready: 0, failed: false, late: false }
    this.clock++
    const z = tileZoom(v, this.source.max), n = 2 ** z, list = this.visible(v, z), out: Parameters<Globe['images']>[0] = []
    let ready = 0, failed = 0, left = uploads, late = false
    const usable = (t?: Tile) => {
      if (!t) return
      if (t.tex && t.era !== globe.era) t.tex = undefined
      if (!t.tex && t.img) { if (left <= 0) { late = true; return } left--; t.tex = globe.texture(t.img); t.era = globe.era; t.img.close(); t.img = undefined }
      if (!t.tex && !t.img && !t.busy && !t.failed) { for (const [k, x] of this.tiles) if (x === t) { this.tiles.delete(k); break } return } // se perdió la tarjeta gráfica
      t.used = this.clock
      return t.tex
    }
    this.queue = []
    for (const [wx, y] of list) {
      const x = ((wx % n) + n) % n, key = `${z}/${x}/${y}`, t = this.tiles.get(key)
      if (t?.failed) { failed++; if (ask && Date.now() - t.failed > 20_000) { this.tiles.delete(key); this.queue.push([key, z, x, y]) } }
      let tex = usable(t), up = 0
      if (tex) ready++
      else if (!t && ask) this.queue.push([key, z, x, y])
      // Mientras llega, se amplía la parte correspondiente de una tesela más general.
      while (!tex && up < Math.min(z - 1, 6)) { up++; tex = usable(this.tiles.get(`${z - up}/${x >> up}/${y >> up}`)) }
      if (!tex) continue
      const f = 1 / 2 ** up
      out.push({ patch: patch(z, y), tex, lon: (wx / n) * 360 - 180, lat: tileLat(y, z), uv: [(x % 2 ** up) * f, (y % 2 ** up) * f, f] })
    }
    globe.images(out)
    this.pump()
    return { ready: list.length ? ready / list.length : 0, failed: failed > 0 && failed >= list.length / 2, late }
  }

  get count() { return this.tiles.size }
  close() { this.queue = []; for (const t of this.tiles.values()) t.img?.close(); this.tiles.clear() }

  /** Libera las imágenes que hace más tiempo que no se ven. */
  trim(globe: Globe, max: number) {
    if (this.tiles.size <= max) return
    for (const [key, t] of [...this.tiles].sort((a, b) => a[1].used - b[1].used).slice(0, this.tiles.size - Math.floor(max * 0.9))) {
      if (max && t.used === this.clock) break
      if (t.busy) continue
      if (t.tex && t.era === globe.era) globe.drop(t.tex)
      t.img?.close()
      this.tiles.delete(key)
    }
  }
}

/** El programa de escritorio avisa cuando se acerca a su tope de memoria: se guarda la mitad de imágenes. */
globalThis.addEventListener?.('poca-memoria', () => { limit = Math.max(200, limit / 2) })

/** Reparte la memoria entre las capas que se están viendo y vacía primero las demás. */
export function balance(globe: Globe, layers: TileLayer[], shown: TileLayer[]) {
  if (layers.reduce((n, l) => n + l.count, 0) <= limit) return
  for (const l of layers) l.trim(globe, shown.includes(l) ? limit / shown.length : 0)
}

const DIV = 24
interface Picture { img?: ImageBitmap; tex?: WebGLTexture; era?: number; shape?: string; patch?: Patch; lon: number; lat: number }
const pictures = new Map<string, Picture>()
/** Dibuja un mapa antiguo curvado sobre el globo. `where` da el punto geográfico de cada parte de la imagen. */
export function drawPicture(globe: Globe, id: string, load: () => Promise<Blob | undefined>, alpha: number, shape: string, where: (u: number, w: number) => Pt, onReady: () => void) {
  if (!globe.gl) return
  let p = pictures.get(id)
  if (!p) {
    const made: Picture = p = { lon: 0, lat: 0 }
    pictures.set(id, made)
    load().then(async (blob) => {
      if (!blob) return
      const full = await createImageBitmap(blob), k = Math.min(1, 4096 / Math.max(full.width, full.height))
      made.img = k < 1 ? await createImageBitmap(full, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'high' }) : full
      if (k < 1) full.close()
      onReady()
    }).catch(() => {})
  }
  if (!p.img || alpha <= 0) return
  if (p.shape !== shape) {
    const data = new Float32Array((DIV + 1) ** 2 * 4), index: number[] = [], [lon, lat] = where(0, 0)
    for (let j = 0; j <= DIV; j++) for (let i = 0; i <= DIV; i++) {
      const [x, y] = where(i / DIV, j / DIV), a = j * (DIV + 1) + i
      data.set([wrap(x - lon) * RAD, (y - lat) * RAD, i / DIV, j / DIV], a * 4)
      if (i < DIV && j < DIV) index.push(a, a + 1, a + DIV + 1, a + 1, a + DIV + 2, a + DIV + 1)
    }
    globe.discard(p.patch)
    p.patch = { data, index: new Uint16Array(index) }; p.shape = shape; p.lon = lon; p.lat = lat
  }
  if (!p.tex || p.era !== globe.era) { p.tex = globe.texture(p.img); p.era = globe.era }
  globe.images([{ patch: p.patch!, tex: p.tex, lon: p.lon, lat: p.lat }], alpha, true)
}
