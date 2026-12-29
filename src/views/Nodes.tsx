import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force'
import { Crosshair, EyeOff, Maximize, Minus, Pin, Plus, SlidersHorizontal, Waypoints, X } from 'lucide-react'
import { db, type Page } from '../db'
import { NO_FILTER, compare, imageUrl, pageFilter, useAlbums, usePages, usePlacements, useRelationTypes, useTags, type Filter } from '../hooks'
import { attachGestures, cssVar, fitCanvas, onTheme, type Handlers, type Pt } from '../lib/gestures'
import { FONT, drawBadges, drawEdge, drawGrid, drawNode, drawPill, shade, type Theme } from '../lib/nodeArt'
import { matchRank, normalize } from '../lib/text'
import { Empty, FilterFields, SavedViews } from '../ui'
import { RelationForm, Relations } from './PageView'

interface Config {
  filter: Filter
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
const START: Config = { filter: NO_FILTER, offTypes: [], links: 'elegidos', isolated: true, group: 'ninguno', offGroups: [], hidden: [], focus: '', depth: 1, cam: { x: 0, y: 0, k: 1 } }
interface SavedConfig extends Config { positions: Record<string, Pt> }
interface N extends SimulationNodeDatum { id: string; page: Page; r: number; groups: string[]; x: number; y: number }
interface E { source: N; target: N; color: string; directed: boolean; label: string; dashed: boolean; bend: number }
const LIMIT = 500
let memory = START

export function Nodes() {
  const [params, setParams] = useSearchParams()
  const pages = usePages(), placements = usePlacements(), albums = useAlbums() ?? [], tags = useTags() ?? []
  const types = useRelationTypes()
  const relations = useLiveQuery(() => db.relations.toArray())
  const links = useLiveQuery(() => db.links.toArray())
  const positions = useLiveQuery(() => db.positions.toArray())
  const [c, setC] = useState<Config>(() => {
    const foco = params.get('foco'), album = params.get('album')
    return foco ? { ...START, focus: foco, depth: 2 } : album ? { ...START, filter: { albumId: album, tagIds: [] } } : memory
  })
  const [selected, setSelected] = useState(params.get('foco') ?? '')
  const [connect, setConnect] = useState<string | null>(null) // '' = eligiendo origen
  const [pair, setPair] = useState<[string, string] | null>(null)
  const [panel, setPanel] = useState(innerWidth > 900)
  const [q, setQ] = useState('')
  const set = (x: Partial<Config>) => setC((o) => ({ ...o, ...x }))
  useEffect(() => { memory = c }, [c])
  useEffect(() => { if (params.size) setParams({}, { replace: true }) }, [])

  /* Qué se muestra: depende solo de los datos y los filtros, nunca de la posición. */
  const graph = useMemo(() => {
    if (!pages || !placements || !relations || !links || !types) return null
    const ok = pageFilter(c.filter, placements)
    const hidden = new Set(c.hidden)
    const groupsOf = new Map<string, string[]>()
    if (c.group === 'album') for (const p of placements) if (p.kind === 'page' && p.parentId !== 'root') groupsOf.set(p.refId, [...(groupsOf.get(p.refId) ?? []), p.parentId])
    if (c.group === 'etiqueta') for (const p of pages) groupsOf.set(p.id, p.tagIds)
    const pool = new Map(pages.filter((p) => ok(p) && !hidden.has(p.id)).map((p) => [p.id, p]))
    const typeMap = new Map(types.map((t) => [t.id, t]))
    let edges = [
      ...relations.filter((r) => r.visible && !c.offTypes.includes(r.typeId)).map((r) => {
        const t = typeMap.get(r.typeId)
        return { from: r.from, to: r.to, color: t?.color ?? '#7c88a6', directed: !!t?.directed, label: t?.name ?? '', dashed: false }
      }),
      ...(c.links === 'ninguno' ? [] : links.filter((l) => c.links === 'todos' || l.visible)).map((l) => ({ from: l.from, to: l.to, color: '#7c88a6', directed: true, label: '', dashed: true })),
    ].filter((e) => pool.has(e.from) && pool.has(e.to))
    const groups = new Map<string, number>()
    for (const id of pool.keys()) for (const g of groupsOf.get(id) ?? ['']) groups.set(g, (groups.get(g) ?? 0) + 1)
    if (c.group !== 'ninguno') for (const id of [...pool.keys()]) {
      const gs = groupsOf.get(id)?.length ? groupsOf.get(id)! : ['']
      if (gs.every((g) => c.offGroups.includes(g))) pool.delete(id)
    }
    if (c.focus && pool.has(c.focus)) {
      const near = new Set([c.focus])
      for (let d = 0; d < c.depth; d++) {
        const add: string[] = []
        for (const e of edges) { if (near.has(e.from)) add.push(e.to); if (near.has(e.to)) add.push(e.from) }
        add.forEach((a) => near.add(a))
      }
      for (const id of [...pool.keys()]) if (!near.has(id)) pool.delete(id)
    }
    const degree = new Map<string, number>()
    edges = edges.filter((e) => pool.has(e.from) && pool.has(e.to))
    for (const e of edges) for (const i of [e.from, e.to]) degree.set(i, (degree.get(i) ?? 0) + 1)
    let list = [...pool.values()]
    if (!c.isolated) list = list.filter((p) => degree.has(p.id) || p.id === c.focus)
    const total = list.length
    if (total > LIMIT) list = list.sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0)).slice(0, LIMIT)
    return { list, edges, degree, groupsOf, groups, total }
  }, [pages, placements, relations, links, types, c.filter, c.hidden, c.offTypes, c.links, c.isolated, c.group, c.offGroups, c.focus, c.depth])

  const groupInfo = (id: string) => {
    const x = c.group === 'album' ? albums.find((a) => a.id === id) : tags.find((t) => t.id === id)
    return x ? { name: ('title' in x ? x.title : x.name) || 'Sin título', color: x.color } : { name: c.group === 'album' ? 'Sin álbum' : 'Sin etiqueta', color: '#7c88a6' }
  }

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

    const groupColor = new Map(c.group === 'ninguno' ? [] : [...new Set(ns.flatMap((n) => n.groups))].filter((id) => !c.offGroups.includes(id)).map((id) => [id, groupInfo(id).color]))

    const captions: { e: E; at: Pt; on: boolean }[] = []
    for (const e of es) {
      const on = !!lit && (e.source.id === lit || e.target.id === lit)
      g.globalAlpha = lit ? (on ? 1 : 0.13) : 0.75
      const at = drawEdge(g, e.source, e.target, { ...e, color: tone(e.color), width: (on ? 2.4 : 1.6) / Math.max(k, 0.6) })
      const room = Math.hypot(e.source.x - e.target.x, e.source.y - e.target.y) * k
      if (at && e.label && room > 130 && (on || (!lit && (es.length <= 30 || k > 1.3)))) captions.push({ e, at, on })
    }
    for (const n of ns) {
      g.globalAlpha = fade(near.has(n.id))
      drawNode(g, n, { title: n.page.title, color: n.page.color, image: picture(n.page.coverId), k, active: n.id === selected || n.id === connect || n.id === hover.current, theme })
      if (groupColor.size) drawBadges(g, n, n.groups.flatMap((id) => groupColor.get(id) ?? []), k, theme)
    }
    g.globalAlpha = 1
    for (const { e, at } of captions) drawPill(g, e.label, ...at, { s, size: 12, weight: 500, color: theme.ink, fill: theme.raise, border: tone(e.color) })

    /* Títulos: primero los destacados y los más conectados; los que se pisarían esperan al acercarse. */
    const boxes: number[][] = captions.map(({ e, at }) => { const half = (e.label.length * 3.4 + 10) * s; return [at[0] - half, at[1] - 11 * s, at[0] + half, at[1] + 11 * s] })
    let left = ns.length <= 60 ? Infinity : k < 0.45 ? 30 : k < 0.8 ? 70 : 200
    const u = 1 / Math.min(Math.max(k, 0.01), 1.5)
    for (const n of [...ns].sort((a, b) => +near.has(b.id) - +near.has(a.id) || b.r - a.r)) {
      const strong = n.id === lit, on = near.has(n.id), t = n.page.title || 'Sin título', text = t.length > 30 ? `${t.slice(0, 29).trimEnd()}…` : t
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
    const anchors = new Map([...graph.groups.keys()].map((id, i, all) => [id, [Math.cos((i / all.length) * 6.283) * 85 * Math.sqrt(graph.list.length), Math.sin((i / all.length) * 6.283) * 85 * Math.sqrt(graph.list.length)] as Pt]))
    const ns = graph.list.map((page, i) => {
      const old = nodes.current.get(page.id), pin = pins.get(page.id)
      const n: N = old ?? { id: page.id, page, r: 9, groups: [], x: Math.cos(i * 2.4) * 42 * Math.sqrt(i + 1), y: Math.sin(i * 2.4) * 42 * Math.sqrt(i + 1) }
      n.page = page
      n.r = 17 + Math.min(17, 3.2 * Math.sqrt(graph.degree.get(page.id) ?? 0))
      n.groups = graph.groupsOf.get(page.id) ?? []
      if (n !== grabbed.current) { n.fx = pin?.x; n.fy = pin?.y; if (pin) { n.x = pin.x; n.y = pin.y } }
      nodes.current.set(page.id, n)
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
    const grouped = c.group !== 'ninguno'
    const s = forceSimulation(ns)
      .force('charge', forceManyBody<N>().strength(-620).distanceMax(800))
      .force('link', forceLink<N, any>(es.map((e) => ({ source: e.source, target: e.target }))).distance(175).strength(grouped ? 0.12 : 0.45))
      .force('hit', forceCollide<N>((n) => n.r + 24))
      .force('x', forceX<N>((n) => (grouped ? anchors.get(n.groups[0] ?? '')?.[0] ?? 0 : 0)).strength(grouped ? 0.22 : 0.05))
      .force('y', forceY<N>((n) => (grouped ? anchors.get(n.groups[0] ?? '')?.[1] ?? 0 : 0)).strength(grouped ? 0.22 : 0.05))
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
        if (!n || n.id === connect) return
        if (!connect) setConnect(n.id)
        else { setPair([connect, n.id]); setConnect(null) }
      } else setSelected(n?.id ?? '')
    },
    dbl: (p) => { const n = hit(p); if (n) set({ focus: n.id }) },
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
    await db.transaction('rw', db.positions, async () => { await db.positions.clear(); await db.positions.bulkPut(Object.entries(ps ?? {}).map(([id, [x, y]]) => ({ id, x, y }))) })
    autoFit.current = false
    cam.current = { ...rest.cam }
    setC({ ...START, ...rest }); setSelected('')
  }

  if (!pages) return null
  const page = pages.find((p) => p.id === selected)
  const found = q.trim() && graph ? graph.list.filter((p) => normalize(p.title).includes(normalize(q))).sort((a, b) => matchRank(a.title, q) - matchRank(b.title, q) || compare(a.title, b.title)).slice(0, 8) : []
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  return (
    <main className="stage">
      {panel && (
        <section className="panel" aria-label="Filtros de nodos">
          <header className="head"><h1>Nodos</h1><button className="icon" aria-label="Cerrar panel" onClick={() => setPanel(false)}><X /></button></header>
          <input type="search" value={q} placeholder="Localizar una página" aria-label="Localizar una página" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) goTo(found[0].id) }} />
          {found.length > 0 && <ul className="list">{found.map((p) => <li key={p.id}><button className="grow" onClick={() => goTo(p.id)}>{p.title || 'Sin título'}</button></li>)}</ul>}
          <div className="stack filters-col"><FilterFields value={c.filter} onChange={(filter) => set({ filter })} /></div>
          <h2>Conexiones</h2>
          {(types ?? []).map((t) => <label className="check" key={t.id}><input type="checkbox" checked={!c.offTypes.includes(t.id)} onChange={() => set({ offTypes: toggle(c.offTypes, t.id) })} /><EdgeSample color={t.color} directed={t.directed} />{t.name}</label>)}
          <label className="field"><span className="row">Enlaces del texto<EdgeSample color="#7c88a6" directed dashed /></span><select value={c.links} onChange={(e) => set({ links: e.target.value as Config['links'] })}>
            <option value="elegidos">Solo los que marqué</option><option value="todos">Todos</option><option value="ninguno">Ninguno</option></select></label>
          <label className="check"><input type="checkbox" checked={c.isolated} onChange={(e) => set({ isolated: e.target.checked })} />Páginas sin conexiones</label>
          <h2>Grupos</h2>
          <select value={c.group} aria-label="Agrupar" onChange={(e) => set({ group: e.target.value as Config['group'], offGroups: [] })}>
            <option value="ninguno">Sin agrupar</option><option value="album">Por álbum</option><option value="etiqueta">Por etiqueta</option></select>
          {c.group !== 'ninguno' && [...(graph?.groups ?? [])].map(([id, n]) => <label className="check" key={id}><input type="checkbox" checked={!c.offGroups.includes(id)} onChange={() => set({ offGroups: toggle(c.offGroups, id) })} /><i className="dot" style={{ background: groupInfo(id).color }} /><span className="grow">{groupInfo(id).name}</span><span className="muted">{n}</span></label>)}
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
