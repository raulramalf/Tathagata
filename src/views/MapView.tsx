import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { geoArea, geoCentroid, geoContains, geoDistance, geoGraticule, geoMercator, geoOrthographic, geoPath, type GeoProjection } from 'd3-geo'
import { feature } from 'topojson-client'
import type { Topology } from 'topojson-specification'
import type { Feature, Geometry, MultiPolygon, Polygon } from 'geojson'
import { FileText, Folder, Globe, Hand, Landmark, Map as MapIcon, MapPin, Minus, Palette, PenTool, Pencil, Plus, SlidersHorizontal, Trash2, Undo2, X } from 'lucide-react'
import url110 from 'world-atlas/countries-110m.json?url'
import url50 from 'world-atlas/countries-50m.json?url'
import url10 from 'world-atlas/countries-10m.json?url'
import urlCities from '../geo/cities.json?url'
import urlTowns from '../geo/towns.json?url'
import population from '../geo/population.json'
import namesEs from '../geo/countries-es.json'
import { COLORS, db, type Place, type Ring, type Scale } from '../db'
import { NO_FILTER, compare, pageFilter, useAlbums, useMedia, usePages, usePlaces, usePlacements, type Filter } from '../hooks'
import { descendantAlbums, deletePlace, linkPlace, savePlace, stylePlace, uid, type ZoneLook } from '../lib/ops'
import { mainPart, parseCoords, ringContains, ringToPolygon } from '../lib/geo'
import { attachGestures, cssVar, fitCanvas, onTheme, type Handlers, type Pt } from '../lib/gestures'
import { normalize } from '../lib/text'
import { RELIEF_LEGEND, SOURCES, TileLayer, tileZoom, type Layer } from '../lib/tiles'
import { PagePeek, usePlacePages } from '../PagePeek'
import { ColorAlpha } from '../ColorAlpha'
import { Field, FilterFields, Modal, Picker, SavedViews, fail } from '../ui'

