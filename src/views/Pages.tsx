import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { LayoutGrid, List, Plus } from 'lucide-react'
import { db, type Page } from '../db'
import { NO_FILTER, compare, pageFilter, useDebounced, usePages, usePlaces, usePlacements, useTags, type Filter } from '../hooks'
import { createPage, pagesInAlbum, searchPages } from '../lib/ops'
import { fragment, plainText } from '../lib/text'
import { loadDemo } from '../lib/demo'
import { Cover, Empty, FilterFields, Marked, SavedViews, Status, fail } from '../ui'

const STEP = 24
type Sort = 'reciente' | 'titulo' | 'creacion'
interface Config { filter: Filter; q: string; sort: Sort; mode: 'tarjetas' | 'lista'; placeId: string; fav: boolean; state: '' | 'pendiente' | 'completada' }
const START: Config = { placeId: '', fav: false, state: '', filter: NO_FILTER, q: '', sort: 'titulo', mode: 'lista' }
let memory = START // conserva los filtros al volver de una página

export function PageCard({ page, to, note }: { page: Page; to?: string; note?: ReactNode }) {
  const tags = useTags() ?? []
  return (
    <Link className="card" to={to ?? `/paginas/${page.id}`}>
      <Cover imageId={page.coverId} color={page.color} />
      <div>
        <h3>{page.title || 'Sin título'}</h3>
        <p>{note || page.subtitle || page.excerpt || 'Página vacía'}</p>
        <div className="tags"><Status done={page.done} />{tags.filter((t) => page.tagIds.includes(t.id)).slice(0, 3).map((t) =>
          <span key={t.id} className="tag" style={{ '--c': t.color } as React.CSSProperties}>{t.name}</span>)}</div>
      </div>
    </Link>
  )
}

export function Pages() {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const pages = usePages(), placements = usePlacements(), places = usePlaces() ?? []
  const [c, setC] = useState(memory)
  const [count, setCount] = useState(STEP)
  const [hits, setHits] = useState<Set<string> | null>(null)
  const q = useDebounced(c.q)
  const set = (x: Partial<Config>) => { setC((o) => ({ ...o, ...x })); setCount(STEP) }
  useEffect(() => { memory = c }, [c])
  // Llegadas desde el buscador o desde una etiqueta: /paginas?q=… y /paginas?etiqueta=…, o desde el contador de un álbum: /paginas?album=…&estado=pendiente
  useEffect(() => {
    if (!params.size) return
    set({ q: params.get('q') ?? '', filter: { albumId: params.get('album') ?? '', tagIds: params.getAll('etiqueta') }, placeId: '', fav: false, state: params.get('estado') === 'pendiente' ? 'pendiente' : '' })
    setParams({}, { replace: true })
  }, [params])
  useEffect(() => {
    let live = true
    if (!q.trim()) setHits(null)
    else searchPages(q).then((r) => live && setHits(new Set(r)))
    return () => { live = false }
  }, [q, pages])

  // Páginas del lugar elegido: las asociadas directamente y las de sus álbumes.
  const inPlace = useLiveQuery(async () => {
    if (!c.placeId) return null
    const refs = await db.placeRefs.where('placeId').equals(c.placeId).toArray(), all = await db.placements.toArray()
    return new Set(refs.flatMap((r) => (r.kind === 'page' ? [r.refId] : [...pagesInAlbum(r.refId, all)])))
  }, [c.placeId])
  const shown = useMemo(() => {
    const ok = pageFilter(c.filter, placements ?? [])
    return (pages ?? []).filter((p) => ok(p) && (!c.fav || p.fav) && (!c.state || (c.state === 'completada') === !!p.done) && (!c.placeId || inPlace?.has(p.id)) && (!hits || hits.has(p.id))).sort((a, b) =>
      c.sort === 'titulo' ? compare(a.title, b.title) : c.sort === 'creacion' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt)
  }, [pages, placements, c.filter, c.sort, hits, c.fav, c.state, c.placeId, inPlace])
  // Fragmento del texto donde aparece lo buscado, solo para lo que se ve.
  const ids = q.trim() ? shown.slice(0, count).map((p) => p.id) : []
  const notes = useLiveQuery(async () => new Map((await db.contents.bulkGet(ids)).flatMap((x) => { const f = x && fragment(plainText(x.doc), q); return f ? [[x.id, f] as const] : [] })), [ids.join(), q])

  if (!pages) return null
  const create = async () => nav(`/paginas/${await createPage({}, c.filter.albumId || undefined)}?editar`)
  return (
    <main className="page">
      <header className="head"><h1>Todas las páginas</h1><button className="btn primary" onClick={create}><Plus />Nueva página</button></header>
      {!pages.length ? (
        <Empty title="Tu biblioteca está vacía">
          <p>Crea tu primera página o carga unos ejemplos para ver cómo se conectan páginas, álbumes, nodos y mapa. Podrás eliminarlos desde Ajustes.</p>
          <div className="row"><button className="btn primary" onClick={create}><Plus />Crear la primera página</button>
            <button className="btn" onClick={() => loadDemo().catch(fail)}>Cargar ejemplos</button></div>
        </Empty>
      ) : (
        <>
          <div className="filters">
            <input type="search" placeholder="Buscar en títulos y textos" aria-label="Buscar en páginas" value={c.q} onChange={(e) => set({ q: e.target.value })} />
            <FilterFields value={c.filter} onChange={(filter) => set({ filter })} />
            {places.length > 0 && <select value={c.placeId} aria-label="Filtrar por lugar" onChange={(e) => set({ placeId: e.target.value })}><option value="">Todos los lugares</option>{places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
            <select value={c.state} aria-label="Filtrar por estado" onChange={(e) => set({ state: e.target.value as Config['state'] })}><option value="">Todos los estados</option><option value="pendiente">Pendientes</option><option value="completada">Completadas</option></select>
            {(c.fav || pages.some((p) => p.fav)) && <label className="check"><input type="checkbox" checked={c.fav} onChange={(e) => set({ fav: e.target.checked })} />Favoritas</label>}
            <select value={c.sort} aria-label="Orden" onChange={(e) => set({ sort: e.target.value as Sort })}>
              <option value="reciente">Editadas recientemente</option><option value="titulo">Por título</option><option value="creacion">Más nuevas</option>
            </select>
            <button className="icon" aria-label={c.mode === 'lista' ? 'Ver como tarjetas' : 'Ver como lista'} title={c.mode === 'lista' ? 'Ver como tarjetas' : 'Ver como lista'}
              onClick={() => set({ mode: c.mode === 'lista' ? 'tarjetas' : 'lista' })}>{c.mode === 'lista' ? <LayoutGrid /> : <List />}</button>
            <SavedViews<Config> section="paginas" current={() => c} onApply={(v) => set({ ...START, ...v })} />
          </div>
          <p className="muted">{shown.length === 1 ? '1 página' : `${shown.length} páginas`}</p>
          <div className={c.mode === 'lista' ? 'cards rows' : 'cards'}>{shown.slice(0, count).map((p) => <PageCard key={p.id} page={p} note={q.trim() && notes?.has(p.id) ? <Marked parts={notes.get(p.id)!} /> : undefined} />)}</div>
          {shown.length > count && <button className="btn more" onClick={() => setCount(count + STEP)}>Mostrar {Math.min(STEP, shown.length - count)} más</button>}
          {!shown.length && <Empty title="Ninguna página coincide"><button className="btn" onClick={() => set({ q: '', filter: NO_FILTER, placeId: '', fav: false, state: '' })}>Quitar filtros</button></Empty>}
        </>
      )}
    </main>
  )
}
