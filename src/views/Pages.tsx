import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, LayoutGrid, List, ListChecks, Plus, Table2 } from 'lucide-react'
import { db, type Page } from '../db'
import { NO_FILTER, compare, pageFilter, useDebounced, usePageTypes, usePages, usePlaces, usePlacements, useTags, type Filter } from '../hooks'
import { createPage, pagesInAlbum, searchPages, stateOf, type State } from '../lib/ops'
import { fragment, plainText } from '../lib/text'
import { Bulk, PageTable, type Order } from './PageTable'
import { loadDemo } from '../lib/demo'
import { Cover, Empty, FilterFields, Marked, SavedViews, Status, fail } from '../ui'

const STEP = 24
const MODES = [['lista', 'Ver como lista', List], ['tarjetas', 'Ver como tarjetas', LayoutGrid], ['tabla', 'Ver como tabla', Table2]] as const
type Sort = 'reciente' | 'titulo' | 'creacion'
type Mode = 'tarjetas' | 'lista' | 'tabla'
interface Config { filter: Filter; q: string; sort: Sort; mode: Mode; placeId: string; fav: boolean; state: '' | 'falta' | State; typeId: string; cols: string[] | null; order: Order }
const START: Config = { typeId: '', cols: null, order: { key: 'titulo', down: false }, placeId: '', fav: false, state: '', filter: NO_FILTER, q: '', sort: 'titulo', mode: 'lista' }
let memory = START // conserva los filtros al volver de una página

export function PageCard({ page, to, note, pick }: { page: Page; to?: string; note?: ReactNode; pick?: { on: boolean; toggle: () => void } }) {
  const tags = useTags() ?? []
  return (
    <Link className={pick?.on ? 'card picked' : 'card'} to={to ?? `/paginas/${page.id}`} {...(pick && { role: 'checkbox', 'aria-checked': pick.on, 'aria-label': page.title || 'Sin título', draggable: false, onClick: (e: React.MouseEvent) => { e.preventDefault(); pick.toggle() }, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === ' ') { e.preventDefault(); pick.toggle() } } })}>
      {pick && <span className="pick-box" aria-hidden="true">{pick.on && <Check />}</span>}
      <Cover imageId={page.coverId} color={page.color} />
      <div>
        <h3>{page.title || 'Sin título'}</h3>
        <p>{note || page.subtitle || page.excerpt || 'Página vacía'}</p>
        <div className="tags"><Status page={page} />{tags.filter((t) => page.tagIds.includes(t.id)).slice(0, 3).map((t) =>
          <span key={t.id} className="tag" style={{ '--c': t.color } as React.CSSProperties}>{t.name}</span>)}</div>
      </div>
    </Link>
  )
}

