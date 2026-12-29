import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force'
import { Crosshair, EyeOff, GitCompare, Maximize, Minus, Pin, Plus, SlidersHorizontal, Waypoints, X } from 'lucide-react'
import { ROOT, db } from '../db'
import { NO_FILTER, albumTree, compare, imageUrl, pageFilter, useAlbums, usePages, usePlacements, useRelationTypes, useTags, type Filter } from '../hooks'
import { attachGestures, cssVar, fitCanvas, onTheme, type Handlers, type Pt } from '../lib/gestures'
import { FONT, drawBadges, drawEdge, drawGrid, drawNode, drawPill, shade, type Theme } from '../lib/nodeArt'
import { albumNode, descendantAlbums, pagesInAlbum } from '../lib/ops'
import { matchRank, normalize } from '../lib/text'
import { Empty, FilterFields, SavedViews } from '../ui'
import { RelationForm, Relations } from './PageView'

interface Config {
  filter: Filter
  /** Álbumes ocultos ('' = páginas sin álbum). Si `only` tiene alguno, se ven solo esos y sus subálbumes. */
  offAlbums: string[]
  only: string[]
  albumNodes: boolean
  offTypes: string[]
  links: 'elegidos' | 'todos' | 'ninguno'
  isolated: boolean
  group: 'ninguno' | 'album' | 'etiqueta'
  offGroups: string[]
  hidden: string[]
  focus: string
  depth: number
  cam: { x: number; y: number; k: number }
}
const START: Config = { filter: NO_FILTER, offAlbums: [], only: [], albumNodes: true, offTypes: [], links: 'elegidos', isolated: true, group: 'album', offGroups: [], hidden: [], focus: '', depth: 1, cam: { x: 0, y: 0, k: 1 } }
interface SavedConfig extends Config { positions: Record<string, Pt> }
interface Item { id: string; kind: 'page' | 'album'; title: string; coverId?: string; color: string; badges: string[]; group: string; r: number }
interface N extends SimulationNodeDatum { id: string; item: Item; r: number; x: number; y: number }
interface E { source: N; target: N; color: string; directed: boolean; label: string; dashed: boolean; bend: number; member?: boolean }
const LIMIT = 500
let memory = START

