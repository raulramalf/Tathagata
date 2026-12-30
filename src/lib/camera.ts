import type { Pt } from './gestures'

/** Cuentas de proyección del mapa, en globo (ortográfica) y en plano (Mercator). `k` es el radio de la Tierra en píxeles. */
export interface Cam { lon: number; lat: number; k: number }
export interface View extends Cam { w: number; h: number; flat: boolean }

export const RAD = Math.PI / 180
export type Vec = [number, number, number]
export const unit = (lon: number, lat: number): Vec => { const c = Math.cos(lat * RAD); return [c * Math.cos(lon * RAD), c * Math.sin(lon * RAD), Math.sin(lat * RAD)] }
export const merc = (lat: number) => Math.asinh(Math.tan(Math.max(-89.9, Math.min(89.9, lat)) * RAD))

/** Lleva una longitud al intervalo [-180, 180). */
export const wrap = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180

export function camera(v: View) {
  const { lon, lat, k, w, h, flat } = v, s0 = Math.sin(lat * RAD), c0 = Math.cos(lat * RAD), m0 = merc(lat), here = unit(lon, lat)
  const diag = Math.hypot(w, h) / 2, reach = flat ? (diag / k > 1 ? Math.PI : Math.min(Math.PI, (diag / k) * 1.2)) : Math.asin(Math.min(1, diag / k)) + 0.02
  const cosR = Math.cos(reach), sinR = Math.sin(reach)
  return {
    ...v, here, reach, cosR, sinR,
    /** Posición en pantalla, o nada si queda al otro lado del globo. */
    project([x, y]: Pt): Pt | null {
      const dl = wrap(x - lon) * RAD
      if (flat) return [w / 2 + dl * k, h / 2 - (merc(y) - m0) * k]
      const dp = (y - lat) * RAD, c = Math.cos(y * RAD), v2 = 2 * Math.sin(dl / 2) ** 2
      if (Math.cos(dp) - c0 * c * v2 < 0) return null
      return [w / 2 + c * Math.sin(dl) * k, h / 2 - (Math.sin(dp) + s0 * c * v2) * k]
    },
    /** Punto geográfico bajo un píxel. */
    locate([px, py]: Pt): Pt | null {
      const x = (px - w / 2) / k, y = (h / 2 - py) / k
      if (flat) return Math.abs(x) > Math.PI ? null : [wrap(lon + x / RAD), Math.atan(Math.sinh(m0 + y)) / RAD]
      const r2 = x * x + y * y
      if (r2 > 1) return null
      const z = Math.sqrt(1 - r2)
      return [wrap(lon + Math.atan2(x, z * c0 - y * s0) / RAD), Math.asin(Math.max(-1, Math.min(1, z * s0 + y * c0))) / RAD]
    },
    /** Si un punto, o un círculo de radio `r` (en radianes), puede verse. */
    near(p: Vec, r = 0) {
      const d = p[0] * here[0] + p[1] * here[1] + p[2] * here[2]
      return reach + r >= Math.PI || d >= (r ? cosR * Math.cos(r) - sinR * Math.sin(r) : cosR)
    },
  }
}
export type Camera = ReturnType<typeof camera>
