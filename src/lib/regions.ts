import { geoArea, geoCentroid, geoContains, geoDistance } from 'd3-geo'
import { feature, merge } from 'topojson-client'
import type { Topology } from 'topojson-specification'
import type { Feature, Geometry, MultiPolygon, Polygon } from 'geojson'
import type { Ring } from '../db'
import type { Pt } from './gestures'
import { mainPart } from './geo'
import urlRegions from '../geo/regions.json?url'
import urlNature from '../geo/nature.json?url'

/** Provincia, estado… `group` indica una región que agrupa varias (Andalucía, Toscana). */
export interface Region { name: string; original?: string; cc: string; inside?: string; group: boolean; geometry: Polygon | MultiPolygon; center: Pt; radius: number; label: Pt; size: number }
export type NatureLabel = [name: string, lon: number, lat: number, size: number, kind: 't' | 'i' | 'm' | 'a' | 'c']
export interface Water { geometry: Geometry; center: Pt; radius: number; rank: number }
export interface Nature { labels: NatureLabel[]; lakes: Water[]; rivers: Water[] }

/** d3 espera los anillos en un sentido; si una parte cubre media esfera, está al revés. */
const upright = (g: Polygon | MultiPolygon): Polygon | MultiPolygon => {
  const fix = (c: Polygon['coordinates']) => (geoArea({ type: 'Polygon', coordinates: c }) > 2 * Math.PI ? c.map((r) => [...r].reverse()) : c)
  return g.type === 'Polygon' ? { type: 'Polygon', coordinates: fix(g.coordinates) } : { type: 'MultiPolygon', coordinates: g.coordinates.map(fix) }
}
const around = (g: any) => {
  const center = geoCentroid(g) as Pt
  let radius = 0
  const visit = (c: any) => { if (typeof c[0] === 'number') radius = Math.max(radius, geoDistance(center, c)); else c.forEach(visit) }
  visit(g.coordinates)
  return { center, radius }
}

export async function loadRegions(): Promise<Region[]> {
  const topo: Topology = await (await fetch(urlRegions)).json(), all = (topo.objects.regions as any).geometries as any[]
  const make = (g: Polygon | MultiPolygon, p: { n: string; c: string; o?: string; r?: string }, group: boolean): Region => {
    const geometry = upright(g)
    return { name: p.n, original: p.o, cc: p.c, inside: p.r, group, geometry, ...around(geometry), ...mainPart(geometry) }
  }
  const units = (feature(topo, topo.objects.regions as any) as unknown as { features: Feature<Polygon | MultiPolygon, any>[] }).features
    .filter((f) => f.geometry?.coordinates.length).map((f) => make(f.geometry, f.properties, false))
  const groups = new Map<string, any[]>()
  for (const g of all) if (g.properties.r) { const key = `${g.properties.c} ${g.properties.r}`; groups.set(key, [...(groups.get(key) ?? []), g]) }
  return [...units, ...[...groups].map(([key, list]) => make(merge(topo, list) as MultiPolygon, { n: key.slice(3), c: key.slice(0, 2) }, true))]
}

export async function loadNature(): Promise<Nature> {
  const { labels, water } = await (await fetch(urlNature)).json()
  const list = (name: string): Water[] => (feature(water, water.objects[name]) as any).features.filter((f: any) => f.geometry?.coordinates.length)
    .map((f: any) => { const geometry = name === 'lakes' ? upright(f.geometry) : f.geometry; return { geometry, ...around(geometry), rank: f.properties.s ?? 0 } })
  return { labels, lakes: list('lakes'), rivers: list('rivers') }
}

/** Región en un punto. Con `group` se prefiere la que agrupa a otras, si existe. */
export function regionAt(regions: Region[], p: Pt, group: boolean) {
  const hit = regions.filter((r) => geoDistance(p, r.center) <= r.radius && geoContains(r.geometry, p))
  return hit.find((r) => r.group === group) ?? hit[0]
}
export const regionRings = (r: Region): Ring[] => (r.geometry.type === 'Polygon' ? [r.geometry.coordinates] : r.geometry.coordinates).map((p) => p[0].slice(0, -1) as Ring).filter((x) => x.length > 2)
