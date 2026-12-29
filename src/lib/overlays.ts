import type { Overlay } from '../db'
import type { Pt } from './gestures'
import { tileLat } from './tiles'

/* Las cuentas se hacen en Mercator, que conserva las formas: así la imagen no se deforma al moverla. */
const RAD = Math.PI / 180
export const toMerc = ([lon, lat]: Pt): Pt => [lon * RAD, Math.log(Math.tan(Math.PI / 4 + (Math.max(-84, Math.min(84, lat)) * RAD) / 2))]
export const fromMerc = ([x, y]: Pt): Pt => [(((x / RAD + 540) % 360) + 360) % 360 - 180, tileLat(0.5 - y / (2 * Math.PI), 0)]
/** Esquinas seguidas aunque la imagen cruce el meridiano 180. */
const unroll = (corners: Pt[]): Pt[] => { const m = corners.map(toMerc); return m.map(([x, y]) => [x - Math.round((x - m[0][0]) / (2 * Math.PI)) * 2 * Math.PI, y]) }

/** Coloca la imagen centrada en `at`, con `width` grados de ancho y su proporción. */
export function startCorners(at: Pt, width: number, ratio: number): Pt[] {
  const [x, y] = toMerc(at), w = (width * RAD) / 2, h = w / ratio
  return ([[x - w, y + h], [x + w, y + h], [x + w, y - h], [x - w, y - h]] as Pt[]).map(fromMerc)
}
export function moveCorners(corners: Pt[], from: Pt, to: Pt): Pt[] {
  const a = toMerc(from), b = toMerc(to), dx = b[0] - a[0] - Math.round((b[0] - a[0]) / (2 * Math.PI)) * 2 * Math.PI, m = unroll(corners)
  // Se frena antes del polo en vez de aplastarse contra él.
  const top = Math.max(...m.map((p) => p[1])), low = Math.min(...m.map((p) => p[1])), dy = Math.max(-2.95 - low, Math.min(2.95 - top, b[1] - a[1]))
  return m.map(([x, y]) => fromMerc([x + dx, y + dy]))
}
/** Lleva la esquina `i` a `to`. Con `keep` gira y escala toda la imagen alrededor de la esquina opuesta. */
export function dragCorner(corners: Pt[], i: number, to: Pt, keep: boolean): Pt[] {
  if (!keep) return corners.map((c, j) => (j === i ? to : c))
  const m = unroll(corners), o = m[(i + 2) % 4], a = m[i], t = toMerc(to), b: Pt = [t[0] - Math.round((t[0] - o[0]) / (2 * Math.PI)) * 2 * Math.PI, t[1]]
  const u = [a[0] - o[0], a[1] - o[1]], v = [b[0] - o[0], b[1] - o[1]], n = u[0] ** 2 + u[1] ** 2 || 1e-12
  if (Math.hypot(v[0], v[1]) < 1e-5) return corners
  const re = (v[0] * u[0] + v[1] * u[1]) / n, im = (v[1] * u[0] - v[0] * u[1]) / n
  return m.map(([x, y]) => fromMerc([o[0] + (x - o[0]) * re - (y - o[1]) * im, o[1] + (x - o[0]) * im + (y - o[1]) * re]))
}
/** Punto de la imagen (0 a 1 en cada eje) sobre el mundo. */
export function spread(corners: Overlay['corners']) {
  const [a, b, c, d] = unroll(corners)
  return (u: number, v: number): Pt => fromMerc([0, 1].map((k) => (a[k] * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v) as Pt)
}
