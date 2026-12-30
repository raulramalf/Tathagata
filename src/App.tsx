import { Component, Suspense, lazy, useEffect, useRef, useState, type ReactNode } from 'react'
import { HashRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { MonitorDown, BookMarked, CircleHelp, Images, NotebookPen, SquarePen, FileDown, FilePlus, FileText, Folder, FolderTree, GalleryHorizontalEnd, Globe, History, House, MapPin, Search as SearchIcon, Settings as Gear, Shuffle, Star, Trash2, Waypoints, X } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Kind } from './db'
import { albumTree, compare, useDebounced } from './hooks'
import { Logo } from './Logo'
import { Marked } from './ui'
import { createPage, searchPages } from './lib/ops'
import { fragment, normalize, plainText } from './lib/text'
import { Home } from './views/Home'
import { Pages } from './views/Pages'
import { PageView } from './views/PageView'
import { Albums, Compare } from './views/Albums'
import { Timeline } from './views/Timeline'
import { Study } from './views/Study'
import { Sources } from './views/Sources'
import { TrashView } from './views/Trash'
import { Present } from './views/Present'
import { Print } from './views/Print'
import { Import } from './views/Import'
import { Guide } from './views/Guide'
import { Install } from './views/Install'
import { applyUpdate, onUpdate, updateReady } from './lib/update'
import { Gallery } from './views/Gallery'
import { Jots, QuickJot } from './views/Jots'
const Nodes = lazy(() => import('./views/Nodes').then((m) => ({ default: m.Nodes })))
const MapView = lazy(() => import('./views/MapView').then((m) => ({ default: m.MapView })))
const Settings = lazy(() => import('./views/Settings').then((m) => ({ default: m.Settings })))

class Guard extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    return this.state.error
      ? <main className="page"><div className="empty"><h2>Algo ha fallado en la pantalla</h2><p>Tus datos siguen guardados. {this.state.error.message}</p><button className="btn primary" onClick={() => location.reload()}>Volver a cargar</button></div></main>
      : this.props.children
  }
}

interface Hit { kind: Kind | 'place'; id: string; title: string; sub: ReactNode; to: string; color: string }
function Search() {
  const nav = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const term = useDebounced(q, 120).trim()
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable=true]')
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) { e.preventDefault(); input.current?.focus(); input.current?.select() }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  const hits = useLiveQuery(async (): Promise<Hit[]> => {
    if (!open || !term) return []
    const n = normalize(term)
    const ids = await searchPages(term, 8)
    const [pages, contents, albums, placements, places] = await Promise.all([db.pages.bulkGet(ids), db.contents.bulkGet(ids), db.albums.toArray(), db.placements.toArray(), db.places.toArray()])
    const tree = albumTree(albums, placements)
    return [
      ...pages.flatMap((p, j): Hit[] => {
        if (!p) return []
        const parts = normalize(p.title).includes(n) ? null : fragment(plainText(contents[j]?.doc), term, 100)
        return [{ kind: 'page', id: p.id, title: p.title, sub: parts ? <Marked parts={parts} /> : p.subtitle, to: `/paginas/${p.id}`, color: p.color }]
      }),
      ...albums.filter((a) => normalize(`${a.title} ${a.description}`).includes(n)).slice(0, 4).map((a): Hit => ({ kind: 'album', id: a.id, title: a.title, sub: 'Álbum', to: `/albumes/${(tree.find((t) => t.album.id === a.id)?.path ?? [a.id]).join('/')}`, color: a.color })),
      ...places.filter((p) => normalize(`${p.name} ${p.description}`).includes(n)).slice(0, 4).map((p): Hit => ({ kind: 'place', id: p.id, title: p.name, sub: 'Lugar en el mapa', to: `/mapa?lugar=${p.id}`, color: p.color })),
    ]
  }, [term, open]) ?? []
  useEffect(() => setI(0), [term])
  const done = () => { setOpen(false); setQ(''); input.current?.blur() }
  const Icon = { page: FileText, album: FolderTree, place: MapPin }
  const options: { key: string; run: () => unknown; body: ReactNode }[] = !term ? [] : [
    ...hits.map((h) => { const I = Icon[h.kind]; return { key: h.kind + h.id, run: () => nav(h.to), body: <><I color={h.color} /><span><strong>{h.title || 'Sin título'}</strong>{h.sub && <small>{h.sub}</small>}</span></> } }),
    ...(hits.length ? [{ key: 'todo', run: () => nav(`/paginas?q=${encodeURIComponent(term)}`), body: <><SearchIcon /><span>Ver todas las páginas que contienen «{term}»</span></> }] : []),
    ...(hits.some((h) => h.kind === 'page' && normalize(h.title) === normalize(term)) ? [] : [{ key: 'crear', run: async () => nav(`/paginas/${await createPage({ title: term })}?editar`), body: <><FilePlus /><span>Crear la página «{term}»</span></> }]),
  ]
  const go = (n: number) => { const o = options[n]; if (o) { o.run(); done() } }
  return (
    <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim() === term) go(i) }}>
      <SearchIcon />
      <input ref={input} type="search" value={q} placeholder="Buscar en tu biblioteca" aria-label="Buscar en tu biblioteca" role="combobox" aria-expanded={open && !!options.length} aria-controls="resultados" aria-autocomplete="list" autoComplete="off"
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onChange={(e) => { setQ(e.target.value); setOpen(true) }} onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setI(Math.min(i + 1, options.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setI(Math.max(i - 1, 0)) }
          if (e.key === 'Escape') done()
        }} />
      {open && options.length > 0 && <ul id="resultados" role="listbox" onMouseDown={(e) => e.preventDefault()}>{options.map((o, j) =>
        <li key={o.key} role="option" aria-selected={i === j} onMouseMove={() => setI(j)} onClick={() => go(j)}>{o.body}</li>)}</ul>}
    </form>
  )
}

