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
  g.fillStyle = color
  for (let x = ox; x < w; x += step) for (let y = oy; y < h; y += step) g.fillRect(x - 0.75, y - 0.75, 1.5, 1.5)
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

/** Conexión curva que nace y termina en el borde de los nodos. Devuelve su punto medio. */
export function drawEdge(g: CanvasRenderingContext2D, a: Disc, b: Disc, o: { color: string; directed: boolean; dashed: boolean; bend: number; width: number }): Pt | null {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy)
  if (len < a.r + b.r + 6) return null
  const cx = (a.x + b.x) / 2 - dy * o.bend, cy = (a.y + b.y) / 2 + dx * o.bend
  const from = Math.atan2(cy - a.y, cx - a.x), to = Math.atan2(b.y - cy, b.x - cx)
  const tip = b.r + 5, head = o.directed ? 9 + o.width : 0
  const sx = a.x + Math.cos(from) * (a.r + 5), sy = a.y + Math.sin(from) * (a.r + 5)
  const tx = b.x - Math.cos(to) * tip, ty = b.y - Math.sin(to) * tip
  g.strokeStyle = g.fillStyle = o.color; g.lineWidth = o.width; g.lineCap = 'round'
  g.setLineDash(o.dashed ? [1, 6] : [])
  g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(cx, cy, tx - Math.cos(to) * head * 0.7, ty - Math.sin(to) * head * 0.7); g.stroke()
  g.setLineDash([])
  if (o.directed) {
    const p = (back: number, side: number) => [tx - Math.cos(to) * back - Math.sin(to) * side, ty - Math.sin(to) * back + Math.cos(to) * side] as const
    g.beginPath(); g.moveTo(tx, ty); g.lineTo(...p(head, head * 0.46)); g.lineTo(...p(head * 0.7, 0)); g.lineTo(...p(head, -head * 0.46)); g.closePath(); g.fill()
  }
  return [(sx + 2 * cx + tx) / 4, (sy + 2 * cy + ty) / 4]
}

/** Etiqueta en cápsula. `s` es el tamaño de una unidad de pantalla en el lienzo. */
export function drawPill(g: CanvasRenderingContext2D, text: string, x: number, y: number, o: { s: number; size: number; weight: number; color: string; fill: string; border: string }) {
  g.font = `${o.weight} ${o.size * o.s}px ${FONT}`
  const w = g.measureText(text).width + 16 * o.s, h = (o.size + 9) * o.s
  g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, 3)
  g.fillStyle = o.fill; g.fill(); g.strokeStyle = o.border; g.lineWidth = o.s; g.stroke()
  g.fillStyle = o.color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y + 0.5 * o.s); g.textBaseline = 'alphabetic'
}

/** Recorta la imagen a un cuadrado pequeño: así cientos de iconos se dibujan sin perder fluidez. */
export function thumbnail(img: HTMLImageElement, size = 256) {
  const c = document.createElement('canvas'), side = Math.min(img.naturalWidth, img.naturalHeight)
  c.width = c.height = size
  const g = c.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size)
  return c
}
