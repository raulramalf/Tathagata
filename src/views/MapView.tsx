import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { geoCentroid, geoDistance } from 'd3-geo'
import { busiest, pace, placeSpans, axis, fromAxis, yearLabel } from '../lib/when'
import { WhenInput } from './Timeline'
import { FileText, Folder, Globe, Hand, History, Landmark, Pause, Play, Map as MapIcon, MapPin, Minus, Mountain, Palette, PenTool, Pencil, Plus, SlidersHorizontal, Trash2, Undo2, X } from 'lucide-react'
import { COLORS, db, type DeckChoice, type Overlay, type Place, type Ring, type Route, type Scale } from '../db'
import { NO_FILTER, compare, pageFilter, useRoutes, useAlbums, useMedia, usePages, usePlaces, usePlacements, type Filter } from '../hooks'
import { descendantAlbums, deletePlace, linkPlace, savePlace, storeImage, stylePlace, uid, type ZoneLook } from '../lib/ops'
import { parseCoords, ringContains, ringToPolygon } from '../lib/geo'
import { attachGestures, cssVar, fitCanvas, onTheme, type Handlers, type Pt } from '../lib/gestures'
import { normalize } from '../lib/text'
import { camera, type Cam, type Camera } from '../lib/camera'
import { DENSITY, loadCities, loadCountries, loadGrid, loadNature, loadRegions, loadTowns, findTowns, townsIn, allAt, regionAt, regionRings, type Box, type City, type Countries, type Country, type Nature, type Region, type Zones } from '../lib/atlas'
import { dense, fillMesh, lineMesh, ringsOf, unroll, type Fill, type Lines } from '../lib/mesh'
import { Globe as Surface } from '../lib/globe'
import { Boxes, inkDot, inkText, textWidth } from '../lib/ink'
import { RELIEF_LEGEND, SOURCES, TileLayer, balance, drawPicture, tileZoom, type Layer } from '../lib/tiles'
import { dragCorner, moveCorners, spread, startCorners } from '../lib/overlays'
import { OverlayList, RouteCard, RouteList, Tour, addStop, dropLast, placed } from './MapExtras'
import { SitePeek } from '../SitePeek'
import { outline, searchOnline, sitesAround, type Guest, type Site } from '../lib/sites'
import { PagePeek } from '../PagePeek'
import { PlaceDeck, usePlaceDeck } from '../PlaceDeck'
import { pickSlides, validChoice } from '../lib/deck'
import { FONT } from '../lib/nodeArt'
import { ColorAlpha } from '../ColorAlpha'
import { Field, FilterFields, Modal, Picker, SavedViews, fail } from '../ui'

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
const NO_DATA = '#d9d9de'
const CROWD = [NO_DATA, ...DENSITY.map((d) => d[1])]
const count = (n: number) => n.toLocaleString('es')
let memory = START

