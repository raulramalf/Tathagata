import { geoArea, geoBounds, geoCentroid, geoContains, geoDistance } from 'd3-geo'
import type { MultiPolygon, Polygon } from 'geojson'
import type { Ring } from '../db'

/** d3 interpreta el sentido de giro: si el anillo cubre más de media esfera, está al revés. */
export function ringToPolygon(ring: Ring): Polygon {
  const closed = [...ring, ring[0]]
  const poly: Polygon = { type: 'Polygon', coordinates: [closed] }
  return geoArea(poly) > 2 * Math.PI ? { type: 'Polygon', coordinates: [[...closed].reverse()] } : poly
}
export const ringContains = (ring: Ring, p: [number, number]) => ring.length > 2 && geoContains(ringToPolygon(ring), p)

/** «27,98, 86,92» o «27.98 86.92» → [lon, lat] */
export function parseCoords(s: string): [number, number] | null {
  const n = s.includes('.') ? s.match(/-?\d+(\.\d+)?/g) : s.match(/-?\d+(,\d+)?/g)?.map((x) => x.replace(',', '.'))
  if (!n || n.length !== 2 || !/^[\s\d.,;°-]+$/.test(s)) return null
  const [lat, lon] = n.map(Number)
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lon, lat] : null
}

/**
 * Punto donde rotular un país y radio de su parte principal. Se ignoran los territorios
 * alejados: con ellos, el centro de Francia caería en Galicia por culpa de la Guayana.
 */
export function mainPart(geometry: Polygon | MultiPolygon): { label: [number, number]; size: number } {
  const parts = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map((coordinates): Polygon => ({ type: 'Polygon', coordinates }))
  let main = parts[0], best = -1
  for (const p of parts) { const a = geoArea(p); if (a > best) { best = a; main = p } }
  const outline = main.coordinates[0] as [number, number][]
  let label = geoCentroid(main)
  if (!geoContains(main, label)) {
    // Países curvos, como Croacia: se busca el punto interior más alejado de la frontera.
    const [[w, s], [e0, n]] = geoBounds(main), e = e0 < w ? e0 + 360 : e0, N = 14
    let far = -1
    for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) {
      const lon = w + ((e - w) * i) / N, p: [number, number] = [lon > 180 ? lon - 360 : lon, s + ((n - s) * j) / N]
      if (!geoContains(main, p)) continue
      const d = Math.min(...outline.map((v) => geoDistance(p, v)))
      if (d > far) { far = d; label = p }
    }
  }
  return { label, size: outline.reduce((r, v) => Math.max(r, geoDistance(label, v)), 0) }
}