export function Nodes() {
  const [params, setParams] = useSearchParams()
  const pages = usePages(), placements = usePlacements(), albumList = useAlbums(), tagList = useTags()
  const albums = albumList ?? [], tags = tagList ?? []
  const types = useRelationTypes()
  const relations = useLiveQuery(() => db.relations.toArray())
  const links = useLiveQuery(() => db.links.toArray())
  const positions = useLiveQuery(() => db.positions.toArray())
  const [c, setC] = useState<Config>(() => {
    const foco = params.get('foco'), only = (params.get('albumes') ?? params.get('album'))?.split(',')
    return foco ? { ...START, focus: foco, depth: 2 } : only ? { ...START, only } : memory
  })
  const [selected, setSelected] = useState(params.get('foco') ?? '')
  const [connect, setConnect] = useState<string | null>(null) // '' = eligiendo origen
  const [pair, setPair] = useState<[string, string] | null>(null)
  const [panel, setPanel] = useState(innerWidth > 900)
  const [q, setQ] = useState('')
  const set = (x: Partial<Config>) => setC((o) => ({ ...o, ...x }))
  useEffect(() => { memory = c }, [c])
  useEffect(() => { if (params.size) setParams({}, { replace: true }) }, [])

  const tree = useMemo(() => albumTree(albumList ?? [], placements ?? []), [albumList, placements])
  const offAlbums = useMemo(() => {
    if (!c.only.length) return new Set(c.offAlbums)
    const on = new Set(c.only.flatMap((id) => [...descendantAlbums(id, placements ?? [])]))
    return new Set(['', ...(albumList ?? []).map((a) => a.id).filter((id) => !on.has(id))])
  }, [c.only, c.offAlbums, albumList, placements])
  const counts = useMemo(() => new Map((albumList ?? []).map((a) => [a.id, pagesInAlbum(a.id, placements ?? []).size])), [albumList, placements])

  /* Qué se muestra: depende solo de los datos y los filtros, nunca de la posición. */
  const graph = useMemo(() => {
    if (!pages || !placements || !relations || !links || !types || !albumList || !tagList) return null
    const ok = pageFilter({ albumId: '', tagIds: c.filter.tagIds }, placements)
    const hidden = new Set(c.hidden)
    const inside = new Map<string, string[]>(), homes = new Map<string, string[]>()
    for (const p of placements) if (p.kind === 'page' && p.parentId !== ROOT) {
      inside.set(p.parentId, [...(inside.get(p.parentId) ?? []), p.refId])
      homes.set(p.refId, [...(homes.get(p.refId) ?? []), p.parentId])
    }
    // Cada elemento toma el color del álbum visible más general que lo contiene.
    const tops = new Map<string, string[]>(), add = (id: string, top: string) => { const l = tops.get(id) ?? []; if (!l.includes(top)) tops.set(id, [...l, top]) }
    for (const n of tree) {
      if (offAlbums.has(n.album.id)) continue
      const top = n.path.find((id) => !offAlbums.has(id))!
      add(albumNode(n.album.id), top)
      for (const id of inside.get(n.album.id) ?? []) add(id, top)
    }
    const groupsOf = (p: { id: string; tagIds: string[] }) => (c.group === 'album' ? tops.get(p.id) ?? [] : c.group === 'etiqueta' ? p.tagIds.filter((t) => !c.offGroups.includes(t)) : [])
    const seen = (id: string) => (homes.get(id)?.length ? tops.has(id) : !offAlbums.has(''))
    const pool = new Map(pages.filter((p) => ok(p) && !hidden.has(p.id) && seen(p.id)).map((p) => [p.id, p]))
    const typeMap = new Map(types.map((t) => [t.id, t]))
    let edges: { from: string; to: string; color: string; directed: boolean; label: string; dashed: boolean; member?: boolean }[] = [
      ...relations.filter((r) => r.visible && !c.offTypes.includes(r.typeId)).map((r) => {
        const t = typeMap.get(r.typeId)
        return { from: r.from, to: r.to, color: t?.color ?? '#7c88a6', directed: !!t?.directed, label: t?.name ?? '', dashed: false }
      }),
      ...(c.links === 'ninguno' ? [] : links.filter((l) => c.links === 'todos' || l.visible)).map((l) => ({ from: l.from, to: l.to, color: '#7c88a6', directed: true, label: '', dashed: true })),
    ].filter((e) => pool.has(e.from) && pool.has(e.to))
    const groups = new Map<string, number>()
    if (c.group === 'etiqueta') for (const p of [...pool.values()]) {
      const gs = p.tagIds.length ? p.tagIds : ['']
      for (const g of gs) groups.set(g, (groups.get(g) ?? 0) + 1)
      if (gs.every((g) => c.offGroups.includes(g))) pool.delete(p.id)
    }
    if (c.focus && pool.has(c.focus)) {
      const near = new Set([c.focus])
      for (let d = 0; d < c.depth; d++) {
        const next: string[] = []
        for (const e of edges) { if (near.has(e.from)) next.push(e.to); if (near.has(e.to)) next.push(e.from) }
        next.forEach((a) => near.add(a))
      }
      for (const id of [...pool.keys()]) if (!near.has(id)) pool.delete(id)
    }
    const degree = new Map<string, number>()
    edges = edges.filter((e) => pool.has(e.from) && pool.has(e.to))
    for (const e of edges) for (const i of [e.from, e.to]) degree.set(i, (degree.get(i) ?? 0) + 1)
    let shownPages = [...pool.values()]
    if (!c.isolated) shownPages = shownPages.filter((p) => degree.has(p.id) || p.id === c.focus)
    const total = shownPages.length
    if (total > LIMIT) shownPages = shownPages.sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0)).slice(0, LIMIT)
    const colors = new Map([...albumList, ...tagList].map((x) => [x.id, x.color]))
    const paint = (gs: string[], own: string) => ({ color: colors.get(gs[0]) ?? (c.group === 'etiqueta' ? '#7c88a6' : own), badges: gs.slice(1).map((g) => colors.get(g) ?? '#7c88a6'), group: gs[0] ?? '' })
    const list = shownPages.map((p): Item => ({ id: p.id, kind: 'page', title: p.title, coverId: p.coverId, r: 17 + Math.min(17, 3.2 * Math.sqrt(degree.get(p.id) ?? 0)), ...paint(groupsOf(p), p.color) }))

    // Los álbumes también son nodos, unidos a lo que contienen. En el entorno de una página estorbarían.
    if (c.albumNodes && !c.focus) {
      const on = new Set(list.map((p) => p.id)), keep = new Set<string>(), usable = (id: string) => !offAlbums.has(id) && !hidden.has(albumNode(id))
      for (const n of tree) if (usable(n.album.id) && inside.get(n.album.id)?.some((id) => on.has(id))) n.path.filter(usable).forEach((id) => keep.add(id))
      for (const a of albumList) if (keep.has(a.id)) {
        const gs = tops.get(albumNode(a.id)) ?? []
        list.push({ id: albumNode(a.id), kind: 'album', title: a.title, r: 23 + Math.min(13, 2 * Math.sqrt(counts.get(a.id) ?? 0)), ...paint(c.group === 'album' ? gs : [], a.color), color: c.group === 'album' ? colors.get(gs[0]) ?? a.color : a.color, badges: [] })
      }
      const color = new Map(list.map((x) => [x.id, x.color]))
      for (const p of placements) if (keep.has(p.parentId) && (p.kind === 'page' ? on.has(p.refId) : keep.has(p.refId)))
        edges.push({ from: albumNode(p.parentId), to: p.kind === 'page' ? p.refId : albumNode(p.refId), color: color.get(albumNode(p.parentId))!, directed: false, label: '', dashed: false, member: true })
    }
    return { list, edges, groups, total }
  }, [pages, placements, relations, links, types, albumList, tagList, tree, offAlbums, counts, c.filter, c.hidden, c.offTypes, c.links, c.isolated, c.group, c.offGroups, c.focus, c.depth, c.albumNodes])

  /* Lienzo */
  const canvas = useRef<HTMLCanvasElement>(null)
  const nodes = useRef(new Map<string, N>())
  const shown = useRef<{ nodes: N[]; edges: E[] }>({ nodes: [], edges: [] })
  const sim = useRef<Simulation<N, undefined>>(undefined)
  const cam = useRef({ ...c.cam })
  const hover = useRef<string | null>(null)
  const grabbed = useRef<N | null>(null)
  const frame = useRef(0)
  // Encuadra al entrar o al cambiar de entorno, hasta que el usuario mueve la vista.
  const autoFit = useRef(c.cam === START.cam)
  const size = () => { const r = canvas.current!.getBoundingClientRect(); return [r.width, r.height] }
  const world = (p: Pt): Pt => { const [w, h] = size(); return [(p[0] - w / 2) / cam.current.k - cam.current.x, (p[1] - h / 2) / cam.current.k - cam.current.y] }
  const hit = (p: Pt) => {
    const [x, y] = world(p), slack = 6 / cam.current.k
    return shown.current.nodes.findLast((n) => Math.hypot(n.x - x, n.y - y) < n.r + slack)
  }

  const pictures = useRef(new Map<string, HTMLImageElement>())
  const picture = (id?: string) => {
    if (!id) return
    let img = pictures.current.get(id)
    if (!img) {
      pictures.current.set(id, img = new Image())
      img.onload = () => redraw()
      imageUrl(id).then((u) => { if (u) img!.src = u })
    }
    return img
  }

  const draw = () => {
    frame.current = 0
    const cv = canvas.current
    if (!cv) return
    const g = cv.getContext('2d')!, d = devicePixelRatio || 1, [w, h] = size(), { x, y, k } = cam.current, s = 1 / k
    const theme: Theme = { ink: cssVar('--ink'), dim: cssVar('--dim'), bg: cssVar('--bg'), raise: cssVar('--raise'), line: cssVar('--line') }
    g.setTransform(d, 0, 0, d, 0, 0)
    g.clearRect(0, 0, w, h)
    drawGrid(g, w, h, cam.current, theme.line)
    g.translate(w / 2, h / 2); g.scale(k, k); g.translate(x, y)
    const { nodes: ns, edges: es } = shown.current
    const lit = [hover.current, selected].find((id) => id && ns.some((n) => n.id === id)) ?? null
    const near = new Set<string>(lit ? [lit] : [])
    if (lit) for (const e of es) { if (e.source.id === lit) near.add(e.target.id); if (e.target.id === lit) near.add(e.source.id) }
    const dark = +(theme.bg.match(/\d+/)?.[0] ?? 255) < 90, tone = (color: string) => (dark ? shade(color, 0.28) : color)
    const fade = (on: boolean) => (!lit || on ? 1 : 0.2)

    const captions: { e: E; at: Pt; on: boolean }[] = []
    for (const e of es) {
      const on = !!lit && (e.source.id === lit || e.target.id === lit)
      g.globalAlpha = lit ? (on ? 1 : 0.13) : e.member ? 0.4 : 0.8
      const at = drawEdge(g, e.source, e.target, { ...e, color: tone(e.color), width: (on ? 2.4 : e.member ? 1.2 : 1.6) / Math.max(k, 0.6) })
      const room = Math.hypot(e.source.x - e.target.x, e.source.y - e.target.y) * k
      if (at && e.label && room > 130 && (on || (!lit && (es.length <= 30 || k > 1.3)))
        && (on || !ns.some((n) => Math.abs(n.x - at[0]) < n.r + e.label.length * 3.4 * s && Math.abs(n.y - at[1]) < n.r + 10 * s))) captions.push({ e, at, on })
    }
    for (const n of ns) {
      g.globalAlpha = fade(near.has(n.id))
      drawNode(g, n, { title: n.item.title, color: n.item.color, book: n.item.kind === 'album', image: picture(n.item.coverId), k, active: n.id === selected || n.id === connect || n.id === hover.current, theme })
      if (n.item.badges.length) drawBadges(g, n, n.item.badges, k, theme)
    }
    g.globalAlpha = 1
    for (const { e, at } of captions) drawPill(g, e.label, ...at, { s, size: 12, weight: 500, color: theme.ink, fill: theme.raise, border: tone(e.color) })

    /* Títulos: primero los destacados y los más conectados; los que se pisarían esperan al acercarse. */
    const boxes: number[][] = captions.map(({ e, at }) => { const half = (e.label.length * 3.4 + 10) * s; return [at[0] - half, at[1] - 11 * s, at[0] + half, at[1] + 11 * s] })
    let left = ns.length <= 60 ? Infinity : k < 0.45 ? 30 : k < 0.8 ? 70 : 200
    const u = 1 / Math.min(Math.max(k, 0.01), 1.5)
    for (const n of [...ns].sort((a, b) => +near.has(b.id) - +near.has(a.id) || b.r - a.r)) {
      const strong = n.id === lit, on = near.has(n.id), t = n.item.title || 'Sin título', text = t.length > 30 ? `${t.slice(0, 29).trimEnd()}…` : t
      g.font = `${strong ? 700 : 600} ${13.5 * u}px ${FONT}`
      const half = g.measureText(text).width / 2 + 3 * u, y0 = n.y + n.r + 7 * u, box = [n.x - half, y0, n.x + half, y0 + 16 * u]
      if (!strong && (left <= 0 || boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])
        || ns.some((o) => o !== n && o.x + o.r > box[0] && o.x - o.r < box[2] && o.y + o.r > box[1] && o.y - o.r < box[3]))) continue
      left--
      boxes.push(box)
      g.globalAlpha = lit ? (on ? 1 : 0.28) : 1
      g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 4 * u; g.strokeStyle = theme.bg
      g.strokeText(text, n.x, y0 + 13 * u); g.fillStyle = theme.ink; g.fillText(text, n.x, y0 + 13 * u)
    }
    g.globalAlpha = 1
  }
  const drawRef = useRef(draw)
  drawRef.current = draw
  const redraw = () => { frame.current ||= requestAnimationFrame(() => drawRef.current()) }
  const saveCam = () => set({ cam: { ...cam.current } })
  const camTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const camLater = () => { clearTimeout(camTimer.current); camTimer.current = setTimeout(saveCam, 300) }

  const fit = () => {
    const ns = shown.current.nodes
    if (!ns.length || !canvas.current) return
    const xs = ns.map((n) => n.x), ys = ns.map((n) => n.y), [w, h] = size()
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    cam.current = { x: -(x0 + x1) / 2, y: -(y0 + y1) / 2, k: Math.min(1.35, Math.max(0.1, Math.min(w / (x1 - x0 + 190), h / (y1 - y0 + 210)))) }
    camLater(); redraw()
  }

  useEffect(() => {
    if (!graph || !positions) return
    const pins = new Map(positions.map((p) => [p.id, p]))
    const anchors = new Map([...new Set(graph.list.map((x) => x.group))].map((id, i, all) => [id, [Math.cos((i / all.length) * 6.283) * 85 * Math.sqrt(graph.list.length), Math.sin((i / all.length) * 6.283) * 85 * Math.sqrt(graph.list.length)] as Pt]))
    const ns = graph.list.map((item, i) => {
      const old = nodes.current.get(item.id), pin = pins.get(item.id)
      const n: N = old ?? { id: item.id, item, r: 9, x: Math.cos(i * 2.4) * 42 * Math.sqrt(i + 1), y: Math.sin(i * 2.4) * 42 * Math.sqrt(i + 1) }
      n.item = item
      n.r = item.r
      if (n !== grabbed.current) { n.fx = pin?.x; n.fy = pin?.y; if (pin) { n.x = pin.x; n.y = pin.y } }
      nodes.current.set(item.id, n)
      return n
    })
    const at = new Map(ns.map((n) => [n.id, n]))
    const seen = new Map<string, number>()
    const es: E[] = graph.edges.filter((e) => at.has(e.from) && at.has(e.to)).map(({ from, to, ...e }) => {
      const key = [from, to].sort().join(), i = seen.get(key) ?? 0
      seen.set(key, i + 1)
      const side = from < to ? 1 : -1
      return { ...e, source: at.get(from)!, target: at.get(to)!, bend: side * (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 0.24 + side * 0.07 }
    })
    shown.current = { nodes: ns, edges: es }
    sim.current?.stop()
    const grouped = c.group === 'etiqueta' || (c.group === 'album' && !c.albumNodes && !c.focus)
    const s = forceSimulation(ns)
      .force('charge', forceManyBody<N>().strength(-620).distanceMax(800))
      .force('link', forceLink<N, any>(es.map((e) => ({ source: e.source, target: e.target, member: e.member }))).distance((e) => (e.member ? 120 : 175)).strength((e) => (grouped ? 0.12 : e.member ? 0.3 : 0.45)))
      .force('hit', forceCollide<N>((n) => n.r + 24))
      .force('x', forceX<N>((n) => (grouped ? anchors.get(n.item.group)?.[0] ?? 0 : 0)).strength(grouped ? 0.22 : 0.05))
      .force('y', forceY<N>((n) => (grouped ? anchors.get(n.item.group)?.[1] ?? 0 : 0)).strength(grouped ? 0.22 : 0.05))
      .stop()
    sim.current = s
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) s.tick(300)
    else { s.tick(autoFit.current ? 120 : 1); s.on('tick', () => (autoFit.current ? fit() : redraw())).alpha(Math.max(0.15, s.alpha())).restart() }
    if (autoFit.current) fit()
    redraw()
    return () => { s.stop() }
  }, [graph, positions])

  const handlers = useRef<Handlers>(null!)
  handlers.current = {
    grab: (p) => { const n = connect === null ? hit(p) : undefined; grabbed.current = n ?? null; return !!n },
    drag: (p) => { const n = grabbed.current; if (!n) return; autoFit.current = false; [n.x, n.y] = world(p); n.fx = n.x; n.fy = n.y; sim.current?.alpha(Math.max(0.12, sim.current.alpha())).restart(); redraw() },
    drop: () => { const n = grabbed.current; grabbed.current = null; if (n?.fx != null && n.fy != null) db.positions.put({ id: n.id, x: n.fx, y: n.fy }) },
    pan: (dx, dy) => { autoFit.current = false; cam.current.x += dx / cam.current.k; cam.current.y += dy / cam.current.k; camLater(); redraw() },
    zoom: (at, f) => {
      autoFit.current = false
      const [x, y] = world(at)
      cam.current.k = Math.min(5, Math.max(0.08, cam.current.k * f))
      const [x2, y2] = world(at)
      cam.current.x += x2 - x; cam.current.y += y2 - y
      camLater(); redraw()
    },
    click: (p) => {
      const n = hit(p)
      if (connect !== null) {
        if (!n || n.id === connect || n.item.kind === 'album') return
        if (!connect) setConnect(n.id)
        else { setPair([connect, n.id]); setConnect(null) }
      } else setSelected(n?.id ?? '')
    },
    dbl: (p) => { const n = hit(p); if (n) set(n.item.kind === 'album' ? { only: [n.id.slice(2)] } : { focus: n.id }) },
    hover: (p) => {
      const id = (p && hit(p)?.id) || null
      if (id !== hover.current) { hover.current = id; canvas.current!.style.cursor = id ? 'pointer' : ''; redraw() }
    },
  }
  const ready = !!pages
  useEffect(() => {
    if (!canvas.current) return
    const off = [attachGestures(canvas.current, () => handlers.current), fitCanvas(canvas.current, redraw), onTheme(redraw)]
    document.fonts?.ready.then(redraw)
    return () => { off.forEach((f) => f()); clearTimeout(camTimer.current); cancelAnimationFrame(frame.current); frame.current = 0 }
  }, [ready])
  useEffect(redraw)

  const goTo = (id: string) => {
    setSelected(id); setQ('')
    const n = nodes.current.get(id)
    autoFit.current = false
    if (n) { cam.current = { x: -n.x, y: -n.y, k: Math.max(1, cam.current.k) }; camLater(); redraw() }
  }
  const step = (f: number) => { const [w, h] = size(); handlers.current.zoom([w / 2, h / 2], f) }
  const apply = async (v: SavedConfig) => {
    const { positions: ps, ...rest } = v
    if (!rest.only) { // vista guardada antes de poder elegir álbumes
      rest.only = rest.filter.albumId ? [rest.filter.albumId] : []
      rest.offAlbums = rest.group === 'album' ? rest.offGroups : []
      rest.albumNodes = false
    }
    await db.transaction('rw', db.positions, async () => { await db.positions.clear(); await db.positions.bulkPut(Object.entries(ps ?? {}).map(([id, [x, y]]) => ({ id, x, y }))) })
    autoFit.current = false
    cam.current = { ...rest.cam }
    setC({ ...START, ...rest }); setSelected('')
  }

  if (!pages) return null
  const page = pages.find((p) => p.id === selected), album = albums.find((a) => albumNode(a.id) === selected)
  const showAlbum = (id: string) => {
    const ids = id ? [...descendantAlbums(id, placements ?? [])] : [''], next = new Set(offAlbums)
    if (next.has(id)) ids.forEach((i) => next.delete(i)); else ids.forEach((i) => next.add(i))
    set({ only: [], offAlbums: [...next] })
  }
  const loose = placements ? pages.length - new Set(placements.filter((p) => p.kind === 'page' && p.parentId !== ROOT).map((p) => p.refId)).size : 0
  const found = q.trim() && graph ? graph.list.filter((p) => normalize(p.title).includes(normalize(q))).sort((a, b) => matchRank(a.title, q) - matchRank(b.title, q) || compare(a.title, b.title)).slice(0, 8) : []
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  return (
    <main className="stage">
      {panel && (
        <section className="panel" aria-label="Filtros de nodos">
          <header className="head"><h1>Nodos</h1><button className="icon" aria-label="Cerrar panel" onClick={() => setPanel(false)}><X /></button></header>
          <input type="search" value={q} placeholder="Localizar una página" aria-label="Localizar una página" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) goTo(found[0].id) }} />
          {found.length > 0 && <ul className="list">{found.map((p) => <li key={p.id}><button className="grow" onClick={() => goTo(p.id)}>{p.title || 'Sin título'}</button></li>)}</ul>}
          {tree.length > 0 && <>
            <div className="row"><h2 className="grow">Álbumes</h2><button className="only" onClick={() => set({ only: [], offAlbums: [] })}>Todos</button><button className="only" onClick={() => set({ only: [], offAlbums: ['', ...albums.map((a) => a.id)] })}>Ninguno</button></div>
            <div className="albums-tree">
              {tree.map((n) => <div className="check" key={n.path.join('/')} style={{ paddingLeft: 4 + n.depth * 18 }}>
                <label className="check grow"><input type="checkbox" checked={!offAlbums.has(n.album.id)} onChange={() => showAlbum(n.album.id)} /><i className="dot" style={{ background: n.album.color }} /><span className="grow">{n.album.title || 'Sin título'}{'\u00a0'}<span className="muted">{counts.get(n.album.id)}</span></span></label>
                <button className="only" aria-label={`Ver solo ${n.album.title}`} onClick={() => { autoFit.current = true; set({ only: [n.album.id] }) }}>Solo</button></div>)}
              {loose > 0 && <label className="check"><input type="checkbox" checked={!offAlbums.has('')} onChange={() => showAlbum('')} /><span className="grow">Sin álbum <span className="muted">{loose}</span></span></label>}
            </div>
            <label className="check"><input type="checkbox" checked={c.albumNodes} onChange={(e) => set({ albumNodes: e.target.checked })} />Dibujar los álbumes como nodos</label>
          </>}
          <label className="field"><span>Color de los nodos</span><select value={c.group} onChange={(e) => set({ group: e.target.value as Config['group'], offGroups: [] })}>
            <option value="album">El de su álbum</option><option value="etiqueta">El de su etiqueta</option><option value="ninguno">El de cada página</option></select></label>
          {c.group === 'etiqueta' && [...(graph?.groups ?? [])].map(([id, n]) => { const t = tags.find((x) => x.id === id); return <label className="check" key={id}><input type="checkbox" checked={!c.offGroups.includes(id)} onChange={() => set({ offGroups: toggle(c.offGroups, id) })} /><i className="dot" style={{ background: t?.color ?? '#7c88a6' }} /><span className="grow">{t?.name ?? 'Sin etiqueta'}</span><span className="muted">{n}</span></label> })}
          <div className="stack filters-col"><FilterFields tagsOnly value={c.filter} onChange={(filter) => set({ filter })} /></div>
          <h2>Conexiones</h2>
          {(types ?? []).map((t) => <label className="check" key={t.id}><input type="checkbox" checked={!c.offTypes.includes(t.id)} onChange={() => set({ offTypes: toggle(c.offTypes, t.id) })} /><EdgeSample color={t.color} directed={t.directed} />{t.name}</label>)}
          <label className="field"><span className="row">Enlaces del texto<EdgeSample color="#7c88a6" directed dashed /></span><select value={c.links} onChange={(e) => set({ links: e.target.value as Config['links'] })}>
            <option value="elegidos">Solo los que marqué</option><option value="todos">Todos</option><option value="ninguno">Ninguno</option></select></label>
          <label className="check"><input type="checkbox" checked={c.isolated} onChange={(e) => set({ isolated: e.target.checked })} />Páginas sin conexiones</label>
          <div className="row">
            <SavedViews<SavedConfig> section="nodos" onApply={apply} current={() => ({ ...c, cam: { ...cam.current }, positions: Object.fromEntries(shown.current.nodes.map((n) => [n.id, [n.x, n.y] as Pt])) })} />
            {!!positions?.length && <button className="btn" onClick={() => confirm('¿Soltar los nodos colocados a mano y ordenar el mapa automáticamente?') && db.positions.clear()}><Pin />Reordenar</button>}
          </div>
        </section>
      )}
      <div className="canvas">
        <canvas ref={canvas} aria-label="Mapa de conexiones entre páginas" />
        <div className="float top">
          {!panel && <button className="btn" onClick={() => setPanel(true)}><SlidersHorizontal />Filtros</button>}
          <button className={connect !== null ? 'btn primary' : 'btn'} aria-pressed={connect !== null} onClick={() => setConnect(connect === null ? '' : null)}><Waypoints />{connect === null ? 'Conectar páginas' : 'Cancelar'}</button>
          {c.focus && <button className="btn" onClick={() => set({ focus: '' })}><X />Ver toda la red</button>}
          {c.hidden.length > 0 && <button className="btn" onClick={() => set({ hidden: [] })}><X />Mostrar {c.hidden.length} {c.hidden.length === 1 ? 'oculto' : 'ocultos'}</button>}
          {connect !== null && <p className="note">{connect ? 'Ahora pulsa la segunda página' : 'Pulsa la primera página'}</p>}
          {graph && graph.total > LIMIT && <p className="note">Se muestran las {LIMIT} páginas más conectadas de {graph.total}. Filtra para ver el resto.</p>}
        </div>
        <div className="float zoom">
          <button className="icon" aria-label="Acercar" onClick={() => step(1.4)}><Plus /></button><button className="icon" aria-label="Alejar" onClick={() => step(1 / 1.4)}><Minus /></button><button className="icon" aria-label="Ajustar a la pantalla" title="Ajustar a la pantalla" onClick={fit}><Maximize /></button>
        </div>
        {graph && !graph.list.length && <div className="over"><Empty title={pages.length ? 'Nada que mostrar con estos filtros' : 'Aún no hay páginas'}>{!pages.length && <Link className="btn primary" to="/paginas">Ir a Páginas</Link>}</Empty></div>}
      </div>
      {page && (
        <aside className="panel right" aria-label="Página seleccionada">
          <header className="head"><h2>{page.title || 'Sin título'}</h2><button className="icon" aria-label="Cerrar" onClick={() => setSelected('')}><X /></button></header>
          <p className="muted">{page.subtitle || page.excerpt}</p>
          <div className="row"><Link className="btn primary" to={`/paginas/${page.id}`}>Abrir página</Link>
            <button className="btn" onClick={() => { set({ focus: page.id }); autoFit.current = true }}><Crosshair />Solo su entorno</button>
            <button className="btn" onClick={() => { set({ hidden: [...c.hidden, page.id] }); setSelected('') }}><EyeOff />Ocultar</button></div>
          {c.focus === page.id && <label className="field"><span>Saltos desde esta página: {c.depth}</span><input type="range" min={1} max={4} value={c.depth} onChange={(e) => set({ depth: +e.target.value })} /></label>}
          <Relations page={page} />
        </aside>
      )}
      {album && (
        <aside className="panel right" aria-label="Álbum seleccionado">
          <header className="head"><h2>{album.title || 'Sin título'}</h2><button className="icon" aria-label="Cerrar" onClick={() => setSelected('')}><X /></button></header>
          <p className="muted">{album.description || `Álbum con ${counts.get(album.id)} páginas`}</p>
          <div className="row"><Link className="btn primary" to={`/albumes/${(tree.find((n) => n.album.id === album.id)?.path ?? [album.id]).join('/')}`}>Abrir álbum</Link>
            <button className="btn" onClick={() => { autoFit.current = true; set({ only: [album.id] }) }}><Crosshair />Ver solo este</button>
            <button className="btn" onClick={() => { showAlbum(album.id); setSelected('') }}><EyeOff />Ocultar</button>
            <Link className="btn" to={`/comparar?a=${album.id}`}><GitCompare />Comparar</Link></div>
        </aside>
      )}
      {pair && <RelationForm from={pair[0]} to={pair[1]} onClose={() => setPair(null)} />}
    </main>
  )
}

/** Muestra en miniatura de cómo se dibuja cada conexión. */
function EdgeSample({ color, directed, dashed }: { color: string; directed?: boolean; dashed?: boolean }) {
  return (
    <svg className="edge" width="34" height="12" viewBox="0 0 34 12" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d={directed ? 'M2 6h22' : 'M2 6h30'} strokeDasharray={dashed ? '0.5 5' : undefined} />
      {directed && <path d="M32 6 22.5 1.7 25 6l-2.5 4.3z" fill={color} stroke="none" />}
    </svg>
  )
}
