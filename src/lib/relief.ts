import { RAD } from './camera'

export const STEPS: [number, number, number, number][] = [[0, 172, 208, 165], [200, 200, 219, 170], [500, 233, 229, 178], [1000, 226, 200, 145], [2000, 196, 155, 107], [3000, 166, 124, 92], [4500, 190, 178, 170], [6000, 245, 245, 247]]
/** Convierte la altitud codificada en colores por altura con sombreado de laderas. `lat` es la latitud central. */
export function shadeRelief(px: Uint8ClampedArray, n: number, z: number, lat: number) {
  const high = new Float32Array(n * n)
  for (let i = 0; i < n * n; i++) high[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768
  const metres = (40075016 * Math.cos(lat * RAD)) / (n * 2 ** z)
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
}
