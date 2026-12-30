import type { Ring } from '../db'
import type { Pt } from './gestures'
import { unit, type Vec } from './camera'
import { inside, ringsOf, type Fill, type Lines, type Outlines } from './mesh'
import url110 from 'world-atlas/countries-110m.json?url'
import url50 from 'world-atlas/countries-50m.json?url'
import url10 from 'world-atlas/countries-10m.json?url'
import urlCities from '../geo/cities.json?url'
import urlTowns from '../geo/towns.json?url'
import urlRegions from '../geo/regions.json?url'
import urlNature from '../geo/nature.json?url'
import population from '../geo/population.json'
import names from '../geo/countries-es.json'

interface Spot { center: Pt; radius: number; /** Rótulo y tamaño de la parte principal. */ label: Pt; size: number; at: Vec; mark: Vec }
export interface Country extends Spot { id: string; name: string; pop?: number; density?: number }
/** Provincia, estado… `group` indica una región que agrupa varias (Andalucía, Toscana). */
export interface Region extends Spot { name: string; original?: string; cc: string; inside?: string; group: boolean }
export interface Zones<T> { items: T[]; shape: Outlines; lines: Lines }
export interface Countries extends Zones<Country> { fill: Fill }
export type City = [name: string, lon: number, lat: number, pop: number, cc: string, original?: string]
export type NatureLabel = [name: string, lon: number, lat: number, size: number, kind: 't' | 'i' | 'm' | 'a' | 'c']
export interface Nature { labels: NatureLabel[]; lakes: Fill; rivers: Lines }

/** Habitantes por km²: límite superior de cada tramo y su color. */
export const DENSITY: [number, string][] = [[10, '#fdf1dc'], [50, '#fbd9a5'], [100, '#f6b26f'], [250, '#e8804d'], [500, '#c64a3c'], [Infinity, '#81223f']]

type Lane = 'shapes' | 'towns'
const workers: Partial<Record<Lane, Worker>> = {}
let last = 0
const waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>(), done = new Map<string, Promise<any>>()
/** Encarga un trabajo a un proceso aparte. Los pueblos van en el suyo, para no esperar a que se preparen los países. */
function send<T>(job: string, url?: string, extra?: unknown, lane: Lane = 'shapes'): Promise<T> {
  return new Promise<T>((ok, no) => {
    let w = workers[lane]
    if (!w) {
      w = workers[lane] = new Worker(new URL('./atlas.worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = ({ data }) => { const x = waiting.get(data.id); waiting.delete(data.id); if (data.error) x?.no(new Error(data.error)); else x?.ok(data.value) }
      w.onerror = () => { waiting.forEach((x) => x.no(new Error('No se pudo preparar el mapa'))); waiting.clear(); delete workers[lane] }
    }
    waiting.set(++last, { ok, no })
    w.postMessage({ id: last, job, url: url && new URL(url, location.href).href, extra })
  })
}
function ask<T>(job: string, url?: string, extra?: unknown, lane?: Lane): Promise<T> {
  const key = `${job} ${url ?? JSON.stringify(extra)}`
  if (!done.has(key)) done.set(key, send<T>(job, url, extra, lane).catch((e) => { done.delete(key); throw e }))
  return done.get(key)!
}
const marked = <T extends Spot, Z extends Zones<T>>(z: Z) => { for (const x of z.items) { x.at = unit(...x.center); x.mark = unit(...x.label) } return z }
const URLS = { low: url110, mid: url50, high: url10 }
export const loadCountries = (detail: keyof typeof URLS) => ask<Countries>('countries', URLS[detail], { population, names, limits: DENSITY.map((d) => d[0]) }).then((z) => (z.items[0].at ? z : marked<Country, Countries>(z)))
export const loadRegions = () => ask<Zones<Region>>('regions', urlRegions).then((z) => (z.items[0].at ? z : marked<Region, Zones<Region>>(z)))
export const loadNature = () => ask<Nature>('nature', urlNature)
export const loadCities = () => ask<City[]>('json', urlCities)
/** Prepara los pueblos en su proceso y devuelve los barrios. */
export const loadTowns = () => ask<City[]>('towns', urlTowns, undefined, 'towns')
export interface Box { x0: number; y0: number; x1: number; y1: number; floor: number }
export const townsIn = (box: Box) => send<City[]>('townsIn', undefined, box, 'towns')
export const findTowns = (n: string) => loadTowns().then(() => send<City[]>('findTowns', undefined, { n }, 'towns'))
export const loadGrid = (step: number) => ask<Lines>('grid', undefined, { step })

const angle = (a: Vec, b: Vec) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))
/** Elementos que contienen un punto. */
export function allAt<T extends Spot>(z: Zones<T>, p: Pt): T[] { const v = unit(...p); return z.items.filter((x, i) => angle(v, x.at) <= x.radius + 1e-6 && inside(z.shape, i, p)) }
/** Región en un punto. Con `group` se prefiere la que agrupa a otras, si existe. */
export function regionAt(z: Zones<Region>, p: Pt, group: boolean) { const hit = allAt(z, p); return hit.find((r) => r.group === group) ?? hit[0] }
const five = (n: number) => Math.round(n * 1e5) / 1e5
export const regionRings = (z: Zones<Region>, r: Region): Ring[] => ringsOf(z.shape, z.items.indexOf(r), true).map((ring) => ring.slice(0, -1).map(([x, y]): Pt => [five(x > 180 ? x - 360 : x < -180 ? x + 360 : x), five(y)])).filter((x) => x.length > 2)
