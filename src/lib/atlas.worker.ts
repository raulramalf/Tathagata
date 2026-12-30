import { geoArea, geoCentroid, geoDistance } from 'd3-geo'
import { feature, merge } from 'topojson-client'
import type { Topology } from 'topojson-specification'
import type { MultiPolygon, Polygon } from 'geojson'
import { mainPart } from './geo'
import { normalize } from './text'
import { dense, fillMesh, follow, gridMesh, lineMesh, outlines, unroll, type Poly } from './mesh'

/* Lectura y preparación de los mapas fuera del hilo de la interfaz, para que nunca se detenga. */
type P = [number, number]
type Area = Polygon | MultiPolygon

/** d3 espera los anillos en un sentido; si una parte cubre media esfera, está al revés. */
const upright = (g: Area): Area => {
  const fix = (c: Polygon['coordinates']) => (geoArea({ type: 'Polygon', coordinates: c }) > 2 * Math.PI ? c.map((r) => [...r].reverse()) : c)
  return g.type === 'Polygon' ? { type: 'Polygon', coordinates: fix(g.coordinates) } : { type: 'MultiPolygon', coordinates: g.coordinates.map(fix) }
}
// Un anillo pegado al polo (la Antártida trae uno) no es costa: el contorno que lo rodea ya se cierra por el polo.
const polysOf = (g: Area): Poly[] => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => p.filter((r) => r.some((x) => Math.abs(x[1]) < 89.9))).filter((p) => p[0]?.length > 3).map((p) => p.map((r) => dense(unroll(r as P[]), 3)))
const around = (g: any) => {
  const center = geoCentroid(g) as P
  let radius = 0
  const visit = (c: any) => { if (typeof c[0] === 'number') radius = Math.max(radius, geoDistance(center, c)); else c.forEach(visit) }
  visit(g.coordinates)
  return { center, radius }
}
/** Cada frontera una sola vez, aunque la compartan dos países. */
const arcs = (topo: Topology) => {
  const { scale = [1, 1], translate = [0, 0] } = topo.transform ?? {}
  return topo.arcs.map((arc) => { let x = 0, y = 0; return dense(follow(arc.map(([dx, dy]): P => (topo.transform ? [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]] : [dx, dy]))), 3) })
}

type City = [name: string, lon: number, lat: number, pop: number, cc: string, original?: string]
let towns: City[] = [], plain: [string, string][] | null = null
const cells = new Map<number, City[]>(), cellOf = (lon: number, lat: number) => (((Math.floor(lon) + 540) % 360) + 360) % 360 * 200 + Math.floor(lat) + 90

