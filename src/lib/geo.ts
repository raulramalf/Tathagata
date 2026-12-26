import { geoArea, geoContains } from 'd3-geo'
import type { Polygon } from 'geojson'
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