/* Las formas del usuario se convierten en mallas una sola vez, mientras no cambien. */
const drawn = new WeakMap<Ring[], { fill: Fill; lines: Lines }>()
function shapeOf(rings: Ring[]) {
  let m = drawn.get(rings)
  if (!m) {
    const good = rings.filter((r) => r.length > 2).map((r) => dense(unroll([...r, r[0]]), 1.5, true)), origin = good[0]?.[0] ?? [0, 0]
    m = { fill: fillMesh(good.map((r) => ({ polys: [[r]] })), origin), lines: lineMesh(good.map((line) => ({ line })), origin) }
    drawn.set(rings, m)
  }
  return m
}
/** Contorno completo de un país, para resaltarlo. */
const contours = new WeakMap<Countries, Map<string, { items: Set<number>; lines: Lines }>>()
function contour(z: Countries, id: string) {
  let all = contours.get(z)
  if (!all) contours.set(z, (all = new Map()))
  let c = all.get(id)
  if (!c) { const own = z.items.flatMap((x, i) => (x.id === id ? [i] : [])); c = { items: new Set(own), lines: lineMesh(own.flatMap((i) => ringsOf(z.shape, i).map((line) => ({ line })))) }; all.set(id, c) }
  return c
}
const track = (points: Pt[]): Lines => lineMesh([{ line: dense(points, 0.5, true) }], points[0])
const bySize = new WeakMap<object, unknown>()
/** Elementos ordenados del más grande al más pequeño; las regiones que agrupan a otras, primero. */
function ranked<T extends Country | Region>(z: Zones<T>): T[] {
  let r = bySize.get(z) as T[] | undefined
  if (!r) { r = [...z.items].sort((a, b) => +('group' in b && b.group) - +('group' in a && a.group) || b.size - a.size); bySize.set(z, r) }
  return r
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
  const [geo, setGeo] = useState<{ low?: Countries; mid?: Countries; high?: Countries; cities?: City[]; districts?: City[]; regions?: Zones<Region>; nature?: Nature }>({})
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
  const globe = useRef<Surface>(null), room = useRef<Pt>([1, 1]), size = () => room.current
  const base = () => { const [w, h] = size(); return c.flat ? w / 6.4 : Math.min(w, h) * 0.45 }
  const lens = (): Camera => { const [w, h] = size(); return camera({ ...cam.current, w, h, flat: c.flat }) }
  const locate = (p: Pt) => lens().locate(p)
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
  /** Pueblos de la zona que se mira, con un margen para no pedirlos a cada paso. */
  const local = useRef<{ box?: Box; list: City[]; asking?: boolean }>({ list: [] })
  const townsNear = (floor: number): City[] => {
    const [w, h] = size(), { lon, lat, k } = cam.current, r = Math.min(12, (Math.hypot(w, h) / 2 / k) * 57.3), rx = Math.min(30, r / Math.max(0.15, Math.cos(lat / 57.3)))
    const t = local.current, b = t.box, x0 = Math.floor(lon - rx), x1 = Math.floor(lon + rx), y0 = Math.floor(lat - r), y1 = Math.floor(lat + r)
    if (geo.districts && !t.asking && !(b && b.floor <= floor && b.floor >= floor / 4 && b.x0 <= x0 && b.x1 >= x1 && b.y0 <= y0 && b.y1 >= y1)) {
      const mx = Math.ceil((x1 - x0) / 2), my = Math.ceil((y1 - y0) / 2), box = { x0: x0 - mx, x1: x1 + mx, y0: y0 - my, y1: y1 + my, floor }
      t.asking = true
      townsIn(box).then((list) => { local.current = { box, list }; redraw() }, () => { t.asking = false })
    }
    return t.list
  }
  const theme = useRef<Record<string, string> | null>(null)
  /** Baja la resolución mientras se mueve el mapa si el equipo no llega a 60 imágenes por segundo. */
  const pulse = useRef({ last: 0, slow: 0, fast: 0, quality: 1, calm: 0, tries: 3 })
  const grids = useRef(new Map<number, Lines | null>())
  const centers = useMemo(() => new Map((places ?? []).map((p) => [p.id, centerOf(p, geo.low?.items)])), [places, geo.low])
  const paths = useMemo(() => routes.map((r) => { const stops = placed(r, (id) => { const p = places?.find((x) => x.id === id), point = centers.get(id); return p && point ? { name: p.name, point } : undefined }); return { r, stops, lines: stops.length > 1 ? track(stops.map((s) => s.point)) : null } }), [routes, places, centers])

  const draw = () => {
    frame.current = 0
    const gl = globe.current, [w, h] = size()
    if (!gl || w < 2) return
    if (!cam.current.k) cam.current.k = base() * 0.8
    const rough = moving.current, now = performance.now(), v = lens(), { k } = v, zoom = k / base(), p60 = pulse.current
    if (rough) {
      const gap = now - p60.last
      if (gap < 200) { if (gap > 21) p60.slow++; else p60.fast++ }
      if (p60.slow + p60.fast >= 14) {
        if (p60.slow > 7 && p60.quality > 0.5) { p60.quality = Math.max(0.5, p60.quality - 0.2); p60.calm = 0 } else if (!p60.slow && p60.quality < 1 && ++p60.calm > 6 && p60.tries-- > 0) { p60.quality += 0.2; p60.calm = 0 }
        p60.slow = p60.fast = 0
      }
    }
    p60.last = now
    gl.late = false; gl.until = now + 6
    const sat = c.base === 'satelite', pale = c.base === 'relieve' || c.base === 'poblacion', level = tileZoom(v)
    // Las calles entran cuando OpenStreetMap ya rotula todos los pueblos; antes los muestra el mapa propio.
    const use: Layer | null = sat || c.base === 'relieve' ? c.base as Layer : c.base === 'mapa' && c.detail && level >= 12 ? 'calles' : null
    const col = { ...(theme.current ??= Object.fromEntries(['sea', 'land', 'border', 'ink', 'bg', 'grid'].map((n) => [n, cssVar(`--${n}`)]))) }
    if (sat) Object.assign(col, { ink: '#ffffff', bg: '#10151fcc', border: '#ffffffb0', land: '#3b4a3a', sea: '#0c2340' })
    else if (pale || use) Object.assign(col, { ink: '#1c1f2b', bg: '#ffffff', border: pale ? '#6d6a60' : '#a9a48f', land: c.base === 'relieve' ? '#acd0a5' : '#fbf8ee', sea: '#c9dff2', grid: '#b1cde6' })

    gl.begin(v, col.sea, devicePixelRatio || 1, rough ? p60.quality : 1)
    const stepDeg = zoom < 3 ? 15 : zoom < 12 ? 5 : zoom < 40 ? 1 : 0
    if (stepDeg) {
      const grid = grids.current.get(stepDeg)
      if (grid) gl.line(grid, { color: col.grid, width: 0.6 })
      else if (grid === undefined) { grids.current.set(stepDeg, null); loadGrid(stepDeg).then((l) => { grids.current.set(stepDeg, l); redraw() }, () => {}) }
    }
    // En equipos lentos el globo entero gira con contornos más sencillos.
    const zones = (!gl.gl && zoom < 25 && (zoom < 6 ? geo.low : geo.mid)) || (zoom > 6 && geo.high) || (rough && p60.quality < 1 && zoom < 1.6 && geo.low) || geo.mid || geo.low
    if (zones) {
      gl.fill(zones.fill, c.base === 'poblacion' ? { palette: CROWD } : { color: col.land })
      if (c.borders && (!use || use === 'calles')) gl.line(zones.lines, { color: col.border, width: 0.8 })
    }

    const active: TileLayer[] = []
    let waiting = false, uploads = rough ? 3 : 10
    const drawTiles = (name: Layer) => {
      const layer = (layers.current[name] ??= new TileLayer(SOURCES[name], () => redraw())), r = layer.draw(gl, v, !flying.current || !rough, uploads)
      active.push(layer); waiting ||= r.late; if (r.late) uploads = 0
      return r
    }
    // Lagos y ríos propios, donde el fondo no los trae ya.
    if (c.nature && geo.nature && (gl.gl || zoom > 12) && !sat && use !== 'calles' && c.base !== 'relieve') {
      gl.fill(geo.nature.lakes, { color: col.sea })
      gl.line(geo.nature.rivers, { color: '#6fa8d6', width: zoom > 12 ? 1.3 : 0.8, max: 1 + Math.log2(Math.max(1, zoom)) * 1.8 })
    }
    let covered = false
    if (use) {
      const { ready, failed } = drawTiles(use)
      covered = use === 'calles' && ready > 0.5
      if (failed !== failing.current) { failing.current = failed; setOffline(failed) }
      if (c.borders && use !== 'calles' && zones) gl.line(zones.lines, { color: col.border, width: sat ? 1.1 : 0.8 })
      // De cerca, nombres de barrios, calles y sitios sobre el satélite y el relieve.
      if (use !== 'calles' && c.cities && level >= 12) { drawTiles('vias'); covered = drawTiles('rotulos').ready > 0.5 }
    } else if (failing.current) { failing.current = false; setOffline(false) }
    if (use !== crediting.current) { crediting.current = use; setCredits(use ? [use] : []) }
    balance(gl, Object.values(layers.current), active)

    /* Mapas antiguos: sobre el fondo y bajo los lugares. */
    for (const o of overlays) {
      const x = placing?.id === o.id ? placing : o
      if (x.visible) drawPicture(gl, x.imageId, async () => (await db.images.get(x.imageId))?.blob, x.alpha, x.corners.join(), spread(x.corners), () => redraw())
    }

    const regions = c.regions && zoom > 3.5 && use !== 'calles' ? geo.regions : undefined
    if (regions) gl.line(regions.lines, { color: col.border, width: 0.8, alpha: 0.75, dash: [4, 3], max: Math.log2(k / 14) - 1.5 })

    const editing = draft && tool !== 'explorar' ? draft : null, picked = new Set(found)
    const paint = (p: Pick<Place, 'countries' | 'rings' | keyof ZoneLook>, strong: boolean) => {
      // El lugar seleccionado se distingue por el grosor: su transparencia se ve tal como se ha elegido.
      const fill = { color: p.fill ?? p.color, alpha: p.fillAlpha ?? FILL_ALPHA }, line = { color: p.color, width: strong ? 3.5 : 1.6, alpha: p.lineAlpha ?? 1 }
      if (zones) for (const id of p.countries) { const x = contour(zones, id); gl.fill(zones.fill, { ...fill, items: x.items }); gl.line(x.lines, line) }
      if (p.rings.length) { const x = shapeOf(p.rings); gl.fill(x.fill, fill); gl.line(x.lines, line) }
    }
    for (const p of visible) if (!p.point && p.id !== editing?.id) paint(p, picked.has(p.id))
    if (editing) paint(editing, true)
    if (guest?.rings?.length) { const x = shapeOf(guest.rings); gl.fill(x.fill, { color: '#2b5bd7', alpha: 0.14 }); gl.line(x.lines, { color: '#2b5bd7', width: 2.2, dash: [7, 4] }) }

    /* Rutas: caminos más cortos entre paradas, numeradas en la que se está viendo. */
    if (c.routes || routeId) for (const { r, lines } of paths) {
      const on = r.id === routeId
      if ((!on && !c.routes) || !lines) continue
      gl.line(lines, { color: sat ? '#10151f99' : '#ffffffcc', width: on ? 7 : 4.5 }); gl.line(lines, { color: r.color, width: on ? 3.5 : 2 })
    }

    /* Rótulos: se descartan los que se solaparían. */
    const boxes = new Boxes()
    const label = (text: string, x: number, y: number, font: string, color: string, force = false) => {
      const tw = textWidth(text, font) / 2 + 4, b: [number, number, number, number] = [x - tw, y - 11, x + tw, y + 5]
      if (!force && boxes.hits(b)) return false
      boxes.add(b); inkText(gl, text, x, y, font, color, col.bg)
      return true
    }
    const at = (p: Pt) => { const s = v.project(p); return s && s[0] > 0 && s[1] > 0 && s[0] < w && s[1] < h ? s : null }
    const family = FONT, badges: Pt[] = []
    const walk = paths.find((x) => x.r.id === routeId)
    walk?.stops.forEach((x, i) => {
      const s = at(x.point), here = tour === i, r = here ? 14 : 11
      if (!s) return
      const font = `600 ${here ? 14 : 12}px ${family}`, color = here ? '#ffffff' : col.ink, stroke = here ? '#ffffff' : walk.r.color
      inkDot(gl, s[0], s[1], r, here ? walk.r.color : sat ? '#10151f' : col.bg, stroke, 2.5)
      gl.sprite(`n${i}|${here}|${color}`, s[0], s[1], 28, 24, (g) => { g.font = font; g.textAlign = 'center'; g.fillStyle = color; g.fillText(String(i + 1), 0, 4.5) })
      boxes.add([s[0] - r, s[1] - r, s[0] + r, s[1] + r]); badges.push([s[0], s[1]])
      label(x.name, s[0], s[1] - r - 7, `700 14px ${family}`, col.ink, here)
    })
    for (const chosen of [true, false]) for (const p of visible) {
      const on = picked.has(p.id)
      if (on !== chosen || p.id === editing?.id) continue
      const center = p.point ?? centers.get(p.id), s = center && at(center)
      if (!s) continue
      if (p.point) {
        const r = on ? 8 : zoom >= LABEL_AT[p.scale] ? 6 : 3.5
        inkDot(gl, s[0], s[1], r, p.color, col.bg, 2, p.lineAlpha ?? 1)
        if (on || zoom >= LABEL_AT[p.scale]) label(p.name, s[0], s[1] - r - 6, `700 15px ${family}`, col.ink, on)
      } else label(p.name, s[0], s[1], `700 16px ${family}`, col.ink, on)
    }
    const floor = zoom < 45 ? 20000 : zoom < 90 ? 8000 : zoom < 180 ? 2500 : 0
    const settled = (f: (t: City) => boolean) => { if (geo.cities) for (const t of geo.cities) if (!f(t)) return; if (zoom > 25) for (const t of townsNear(floor)) if (!f(t)) return }
    /* Población: círculos con superficie proporcional a los habitantes. */
    if (c.base === 'poblacion' && geo.cities && zoom > 1.5) {
      const unit = Math.min(3.4, 0.55 * zoom ** 0.42)
      let n = 0
      settled((t) => {
        const r = unit * Math.sqrt(t[3] / 100000)
        if (n > 700 || (r < 0.9 && zoom < 25)) return false
        const s = at([t[1], t[2]])
        if (s) { n++; inkDot(gl, s[0], s[1], Math.max(1.5, r < 12 ? r : Math.round(r)), '#2b2f7a59', '#2b2f7a', 0.8) }
        return true
      })
    }
    near2.current = []
    if (c.cities && geo.cities && zoom > 2.2 && !covered) {
      const min = zoom < 5 ? 4e6 : zoom < 12 ? 1e6 : zoom < 30 ? 3e5 : 0
      let n = 0
      settled((t) => {
        if (t[3] < (t[3] < 50000 ? floor : min) || n > 160) return false
        const s = at([t[1], t[2]])
        if (!s) return true
        n++
        near2.current.push([s[0], s[1], townGuest(t)])
        if (badges.some((b) => Math.hypot(b[0] - s[0], b[1] - s[1]) < 15)) return true // no tapa el número de una parada
        inkDot(gl, s[0], s[1], t[3] < 50000 ? 1.5 : 2.25, col.ink)
        label(t[0], s[0], s[1] - 7, `${t[3] >= 50000 ? 500 : 400} ${t[3] < 5000 ? 12 : 13}px ${family}`, col.ink)
        boxes.add([s[0] - 4, s[1] - 4, s[0] + 4, s[1] + 4])
        return true
      })
    }
    if (c.cities && !covered && zoom > 300) for (const t of geo.districts ?? []) {
      const s = at([t[1], t[2]])
      if (s && label(t[0], s[0], s[1], `italic 400 12px ${family}`, col.ink)) near2.current.push([s[0], s[1], townGuest(t)])
    }
    if (c.sites && level >= 12) for (const x of sites) {
      const s = at([x.lon, x.lat])
      if (!s) continue
      const color = guest?.wiki === x.id ? '#d9442c' : '#6b3fa0'
      gl.sprite(`d${color}`, s[0], s[1], 20, 20, (g) => { g.save(); g.rotate(Math.PI / 4); g.fillStyle = color; g.fillRect(-4.5, -4.5, 9, 9); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(-4.5, -4.5, 9, 9); g.restore() })
      label(x.name, s[0], s[1] - 10, `600 12px ${family}`, sat ? col.ink : '#4b2a75')
      near2.current.push([s[0], s[1], { key: `wiki-${x.id}`, name: x.name, note: '', point: [x.lon, x.lat], scale: 'edificio', wiki: x.id }])
    }
    if (guest) { const s = at(guest.point); if (s && !guest.rings?.length && !guest.wiki) { inkDot(gl, s[0], s[1], 7, '#2b5bd7', '#fff', 2.5); label(guest.name, s[0], s[1] - 13, `700 14px ${family}`, col.ink) } }
    if (regions && !covered) for (const x of ranked(regions)) {
      const px = x.size * k
      if (px < (x.group ? 60 : 38)) { if (x.group) continue; break } // van de mayor a menor
      if (px > (x.group ? 420 : 1500)) continue
      const s = v.near(x.mark) && at(x.label)
      if (s) for (const dy of [0, 20, -22]) if (label(x.name, s[0], s[1] + dy, `${x.group ? 700 : 600} ${x.group ? 13 : 12}px ${family}`, sat ? '#ffe9b8' : '#7a5a2c')) break
    }
    if (c.nature && geo.nature && use !== 'calles' && !covered) for (const x of geo.nature.labels) {
      const px = x[3] * k
      if (px < 34) break // van de mayor a menor
      if (px > 900 && x[4] !== 'm') continue
      const s = at([x[1], x[2]])
      if (s) label(x[0], s[0], s[1], `italic 500 ${x[4] === 'm' ? 13 : 12}px ${family}`, sat ? '#d7ecff' : x[4] === 'm' || x[4] === 'a' ? '#28608f' : '#6a5136')
    }
    if (c.borders && zones && zoom <= 60) for (const x of ranked(zones)) {
      if (x.size * k < 40) break
      const s = v.near(x.mark) && at(x.label)
      if (s) for (const dy of [0, 24, -30]) if (label(x.name, s[0], s[1] + dy, `600 13px ${family}`, col.ink)) break // se aparta de las ciudades
    }

    if (editing) {
      const dots = (r: Ring) => r.forEach((p) => { const s = at(p); if (s) inkDot(gl, s[0], s[1], 5, col.bg, editing.color, 2.5) })
      const live = stroke.current ?? path
      if (live.length) {
        const cursor = pointer.current && !stroke.current && !freehand ? v.locate(pointer.current) : null, line = track(cursor ? [...live, cursor] : live)
        gl.line(line, { color: editing.color, width: 2.5 }); gl.discard(line)
        if (!stroke.current) dots(live)
      }
      if (tool === 'zona' && !freehand && !path.length) editing.rings.filter((r) => r.length < 150).forEach(dots)
      if (editing.point) { const s = at(editing.point); if (s) inkDot(gl, s[0], s[1], 8, editing.color, col.bg, 2.5, editing.lineAlpha ?? 1) }
    }
    if (placing) for (const p of placing.corners) { const s = at(p); if (s) inkDot(gl, s[0], s[1], 9, '#ffffff', '#2b5bd7', 3) }
    if (anchor) { const s = at(anchor); if (s && !one?.point) inkDot(gl, s[0], s[1], 10, '#ffffffc4', '#1c1f2b', 1.5) }
    gl.flush()
    if (gl.late || waiting) redraw()
    if (anchor) {
      const s = at(anchor), inside = !!s && s[0] > 0 && s[0] < w && s[1] > 0 && s[1] < h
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
      const kmPx = 6371 / k * (c.flat ? Math.cos(v.lat * Math.PI / 180) : 1), raw = kmPx * 140, p10 = 10 ** Math.floor(Math.log10(raw))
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
  const whereIs = (id: string) => { const p = places?.find((x) => x.id === id), point = centers.get(id); return p && point ? { name: p.name, point } : undefined }
  const route = routes.find((r) => r.id === routeId), stops = route ? (paths.find((x) => x.r.id === route.id)?.stops ?? []) : []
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
    const center = centers.get(p.id)
    if (!center) return
    let r = 0.02
    for (const ring of p.rings) for (const v of ring) r = Math.max(r, geoDistance(center, v))
    for (const x of geo.low?.items ?? []) if (p.countries.includes(x.id)) r = Math.max(r, geoDistance(center, x.label) + Math.min(x.size, 0.6))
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

  const countryAt = (p: Pt) => { const z = geo.mid ?? geo.low; return z && allAt(z, p)[0] }

  const handlers = useRef<Handlers>(null!)
  handlers.current = {
    grab: (p) => {
      if (tool === 'imagen' && placing) {
        const see = lens(), g = see.locate(p), s = placing.corners.map((v) => see.project(v))
        const i = s.findIndex((v) => v && Math.hypot(v[0] - p[0], v[1] - p[1]) < 18)
        const inside = s.every((v) => v) && s.reduce((n, v, j) => { const a = v!, b = s[(j + 3) % 4]!; return a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0] ? !n : n }, false)
        if (!g || (i < 0 && !inside)) return false
        grip.current = { i, last: g }
        return true
      }
      if (tool !== 'zona' || !draft) return false
      if (freehand) { const g = locate(p); stroke.current = g ? [g] : []; return true }
      if (path.length) return false
      const see = lens()
      for (const [i, r] of draft.rings.entries()) for (const [j, v] of r.entries()) {
        const s = see.project(v)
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
        const first = path.length > 2 && lens().project(path[0])
        if (first && Math.hypot(first[0] - p[0], first[1] - p[1]) < 14) return close(path)
        return setPath((r) => [...r, g])
      }
      if (tool === 'paises' && unit !== 'pais') {
        const x = geo.regions && regionAt(geo.regions, g, unit === 'region')
        if (!x) return
        const rings = regionRings(geo.regions!, x), key = (r: Ring) => `${r.length}/${r[0]}`, mine = new Set(rings.map(key))
        setDraft((o) => o && { ...o, name: o.name || x.name, rings: o.rings.some((r) => mine.has(key(r))) ? o.rings.filter((r) => !mine.has(key(r))) : [...o.rings, ...rings] })
        return
      }
      if (tool === 'paises') {
        const x = countryAt(g)
        if (x) setDraft((o) => o && { ...o, countries: o.countries.includes(x.id) ? o.countries.filter((i) => i !== x.id) : [...o.countries, x.id] })
        return
      }
      const see = lens()
      const points = visible.filter((v) => {
        if (!v.point) return false
        const s = see.project(v.point)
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
      setGuest(hit ?? (area && !areas.length ? regionGuest(area, geo.regions!) : null))
      setSpot(country ?? null)
      if (wide || !refs.some((r) => ids.includes(r.placeId))) setPanel(true)
      else setPanel(false)
    },
  }

  useEffect(() => {
    const cv = canvas.current!
    const surface = globe.current = new Surface(cv, () => redraw())
    addEventListener('poca-memoria', redraw)
    const off = [() => removeEventListener('poca-memoria', redraw), attachGestures(cv, () => handlers.current), fitCanvas(cv, (w, h) => { room.current = [w, h]; if (cam.current.k) clampCam(); drawRef.current() }), onTheme(() => { theme.current = null; surface.forget(); redraw() })]
    let live = true
    const put = (x: typeof geo) => live && setGeo((o) => ({ ...o, ...x }))
    loadCountries('low').then((low) => put({ low }))
      .then(() => Promise.all([loadCountries('mid').then((mid) => put({ mid })), loadCities().then((cities) => put({ cities }))]))
      .catch(() => live && setError('No se pudo cargar el mapa. Abre la aplicación una vez con conexión para guardarlo en este dispositivo.'))
    return () => { live = false; off.forEach((f) => f()); clearTimeout(idle.current); cancelAnimationFrame(frame.current); cancelAnimationFrame(fly.current); frame.current = 0; Object.values(layers.current).forEach((l) => l.close()); layers.current = {}; surface.destroy(); globe.current = null }
  }, [])
  // El detalle máximo (3,5 MB) solo se carga al acercarse.
  const deep = c.cam.k > 0 && !!canvas.current && c.cam.k / base() > 5
  useEffect(() => { if (deep && !geo.high) loadCountries('high').then((high) => setGeo((o) => ({ ...o, high }))).catch(() => {}) }, [deep])
  const q3 = q.trim().length > 2
  const wantTowns = (q3 || (c.cam.k > 0 && !!canvas.current && c.cam.k / base() > 20)) && !geo.districts
  useEffect(() => {
    if (!wantTowns) return
    loadTowns().then((districts) => setGeo((o) => ({ ...o, districts }))).catch(() => {})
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
  const [townsFound, setTownsFound] = useState<{ n: string; list: City[] }>({ n: '', list: [] })
  useEffect(() => { if (n.length < 3 || coords) return; let live = true; findTowns(n).then((list) => { if (live) setTownsFound({ n, list }) }).catch(() => {}); return () => { live = false } }, [n])
  const citiesFound = useMemo(() => {
    if (!n || coords) return []
    const out: City[] = []
    for (const list of [geo.cities ?? [], townsFound.n === n ? townsFound.list : [], n.length > 2 ? geo.districts ?? [] : []]) for (const t of list) {
      if (normalize(t[0]).startsWith(n) || (t[5] && normalize(t[5]).startsWith(n))) out.push(t)
      if (out.length > 60) break
    }
    return [...out].sort((a, b) => +(normalize(b[0]) === n) - +(normalize(a[0]) === n) || b[3] - a[3]).slice(0, 8)
  }, [n, geo.cities, townsFound, geo.districts])
  const zonesFound = useMemo(() => {
    if (n.length < 3 || coords) return []
    const good = (name?: string) => !!name && (normalize(name).startsWith(n) || normalize(name).includes(` ${n}`))
    const seen = new Set<string>()
    return [...(geo.regions?.items ?? []).filter((r) => good(r.name) || good(r.original)).sort((a, b) => +b.group - +a.group || b.size - a.size).slice(0, 5).map((r) => ({ x: regionGuest(r, geo.regions!), size: r.size })),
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
    countries: (geo.low?.items ?? []).filter((x) => normalize(x.name).includes(n)).slice(0, 5),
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
  const anchor = tool === 'explorar' && tour < 0 && !guest && slides.length > 0 && !look.closed && current[0] ? (pressed?.here === here ? pressed.at : centers.get(current[0].id) ?? null) : null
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
        {globe.current && !globe.current.gl && (c.base === 'satelite' || c.base === 'relieve') && <p className="note tiles-off">Este equipo no tiene activada la aceleración gráfica, que hace falta para esta vista. Mientras tanto se ve el mapa guardado.</p>}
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
const outlinesOf = new WeakMap<Region, Ring[]>()
const inRegion = (r?: Region) => r && `${r.name}, ${countryName(r.cc)}`
const regionGuest = (r: Region, z: Zones<Region>): Guest => ({ key: `r-${r.cc}-${r.name}-${r.group}`, name: r.name, note: [r.inside, countryName(r.cc)].filter(Boolean).join(', '), point: r.label, get rings() { return (outlinesOf.get(r) ?? outlinesOf.set(r, regionRings(z, r)).get(r))! }, scale: 'territorio' })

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