const jobs: Record<string, (data: any, extra: any) => unknown> = {
  countries(topo: Topology, { population, names, limits }: { population: Record<string, number>; names: Record<string, string>; limits: number[] }) {
    const all = (feature(topo, topo.objects.countries as any) as any).features as any[], shapes = all.map((f) => polysOf(f.geometry))
    const items = all.map((f) => {
      const id = f.id ? String(f.id) : f.properties.name, pop = population[id], density = pop && pop / (geoArea(f) * 6371 ** 2)
      return { id, name: names[id] ?? f.properties.name, pop, density, ...around(f.geometry), ...mainPart(f.geometry) }
    })
    // Clase 0: sin datos de población; las demás, un tramo de densidad cada una.
    return { items, shape: outlines(shapes), fill: fillMesh(shapes.map((polys, i) => ({ polys, cls: items[i].density ? 1 + limits.findIndex((m) => items[i].density! < m) : 0 }))), lines: lineMesh(arcs(topo).map((line) => ({ line }))) }
  },
  regions(topo: Topology) {
    const make = (g: Area, p: { n: string; c: string; o?: string; r?: string }, group: boolean) => { const geometry = upright(g); return { polys: polysOf(geometry), item: { name: p.n, original: p.o, cc: p.c, inside: p.r, group, ...around(geometry), ...mainPart(geometry) } } }
    const units = ((feature(topo, topo.objects.regions as any) as any).features as any[]).filter((f) => f.geometry?.coordinates.length).map((f) => make(f.geometry, f.properties, false))
    const groups = new Map<string, any[]>()
    for (const g of (topo.objects.regions as any).geometries as any[]) if (g.properties.r) { const key = `${g.properties.c} ${g.properties.r}`, l = groups.get(key); if (l) l.push(g); else groups.set(key, [g]) }
    const list = [...units, ...[...groups].map(([key, l]) => make(merge(topo, l) as MultiPolygon, { n: key.slice(3), c: key.slice(0, 2) }, true))]
    // Las fronteras se separan por tamaño: las de regiones pequeñas esperan a que el mapa esté cerca.
    const size = new Float32Array(topo.arcs.length), flat = (a: any): number[] => a.flat(Infinity)
    ;((topo.objects.regions as any).geometries as any[]).filter((g) => g.arcs?.length).forEach((g, i) => { const s = units[i]?.item.size ?? 0; for (const a of flat(g.arcs)) { const j = a < 0 ? ~a : a; size[j] = Math.max(size[j], s) } })
    return { items: list.map((x) => x.item), shape: outlines(list.map((x) => x.polys)), lines: lineMesh(arcs(topo).map((line, i) => ({ line, cls: Math.max(0, Math.min(9, Math.round(-Math.log2(Math.max(1e-4, size[i])) - 2))) }))) }
  },
  nature({ labels, water }: { labels: unknown; water: Topology }) {
    const list = (name: string) => ((feature(water, water.objects[name] as any) as any).features as any[]).filter((f) => f.geometry?.coordinates.length)
    const rivers = list('rivers').flatMap((f) => ((f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates) as P[][]).map((line) => ({ line: dense(follow(line), 3), cls: Math.max(0, Math.min(12, f.properties.s ?? 0)) })))
    return { labels, lakes: fillMesh(list('lakes').map((f) => ({ polys: polysOf(upright(f.geometry)) }))), rivers: lineMesh(rivers) }
  },
  towns(data: { towns: City[]; districts: City[] }) {
    towns = data.towns
    for (const t of towns) { const k = cellOf(t[1], t[2]), c = cells.get(k); if (c) c.push(t); else cells.set(k, [t]) }
    return data.districts
  },
  /** Pueblos de una zona, de mayor a menor. */
  townsIn(_d, { x0, y0, x1, y1, floor }: { x0: number; y0: number; x1: number; y1: number; floor: number }) {
    const out: City[] = []
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (const t of cells.get(cellOf(x, y)) ?? []) if (t[3] >= floor) out.push(t)
    return out.sort((a, b) => b[3] - a[3]).slice(0, 4000)
  },
  findTowns(_d, { n }: { n: string }) {
    plain ??= towns.map((t) => [normalize(t[0]), t[5] ? normalize(t[5]) : ''])
    const out: City[] = []
    for (let i = 0; i < towns.length && out.length < 60; i++) if (plain[i][0].startsWith(n) || (plain[i][1] && plain[i][1].startsWith(n))) out.push(towns[i])
    return out
  },
  json: (data) => data,
  grid: (_d, { step }) => gridMesh(step),
}

const buffers = (x: any, out: ArrayBuffer[] = []) => { if (ArrayBuffer.isView(x)) out.push(x.buffer as ArrayBuffer); else if (x && typeof x === 'object' && !Array.isArray(x)) Object.values(x).forEach((v) => buffers(v, out)); return out }
addEventListener('message', async ({ data: { id, job, url, extra } }: MessageEvent) => {
  try {
    const raw = url ? await fetch(url).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() }) : null, value = jobs[job](raw, extra)
    ;(postMessage as (m: unknown, t: Transferable[]) => void)({ id, value }, buffers(value))
  } catch (e) { postMessage({ id, error: String(e) }) }
})