const NAV = [['/', 'Portada', House], ['/paginas', 'Páginas', FileText], ['/albumes', 'Álbumes', FolderTree], ['/nodos', 'Nodos', Waypoints], ['/mapa', 'Mapa', Globe], ['/tiempo', 'Tiempo', History]] as const
export const TOOLS = [['/guia', 'Guía de uso', CircleHelp], ['/instalar', 'Instalar', MonitorDown], ['/notas', 'Notas rápidas', NotebookPen], ['/galeria', 'Galería', Images], ['/repaso', 'Repaso', GalleryHorizontalEnd], ['/traer', 'Traer contenido', FileDown], ['/fuentes', 'Fuentes', BookMarked], ['/papelera', 'Papelera', Trash2]] as const

/** Páginas y álbumes fijados. */
export function useFavorites() {
  return useLiveQuery(async () => {
    const [pages, albums, placements] = await Promise.all([db.pages.filter((p) => !!p.fav).toArray(), db.albums.toArray(), db.placements.toArray()]), tree = albumTree(albums, placements)
    return [...albums.filter((a) => a.fav).map((a) => ({ kind: 'album' as Kind, id: a.id, title: a.title || 'Sin título', color: a.color, to: `/albumes/${(tree.find((t) => t.album.id === a.id)?.path ?? [a.id]).join('/')}` })),
      ...pages.map((p) => ({ kind: 'page' as Kind, id: p.id, title: p.title || 'Sin título', color: p.color, to: `/paginas/${p.id}` }))].sort((a, b) => compare(a.title, b.title))
  }) ?? []
}

