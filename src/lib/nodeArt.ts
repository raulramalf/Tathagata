import type { Pt } from './gestures'

/** Dibujo del atlas de nodos. Solo aspecto: no conoce datos ni posiciones guardadas. */
export interface Disc { x: number; y: number; r: number }
export interface Theme { ink: string; dim: string; bg: string; raise: string; line: string }
export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
const SERIF = '"Libertinus Serif", Georgia, serif'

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

/** Inicial significativa: «El viaje» → V, «Palacio de Potala» → P. */
export function initial(title: string) {
  const words = title.trim().split(/\s+/)
  const w = words.length > 1 && /^(el|la|los|las|un|una|the)$/i.test(words[0]) ? words[1] : words[0]
  return ([...(w ?? '')].find((c) => /[\p{L}\p{N}]/u.test(c)) ?? '·').toUpperCase()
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

export function drawNode(g: CanvasRenderingContext2D, n: Disc, o: { title: string; color: string; book?: boolean; image?: HTMLImageElement; k: number; active: boolean; theme: Theme }) {
  const { x, y, r } = n, { color, k, theme } = o, alpha = g.globalAlpha
  // Las páginas son discos; los álbumes, librillos.
  const circle = (radius: number, dy = 0) => {
    g.beginPath()
    if (o.book) { const d = radius - r, w = r * 0.8 + d, h = r * 0.98 + d; g.roundRect(x - w, y - h + dy, w * 2, h * 2, r * 0.2 + Math.max(0, d)) } else g.arc(x, y + dy, radius, 0, 7)
  }
  const simple = r * k < 8 // de lejos basta un punto limpio
  if (o.active) { circle(r + 9); g.globalAlpha = alpha * 0.18; g.fillStyle = color; g.fill(); g.globalAlpha = alpha }
  if (!simple) { circle(r + 2.5, 2.5); g.globalAlpha = alpha * 0.12; g.fillStyle = '#0a0d1c'; g.fill(); g.globalAlpha = alpha }
  // El aro del color del fondo separa el nodo de las líneas que pasan por detrás.
  circle(r + (simple ? 1.5 : 2.5)); g.fillStyle = theme.raise; g.fill()
  circle(r)
  if (simple) { g.fillStyle = color; g.fill(); return }
  const light = g.createLinearGradient(x, y - r, x, y + r)
  light.addColorStop(0, shade(color, 0.14)); light.addColorStop(1, shade(color, -0.1))
  g.fillStyle = light; g.fill()
  if (o.book) { g.save(); g.clip(); g.fillStyle = shade(color, -0.3); g.fillRect(x - r * 0.8, y - r, r * 0.27, r * 2); g.restore() }
  const img = o.image
  if (img?.complete && img.naturalWidth) {
    const s = Math.min(img.naturalWidth, img.naturalHeight)
    g.save(); circle(r - 2.5); g.clip()
    g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, x - r, y - r, r * 2, r * 2)
    g.restore()
  } else {
    g.fillStyle = '#fff'; g.font = `700 ${r * (o.book ? 0.98 : 1.08)}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'
    const m = g.measureText(initial(o.title)) // centrado óptico según la letra
    g.fillText(initial(o.title), o.book ? x + r * 0.13 : x, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
  }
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
  g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, h / 2)
  g.fillStyle = o.fill; g.fill(); g.strokeStyle = o.border; g.lineWidth = o.s; g.stroke()
  g.fillStyle = o.color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y + 0.5 * o.s); g.textBaseline = 'alphabetic'
}

/** Puntos en el borde del nodo: uno por cada grupo al que pertenece. */
export function drawBadges(g: CanvasRenderingContext2D, n: Disc, colors: string[], k: number, theme: Theme) {
  if (n.r * k < 8) return
  const list = colors.slice(0, 5), size = 5, step = (size * 2 + 3) / n.r
  list.forEach((color, i) => {
    const a = -Math.PI / 4 + (i - (list.length - 1) / 2) * step
    g.beginPath(); g.arc(n.x + Math.cos(a) * (n.r + 1), n.y + Math.sin(a) * (n.r + 1), size, 0, 7)
    g.fillStyle = color; g.fill(); g.strokeStyle = theme.raise; g.lineWidth = 2; g.stroke()
  })
}
