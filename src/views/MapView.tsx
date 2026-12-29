import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { geoArea, geoCentroid, geoContains, geoDistance, geoGraticule, geoMercator, geoOrthographic, geoPath, type GeoProjection } from 'd3-geo'
import { busiest, pace, placeSpans, axis, fromAxis, yearLabel } from '../lib/when'
import { WhenInput } from './Timeline'
import { feature } from 'topojson-client'
import type { Topology } from 'topojson-specification'
import type { Feature, Geometry, MultiPolygon, Polygon } from 'geojson'
import { FileText, Folder, Globe, Hand, History, Landmark, Pause, Play, Map as MapIcon, MapPin, Minus, Mountain, Palette, PenTool, Pencil, Plus, SlidersHorizontal, Trash2, Undo2, X } from 'lucide-react'
import url110 from 'world-atlas/countries-110m.json?url'
import url50 from 'world-atlas/countries-50m.json?url'
import url10 from 'world-atlas/countries-10m.json?url'
import urlCities from '../geo/cities.json?url'
import urlTowns from '../geo/towns.json?url'
import population from '../geo/population.json'
import namesEs from '../geo/countries-es.json'
import { COLORS, db, type DeckChoice, type Overlay, type Place, type Ring, type Route, type Scale } from '../db'
import { NO_FILTER, compare, pageFilter, useRoutes, useAlbums, useMedia, usePages, usePlaces, usePlacements, type Filter } from '../hooks'
import { descendantAlbums, deletePlace, linkPlace, savePlace, storeImage, stylePlace, uid, type ZoneLook } from '../lib/ops'
import { mainPart, parseCoords, ringContains, ringToPolygon } from '../lib/geo'
import { attachGestures, cssVar, fitCanvas, onTheme, type Handlers, type Pt } from '../lib/gestures'
import { normalize } from '../lib/text'
import { RELIEF_LEGEND, SOURCES, TileLayer, drawPicture, tileZoom, type Layer } from '../lib/tiles'
import { dragCorner, moveCorners, spread, startCorners } from '../lib/overlays'
import { OverlayList, RouteCard, RouteList, Tour, addStop, dropLast, placed } from './MapExtras'
import { SitePeek } from '../SitePeek'
import { loadNature, loadRegions, regionAt, regionRings, type Nature, type Region } from '../lib/regions'
import { outline, searchOnline, sitesAround, type Guest, type Site } from '../lib/sites'
import { PagePeek } from '../PagePeek'
import { PlaceDeck, usePlaceDeck } from '../PlaceDeck'
import { pickSlides, validChoice } from '../lib/deck'
import { FONT } from '../lib/nodeArt'
import { ColorAlpha } from '../ColorAlpha'
import { Field, FilterFields, Modal, Picker, SavedViews, fail } from '../ui'

interface Country { id: string; name: string; geometry: Geometry; center: Pt; radius: number; /** Rótulo y tamaño de la parte principal. */ label: Pt; size: number; pop?: number; density?: number }
type City = [name: string, lon: number, lat: number, pop: number, cc: string, original?: string]
interface Cam { lon: number; lat: number; k: number }
interface Config { filter: Filter; flat: boolean; borders: boolean; cities: boolean; base: Base; detail: boolean; regions: boolean; nature: boolean; sites: boolean; routes: boolean; cam: Cam
  /** Año mostrado (sin valor, todas las épocas) y si se ven los lugares sin fecha. */
  year?: number; undated: boolean }
type Base = 'mapa' | 'satelite' | 'relieve' | 'poblacion'
type Tool = 'explorar' | 'punto' | 'zona' | 'paises' | 'ruta' | 'imagen'
type Draft = Omit<Place, 'createdAt' | 'updatedAt'>
/** Se abre en satélite, o en la última vista que se haya elegido. */
const savedBase = (): Base => { const b = localStorage.getItem('mapa-vista') as Base | null; return b && ['mapa', 'satelite', 'relieve', 'poblacion'].includes(b) ? b : 'satelite' }
const START: Config = { filter: NO_FILTER, flat: false, borders: true, cities: true, base: savedBase(), detail: true, regions: true, nature: true, sites: true, routes: true, undated: true, cam: { lon: 60, lat: 25, k: 0 } }
const MAX = 40_000_000
const BASES: [Base, string][] = [['mapa', 'Mapa'], ['satelite', 'Satélite'], ['relieve', 'Relieve'], ['poblacion', 'Población']]
/** Habitantes por km²: límite superior de cada tramo y su color. */
const DENSITY: [number, string][] = [[10, '#fdf1dc'], [50, '#fbd9a5'], [100, '#f6b26f'], [250, '#e8804d'], [500, '#c64a3c'], [Infinity, '#81223f']]
const NO_DATA = '#d9d9de'
const densityColor = (d?: number) => (d === undefined ? NO_DATA : DENSITY.find(([max]) => d < max)![1])
const count = (n: number) => n.toLocaleString('es')
/** Pueblos agrupados en celdas de un grado para dibujar solo los de la zona visible. */
type Grid = Map<string, City[]>
let memory = START

const cache = new Map<string, Promise<Country[]>>()
function loadCountries(url: string) {
  if (!cache.has(url)) cache.set(url, fetch(url).then((r) => r.json()).then((topo: Topology) => {
    const fc = feature(topo, topo.objects.countries as any) as unknown as { features: Feature<Polygon | MultiPolygon, { name: string }>[] }
    return fc.features.map((f) => {
      const id = f.id ? String(f.id) : f.properties.name
      const center = geoCentroid(f) as Pt
      let radius = 0
      const rings = f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.map((p) => p[0])
      for (const r of rings) for (const p of r) radius = Math.max(radius, geoDistance(center, p as Pt))
      const pop = (population as Record<string, number>)[id], km2 = geoArea(f) * 6371 ** 2
      return { pop, density: pop && pop / km2, id, name: (namesEs as Record<string, string>)[id] ?? f.properties.name, geometry: f.geometry, center, radius, ...mainPart(f.geometry) }
    })
  }).catch((e) => { cache.delete(url); throw e }))
  return cache.get(url)!
}

const SCALES: Record<Scale, string> = { territorio: 'Territorio', localidad: 'Localidad', edificio: 'Edificio o lugar concreto' }
/** Aumento (respecto al globo completo) a partir del cual se rotula cada escala. */
const LABEL_AT: Record<Scale, number> = { territorio: 1, localidad: 2.5, edificio: 12 }
const FILL_ALPHA = 0.32
const blank = (): Draft => ({ id: uid(), name: '', description: '', color: COLORS[1], scale: 'territorio', countries: [], rings: [] })