function Shell() {
  const favs = useFavorites()
  const nav = useNavigate()
  const { pathname } = useLocation()
  const [jot, setJot] = useState(false), jots = useLiveQuery(() => db.jots.count()) ?? 0
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey || e.repeat || document.querySelector('dialog[open]') || (e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable=true]')) return
      e.preventDefault(); setJot(true)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  const create = async () => nav(`/paginas/${await createPage()}?editar`)
  const random = async () => {
    const ids = (await db.pages.toCollection().primaryKeys()).filter((id) => !pathname.endsWith(id))
    if (ids.length) nav(`/paginas/${ids[Math.floor(Math.random() * ids.length)]}`)
  }
  return (
    <>
      <header className="masthead">
        <Link to="/" className="brand" aria-label="Tathagata, portada"><Logo /><span><b>Tathagata</b></span></Link>
        <Search />
        <button className="btn primary" onClick={create} aria-label="Crear página"><FilePlus /><span>Crear página</span></button>
        <button className="icon" aria-label="Nota rápida" title="Nota rápida (N)" onClick={() => setJot(true)}><SquarePen /></button>
        <Link to="/guia" className="icon help" aria-label="Guía de uso" title="Guía de uso"><CircleHelp /></Link>
        <Link to="/ajustes" className="icon" aria-label="Ajustes y copias" title="Ajustes y copias"><Gear /></Link>
      </header>
      <div className="shell">
        <div className="side-nav">
          <nav aria-label="Principal"><ul>
            {NAV.map(([to, label, I]) => <li key={to}><NavLink to={to} end={to === '/'}><I />{label}</NavLink></li>)}
            <li><button onClick={random}><Shuffle />Página aleatoria</button></li>
          </ul></nav>
          {favs.length > 0 && <nav aria-label="Favoritos"><h2><Star />Favoritos</h2><ul>{favs.slice(0, 12).map((f) => <li key={f.kind + f.id}><NavLink to={f.to} end>{f.kind === 'album' ? <Folder /> : <FileText />}<span className="cut">{f.title}</span></NavLink></li>)}</ul></nav>}
          <div id="side-slot" />
          <nav aria-label="Herramientas"><h2>Herramientas</h2><ul>{TOOLS.map(([to, label, I]) => <li key={to}><NavLink to={to}><I />{label}{to === '/notas' && jots > 0 && <small className="count">{jots}</small>}</NavLink></li>)}</ul></nav>
        </div>
        <Guard key={pathname.split('/')[1]}><Suspense fallback={<main className="page" />}><Routes>
          <Route path="/" element={<Home />} />
          <Route path="/paginas" element={<Pages />} />
          <Route path="/paginas/:id" element={<PageView />} />
          <Route path="/albumes/*" element={<Albums />} />
          <Route path="/comparar" element={<Compare />} />
          <Route path="/nodos" element={<Nodes />} />
          <Route path="/mapa" element={<MapView />} />
          <Route path="/tiempo" element={<Timeline />} />
          <Route path="/repaso" element={<Study />} />
          <Route path="/fuentes" element={<Sources />} />
          <Route path="/papelera" element={<TrashView />} />
          <Route path="/traer" element={<Import />} />
          <Route path="/presentar/:kind/:id" element={<Present />} />
          <Route path="/imprimir/:kind/:id" element={<Print />} />
          <Route path="/galeria" element={<Gallery />} />
          <Route path="/notas" element={<Jots />} />
          <Route path="/guia" element={<Guide />} />
          <Route path="/instalar" element={<Install />} />
          <Route path="/ajustes" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes></Suspense></Guard>
      </div>
      <nav className="bottom" aria-label="Secciones">{NAV.map(([to, label, I]) => <NavLink key={to} to={to} end={to === '/'}><I /><span>{label}</span></NavLink>)}</nav>
      {jot && <QuickJot onClose={() => setJot(false)} />}
    </>
  )
}

function UpdateNotice() {
  const [state, setState] = useState<'' | 'lista' | 'aplicando'>(updateReady() ? 'lista' : '')
  useEffect(() => onUpdate(() => setState('lista')), [])
  if (!state) return null
  return <div className="update" role="status"><span>Hay una versión nueva de Tathagata.</span>
    <button className="btn primary" disabled={state === 'aplicando'} onClick={() => { setState('aplicando'); void applyUpdate() }}>{state === 'aplicando' ? 'Actualizando…' : 'Actualizar'}</button>
    <button className="icon" aria-label="Más tarde" onClick={() => setState('')}><X /></button></div>
}

export const App = () => <HashRouter><Shell /><UpdateNotice /></HashRouter>
