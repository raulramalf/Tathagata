import type { Pt } from './gestures'

/** Dibujo del atlas de nodos. Solo aspecto: no conoce datos ni posiciones guardadas. */
export interface Disc { x: number; y: number; r: number }
export interface Theme { ink: string; dim: string; bg: string; raise: string; line: string }
export const FONT = '"Jost Variable", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255] }
const cache = new Map<string, string>()
/** Mezcla un color con blanco (t > 0) o con negro (t < 0). */
export function shade(hex: string, t: number) {
  const key = hex + t
  let out = cache.get(key)
  if (!out) {
    const to = t > 0 ? 255 : 0, k = Math.abs(t)
    out = `rgb(${rgb(hex).map((v) => Math.round(v + (to - v) * k)).join()})`
    cache.set(key, out)
  }
  return out
}

/** Trama de puntos de fondo: da referencia al desplazarse y acercarse. */
export function drawGrid(g: CanvasRenderingContext2D, w: number, h: number, cam: { x: number; y: number; k: number }, color: string) {
  let step = 32 * cam.k
  while (step < 22) step *= 2
  while (step > 60) step /= 2
  const ox = (((w / 2 + cam.x * cam.k) % step) + step) % step, oy = (((h / 2 + cam.y * cam.k) % step) + step) % step
  g.fillStyle = color; g.beginPath()
  for (let x = ox; x < w; x += step) for (let y = oy; y < h; y += step) g.rect(x - 0.75, y - 0.75, 1.5, 1.5)
  g.fill()
}

export function drawNode(g: CanvasRenderingContext2D, n: Disc, o: { color: string; album?: boolean; image?: CanvasImageSource; k: number; active: boolean; theme: Theme }) {
  const { x, y, r } = n, { color, k, theme } = o
  const circle = (radius: number) => { g.beginPath(); g.arc(x, y, radius, 0, 7) }
  const simple = r * k < 8 // de lejos basta un punto limpio
  // El aro del color del fondo separa el nodo de las líneas que pasan por detrás.
  circle(r + (simple ? 1.5 : 2.5)); g.fillStyle = theme.raise; g.fill()
  circle(r)
  if (simple) { g.fillStyle = color; g.fill(); return }
  // Círculo simple: la imagen lo llena; sin imagen, color pleno en los álbumes y más claro en las páginas.
  g.fillStyle = o.album ? color : shade(color, 0.5); g.fill()
  if (o.image) { g.save(); g.clip(); g.drawImage(o.image, x - r, y - r, r * 2, r * 2); g.restore() }
  circle(r - 0.75); g.strokeStyle = color; g.lineWidth = o.album ? 2.5 : 1.5; g.stroke()
  if (o.active) { circle(r + 4.5); g.strokeStyle = color; g.lineWidth = 2; g.stroke() }
}

/** Conexiones del mismo aspecto, reunidas para trazarlas de una vez. */
interface Strokes { color: string; width: number; dashed: boolean; alpha: number; lines: Path2D; heads: Path2D }
export class Edges {
  private sets = new Map<string, Strokes>()
  /** Añade una conexión curva que nace y termina en el borde de los nodos. Devuelve su punto medio. */
  add(a: Disc, b: Disc, o: { color: string; directed: boolean; dashed: boolean; bend: number; width: number; alpha: number }, k: number): Pt | null {
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy)
    if (len < a.r + b.r + 6) return null
    const cx = (a.x + b.x) / 2 - dy * o.bend, cy = (a.y + b.y) / 2 + dx * o.bend, la = Math.hypot(cx - a.x, cy - a.y) || 1, lb = Math.hypot(b.x - cx, b.y - cy) || 1
    const ux = (b.x - cx) / lb, uy = (b.y - cy) / lb, tip = b.r + 5, head = o.directed ? 9 + o.width : 0
    const sx = a.x + ((cx - a.x) / la) * (a.r + 5), sy = a.y + ((cy - a.y) / la) * (a.r + 5), tx = b.x - ux * tip, ty = b.y - uy * tip
    const key = `${o.color}|${o.width}|${o.dashed}|${o.alpha}`
    let g = this.sets.get(key)
    if (!g) this.sets.set(key, (g = { ...o, lines: new Path2D(), heads: new Path2D() }))
    g.lines.moveTo(sx, sy); g.lines.quadraticCurveTo(cx, cy, tx - ux * head * 0.7, ty - uy * head * 0.7)
    if (o.directed && head * k > 2) {
      const h = g.heads, side = head * 0.46
      h.moveTo(tx, ty); h.lineTo(tx - ux * head - uy * side, ty - uy * head + ux * side); h.lineTo(tx - ux * head * 0.7, ty - uy * head * 0.7); h.lineTo(tx - ux * head + uy * side, ty - uy * head - ux * side); h.closePath()
    }
    return [(sx + 2 * cx + tx) / 4, (sy + 2 * cy + ty) / 4]
  }
  draw(g: CanvasRenderingContext2D) {
    g.lineCap = 'round'
    for (const s of this.sets.values()) { g.globalAlpha = s.alpha; g.strokeStyle = g.fillStyle = s.color; g.lineWidth = s.width; g.setLineDash(s.dashed ? [1, 6] : []); g.stroke(s.lines); g.fill(s.heads) }
    g.setLineDash([]); g.globalAlpha = 1
  }
}

/** Dibujos repetidos (nodos con imagen, títulos) guardados ya pintados. Se sueltan los que hace más que no se usan. */
export class Stamps {
  private all = new Map<string, HTMLCanvasElement>()
  private area = 0
  private max: number
  until = Infinity
  late = false
  constructor(megapixels: number) { this.max = megapixels * 1e6 }
  /** Copia pintada de `w` por `h` píxeles, o nada si en este fotograma ya no queda tiempo para pintarla. */
  get(key: string, w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
    let c = this.all.get(key)
    if (c) { this.all.delete(key); this.all.set(key, c); return c }
    if (performance.now() > this.until) { this.late = true; return }
    c = document.createElement('canvas'); c.width = Math.ceil(w); c.height = Math.ceil(h)
    paint(c.getContext('2d')!)
    this.all.set(key, c); this.area += c.width * c.height
    for (const [k, old] of this.all) { if (this.area <= this.max || old === c) break; this.area -= old.width * old.height; old.width = 0; this.all.delete(k) }
    return c
  }
  clear() { for (const c of this.all.values()) c.width = 0; this.all.clear(); this.area = 0 }
}

/** Etiqueta en cápsula. `s` es el tamaño de una unidad de pantalla en el lienzo. */
export function drawPill(g: CanvasRenderingContext2D, text: string, x: number, y: number, o: { s: number; size: number; weight: number; color: string; fill: string; border: string }) {
  g.font = `${o.weight} ${o.size * o.s}px ${FONT}`
  const w = g.measureText(text).width + 16 * o.s, h = (o.size + 9) * o.s
  g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, 3)
  g.fillStyle = o.fill; g.fill(); g.strokeStyle = o.border; g.lineWidth = o.s; g.stroke()
  g.fillStyle = o.color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y + 0.5 * o.s); g.textBaseline = 'alphabetic'
}