export function MapView() {
  const [params, setParams] = useSearchParams()
  const places = usePlaces(), pages = usePages() ?? [], albums = useAlbums() ?? [], placements = usePlacements() ?? []
  const refs = useLiveQuery(() => db.placeRefs.toArray()) ?? []
  const [c, setC] = useState(memory)
  const [tool, setTool] = useState<Tool>('explorar')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [path, setPath] = useState<Ring>([]) // trazo en curso
  const [freehand, setFreehand] = useState(false)
  const [form, setForm] = useState(false)
  const [found, setFound] = useState<string[]>([])
  const [spot, setSpot] = useState<Country | null>(null)
  const [panel, setPanel] = useState(innerWidth > 900)
  const [picking, setPicking] = useState(false)
  const [styling, setStyling] = useState(innerWidth > 900)
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  const [geo, setGeo] = useState<{ low?: Country[]; mid?: Country[]; high?: Country[]; cities?: City[]; towns?: City[]; districts?: City[]; grid?: Grid; regions?: Region[]; nature?: Nature }>({})
  /** Lugar señalado que todavía no está en la biblioteca: pueblo, región, monumento o resultado de internet. */
  const [guest, setGuest] = useState<Guest | null>(null)
  const [sites, setSites] = useState<Site[]>([])
  const [online, setOnline] = useState<{ q: string; list?: Guest[]; error?: string } | null>(null)
  const [unit, setUnit] = useState<'pais' | 'region' | 'provincia'>('pais')
  const [offline, setOffline] = useState(false)
  const routes = useRoutes() ?? [], overlays = useLiveQuery(async () => (await db.overlays.toArray()).sort((a, b) => a.createdAt - b.createdAt)) ?? []
  const [routeId, setRouteId] = useState(''), [tour, setTour] = useState(-1)
  /** Mapa antiguo que se está colocando; se guarda al terminar. */
  const [placing, setPlacing] = useState<Overlay | null>(null), [keep, setKeep] = useState(true)
  const grip = useRef<{ i: number; last: Pt } | null>(null)
  const [playing, setPlaying] = useState(false), [speed, setSpeed] = useState(1)
  const [credits, setCredits] = useState<Layer[]>([])
  const set = (x: Partial<Config>) => setC((o) => ({ ...o, ...x }))
  useEffect(() => { memory = c }, [c])

  const spans = useMemo(() => placeSpans(places ?? [], refs, pages), [places, refs, pages])
  const ages = useMemo(() => { const all = [...spans.values()].flat().map(axis); return all.length ? [Math.min(...all), Math.max(...all)] : null }, [spans])
  const filtered = useMemo(() => {
    if (!c.filter.albumId && !c.filter.tagIds.length) return places ?? []
    const ok = pageFilter(c.filter, placements)
    const inside = c.filter.albumId && !c.filter.tagIds.length ? descendantAlbums(c.filter.albumId, placements) : new Set<string>()
    const good = new Set(pages.filter(ok).map((p) => p.id))
    const ids = new Set(refs.filter((r) => (r.kind === 'page' ? good.has(r.refId) : inside.has(r.refId))).map((r) => r.placeId))
    return (places ?? []).filter((p) => ids.has(p.id))
  }, [places, pages, placements, refs, c.filter])
  const visible = useMemo(() => (c.year === undefined ? filtered : filtered.filter((p) => { const s = spans.get(p.id); return s ? s[0] <= c.year! && s[1] >= c.year! : c.undated })), [filtered, spans, c.year, c.undated])

  // Reproducir la historia: el año avanza solo hasta el final.
  const year = useRef(c.year)
  year.current = c.year
  useEffect(() => {
    if (!playing || year.current === undefined || !spans.size) return
    const p = pace([...spans.values()])
    let t = p.when(year.current), last = performance.now(), shown = 0, id = 0
    if (t >= 0.999 || year.current >= p.year(1)) t = 0
    const go = (now: number) => {
      t = Math.min(1, t + ((now - last) / 1000 / p.seconds) * speed); last = now
      if (now - shown > 70 || t >= 1) { shown = now; set({ year: p.year(t) }) }
      if (t >= 1) setPlaying(false); else id = requestAnimationFrame(go)
    }
    id = requestAnimationFrame(go)
    return () => cancelAnimationFrame(id)
  }, [playing, speed, spans])

  /* ---------- Lienzo ---------- */
  const canvas = useRef<HTMLCanvasElement>(null)
  const cam = useRef<Cam>({ ...c.cam })
  const frame = useRef(0)
  const moving = useRef(false)
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pointer = useRef<Pt | null>(null)
  const vertex = useRef<[number, number] | null>(null)
  const stroke = useRef<Ring | null>(null)
  const scaleBar = useRef<HTMLDivElement>(null)
  const deck = useRef<HTMLElement>(null)
  /** Punto exacto en el que se ha pulsado un lugar; la tarjeta sale de ahí. */
  const [pressed, setPressed] = useState<{ here: string; at: Pt } | null>(null)
  const size = (): Pt => { const r = canvas.current?.getBoundingClientRect(); return r ? [r.width, r.height] : [1, 1] }
  const base = () => { const [w, h] = size(); return c.flat ? w / 6.4 : Math.min(w, h) * 0.45 }
  const projection = (): GeoProjection => {
    const [w, h] = size(), { lon, lat, k } = cam.current
    const p = c.flat ? geoMercator().rotate([-lon, 0]).center([0, lat]) : geoOrthographic().rotate([-lon, -lat])
    return p.scale(k).translate([w / 2, h / 2]).clipExtent([[-20, -20], [w + 20, h + 20]]).precision(0.4)
  }
  const locate = (p: Pt): Pt | null => {
    const [w, h] = size()
    if (!c.flat && Math.hypot(p[0] - w / 2, p[1] - h / 2) > cam.current.k) return null
    const g = projection().invert!(p)
    return g && isFinite(g[0]) && isFinite(g[1]) ? [g[0], g[1]] : null
  }
  const clampCam = () => {
    const m = cam.current
    m.lon = ((m.lon + 540) % 360) - 180
    m.lat = Math.max(c.flat ? -80 : -90, Math.min(c.flat ? 82 : 90, m.lat))
    m.k = Math.max(base() * 0.8, Math.min(MAX, m.k))
  }

  const layers = useRef<Partial<Record<Layer, TileLayer>>>({})
  const failing = useRef(false), crediting = useRef<Layer | null>(null), flying = useRef(false)
  /** Poblaciones rotuladas ahora mismo, para poder pulsarlas. */
  const near2 = useRef<[number, number, Guest][]>([])
  const townsIn = (): City[] => {
    if (!geo.grid) return []
    const [w, h] = size(), { lon, lat, k } = cam.current, r = Math.min(12, (Math.hypot(w, h) / 2 / k) * 57.3)
    const rx = Math.min(30, r / Math.max(0.15, Math.cos(lat / 57.3))), out: City[] = []
    for (let y = Math.floor(lat - r); y <= lat + r; y++) for (let x = Math.floor(lon - rx); x <= lon + rx; x++) out.push(...(geo.grid.get(`${((x + 540) % 360) - 180},${y}`) ?? []))
    return out.sort((a, b) => b[3] - a[3])
  }

  const draw = () => {
    frame.current = 0
    const cv = canvas.current
    if (!cv) return
    if (!cam.current.k) cam.current.k = base()
    const g = cv.getContext('2d')!, d = devicePixelRatio || 1, [w, h] = size(), { lon, lat, k } = cam.current
    const proj = projection(), path2 = geoPath(proj, g), zoom = k / base(), here: Pt = [lon, lat]
    const diag = Math.hypot(w, h) / 2
    const reach = c.flat ? (diag / k > 1 ? 4 : (diag / k) * 1.2) : Math.asin(Math.min(1, diag / k)) + 0.02
    const near = (p: Pt, r = 0) => geoDistance(here, p) <= reach + r
    const sat = c.base === 'satelite', pale = c.base === 'relieve' || c.base === 'poblacion'
    const view = { lon, lat, k, w, h, dpr: d, flat: c.flat, locate }
    // Las calles entran cuando OpenStreetMap ya rotula todos los pueblos; antes los muestra el mapa propio.
    const use: Layer | null = sat || c.base === 'relieve' ? c.base as Layer : c.base === 'mapa' && c.detail && tileZoom(view) >= 12 ? 'calles' : null
    const col = Object.fromEntries(['sea', 'land', 'border', 'ink', 'bg', 'grid'].map((n) => [n, cssVar(`--${n}`)]))
    if (sat) Object.assign(col, { ink: '#ffffff', bg: '#10151fcc', border: '#ffffffb0', land: '#3b4a3a', sea: '#0c2340' })
    else if (pale || use) Object.assign(col, { ink: '#1c1f2b', bg: '#ffffff', border: pale ? '#6d6a60' : '#a9a48f', land: c.base === 'relieve' ? '#acd0a5' : '#fbf8ee', sea: '#c9dff2', grid: '#b1cde6' })
    const fill = (geom: any, style: string, alpha = 1) => { g.beginPath(); path2(geom); g.globalAlpha = alpha; g.fillStyle = style; g.fill(); g.globalAlpha = 1 }
    const line = (style: string, width: number) => { g.strokeStyle = style; g.lineWidth = width; g.stroke() }

    g.setTransform(d, 0, 0, d, 0, 0)
    g.clearRect(0, 0, w, h)
    if (c.flat) { g.fillStyle = col.sea; g.fillRect(0, 0, w, h) } else fill({ type: 'Sphere' }, col.sea)
    const stepDeg = zoom < 3 ? 15 : zoom < 12 ? 5 : zoom < 40 ? 1 : 0
    if (stepDeg) { g.beginPath(); path2(geoGraticule().step([stepDeg, stepDeg]).extent([[lon - 180, -85], [lon + 180, 85.01]])()); line(col.grid, 0.6) }

    const rough = moving.current
    const set3 = zoom > 6 && geo.high && !(rough && zoom < 25) ? geo.high : zoom > 1.6 && geo.mid ? geo.mid : rough ? geo.low : geo.mid ?? geo.low
    const list = (set3 ?? geo.low ?? []).filter((x) => near(x.center, x.radius))
    for (const x of list) { g.beginPath(); path2(x.geometry); g.fillStyle = c.base === 'poblacion' ? densityColor(x.density) : col.land; g.fill(); line(c.borders ? col.border : col.land, c.borders ? 0.8 : 1) }

    const drawTiles = (name: Layer) => {
      const layer = (layers.current[name] ??= new TileLayer(SOURCES[name], () => redraw()))
      g.save()
      if (!c.flat) { g.beginPath(); path2({ type: 'Sphere' } as any); g.clip() }
      const r = layer.draw(g, view, !flying.current || !rough)
      g.restore()
      return r
    }
    // Lagos y ríos propios, donde el fondo no los trae ya.
    if (c.nature && geo.nature && !sat && use !== 'calles' && !(rough && zoom < 6)) {
      const rank = 1 + Math.log2(Math.max(1, zoom)) * 1.8
      g.lineJoin = 'round'
      if (c.base !== 'relieve') for (const x of geo.nature.lakes) if (x.radius * k > 1.5 && near(x.center, x.radius)) fill(x.geometry, col.sea)
      if (c.base !== 'relieve') { g.beginPath(); for (const x of geo.nature.rivers) if (x.rank <= rank && near(x.center, x.radius)) path2(x.geometry); line('#6fa8d6', zoom > 12 ? 1.3 : 0.8) }
    }
    let covered = false
    if (use) {
      const { ready, failed } = drawTiles(use)
      covered = use === 'calles' && ready > 0.5
      if (failed !== failing.current) { failing.current = failed; setOffline(failed) }
      if (c.borders && use !== 'calles') for (const x of list) { g.beginPath(); path2(x.geometry); line(col.border, sat ? 1.1 : 0.8) }
      // De cerca, nombres de barrios, calles y sitios sobre el satélite y el relieve.
      if (use !== 'calles' && c.cities && tileZoom(view) >= 12) { drawTiles('vias'); covered = drawTiles('rotulos').ready > 0.5 }
    } else if (failing.current) { failing.current = false; setOffline(false) }
    if (use !== crediting.current) { crediting.current = use; setCredits(use ? [use] : []) }

    /* Mapas antiguos: sobre el fondo y bajo los lugares. */
    const inFront = (p: Pt) => c.flat || geoDistance(here, p) < Math.PI / 2 - 0.01
    for (const o of overlays) {
      const x = placing?.id === o.id ? placing : o
      if (!x.visible) continue
      const on = spread(x.corners)
      drawPicture(g, view, x.imageId, async () => (await db.images.get(x.imageId))?.blob, x.alpha, (u, v) => { const p = on(u, v); return inFront(p) ? proj(p) as Pt : null }, () => redraw())
    }

    const regionsOn = c.regions && geo.regions && zoom > 3.5 && use !== 'calles' && !(rough && zoom < 8)
    const shown = regionsOn ? geo.regions!.filter((x) => x.size * k > 14 && near(x.center, x.radius)) : []
    if (shown.length) {
      g.beginPath(); for (const x of shown) if (!x.group) path2(x.geometry)
      g.setLineDash([4, 3]); g.globalAlpha = 0.75; line(col.border, 0.8); g.globalAlpha = 1; g.setLineDash([])
    }

    const editing = draft && tool !== 'explorar' ? draft : null
    const byCountry = new Map<string, Country[]>()
    for (const x of list) byCountry.set(x.id, [...(byCountry.get(x.id) ?? []), x])
    const paint = (p: Pick<Place, 'countries' | 'rings' | keyof ZoneLook>, strong: boolean) => {
      const shapes: any[] = [...p.countries.flatMap((id) => byCountry.get(id) ?? []).map((x) => x.geometry), ...p.rings.filter((r) => r.length > 2).map(ringToPolygon)]
      for (const s of shapes) {
        // El lugar seleccionado se distingue por el grosor: su transparencia se ve tal como se ha elegido.
        fill(s, p.fill ?? p.color, p.fillAlpha ?? FILL_ALPHA)
        g.globalAlpha = p.lineAlpha ?? 1; line(p.color, strong ? 3.5 : 1.6); g.globalAlpha = 1
      }
    }
    for (const p of visible) if (p.id !== editing?.id) paint(p, found.includes(p.id))
    if (editing) paint(editing, true)
    if (guest?.rings) for (const r of guest.rings) { fill(ringToPolygon(r), '#2b5bd7', 0.14); g.setLineDash([7, 4]); line('#2b5bd7', 2.2); g.setLineDash([]) }

    /* Rutas: caminos más cortos entre paradas, numeradas en la que se está viendo. */
    const legs = (r: Route) => placed(r, whereIs)
    if (c.routes || routeId) for (const r of routes) {
      const on = r.id === routeId, stops = legs(r)
      if ((!on && !c.routes) || stops.length < 2) continue
      g.lineJoin = g.lineCap = 'round'
      g.beginPath(); path2({ type: 'LineString', coordinates: stops.map((s) => s.point) } as any); line(sat ? '#10151f99' : '#ffffffcc', on ? 7 : 4.5); line(r.color, on ? 3.5 : 2)
      g.lineCap = 'butt'
    }

    /* Rótulos: se descartan los que se solaparían. */
    const boxes: [number, number, number, number][] = []
    const label = (text: string, x: number, y: number, font: string, color: string, force = false) => {
      g.font = font
      const tw = g.measureText(text).width / 2 + 4, b: [number, number, number, number] = [x - tw, y - 11, x + tw, y + 5]
      if (!force && boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) return false
      boxes.push(b)
      g.textAlign = 'center'; g.lineJoin = 'round'; g.strokeStyle = col.bg; g.lineWidth = 3.5; g.strokeText(text, x, y); g.fillStyle = color; g.fillText(text, x, y)
      return true
    }
    const at = (p: Pt) => { if (!near(p)) return null; const s = proj(p); return s && s[0] > 0 && s[1] > 0 && s[0] < w && s[1] < h ? s : null }
    const family = FONT
    const badges: Pt[] = []
    const walk = routes.find((r) => r.id === routeId)
    if (walk) legs(walk).forEach((x, i) => {
      const s = at(x.point), now = tour === i, r = now ? 14 : 11
      if (!s) return
      g.beginPath(); g.arc(s[0], s[1], r, 0, 7); g.fillStyle = now ? walk.color : sat ? '#10151f' : col.bg; g.fill(); line(now ? '#ffffff' : walk.color, 2.5)
      g.font = `600 ${now ? 14 : 12}px ${family}`; g.textAlign = 'center'; g.fillStyle = now ? '#ffffff' : col.ink; g.fillText(String(i + 1), s[0], s[1] + 4.5)
      boxes.push([s[0] - r, s[1] - r, s[0] + r, s[1] + r]); badges.push([s[0], s[1]])
      label(x.name, s[0], s[1] - r - 7, `700 14px ${family}`, col.ink, now)
    })
    for (const p of [...visible].sort((a, b) => +found.includes(b.id) - +found.includes(a.id))) {
      if (p.id === editing?.id) continue
      const on = found.includes(p.id)
      if (p.point) {
        const s = at(p.point)
        if (!s) continue
        const r = on ? 8 : zoom >= LABEL_AT[p.scale] ? 6 : 3.5
        g.beginPath(); g.arc(s[0], s[1], r, 0, 7); g.globalAlpha = p.lineAlpha ?? 1; g.fillStyle = p.color; g.fill(); line(col.bg, 2); g.globalAlpha = 1
        if (on || zoom >= LABEL_AT[p.scale]) label(p.name, s[0], s[1] - r - 6, `700 15px ${family}`, col.ink, on)
      } else {
        const center = centerOf(p, geo.low)
        const s = center && at(center)
        if (s) label(p.name, s[0], s[1], `700 16px ${family}`, col.ink, on)
      }
    }
    /* Población: círculos con superficie proporcional a los habitantes. */
    if (c.base === 'poblacion' && geo.cities && zoom > 1.5) {
      const unit = Math.min(3.4, 0.55 * zoom ** 0.42)
      let n = 0
      for (const t of [...geo.cities, ...(zoom > 25 ? townsIn() : [])]) {
        const r = unit * Math.sqrt(t[3] / 100000)
        if (n > 700 || (r < 0.9 && zoom < 25)) break
        const s = at([t[1], t[2]])
        if (!s) continue
        n++
        g.beginPath(); g.arc(s[0], s[1], Math.max(1.5, r), 0, 7); g.fillStyle = '#2b2f7a59'; g.fill(); line('#2b2f7a', 0.8)
      }
    }
    near2.current = []
    if (c.cities && geo.cities && zoom > 2.2 && !rough && !covered) {
      const min = zoom < 5 ? 4e6 : zoom < 12 ? 1e6 : zoom < 30 ? 3e5 : 0
      let n = 0
      const floor = zoom < 45 ? 20000 : zoom < 90 ? 8000 : zoom < 180 ? 2500 : 0
      for (const t of [...geo.cities, ...(zoom > 25 ? townsIn() : [])]) {
        if (t[3] < (t[3] < 50000 ? floor : min) || n > 160) break
        const s = at([t[1], t[2]])
        if (!s) continue
        n++
        near2.current.push([s[0], s[1], townGuest(t)])
        if (badges.some((b) => Math.hypot(b[0] - s[0], b[1] - s[1]) < 15)) continue // no tapa el número de una parada
        g.beginPath(); g.arc(s[0], s[1], t[3] < 50000 ? 1.6 : 2.2, 0, 7); g.fillStyle = col.ink; g.fill()
        label(t[0], s[0], s[1] - 7, `${t[3] >= 50000 ? 500 : 400} ${t[3] < 5000 ? 12 : 13}px ${family}`, col.ink)
        boxes.push([s[0] - 4, s[1] - 4, s[0] + 4, s[1] + 4])
      }
    }
    if (c.cities && !covered && !rough && zoom > 300) for (const t of geo.districts ?? []) {
      const s = at([t[1], t[2]])
      if (s && label(t[0], s[0], s[1], `italic 400 12px ${family}`, col.ink)) near2.current.push([s[0], s[1], townGuest(t)])
    }
    if (c.sites && !rough && tileZoom(view) >= 12) for (const x of sites) {
      const s = at([x.lon, x.lat])
      if (!s) continue
      g.save(); g.translate(s[0], s[1]); g.rotate(Math.PI / 4); g.fillStyle = guest?.wiki === x.id ? '#d9442c' : '#6b3fa0'; g.fillRect(-4.5, -4.5, 9, 9); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(-4.5, -4.5, 9, 9); g.restore()
      label(x.name, s[0], s[1] - 10, `600 12px ${family}`, sat ? col.ink : '#4b2a75')
      near2.current.push([s[0], s[1], { key: `wiki-${x.id}`, name: x.name, note: '', point: [x.lon, x.lat], scale: 'edificio', wiki: x.id }])
    }
    if (guest) { const s = at(guest.point); if (s && !guest.rings?.length && !guest.wiki) { g.beginPath(); g.arc(s[0], s[1], 7, 0, 7); g.fillStyle = '#2b5bd7'; g.fill(); line('#fff', 2.5); label(guest.name, s[0], s[1] - 13, `700 14px ${family}`, col.ink) } }
    if (shown.length && !rough && !covered) for (const x of [...shown].sort((a, b) => +b.group - +a.group || b.size - a.size)) {
      const px = x.size * k
      if (px < (x.group ? 60 : 38) || px > (x.group ? 420 : 1500)) continue
      const s = at(x.label)
      if (s) for (const dy of [0, 20, -22]) if (label(x.name, s[0], s[1] + dy, `${x.group ? 700 : 600} ${x.group ? 13 : 12}px ${family}`, sat ? '#ffe9b8' : '#7a5a2c')) break
    }
    if (c.nature && geo.nature && !rough && use !== 'calles' && !covered) for (const x of geo.nature.labels) {
      const px = x[3] * k
      if (px < 34) break // van de mayor a menor
      if (px > 900 && x[4] !== 'm') continue
      const s = at([x[1], x[2]])
      if (s) label(x[0], s[0], s[1], `italic 500 ${x[4] === 'm' ? 13 : 12}px ${family}`, sat ? '#d7ecff' : x[4] === 'm' || x[4] === 'a' ? '#28608f' : '#6a5136')
    }
    if (c.borders && !rough) for (const x of [...list].sort((a, b) => b.size - a.size)) {
      if (x.size * k < 40 || zoom > 60) continue
      const s = at(x.label)
      if (s) for (const dy of [0, 24, -30]) if (label(x.name, s[0], s[1] + dy, `600 13px ${family}`, col.ink)) break // se aparta de las ciudades
    }

    if (editing) {
      const dots = (r: Ring) => r.forEach((p) => { const s = at(p); if (s) { g.beginPath(); g.arc(s[0], s[1], 5, 0, 7); g.fillStyle = col.bg; g.fill(); line(editing.color, 2.5) } })
      const live = stroke.current ?? path
      if (live.length) {
        const cursor = pointer.current && !stroke.current && !freehand ? locate(pointer.current) : null
        g.beginPath(); path2({ type: 'LineString', coordinates: cursor ? [...live, cursor] : live }); line(editing.color, 2.5)
        if (!stroke.current) dots(live)
      }
      if (tool === 'zona' && !freehand && !path.length) editing.rings.filter((r) => r.length < 150).forEach(dots)
      if (editing.point) { const s = at(editing.point); if (s) { g.beginPath(); g.arc(s[0], s[1], 8, 0, 7); g.globalAlpha = editing.lineAlpha ?? 1; g.fillStyle = editing.color; g.fill(); line(col.bg, 2.5); g.globalAlpha = 1 } }
    }
    if (placing) for (const p of placing.corners) { const s = inFront(p) && at(p); if (s) { g.beginPath(); g.arc(s[0], s[1], 9, 0, 7); g.fillStyle = '#ffffff'; g.fill(); line('#2b5bd7', 3) } }
    if (anchor) {
      const s = at(anchor), inside = !!s && s[0] > 0 && s[0] < w && s[1] > 0 && s[1] < h
      if (s && !one?.point) { g.beginPath(); g.arc(s[0], s[1], 10, 0, 7); g.fillStyle = '#ffffffc4'; g.fill(); line('#1c1f2b', 1.5) }
      const el = deck.current
      if (el) {
        el.style.visibility = inside ? 'visible' : 'hidden'
        if (s && inside) {
          const dw = el.offsetWidth, dh = el.offsetHeight, gap = 18, right = s[0] + gap + dw < w - 60, left = s[0] - gap - dw > 10
          const x = right ? s[0] + gap : left ? s[0] - gap - dw : Math.max(10, Math.min(w - dw - 10, s[0] - dw / 2))
          const y = right || left ? s[1] - dh + 6 : s[1] - gap - dh > 62 ? s[1] - gap - dh : s[1] + gap
          el.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.max(62, Math.min(h - dh - 10, y)))}px)`
        }
      }
    }
    if (scaleBar.current) {
      const kmPx = 6371 / k * (c.flat ? Math.cos(lat * Math.PI / 180) : 1), raw = kmPx * 140, p10 = 10 ** Math.floor(Math.log10(raw))
      const km = [5, 2, 1].map((m) => m * p10).find((m) => m <= raw) ?? p10
      scaleBar.current.style.width = `${km / kmPx}px`
      scaleBar.current.textContent = km >= 1 ? `${km.toLocaleString('es')} km` : `${Math.round(km * 1000)} m`
    }
  }
  const drawRef = useRef(draw)
  drawRef.current = draw
  const redraw = () => { frame.current ||= requestAnimationFrame(() => drawRef.current()) }
  const motion = () => {
    moving.current = true
    clearTimeout(idle.current)
    idle.current = setTimeout(() => { moving.current = false; set({ cam: { ...cam.current } }); redraw() }, 160)
    redraw()
  }

  const fly = useRef(0)
  const flyTo = (to: Partial<Cam>) => {
    cancelAnimationFrame(fly.current)
    if (!cam.current.k) cam.current.k = base()
    const from = { ...cam.current }, end = { ...from, ...to }, t0 = performance.now()
    const dLon = ((end.lon - from.lon + 540) % 360) - 180
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900
    const go = (now: number) => {
      const t = ms ? Math.max(0, Math.min(1, (now - t0) / ms)) : 1, e = t * t * (3 - 2 * t)
      cam.current = { lon: from.lon + dLon * e, lat: from.lat + (end.lat - from.lat) * e, k: Math.exp(Math.log(from.k) + (Math.log(end.k) - Math.log(from.k)) * e) }
      clampCam(); motion()
      flying.current = t < 1
      if (t < 1) fly.current = requestAnimationFrame(go)
    }
    flying.current = true
    fly.current = requestAnimationFrame(go)
  }
  const whereIs = (id: string) => { const p = places?.find((x) => x.id === id), point = p && centerOf(p, geo.low); return point ? { name: p!.name, point } : undefined }
  const route = routes.find((r) => r.id === routeId), stops = route ? placed(route, whereIs) : []
  /** Encuadra una parada de forma que se vea también la siguiente, si no está muy lejos. */
  const toStop = (list: typeof stops, i: number) => {
    const s = list[i], other = list[i + 1] ?? list[i - 1]
    if (!s) return
    const d = other ? geoDistance(s.point, other.point) : 0.1
    flyTo({ lon: s.point[0], lat: s.point[1], k: Math.max(base() * 1.4, Math.min(base() * 60, (Math.min(...size()) * 0.42) / Math.max(0.004, Math.sin(Math.min(d, 1.4))))) })
  }
  const showAll = (list: typeof stops) => {
    if (!list.length) return
    const mid = geoCentroid({ type: 'MultiPoint', coordinates: list.map((s) => s.point) }) as Pt, r = Math.max(0.02, ...list.map((s) => geoDistance(mid, s.point)))
    flyTo({ lon: mid[0], lat: mid[1], k: Math.max(base(), (Math.min(...size()) * 0.4) / Math.sin(Math.min(r, 1.5))) })
  }
  const openRoute = (id: string) => { setFound([]); setSpot(null); setGuest(null); setRouteId(id); setTour(-1); const r = routes.find((x) => x.id === id); if (r) showAll(placed(r, whereIs)) }
  const startTour = (r: Route) => { const list = placed(r, whereIs); setFound([]); setGuest(null); setSpot(null); setRouteId(r.id); setTour(0); if (!wide) setPanel(false); toStop(list, 0) }
  const addOverlay = async (file: File) => {
    try {
      const pic = await createImageBitmap(file).catch(() => { throw new Error('No se ha podido abrir esa imagen.') }), ratio = pic.width / pic.height
      pic.close()
      const [w, h] = size(), { lon, lat, k } = cam.current, wide = Math.min(110, (Math.min(w, h * ratio) * 0.6 / k) * 57.3 / (c.flat ? 1 : Math.cos(lat / 57.3)))
      const now = Date.now(), o: Overlay = { id: uid(), name: file.name.replace(/\.[^.]+$/, '') || 'Mapa antiguo', imageId: await storeImage(file), corners: startCorners([lon, Math.max(-70, Math.min(70, lat))], wide, ratio), alpha: 0.7, visible: true, createdAt: now, updatedAt: now }
      await db.overlays.add(o); place(o)
    } catch (e) { fail(e) }
  }
  const place = (o: Overlay) => { setFound([]); setSpot(null); setGuest(null); setTour(-1); setPlacing({ ...o, visible: true }); setKeep(true); setTool('imagen'); if (innerWidth <= 900) setPanel(false) }
  const showOverlay = (o: Overlay) => { const m = spread(o.corners)(0.5, 0.5), r = Math.max(...o.corners.map((p) => geoDistance(m, p))); flyTo({ lon: m[0], lat: m[1], k: Math.max(base(), (Math.min(...size()) * 0.42) / Math.sin(Math.min(r, 1.5))) }) }
  const donePlacing = async (save: boolean) => { if (save && placing) await db.overlays.update(placing.id, { corners: placing.corners, alpha: placing.alpha, visible: true, updatedAt: Date.now() }); setPlacing(null); setTool('explorar') }
  const show = (p: Place) => {
    setFound([p.id]); setSpot(null); setGuest(null); setPressed(null); setView(null)
    if (!wide && refs.some((r) => r.placeId === p.id)) setPanel(false) // la tarjeta necesita el mapa a la vista
    if (p.point) return flyTo({ lon: p.point[0], lat: p.point[1], k: base() * { territorio: 4, localidad: 12, edificio: 60 }[p.scale] })
    const center = centerOf(p, geo.low)
    if (!center) return
    let r = 0.02
    for (const ring of p.rings) for (const v of ring) r = Math.max(r, geoDistance(center, v))
    for (const x of geo.low ?? []) if (p.countries.includes(x.id)) r = Math.max(r, geoDistance(center, x.label) + Math.min(x.size, 0.6))
    const [w, h] = size()
    flyTo({ lon: center[0], lat: center[1], k: Math.max(base(), (Math.min(w, h) * 0.36) / Math.sin(Math.min(r, 1.5))) })
  }

  /* ---------- Edición ---------- */
  const begin = (t: Tool, from?: Place) => {
    setTour(-1); setFound([]); setSpot(null); setPath([]); setFreehand(false)
    setDraft(from ? { ...from } : { ...blank(), scale: t === 'punto' ? 'localidad' : 'territorio' })
    setTool(t)
    if (innerWidth <= 900) setPanel(false)
  }
  const cancel = () => { setTool('explorar'); setDraft(null); setPath([]); setForm(false); stroke.current = null }
  const close = (ring: Ring) => {
    if (ring.length < 3) return
    setDraft((x) => x && { ...x, rings: [...x.rings, ring] })
    setPath([])
  }
  const hasShape = !!draft && (!!draft.point || draft.countries.length > 0 || draft.rings.length > 0 || path.length > 2)
  const finish = () => { if (path.length > 2) close(path); setForm(true) }

  const countryAt = (p: Pt) => (geo.mid ?? geo.low ?? []).find((x) => geoDistance(p, x.center) <= x.radius && geoContains(x.geometry, p))

  const handlers = useRef<Handlers>(null!)
  handlers.current = {
    grab: (p) => {
      if (tool === 'imagen' && placing) {
        const proj = projection(), g = locate(p), s = placing.corners.map((v) => (c.flat || geoDistance([cam.current.lon, cam.current.lat], v) < Math.PI / 2 ? proj(v) as Pt : null))
        const i = s.findIndex((v) => v && Math.hypot(v[0] - p[0], v[1] - p[1]) < 18)
        const inside = s.every((v) => v) && s.reduce((n, v, j) => { const a = v!, b = s[(j + 3) % 4]!; return a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0] ? !n : n }, false)
        if (!g || (i < 0 && !inside)) return false
        grip.current = { i, last: g }
        return true
      }
      if (tool !== 'zona' || !draft) return false
      if (freehand) { const g = locate(p); stroke.current = g ? [g] : []; return true }
      if (path.length) return false
      const proj = projection(), reach = c.flat ? 4 : Math.PI / 2
      for (const [i, r] of draft.rings.entries()) for (const [j, v] of r.entries()) {
        const s = geoDistance([cam.current.lon, cam.current.lat], v) < reach ? proj(v) : null
        if (s && Math.hypot(s[0] - p[0], s[1] - p[1]) < 12) { vertex.current = [i, j]; return true }
      }
      return false
    },
    drag: (p) => {
      const g = locate(p)
      if (!g) return
      if (grip.current) { const { i, last } = grip.current; grip.current.last = g; setPlacing((o) => o && { ...o, corners: i < 0 ? moveCorners(o.corners, last, g) : dragCorner(o.corners, i, g, keep) }) }
      else if (stroke.current) { stroke.current.push(g); redraw() }
      else if (vertex.current) { const [i, j] = vertex.current; setDraft((x) => x && { ...x, rings: x.rings.map((r, a) => (a === i ? r.map((v, b) => (b === j ? g : v)) : r)) }) }
    },
    drop: () => {
      grip.current = null
      vertex.current = null
      if (!stroke.current) return
      const s = stroke.current, every = Math.max(1, Math.floor(s.length / 120))
      stroke.current = null
      close(s.filter((_, i) => i % every === 0))
      redraw()
    },
    pan: (dx, dy) => {
      cancelAnimationFrame(fly.current); flying.current = false
      const deg = 57.2958 / cam.current.k, cos = Math.max(0.2, Math.cos(cam.current.lat / 57.2958))
      cam.current.lon -= (dx * deg) / (c.flat ? 1 : cos)
      cam.current.lat += dy * deg * (c.flat ? cos : 1)
      clampCam(); motion()
    },
    zoom: (at, f) => {
      cancelAnimationFrame(fly.current); flying.current = false
      const a = locate(at)
      cam.current.k *= f
      clampCam()
      const b = locate(at)
      if (a && b) {
        const dLon = ((a[0] - b[0] + 540) % 360) - 180
        if (Math.abs(dLon) < 40) { cam.current.lon += dLon; cam.current.lat += a[1] - b[1]; clampCam() }
      }
      motion()
    },
    hover: (p) => { pointer.current = p; if (path.length) redraw() },
    click: (p) => {
      const g = locate(p)
      if (tool === 'imagen' || (!g && tool === 'ruta')) return
      if (!g) { setFound([]); setSpot(null); setGuest(null); return }
      if (tool === 'punto') return setDraft((x) => x && { ...x, point: g })
      if (tool === 'zona') {
        if (freehand) return
        const first = path.length > 2 && projection()(path[0])
        if (first && Math.hypot(first[0] - p[0], first[1] - p[1]) < 14) return close(path)
        return setPath((r) => [...r, g])
      }
      if (tool === 'paises' && unit !== 'pais') {
        const x = geo.regions && regionAt(geo.regions, g, unit === 'region')
        if (!x) return
        const rings = regionRings(x), key = (r: Ring) => `${r.length}/${r[0]}`, mine = new Set(rings.map(key))
        setDraft((o) => o && { ...o, name: o.name || x.name, rings: o.rings.some((r) => mine.has(key(r))) ? o.rings.filter((r) => !mine.has(key(r))) : [...o.rings, ...rings] })
        return
      }
      if (tool === 'paises') {
        const x = countryAt(g)
        if (x) setDraft((o) => o && { ...o, countries: o.countries.includes(x.id) ? o.countries.filter((i) => i !== x.id) : [...o.countries, x.id] })
        return
      }
      const proj = projection()
      const points = visible.filter((v) => {
        if (!v.point || (!c.flat && geoDistance([cam.current.lon, cam.current.lat], v.point) > Math.PI / 2)) return false
        const s = proj(v.point)
        return s && Math.hypot(s[0] - p[0], s[1] - p[1]) < 14
      })
      const hit = points.length ? undefined : near2.current.map(([x, y, t]) => ({ t, d: Math.hypot(x - p[0], y - p[1]) })).filter((x) => x.d < 14).sort((a, b) => a.d - b.d)[0]?.t
      const zoomed = cam.current.k / base(), area = c.regions && !hit && !points.length && geo.regions && zoomed > 3.5 && zoomed < 400 ? regionAt(geo.regions, g, zoomed < 9) : undefined
      if (tool === 'ruta') {
        const own = points[0]
        void addStop(routeId, own ? { placeId: own.id, name: own.name, point: own.point } : hit ? { name: hit.name, point: hit.point } : { name: `Parada ${(route?.stops.length ?? 0) + 1}`, point: g })
        return
      }
      if (tour >= 0) return
      const country = countryAt(g)
      const areas = points.length || hit ? [] : visible.filter((v) => v.rings.some((r) => ringContains(r, g)) || (country && v.countries.includes(country.id)))
      const ids = [...points, ...areas].map((v) => v.id)
      if (ids.length || hit) setRouteId('')
      setFound(ids); setView(null); setPressed({ here: ids.join(), at: points[0]?.point ?? g })
      setGuest(hit ?? (area && !areas.length ? regionGuest(area) : null))
      setSpot(country ?? null)
      if (wide || !refs.some((r) => ids.includes(r.placeId))) setPanel(true)
      else setPanel(false)
    },
  }

  useEffect(() => {
    const cv = canvas.current!
    const off = [attachGestures(cv, () => handlers.current), fitCanvas(cv, () => { if (cam.current.k) clampCam(); redraw() }), onTheme(redraw)]
    let live = true
    const put = (x: typeof geo) => live && setGeo((o) => ({ ...o, ...x }))
    loadCountries(url110).then((low) => put({ low }))
      .then(() => Promise.all([loadCountries(url50).then((mid) => put({ mid })), fetch(urlCities).then((r) => r.json()).then((cities) => put({ cities }))]))
      .catch(() => live && setError('No se pudo cargar el mapa. Abre la aplicación una vez con conexión para guardarlo en este dispositivo.'))
    return () => { live = false; off.forEach((f) => f()); clearTimeout(idle.current); cancelAnimationFrame(frame.current); cancelAnimationFrame(fly.current); frame.current = 0 }
  }, [])
  // El detalle máximo (3,5 MB) solo se carga al acercarse.
  const deep = c.cam.k > 0 && !!canvas.current && c.cam.k / base() > 5
  useEffect(() => { if (deep && !geo.high) loadCountries(url10).then((high) => setGeo((o) => ({ ...o, high }))).catch(() => {}) }, [deep])
  const q3 = q.trim().length > 2
  const wantTowns = (q3 || (c.cam.k > 0 && !!canvas.current && c.cam.k / base() > 20)) && !geo.towns
  useEffect(() => {
    if (!wantTowns) return
    fetch(urlTowns).then((r) => r.json()).then(({ towns, districts }: { towns: City[]; districts: City[] }) => {
      const grid: Grid = new Map()
      for (const t of towns) { const key = `${Math.floor(t[1])},${Math.floor(t[2])}`, cell = grid.get(key); if (cell) cell.push(t); else grid.set(key, [t]) }
      setGeo((o) => ({ ...o, towns, districts, grid }))
    }).catch(() => {})
  }, [wantTowns])
  const wantRegions = !geo.regions && (q3 || unit !== 'pais' || (c.regions && c.cam.k > 0 && !!canvas.current && c.cam.k / base() > 3))
  useEffect(() => { if (wantRegions) loadRegions().then((regions) => setGeo((o) => ({ ...o, regions }))).catch(() => {}) }, [wantRegions])
  const wantNature = !geo.nature && !!geo.mid && (c.nature || q3)
  useEffect(() => { if (wantNature) loadNature().then((nature) => setGeo((o) => ({ ...o, nature }))).catch(() => {}) }, [wantNature])
  /* Monumentos y sitios cercanos: una consulta por zona, solo de cerca y con el mapa quieto. */
  const asked = useRef<{ lon: number; lat: number; r: number }[]>([])
  useEffect(() => {
    if (!c.sites || !c.cam.k || !canvas.current || !navigator.onLine) return
    const { lon, lat, k } = c.cam, [w, h] = size()
    if (tileZoom({ lat, k, flat: c.flat }) < 12) return
    const r = Math.min(10000, (Math.hypot(w, h) / 2 / k) * 6371000 * (c.flat ? Math.cos(lat / 57.3) : 1))
    if (asked.current.some((a) => geoDistance([a.lon, a.lat], [lon, lat]) * 6371000 + r * 0.7 <= a.r)) return
    let live = true
    const t = setTimeout(() => sitesAround(lon, lat, r * 1.3).then((list) => {
      if (!live) return
      asked.current.push({ lon, lat, r: Math.min(10000, r * 1.3) })
      setSites((o) => { const ids = new Set(list.map((x) => x.id)); return [...list, ...o.filter((x) => !ids.has(x.id))].slice(0, 1200) })
    }).catch(() => {}), 700)
    return () => { live = false; clearTimeout(t) }
  }, [c.cam, c.sites, c.flat])
  useEffect(redraw)
  useEffect(() => {
    const id = params.get('lugar')
    const p = id && places?.find((x) => x.id === id)
    if (p && geo.low) { show(p); setParams({}, { replace: true }) }
  }, [params, places, geo.low])
  const flatNow = useRef(c.flat)
  useEffect(() => { if (flatNow.current !== c.flat) { flatNow.current = c.flat; clampCam(); redraw() } }, [c.flat])

  /* ---------- Interfaz ---------- */
  const n = normalize(q.trim()), coords = parseCoords(q)
  const citiesFound = useMemo(() => {
    if (!n || coords) return []
    const out: City[] = []
    for (const list of [geo.cities ?? [], n.length > 2 ? geo.towns ?? [] : [], n.length > 2 ? geo.districts ?? [] : []]) for (const t of list) {
      if (normalize(t[0]).startsWith(n) || (t[5] && normalize(t[5]).startsWith(n))) out.push(t)
      if (out.length > 60) break
    }
    return [...out].sort((a, b) => +(normalize(b[0]) === n) - +(normalize(a[0]) === n) || b[3] - a[3]).slice(0, 8)
  }, [n, geo.cities, geo.towns, geo.districts])
  const zonesFound = useMemo(() => {
    if (n.length < 3 || coords) return []
    const good = (name?: string) => !!name && (normalize(name).startsWith(n) || normalize(name).includes(` ${n}`))
    const seen = new Set<string>()
    return [...(geo.regions ?? []).filter((r) => good(r.name) || good(r.original)).sort((a, b) => +b.group - +a.group || b.size - a.size).slice(0, 5).map((r) => ({ x: regionGuest(r), size: r.size })),
      ...(geo.nature?.labels ?? []).filter((l) => good(l[0])).slice(0, 5).map((l) => ({ size: l[3], x: { key: `n-${l[0]}-${l[1]}`, name: l[0], note: [{ t: 'Relieve', i: 'Isla o archipiélago', m: 'Mar, golfo o estrecho', a: 'Río o lago', c: 'Cabo' }[l[4]], l[4] !== 'm' && geo.regions && inRegion(regionAt(geo.regions, [l[1], l[2]], true))].filter(Boolean).join(' · '), point: [l[1], l[2]], scale: 'territorio' } as Guest }))]
      .filter(({ x }) => !seen.has(x.key) && seen.add(x.key))
  }, [n, geo.regions, geo.nature])
  const goGuest = async (x: Guest, zoom?: number) => {
    setFound([]); setSpot(null); setGuest(x); setQ(''); setOnline(null)
    const span = x.box ? Math.max(x.box[3] - x.box[1], (x.box[2] - x.box[0]) * Math.cos(x.point[1] / 57.3), 0.004) / 57.3 : 0.012 / 57.3
    flyTo({ lon: x.point[0], lat: x.point[1], k: zoom ? base() * zoom : Math.max(base(), Math.min(...size()) * 0.7 / span) })
    if (x.osm) { const rings = await outline(x).catch(() => []); if (rings.length) setGuest((g) => (g?.key === x.key ? { ...g, rings } : g)) }
  }
  const askOnline = () => { const text = q.trim(); if (text.length < 2 || (online?.q === text && !online.error)) return; setOnline({ q: text }); searchOnline(text).then((list) => setOnline({ q: text, list })).catch((e) => setOnline({ q: text, error: e instanceof TypeError ? 'Hace falta conexión para buscar en internet.' : e.message })) }
  const results = n && !coords ? {
    zones: zonesFound, big: (citiesFound[0]?.[3] ?? 0) > 100000,
    places: visible.filter((p) => normalize(p.name).includes(n)).slice(0, 6),
    countries: (geo.low ?? []).filter((x) => normalize(x.name).includes(n)).slice(0, 5),
    cities: citiesFound,
  } : null
  const current = found.map((id) => (places ?? []).find((p) => p.id === id)).filter((p): p is Place => !!p)
  const one = current.length === 1 ? current[0] : null
  const wide = useMedia('(min-width: 901px)')
  const here = found.join(), content = usePlaceDeck(refs.filter((r) => found.includes(r.placeId)))
  /** Tarjeta visible y página abierta al lado, siempre del lugar seleccionado. */
  const [view, setView] = useState<{ here: string; i: number; read: string; closed: boolean; choice?: DeckChoice } | null>(null)
  const look = view?.here === here ? view : { here, i: 0, read: '', closed: false }
  // La elección se guarda con el lugar; si se han pulsado varios a la vez, solo dura mientras se miran.
  const choice = validChoice(content, one ? one.deck : look.choice), slides = pickSlides(content, choice), reads = slides.filter((x) => x.kind === 'page')
  const choose = (deck?: DeckChoice) => { if (one) void db.places.update(one.id, { deck, updatedAt: Date.now() }); setView({ ...look, i: 0, read: '', choice: deck }) }
  const anchor = tool === 'explorar' && tour < 0 && !guest && slides.length > 0 && !look.closed && current[0] ? (pressed?.here === here ? pressed.at : centerOf(current[0], geo.low)) : null
  const sitePeek = tool === 'explorar' && guest?.wiki && <SitePeek key={guest.key} site={guest} onClose={() => setGuest(null)} />
  const go = (lon: number, lat: number, z: number) => { flyTo({ lon, lat, k: base() * z }); setQ('') }
  const cityRows = results?.cities.map((t, i) => <li key={i}><button className="grow" onClick={() => goGuest(townGuest(t), t[3] >= 50000 ? 60 : 400)}><span>{t[0]} <small className="muted">{countryName(t[4])}</small></span></button></li>)
  const zoneRows = results?.zones.map(({ x, size }) => <li key={x.key}><button className="grow" onClick={() => goGuest(x, Math.max(1.5, Math.min(300, 0.6 / size)))}><Mountain /><span>{x.name} <small className="muted">{x.note}</small></span></button></li>)
  const step = (f: number) => { const [w, h] = size(); handlers.current.zoom([w / 2, h / 2], f) }

  return (
    <main className="stage">
      {panel && (
        <section className="panel" aria-label="Lugares">
          <header className="head"><h1>Mapa</h1><button className="icon" aria-label="Cerrar panel" onClick={() => setPanel(false)}><X /></button></header>
          <input type="search" value={q} placeholder="Lugar, país, ciudad o coordenadas" aria-label="Buscar en el mapa" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !coords) askOnline() }} />
          {coords && <button className="btn" onClick={() => go(coords[0], coords[1], 40)}><MapPin />Ir a {coords[1]}, {coords[0]}</button>}
          {results && <ul className="list">
            {results.places.map((p) => <li key={p.id}><button className="grow" onClick={() => { show(p); setQ('') }}><MapPin color={p.color} />{p.name}</button></li>)}
            {results.countries.map((x) => <li key={x.id}><button className="grow" onClick={() => { go(x.label[0], x.label[1], Math.max(1.2, Math.min(12, 0.75 / x.size))); setSpot(x); setFound([]) }}><Landmark />{x.name}</button></li>)}
            {/* Primero la región, salvo que se busque una gran ciudad (Sevilla, París). */}
            {results.big ? cityRows : zoneRows}{results.big ? zoneRows : cityRows}
            {online?.q === q.trim() && online.list?.map((x) => <li key={x.key}><button className="grow" onClick={() => goGuest(x)}><Landmark /><span>{x.name} <small className="muted">{x.note}</small></span></button></li>)}
            {online?.q === q.trim() ? !online.list?.length && <li className="muted">{online.error ?? (online.list ? 'Tampoco aparece en internet. Prueba con otro nombre o con coordenadas.' : 'Buscando…')}</li>
              : <li><button className="btn" onClick={askOnline}><Globe />Buscar monumentos, barrios y todo lo demás</button></li>}
            {!!online?.list?.length && online.q === q.trim() && <li className="muted small">Resultados de © colaboradores de OpenStreetMap</li>}
          </ul>}
          {route && !one ? <RouteCard key={route.id} route={route} stops={stops} places={places ?? []} onBack={() => { setRouteId(''); setTour(-1) }} onPick={() => { setTour(-1); setTool('ruta'); if (!wide) setPanel(false) }} onTour={() => startTour(route)} onStop={(i) => toStop(stops, i)} />
            : one ? <PlaceCard place={one} refs={refs.filter((r) => r.placeId === one.id)} onAdd={() => setPicking(true)} onForm={() => { setDraft({ ...one }); setForm(true) }}
              onShape={() => { begin(one.point ? 'punto' : one.rings.length ? 'zona' : 'paises', one) }} onPeek={slides.length && look.closed ? () => setView(null) : undefined} onBack={() => setFound([])} pages={pages} albums={albums} />
            : <>
              {current.length > 1 && <><h2>En este punto</h2><ul className="list">{current.map((p) => <li key={p.id}><button className="grow" onClick={() => setFound([p.id])}><MapPin color={p.color} />{p.name}</button></li>)}</ul></>}
              {guest && !current.length && <div className="spot"><header className="head"><h2>{guest.name}</h2><button className="icon" aria-label="Quitar la selección" onClick={() => { setGuest(null); setSpot(null) }}><X /></button></header>{guest.note && <p className="muted">{guest.note}</p>}
                <div className="row"><button className="btn" onClick={() => { setDraft({ ...blank(), name: guest.name, scale: guest.scale, ...(guest.rings?.length ? { rings: guest.rings } : { point: guest.point }) }); setForm(true) }}><Plus />{guest.rings?.length ? 'Crear lugar con este contorno' : 'Crear lugar aquí'}</button>
                {spot && guest.key.startsWith('r-') && <button className="btn" onClick={() => { setGuest(null) }}>Ver el país: {spot.name}</button>}</div></div>}
              {spot && !guest && !current.length && <div className="spot"><h2>{spot.name}</h2>{spot.pop && <p>{count(spot.pop)} habitantes (2018)<br />{count(Math.round(spot.density! * 10) / 10)} por km²</p>}<p className="muted">Todavía no hay nada asociado aquí.</p>
                <button className="btn" onClick={() => { setDraft({ ...blank(), name: spot.name, countries: [spot.id] }); setForm(true) }}><Plus />Crear lugar con este país</button></div>}
              {!results && <><div className="stack filters-col"><FilterFields value={c.filter} onChange={(filter) => set({ filter })} /></div>
                <h2>Lugares ({visible.length})</h2>
                <ul className="list">{visible.slice(0, 100).map((p) => <li key={p.id}><button className="grow" onClick={() => show(p)}><MapPin color={p.color} /><span className="grow">{p.name}</span><small className="muted">{refs.filter((r) => r.placeId === p.id).length}</small></button></li>)}
                  {!visible.length && <li className="muted">{places?.length ? 'Ningún lugar coincide con el filtro.' : 'Marca un punto, dibuja una zona o elige países con las herramientas del mapa.'}</li>}
                  {visible.length > 100 && <li className="muted">{visible.length - 100} más. Usa la búsqueda.</li>}</ul>
                <RouteList routes={routes} onOpen={openRoute} onTour={startTour} />
                <OverlayList list={overlays} onAdd={addOverlay} onPlace={(o) => { showOverlay(o); place(o) }} onShow={showOverlay} /></>}
            </>}
          {!wide && sitePeek}
          <h2>Capas</h2>
          <label className="check"><input type="checkbox" checked={c.borders} onChange={(e) => set({ borders: e.target.checked })} />Países actuales</label>
          <label className="check"><input type="checkbox" checked={c.cities} onChange={(e) => set({ cities: e.target.checked })} />Ciudades, pueblos y barrios</label>
          <label className="check"><input type="checkbox" checked={c.regions} onChange={(e) => set({ regions: e.target.checked })} />Regiones y provincias</label>
          <label className="check"><input type="checkbox" checked={c.nature} onChange={(e) => set({ nature: e.target.checked })} />Ríos, montañas, islas y mares</label>
          <label className="check"><input type="checkbox" checked={c.sites} onChange={(e) => set({ sites: e.target.checked })} />Monumentos y sitios (con conexión)</label>
          {routes.length > 0 && <label className="check"><input type="checkbox" checked={c.routes} onChange={(e) => set({ routes: e.target.checked })} />Rutas</label>}
          {c.base === 'mapa' && <label className="check"><input type="checkbox" checked={c.detail} onChange={(e) => set({ detail: e.target.checked })} />Calles al acercarse (con conexión)</label>}
          <div className="row"><SavedViews<Config> section="mapa" current={() => ({ ...c, cam: { ...cam.current } })} onApply={(v) => { set({ ...START, ...v, base: v.base ?? 'mapa', cam: cam.current }); setTimeout(() => flyTo(v.cam)) }} /></div>
        </section>
      )}
      <div className="canvas map">
        <canvas ref={canvas} aria-label="Mapa del mundo" className={tool} />
        <div className="float top">
          {!panel && <button className="btn" onClick={() => setPanel(true)}><SlidersHorizontal />Lugares</button>}
          {tool === 'explorar' ? <div className="seg" role="group" aria-label="Añadir al mapa">
            <button onClick={() => begin('punto')}><MapPin />Marcar punto</button>
            <button onClick={() => begin('zona')}><PenTool />Dibujar zona</button>
            <button onClick={() => begin('paises')}><Landmark />Elegir países o regiones</button>
          </div> : tool === 'ruta' ? <><p className="note">{route?.stops.length ? `${route.stops.length === 1 ? '1 parada' : `${route.stops.length} paradas`}. Pulsa la siguiente` : 'Pulsa en el mapa las paradas, en orden'}</p>
            <button className="btn" disabled={!route?.stops.length} onClick={() => dropLast(routeId)}><Undo2 />Deshacer</button><button className="btn primary" onClick={() => { setTool('explorar'); setPanel(true) }}>Listo</button></>
          : tool === 'imagen' && placing ? <><p className="note">Arrastra la imagen para moverla y las esquinas para ajustarla</p>
            <label className="btn alpha-row">Transparencia<input type="range" min={0} max={95} step={5} value={Math.round((1 - placing.alpha) * 100)} onChange={(e) => setPlacing({ ...placing, alpha: 1 - +e.target.value / 100 })} /></label>
            <label className="btn check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />Mantener la forma</label>
            <button className="btn primary" onClick={() => donePlacing(true)}>Listo</button><button className="btn" onClick={() => donePlacing(false)}>Cancelar</button></>
          : <>
            <p className="note">{tool === 'punto' ? 'Pulsa en el mapa para colocar el punto' : tool === 'paises' ? `Pulsa ${unit === 'pais' ? 'los países' : unit === 'region' ? 'las regiones' : 'las provincias'} que forman el territorio` : freehand ? 'Arrastra para trazar el contorno' : path.length ? 'Pulsa el primer vértice para cerrar la zona' : draft?.rings.length ? 'Arrastra los vértices o añade otra parte' : 'Pulsa para marcar el contorno'}</p>
            {tool === 'paises' && <div className="seg" role="group" aria-label="Qué elegir">{([['pais', 'Países'], ['region', 'Regiones'], ['provincia', 'Provincias']] as const).map(([u, l]) => <button key={u} className={unit === u ? 'on' : ''} aria-pressed={unit === u} onClick={() => setUnit(u)}>{l}</button>)}</div>}
            {tool === 'zona' && <button className="btn" aria-pressed={freehand} onClick={() => { setFreehand(!freehand); setPath([]) }}>{freehand ? <><Hand />Vértice a vértice</> : <><Pencil />A mano alzada</>}</button>}
            {tool === 'zona' && <button className="btn" disabled={!path.length && !draft?.rings.length} onClick={() => (path.length ? setPath(path.slice(0, -1)) : setDraft((x) => x && { ...x, rings: x.rings.slice(0, -1) }))}><Undo2 />{path.length ? 'Deshacer' : 'Quitar parte'}</button>}
            {tool !== 'punto' && !path.length && <button className="btn" onClick={() => setTool(tool === 'zona' ? 'paises' : 'zona')}>{tool === 'zona' ? <><Landmark />Añadir países o regiones</> : <><PenTool />Añadir trazado</>}</button>}
            <button className="btn primary" disabled={!hasShape} onClick={finish}>Continuar</button><button className="btn" onClick={cancel}>Cancelar</button>
            <button className="btn" aria-expanded={styling} onClick={() => setStyling(!styling)}><Palette />Color</button>
            {draft && styling && <div className="line"><ZoneStyle key={draft.id} area={tool !== 'punto'} value={draft} onChange={(look) => setDraft((x) => x && { ...x, ...look })} /></div>}
          </>}
        </div>
        {anchor && <PlaceDeck ref={deck} name={current.map((p) => p.name).join(' · ')} key={here} slides={slides} deck={content} choice={choice} onChoice={choose} index={look.i} onIndex={(i) => setView({ ...look, i, read: look.read && slides[i].kind === 'page' ? slides[i].id : look.read })}
          onRead={wide ? (id) => setView({ ...look, read: id }) : undefined} onEdit={panel ? undefined : () => setPanel(true)} onClose={() => setView({ ...look, closed: true, read: '' })} />}
        {route && tour >= 0 && <Tour route={route} stops={stops} index={tour} onIndex={(i) => { setTour(i); toStop(stops, i) }} onClose={() => { setTour(-1); showAll(stops) }} />}
        <div className="float zoom">
          <button className="icon" aria-label="Acercar" onClick={() => step(1.7)}><Plus /></button><button className="icon" aria-label="Alejar" onClick={() => step(1 / 1.7)}><Minus /></button>
          <button className="icon" aria-label={c.flat ? 'Ver como globo' : 'Ver como mapa plano'} title={c.flat ? 'Ver como globo' : 'Ver como mapa plano'} onClick={() => set({ flat: !c.flat })}>{c.flat ? <Globe /> : <MapIcon />}</button>
          <button className="icon" aria-pressed={c.year !== undefined} aria-label="Ver por épocas" title="Ver por épocas" onClick={() => { setPlaying(false); setTour(-1); set({ year: c.year === undefined ? busiest([...spans.values()]) : undefined }) }}><History /></button>
        </div>
        {c.year !== undefined && tour < 0 && tool === 'explorar' && <div className="float era">
          {ages ? <><div className="row"><button className="icon" aria-label={playing ? 'Pausar' : 'Reproducir la historia'} title={playing ? 'Pausar' : 'Reproducir la historia'} onClick={() => setPlaying(!playing)}>{playing ? <Pause /> : <Play />}</button><strong className="grow">{yearLabel(c.year)}</strong><small className="muted">{visible.length === 1 ? '1 lugar' : `${visible.length} lugares`}</small><button className="icon" aria-label="Ver todas las épocas" title="Ver todas las épocas" onClick={() => { setPlaying(false); set({ year: undefined }) }}><X /></button></div>
            <input type="range" min={ages[0]} max={Math.max(ages[0] + 1, ages[1])} value={axis(c.year)} aria-label="Año" aria-valuetext={yearLabel(c.year)} onChange={(e) => { setPlaying(false); set({ year: fromAxis(+e.target.value) }) }} />
            <div className="row ends"><small>{yearLabel(fromAxis(ages[0]))}</small><i className="grow" /><small>{yearLabel(fromAxis(ages[1]))}</small></div>
            <div className="row"><small>Velocidad</small><select value={speed} aria-label="Velocidad" onChange={(e) => setSpeed(+e.target.value)}><option value={0.5}>Lenta</option><option value={1}>Normal</option><option value={2}>Rápida</option></select></div>
            <label className="check"><input type="checkbox" checked={c.undated} onChange={(e) => set({ undated: e.target.checked })} />Mostrar también los que no tienen fecha</label></>
            : <div className="row"><p className="grow">Para usar las épocas, pon fecha a un lugar o a sus páginas.</p><button className="icon" aria-label="Cerrar" onClick={() => set({ year: undefined })}><X /></button></div>}
        </div>}
        <div className="float bases"><div className="seg" role="group" aria-label="Tipo de mapa">{BASES.map(([b, l]) => <button key={b} className={c.base === b ? 'on' : ''} aria-pressed={c.base === b} onClick={() => { localStorage.setItem('mapa-vista', b); set({ base: b }) }}>{l}</button>)}</div></div>
        {c.base === 'poblacion' && <div className="legend"><b>Habitantes por km²</b>{DENSITY.map(([max, color], i) => <span key={color}><i style={{ background: color }} />{i === 0 ? 'Menos de 10' : max === Infinity ? 'Más de 500' : `${DENSITY[i - 1][0]} a ${max}`}</span>)}<span><i style={{ background: NO_DATA }} />Sin datos</span></div>}
        {c.base === 'relieve' && <div className="legend"><b>Altitud</b>{RELIEF_LEGEND.map(({ m, color }) => <span key={m}><i style={{ background: color }} />{m ? `${count(m)} m` : 'Nivel del mar'}</span>)}</div>}
        <p className="credit">{credits.map((x) => <a key={x} href={SOURCES[x].link} target="_blank" rel="noreferrer">{SOURCES[x].credit}</a>)}</p>
        {offline && <p className="note tiles-off">Esta vista necesita conexión. Mientras tanto se ve el mapa guardado.</p>}
        <div className="scale" ref={scaleBar} aria-hidden />
        {error && <div className="over"><p className="note">{error}</p></div>}
      </div>
      {wide && (sitePeek || (tool === 'explorar' && reads.some((x) => x.id === look.read) && <PagePeek id={look.read} pages={reads} onPick={(id) => setView({ ...look, read: id, i: slides.findIndex((x) => x.id === id) })} onClose={() => setView({ ...look, read: '' })} />))}
      {form && draft && (
        <Modal title={places?.some((p) => p.id === draft.id) ? 'Editar lugar' : 'Nuevo lugar'} onClose={() => { setForm(false); if (tool === 'explorar') setDraft(null) }}>
          <form className="stack" onSubmit={async (e) => {
            e.preventDefault()
            if (!draft.name.trim()) return fail(new Error('Escribe un nombre para el lugar.'))
            await savePlace({ ...draft, name: draft.name.trim() })
            const id = draft.id
            cancel(); setFound([id]); setSpot(null); setPanel(true)
          }}>
            <Field label="Nombre"><input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            <Field label="Descripción (opcional)"><textarea rows={2} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
            <div className="field"><span>Época (opcional)</span><WhenInput label="Época del lugar" value={draft.when} onChange={(when) => setDraft((x) => x && { ...x, when })} /></div>
            {draft.point && <Field label="Escala: decide a qué distancia aparece su nombre"><select value={draft.scale} onChange={(e) => setDraft({ ...draft, scale: e.target.value as Scale })}>{Object.entries(SCALES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>}
            <ZoneStyle area={!!(draft.countries.length || draft.rings.length)} value={draft} onChange={(look) => setDraft((x) => x && { ...x, ...look })} />
            <div className="row"><button className="btn primary">Guardar lugar</button></div>
          </form>
        </Modal>
      )}
      {picking && one && <Picker title={`Asociar a ${one.name}`} kinds={['page', 'album']} exclude={new Set(refs.filter((r) => r.placeId === one.id).map((r) => r.refId))} onClose={() => setPicking(false)} onPick={(k, id) => linkPlace(one.id, k, id)} />}
    </main>
  )
}

const regionNames = (() => { try { return new Intl.DisplayNames('es', { type: 'region' }) } catch { return null } })()
const countryName = (cc: string) => { try { return regionNames?.of(cc) ?? cc } catch { return cc } }
const townGuest = (t: City): Guest => ({ key: `t-${t[0]}-${t[1]}-${t[2]}`, name: t[0], note: countryName(t[4]) + (t[3] > 0 ? ` · ${count(t[3])} habitantes` : ''), point: [t[1], t[2]], scale: 'localidad' })
const inRegion = (r?: Region) => r && `${r.name}, ${countryName(r.cc)}`
const regionGuest = (r: Region): Guest => ({ key: `r-${r.cc}-${r.name}-${r.group}`, name: r.name, note: [r.inside, countryName(r.cc)].filter(Boolean).join(', '), point: r.label, rings: regionRings(r), scale: 'territorio' })

function centerOf(p: Place, countries?: Country[]): Pt | null {
  if (p.point) return p.point
  const pts: Pt[] = [...p.rings.filter((r) => r.length > 2).map((r) => geoCentroid(ringToPolygon(r)) as Pt), ...(countries ?? []).filter((x) => p.countries.includes(x.id)).map((x) => x.label)]
  return pts.length === 1 ? pts[0] : pts.length ? (geoCentroid({ type: 'MultiPoint', coordinates: pts }) as Pt) : null
}

/** Color y transparencia de un punto, o del contorno y el relleno de una zona. Guarda su propio estado para responder al instante. */
function ZoneStyle({ value, area, onChange }: { value: ZoneLook; area: boolean; onChange: (look: Partial<ZoneLook>) => void }) {
  const [v, setV] = useState<ZoneLook>({ color: value.color, fill: value.fill, lineAlpha: value.lineAlpha, fillAlpha: value.fillAlpha })
  const put = (look: Partial<ZoneLook>) => { setV((o) => ({ ...o, ...look })); onChange(look) }
  return (
    <div className="zone-style" role="group" aria-label={area ? 'Aspecto de la zona' : 'Aspecto del punto'}>
      <ColorAlpha name={area ? 'Contorno' : 'Punto'} color={v.color} alpha={v.lineAlpha ?? 1} onColor={(color) => put({ color })} onAlpha={(lineAlpha) => put({ lineAlpha })} />
      {area && <ColorAlpha name="Relleno" color={v.fill ?? v.color} alpha={v.fillAlpha ?? FILL_ALPHA} onColor={(fill) => put({ fill })} onAlpha={(fillAlpha) => put({ fillAlpha })} />}
    </div>
  )
}

function PlaceCard({ place, refs, pages, albums, onAdd, onForm, onShape, onBack, onPeek }: {
  place: Place; refs: { id: string; kind: string; refId: string }[]; pages: { id: string; title: string; color: string }[]; albums: { id: string; title: string; color: string }[]
  onAdd: () => void; onForm: () => void; onShape: () => void; onBack: () => void; onPeek?: () => void
}) {
  const items = refs.map((r) => ({ r, x: (r.kind === 'page' ? pages : albums).find((i) => i.id === r.refId) })).filter((i) => i.x).sort((a, b) => compare(a.x!.title, b.x!.title))
  return (
    <div className="spot" style={{ '--accent': place.color } as React.CSSProperties}>
      <header className="head"><h2>{place.name}</h2><button className="icon" aria-label="Volver a la lista" onClick={onBack}><X /></button></header>
      {place.description && <p>{place.description}</p>}
      <ZoneStyle key={place.id} area={!!(place.countries.length || place.rings.length)} value={place} onChange={(look) => { void stylePlace(place.id, look) }} />
      <ul className="list">{items.map(({ r, x }) => (
        <li key={r.id}><Link className="grow" to={r.kind === 'page' ? `/paginas/${x!.id}` : `/albumes/${x!.id}`}>{r.kind === 'page' ? <FileText color={x!.color} /> : <Folder color={x!.color} />}{x!.title || 'Sin título'}</Link>
          <button className="icon" aria-label={`Quitar ${x!.title}`} onClick={() => db.placeRefs.delete(r.id)}><X /></button></li>
      ))}{!items.length && <li className="muted">Sin páginas ni álbumes asociados.</li>}</ul>
      {onPeek && <button className="btn" onClick={onPeek}><FileText />Ver contenido en el mapa</button>}
      <div className="row"><button className="btn primary" onClick={onAdd}><Plus />Asociar</button><button className="btn" onClick={onForm}><Pencil />Editar</button><button className="btn" onClick={onShape}>Cambiar forma</button>
        <button className="icon danger" aria-label="Eliminar lugar" onClick={() => confirm(`¿Eliminar «${place.name}» del mapa? Las páginas y álbumes se conservan, y podrás recuperarlo desde la papelera.`) && deletePlace(place.id)}><Trash2 /></button></div>
    </div>
  )
}
