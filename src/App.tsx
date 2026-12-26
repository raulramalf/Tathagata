import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react'
import { HashRouter, NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { FileText, FolderTree, Globe, MapPin, Search as SearchIcon, Settings as Gear, Waypoints } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Kind } from './db'
import { albumTree, useDebounced } from './hooks'
import { searchPages } from './lib/ops'
import { normalize } from './lib/text'
import { Modal } from './ui'
import { Pages } from './views/Pages'
import { PageView } from './views/PageView'
import { Albums } from './views/Albums'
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

interface Hit { kind: Kind | 'place'; id: string; title: string; sub: string; to: string; color: string }
function Search({ onClose }: { onClose: () => void }) {
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const term = useDebounced(q, 120)
  const hits = useLiveQuery(async (): Promise<Hit[]> => {
    const n = normalize(term.trim())
    if (!n) return (await db.pages.orderBy('updatedAt').reverse().limit(8).toArray()).map((p) => ({ kind: 'page', id: p.id, title: p.title, sub: p.subtitle, to: `/paginas/${p.id}`, color: p.color }))
    const ids = await searchPages(term, 30)
    const [pages, contents, albums, placements, places] = await Promise.all([db.pages.bulkGet(ids), db.contents.bulkGet(ids), db.albums.toArray(), db.placements.toArray(), db.places.toArray()])
    const tree = albumTree(albums, placements)
    const word = n.split(/\s+/)[0]
    return [
      ...albums.filter((a) => normalize(`${a.title} ${a.description}`).includes(n)).slice(0, 8).map((a): Hit => ({ kind: 'album', id: a.id, title: a.title, sub: 'Álbum', to: `/albumes/${(tree.find((t) => t.album.id === a.id)?.path ?? [a.id]).join('/')}`, color: a.color })),
      ...places.filter((p) => normalize(`${p.name} ${p.description}`).includes(n)).slice(0, 8).map((p): Hit => ({ kind: 'place', id: p.id, title: p.name, sub: 'Lugar', to: `/mapa?lugar=${p.id}`, color: p.color })),
      ...pages.flatMap((p, j): Hit[] => {
        if (!p) return []
        const t = contents[j]?.text ?? '', at = t.indexOf(word)
        return [{ kind: 'page', id: p.id, title: p.title, sub: at > 0 && !normalize(p.title).includes(n) ? `…${t.slice(Math.max(0, at - 30), at + 60)}…` : p.subtitle, to: `/paginas/${p.id}`, color: p.color }]
      }),
    ]
  }, [term]) ?? []
  useEffect(() => setI(0), [term])
  const go = (h?: Hit) => { if (h) { nav(h.to); onClose() } }
  const Icon = { page: FileText, album: FolderTree, place: MapPin }
  return (
    <Modal title="Buscar en la biblioteca" onClose={onClose} wide>
      <input autoFocus type="search" value={q} placeholder="Páginas, álbumes y lugares" aria-label="Buscar" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setI(Math.min(i + 1, hits.length - 1)) }
        if (e.key === 'ArrowUp') { e.preventDefault(); setI(Math.max(i - 1, 0)) }
        if (e.key === 'Enter') { e.preventDefault(); go(hits[i]) }
      }} />
      <ul className="list pick">{hits.map((h, j) => { const I = Icon[h.kind]; return (
        <li key={h.kind + h.id} className={i === j ? 'on' : ''}><button onClick={() => go(h)}><I color={h.color} /><span><strong>{h.title || 'Sin título'}</strong>{h.sub && <small className="muted">{h.sub}</small>}</span></button></li>) })}
        {term.trim() && !hits.length && <li className="muted">Sin resultados para «{term}».</li>}</ul>
    </Modal>
  )
}

const NAV = [['/paginas', 'Páginas', FileText], ['/albumes', 'Álbumes', FolderTree], ['/nodos', 'Nodos', Waypoints], ['/mapa', 'Mapa', Globe]] as const

export function App() {
  const [search, setSearch] = useState(false)
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(true) } }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  return (
    <HashRouter>
      <nav className="rail" aria-label="Principal">
        <NavLink to="/paginas" className="brand" aria-label="Tathagata, inicio"><img src="/icon.svg" alt="" /></NavLink>
        {NAV.map(([to, label, I]) => <NavLink key={to} to={to}><I /><span>{label}</span></NavLink>)}
        <button className="push" onClick={() => setSearch(true)} title="Buscar (Ctrl K)"><SearchIcon /><span>Buscar</span></button>
        <NavLink to="/ajustes"><Gear /><span>Ajustes</span></NavLink>
      </nav>
      <Guard><Suspense fallback={null}><Routes>
        <Route path="/paginas" element={<Pages />} />
        <Route path="/paginas/:id" element={<PageView />} />
        <Route path="/albumes/*" element={<Albums />} />
        <Route path="/nodos" element={<Nodes />} />
        <Route path="/mapa" element={<MapView />} />
        <Route path="/ajustes" element={<Settings />} />
        <Route path="*" element={<Navigate to="/paginas" replace />} />
      </Routes></Suspense></Guard>
      {search && <Search onClose={() => setSearch(false)} />}
    </HashRouter>
  )
}