export function Pages() {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const pages = usePages(), placements = usePlacements(), places = usePlaces() ?? [], types = usePageTypes()
  const [c, setC] = useState(memory)
  const [count, setCount] = useState(STEP)
  const [hits, setHits] = useState<Set<string> | null>(null)
  const q = useDebounced(c.q)
  const set = (x: Partial<Config>) => { setC((o) => ({ ...o, ...x })); setCount(STEP) }
  useEffect(() => { memory = c }, [c])
  // Llegadas desde el buscador o desde una etiqueta: /paginas?q=… y /paginas?etiqueta=…, o desde el contador de un álbum: /paginas?album=…&estado=pendiente
  useEffect(() => {
    if (!params.size) return
    set({ q: params.get('q') ?? '', filter: { albumId: params.get('album') ?? '', tagIds: params.getAll('etiqueta') }, placeId: '', fav: false, typeId: params.get('tipo') ?? '', state: ['falta', 'pendiente', 'proceso', 'completada'].includes(params.get('estado') ?? '') ? params.get('estado') as Config['state'] : '' })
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
    return (pages ?? []).filter((p) => ok(p) && (!c.fav || p.fav) && (!c.typeId || p.typeId === c.typeId) && (!c.state || (c.state === 'falta' ? !p.done : stateOf(p) === c.state)) && (!c.placeId || inPlace?.has(p.id)) && (!hits || hits.has(p.id))).sort((a, b) =>
      c.sort === 'titulo' ? compare(a.title, b.title) : c.sort === 'creacion' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt)
  }, [pages, placements, c.filter, c.sort, hits, c.fav, c.state, c.typeId, c.placeId, inPlace])
  // Fragmento del texto donde aparece lo buscado, solo para lo que se ve.
  const ids = q.trim() ? shown.slice(0, count).map((p) => p.id) : []
  const notes = useLiveQuery(async () => new Map((await db.contents.bulkGet(ids)).flatMap((x) => { const f = x && fragment(plainText(x.doc), q); return f ? [[x.id, f] as const] : [] })), [ids.join(), q])

  // Seleccionar varias: solo cuenta lo que sigue a la vista con los filtros actuales.
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const chosen = picked && shown.filter((p) => picked.has(p.id)).map((p) => p.id)
  const toggle = (ids: string[], on?: boolean) => setPicked((o) => { const n = new Set(o); for (const id of ids) if (on ?? !n.has(id)) n.add(id); else n.delete(id); return n })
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
            <select value={c.state} aria-label="Filtrar por estado" onChange={(e) => set({ state: e.target.value as Config['state'] })}><option value="">Todos los estados</option><option value="falta">Sin completar</option><option value="pendiente">Pendientes</option><option value="proceso">En proceso</option><option value="completada">Completadas</option></select>
            {(c.typeId || pages.some((p) => p.typeId)) && <select value={c.typeId} aria-label="Filtrar por tipo" onChange={(e) => set({ typeId: e.target.value })}><option value="">Todos los tipos</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
            {(c.fav || pages.some((p) => p.fav)) && <label className="check"><input type="checkbox" checked={c.fav} onChange={(e) => set({ fav: e.target.checked })} />Favoritas</label>}
            {c.mode !== 'tabla' && <select value={c.sort} aria-label="Orden" onChange={(e) => set({ sort: e.target.value as Sort })}>
              <option value="reciente">Editadas recientemente</option><option value="titulo">Por título</option><option value="creacion">Más nuevas</option>
            </select>}
            <div className="seg modes" role="group" aria-label="Forma de ver">{MODES.map(([m, label, I]) => <button key={m} className={c.mode === m ? 'on' : ''} aria-pressed={c.mode === m} aria-label={label} title={label} onClick={() => set({ mode: m })}><I /></button>)}</div>
            <SavedViews<Config> section="paginas" current={() => c} onApply={(v) => set({ ...START, ...v })} />
            <button className="btn" aria-pressed={!!picked} onClick={() => setPicked(picked ? null : new Set())}><ListChecks />{picked ? 'Terminar' : 'Seleccionar'}</button>
          </div>
          <p className="muted">{shown.length === 1 ? '1 página' : `${shown.length} páginas`}</p>
          {chosen && <Bulk ids={chosen} total={shown.length} types={types} onAll={(on) => toggle(shown.map((p) => p.id), on)} onDone={() => setPicked(null)} />}
          {c.mode === 'tabla' ? <PageTable pages={shown} count={count} cols={c.cols} order={c.order} onCols={(cols) => setC((o) => ({ ...o, cols }))} onOrder={(order) => setC((o) => ({ ...o, order }))} picked={picked} toggle={toggle} />
            : <div className={c.mode === 'lista' ? 'cards rows' : 'cards'}>{shown.slice(0, count).map((p) => <PageCard key={p.id} page={p} pick={picked ? { on: picked.has(p.id), toggle: () => toggle([p.id]) } : undefined} note={q.trim() && notes?.has(p.id) ? <Marked parts={notes.get(p.id)!} /> : undefined} />)}</div>}
          {shown.length > count && <button className="btn more" onClick={() => setCount(count + STEP)}>Mostrar {Math.min(STEP, shown.length - count)} más</button>}
          {!shown.length && <Empty title="Ninguna página coincide"><button className="btn" onClick={() => set({ q: '', filter: NO_FILTER, placeId: '', fav: false, state: '', typeId: '' })}>Quitar filtros</button></Empty>}
        </>
      )}
    </main>
  )
}