interface Country { id: string; name: string; geometry: Geometry; center: Pt; radius: number; /** Rótulo y tamaño de la parte principal. */ label: Pt; size: number; pop?: number; density?: number }
type City = [name: string, lon: number, lat: number, pop: number, cc: string, original?: string]
interface Cam { lon: number; lat: number; k: number }
interface Config { filter: Filter; flat: boolean; borders: boolean; cities: boolean; base: Base; detail: boolean; cam: Cam }
type Base = 'mapa' | 'satelite' | 'relieve' | 'poblacion'
type Tool = 'explorar' | 'punto' | 'zona' | 'paises'
type Draft = Omit<Place, 'createdAt' | 'updatedAt'>
const START: Config = { filter: NO_FILTER, flat: false, borders: true, cities: true, base: 'mapa', detail: true, cam: { lon: 60, lat: 25, k: 0 } }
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
  const [geo, setGeo] = useState<{ low?: Country[]; mid?: Country[]; high?: Country[]; cities?: City[]; towns?: City[]; grid?: Grid }>({})
  const [town, setTown] = useState<City | null>(null)
  const [offline, setOffline] = useState(false)
  const [credits, setCredits] = useState<Layer[]>([])
  const set = (x: Partial<Config>) => setC((o) => ({ ...o, ...x }))
  useEffect(() => { memory = c }, [c])

  const visible = useMemo(() => {
    if (!c.filter.albumId && !c.filter.tagIds.length) return places ?? []
    const ok = pageFilter(c.filter, placements)
    const inside = c.filter.albumId && !c.filter.tagIds.length ? descendantAlbums(c.filter.albumId, placements) : new Set<string>()
    const good = new Set(pages.filter(ok).map((p) => p.id))
    const ids = new Set(refs.filter((r) => (r.kind === 'page' ? good.has(r.refId) : inside.has(r.refId))).map((r) => r.placeId))
    return (places ?? []).filter((p) => ids.has(p.id))
  }, [places, pages, placements, refs, c.filter])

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
  const size = (): Pt => { const r = canvas.current!.getBoundingClientRect(); return [r.width, r.height] }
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
  const near2 = useRef<[number, number, City][]>([])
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

    let covered = false
    if (use) {
      const layer = (layers.current[use] ??= new TileLayer(SOURCES[use], () => redraw()))
      g.save()
      if (!c.flat) { g.beginPath(); path2({ type: 'Sphere' } as any); g.clip() }
      const { ready, failed } = layer.draw(g, view, !flying.current || !rough)
      g.restore()
      covered = use === 'calles' && ready > 0.5
      if (failed !== failing.current) { failing.current = failed; setOffline(failed) }
      if (c.borders && use !== 'calles') for (const x of list) { g.beginPath(); path2(x.geometry); line(col.border, sat ? 1.1 : 0.8) }
    } else if (failing.current) { failing.current = false; setOffline(false) }
    if (use !== crediting.current) { crediting.current = use; setCredits(use ? [use] : []) }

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
    const family = 'system-ui, sans-serif'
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
        near2.current.push([s[0], s[1], t])
        g.beginPath(); g.arc(s[0], s[1], t[3] < 50000 ? 1.6 : 2.2, 0, 7); g.fillStyle = col.ink; g.fill()
        label(t[0], s[0], s[1] - 7, `${t[3] >= 50000 ? 500 : 400} ${t[3] < 5000 ? 12 : 13}px ${family}`, col.ink)
        boxes.push([s[0] - 4, s[1] - 4, s[0] + 4, s[1] + 4])
      }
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
  const show = (p: Place) => {
    setFound([p.id]); setSpot(null); setTown(null)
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
    setFound([]); setSpot(null); setPath([]); setFreehand(false)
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
      if (stroke.current) { stroke.current.push(g); redraw() }
      else if (vertex.current) { const [i, j] = vertex.current; setDraft((x) => x && { ...x, rings: x.rings.map((r, a) => (a === i ? r.map((v, b) => (b === j ? g : v)) : r)) }) }
    },
    drop: () => {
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
      if (!g) { setFound([]); setSpot(null); setTown(null); return }
      if (tool === 'punto') return setDraft((x) => x && { ...x, point: g })
      if (tool === 'zona') {
        if (freehand) return
        const first = path.length > 2 && projection()(path[0])
        if (first && Math.hypot(first[0] - p[0], first[1] - p[1]) < 14) return close(path)
        return setPath((r) => [...r, g])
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
      const hit = near2.current.map(([x, y, t]) => ({ t, d: Math.hypot(x - p[0], y - p[1]) })).filter((x) => x.d < 14).sort((a, b) => a.d - b.d)[0]
      setTown(points.length || !hit ? null : hit.t)
      const country = countryAt(g)
      const areas = points.length ? [] : visible.filter((v) => v.rings.some((r) => ringContains(r, g)) || (country && v.countries.includes(country.id)))
      setFound([...points, ...areas].map((v) => v.id))
      setSpot(country ?? null)
      setPanel(true)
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
    fetch(urlTowns).then((r) => r.json()).then((towns: City[]) => {
      const grid: Grid = new Map()
      for (const t of towns) { const key = `${Math.floor(t[1])},${Math.floor(t[2])}`, cell = grid.get(key); if (cell) cell.push(t); else grid.set(key, [t]) }
      setGeo((o) => ({ ...o, towns, grid }))
    }).catch(() => {})
  }, [wantTowns])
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
    for (const list of [geo.cities ?? [], n.length > 2 ? geo.towns ?? [] : []]) for (const t of list) {
      if (normalize(t[0]).startsWith(n) || (t[5] && normalize(t[5]).startsWith(n))) out.push(t)
      if (out.length > 60) break
    }
    return [...out].sort((a, b) => +(normalize(b[0]) === n) - +(normalize(a[0]) === n) || b[3] - a[3]).slice(0, 8)
  }, [n, geo.cities, geo.towns])
  const results = n && !coords ? {
    places: visible.filter((p) => normalize(p.name).includes(n)).slice(0, 6),
    countries: (geo.low ?? []).filter((x) => normalize(x.name).includes(n)).slice(0, 5),
    cities: citiesFound,
  } : null
  const region = useMemo(() => { try { return new Intl.DisplayNames('es', { type: 'region' }) } catch { return null } }, [])
  const current = found.map((id) => (places ?? []).find((p) => p.id === id)).filter((p): p is Place => !!p)
  const one = current.length === 1 ? current[0] : null
  const wide = useMedia('(min-width: 901px)')
  const [unpeeked, setUnpeeked] = useState('') // lugar cuya vista previa se ha cerrado
  const here = found.join(), articles = usePlacePages(refs.filter((r) => found.includes(r.placeId)))
  const peek = tool === 'explorar' && articles.length > 0 && unpeeked !== here && <PagePeek key={here} pages={articles} onClose={() => setUnpeeked(here)} />
  const go = (lon: number, lat: number, z: number) => { flyTo({ lon, lat, k: base() * z }); setQ('') }
  const step = (f: number) => { const [w, h] = size(); handlers.current.zoom([w / 2, h / 2], f) }

  return (
    <main className="stage">
      {panel && (
        <section className="panel" aria-label="Lugares">
          <header className="head"><h1>Mapa</h1><button className="icon" aria-label="Cerrar panel" onClick={() => setPanel(false)}><X /></button></header>
          <input type="search" value={q} placeholder="Lugar, país, ciudad o coordenadas" aria-label="Buscar en el mapa" onChange={(e) => setQ(e.target.value)} />
          {coords && <button className="btn" onClick={() => go(coords[0], coords[1], 40)}><MapPin />Ir a {coords[1]}, {coords[0]}</button>}
          {results && <ul className="list">
            {results.places.map((p) => <li key={p.id}><button className="grow" onClick={() => { show(p); setQ('') }}><MapPin color={p.color} />{p.name}</button></li>)}
            {results.countries.map((x) => <li key={x.id}><button className="grow" onClick={() => { go(x.label[0], x.label[1], Math.max(1.2, Math.min(12, 0.75 / x.size))); setSpot(x); setFound([]) }}><Landmark />{x.name}</button></li>)}
            {results.cities.map((t, i) => <li key={i}><button className="grow" onClick={() => { go(t[1], t[2], t[3] >= 50000 ? 60 : 400); setTown(t); setFound([]); setSpot(null) }}><span>{t[0]} <small className="muted">{region?.of(t[4])}</small></span></button></li>)}
            {!results.places.length && !results.countries.length && !results.cities.length && <li className="muted">Sin resultados. Prueba con coordenadas, por ejemplo 27.98, 86.92.</li>}
          </ul>}
          {one ? <PlaceCard place={one} refs={refs.filter((r) => r.placeId === one.id)} onAdd={() => setPicking(true)} onForm={() => { setDraft({ ...one }); setForm(true) }}
              onShape={() => { begin(one.point ? 'punto' : one.rings.length ? 'zona' : 'paises', one) }} onPeek={articles.length && unpeeked === here ? () => setUnpeeked('') : undefined} onBack={() => setFound([])} pages={pages} albums={albums} />
            : <>
              {current.length > 1 && <><h2>En este punto</h2><ul className="list">{current.map((p) => <li key={p.id}><button className="grow" onClick={() => setFound([p.id])}><MapPin color={p.color} />{p.name}</button></li>)}</ul></>}
              {town && !current.length && <div className="spot"><h2>{town[0]}</h2><p>{region?.of(town[4])}{town[3] > 0 && <><br />{count(town[3])} habitantes</>}</p>
                <button className="btn" onClick={() => { setDraft({ ...blank(), name: town[0], point: [town[1], town[2]], scale: 'localidad' }); setForm(true) }}><Plus />Crear lugar aquí</button></div>}
              {spot && !town && !current.length && <div className="spot"><h2>{spot.name}</h2>{spot.pop && <p>{count(spot.pop)} habitantes (2018)<br />{count(Math.round(spot.density! * 10) / 10)} por km²</p>}<p className="muted">Todavía no hay nada asociado aquí.</p>
                <button className="btn" onClick={() => { setDraft({ ...blank(), name: spot.name, countries: [spot.id] }); setForm(true) }}><Plus />Crear lugar con este país</button></div>}
              {!results && <><div className="stack filters-col"><FilterFields value={c.filter} onChange={(filter) => set({ filter })} /></div>
                <h2>Lugares ({visible.length})</h2>
                <ul className="list">{visible.slice(0, 100).map((p) => <li key={p.id}><button className="grow" onClick={() => show(p)}><MapPin color={p.color} /><span className="grow">{p.name}</span><small className="muted">{refs.filter((r) => r.placeId === p.id).length}</small></button></li>)}
                  {!visible.length && <li className="muted">{places?.length ? 'Ningún lugar coincide con el filtro.' : 'Marca un punto, dibuja una zona o elige países con las herramientas del mapa.'}</li>}
                  {visible.length > 100 && <li className="muted">{visible.length - 100} más. Usa la búsqueda.</li>}</ul></>}
            </>}
          {!wide && peek}
          <h2>Capas</h2>
          <label className="check"><input type="checkbox" checked={c.borders} onChange={(e) => set({ borders: e.target.checked })} />Países actuales</label>
          <label className="check"><input type="checkbox" checked={c.cities} onChange={(e) => set({ cities: e.target.checked })} />Ciudades y pueblos</label>
          {c.base === 'mapa' && <label className="check"><input type="checkbox" checked={c.detail} onChange={(e) => set({ detail: e.target.checked })} />Calles al acercarse (con conexión)</label>}
          <div className="row"><SavedViews<Config> section="mapa" current={() => ({ ...c, cam: { ...cam.current } })} onApply={(v) => { set({ ...START, ...v, cam: cam.current }); setTimeout(() => flyTo(v.cam)) }} /></div>
        </section>
      )}
      <div className="canvas map">
        <canvas ref={canvas} aria-label="Mapa del mundo" className={tool} />
        <div className="float top">
          {!panel && <button className="btn" onClick={() => setPanel(true)}><SlidersHorizontal />Lugares</button>}
          {tool === 'explorar' ? <div className="seg" role="group" aria-label="Añadir al mapa">
            <button onClick={() => begin('punto')}><MapPin />Marcar punto</button>
            <button onClick={() => begin('zona')}><PenTool />Dibujar zona</button>
            <button onClick={() => begin('paises')}><Landmark />Elegir países</button>
          </div> : <>
            <p className="note">{tool === 'punto' ? 'Pulsa en el mapa para colocar el punto' : tool === 'paises' ? 'Pulsa los países que forman el territorio' : freehand ? 'Arrastra para trazar el contorno' : path.length ? 'Pulsa el primer vértice para cerrar la zona' : draft?.rings.length ? 'Arrastra los vértices o añade otra parte' : 'Pulsa para marcar el contorno'}</p>
            {tool === 'zona' && <button className="btn" aria-pressed={freehand} onClick={() => { setFreehand(!freehand); setPath([]) }}>{freehand ? <><Hand />Vértice a vértice</> : <><Pencil />A mano alzada</>}</button>}
            {tool === 'zona' && <button className="btn" disabled={!path.length && !draft?.rings.length} onClick={() => (path.length ? setPath(path.slice(0, -1)) : setDraft((x) => x && { ...x, rings: x.rings.slice(0, -1) }))}><Undo2 />{path.length ? 'Deshacer' : 'Quitar parte'}</button>}
            {tool !== 'punto' && !path.length && <button className="btn" onClick={() => setTool(tool === 'zona' ? 'paises' : 'zona')}>{tool === 'zona' ? <><Landmark />Añadir países</> : <><PenTool />Añadir trazado</>}</button>}
            <button className="btn primary" disabled={!hasShape} onClick={finish}>Continuar</button><button className="btn" onClick={cancel}>Cancelar</button>
            <button className="btn" aria-expanded={styling} onClick={() => setStyling(!styling)}><Palette />Color</button>
            {draft && styling && <div className="line"><ZoneStyle key={draft.id} area={tool !== 'punto'} value={draft} onChange={(look) => setDraft((x) => x && { ...x, ...look })} /></div>}
          </>}
        </div>
        <div className="float zoom">
          <button className="icon" aria-label="Acercar" onClick={() => step(1.7)}><Plus /></button><button className="icon" aria-label="Alejar" onClick={() => step(1 / 1.7)}><Minus /></button>
          <button className="icon" aria-label={c.flat ? 'Ver como globo' : 'Ver como mapa plano'} title={c.flat ? 'Ver como globo' : 'Ver como mapa plano'} onClick={() => set({ flat: !c.flat })}>{c.flat ? <Globe /> : <MapIcon />}</button>
        </div>
        <div className="float bases"><div className="seg" role="group" aria-label="Tipo de mapa">{BASES.map(([b, l]) => <button key={b} className={c.base === b ? 'on' : ''} aria-pressed={c.base === b} onClick={() => set({ base: b })}>{l}</button>)}</div></div>
        {c.base === 'poblacion' && <div className="legend"><b>Habitantes por km²</b>{DENSITY.map(([max, color], i) => <span key={color}><i style={{ background: color }} />{i === 0 ? 'Menos de 10' : max === Infinity ? 'Más de 500' : `${DENSITY[i - 1][0]} a ${max}`}</span>)}<span><i style={{ background: NO_DATA }} />Sin datos</span></div>}
        {c.base === 'relieve' && <div className="legend"><b>Altitud</b>{RELIEF_LEGEND.map(({ m, color }) => <span key={m}><i style={{ background: color }} />{m ? `${count(m)} m` : 'Nivel del mar'}</span>)}</div>}
        <p className="credit">{credits.map((x) => <a key={x} href={SOURCES[x].link} target="_blank" rel="noreferrer">{SOURCES[x].credit}</a>)}</p>
        {offline && <p className="note tiles-off">Esta vista necesita conexión. Mientras tanto se ve el mapa guardado.</p>}
        <div className="scale" ref={scaleBar} aria-hidden />
        {error && <div className="over"><p className="note">{error}</p></div>}
      </div>
      {wide && peek}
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
      {onPeek && <button className="btn" onClick={onPeek}><FileText />Ver vista previa</button>}
      <div className="row"><button className="btn primary" onClick={onAdd}><Plus />Asociar</button><button className="btn" onClick={onForm}><Pencil />Editar</button><button className="btn" onClick={onShape}>Cambiar forma</button>
        <button className="icon danger" aria-label="Eliminar lugar" onClick={() => confirm(`¿Eliminar «${place.name}» del mapa? Las páginas y álbumes se conservan.`) && deletePlace(place.id)}><Trash2 /></button></div>
    </div>
  )
}
