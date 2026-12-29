import { Link, useNavigate } from 'react-router-dom'
import { FileDown, FilePlus, FileText, Folder, FolderPlus, Globe, Waypoints } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { ROOT, db } from '../db'
import { TOOLS, useFavorites } from '../App'
import { folderState } from '../lib/folder'
import { syncRepo } from '../lib/sync'
import { compare, useAlbums, usePages, usePlaces, usePlacements } from '../hooks'
import { loadDemo } from '../lib/demo'
import { albumProgress, createAlbum, createPage } from '../lib/ops'
import { useImage } from '../hooks'
import { Progress, fail } from '../ui'

export const ago = (t: number) => new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })

const DAY = 86_400_000
/** Recuerda hacer una copia solo si nada la hace automáticamente. */
function CopyReminder({ pages }: { pages: number }) {
  const [off, setOff] = useState(() => Date.now() < +(localStorage.getItem('copia-pospuesta') ?? 0))
  const auto = useLiveQuery(async () => (await folderState().catch(() => null))?.state === 'activa' || !!(await syncRepo()))
  const last = localStorage.getItem('ultima-copia'), days = last ? Math.floor((Date.now() - new Date(last).getTime()) / DAY) : Infinity
  if (off || auto !== false || pages < 10 || days < 30) return null
  return <p className="hint remind"><span className="grow">{last ? `Hace ${days} días que no haces una copia de tu biblioteca.` : 'Todavía no has hecho ninguna copia de tu biblioteca.'}</span><Link className="btn" to="/ajustes">Hacer una copia</Link>
    <button className="btn ghost" onClick={() => { localStorage.setItem('copia-pospuesta', String(Date.now() + 7 * DAY)); setOff(true) }}>Más tarde</button></p>
}

export function Home() {
  const nav = useNavigate(), favs = useFavorites()
  const due = useLiveQuery(() => db.cards.where('due').belowOrEqual(Date.now()).filter((c) => !!c.q && !!c.a).count()) ?? 0
  const pages = usePages(), albums = useAlbums(), placements = usePlacements(), places = usePlaces()
  const written = (pages ?? []).filter((p) => p.excerpt)
  const featured = written[Math.floor(Date.now() / 86_400_000) % (written.length || 1)] // cambia cada día
  const cover = useImage(featured?.coverId)
  if (!pages || !albums || !placements || !places) return null
  const top = placements.filter((p) => p.parentId === ROOT && p.kind === 'album').sort((a, b) => a.order - b.order)
    .flatMap((p) => albums.find((a) => a.id === p.refId) ?? [])
  const pageMap = new Map(pages.map((p) => [p.id, p]))
  const recent = [...pages].sort((a, b) => b.updatedAt - a.updatedAt || compare(a.title, b.title)).slice(0, 8)
  const newPage = async () => nav(`/paginas/${await createPage()}?editar`)
  return (
    <main className="page"><div className="home">
      <section className="welcome"><h1>Tu biblioteca</h1>
        <p>{pages.length ? <><Link to="/paginas">{pages.length} páginas</Link>, <Link to="/albumes">{albums.length} álbumes</Link> y <Link to="/mapa">{places.length} lugares</Link>.</> : 'Aquí reunirás tus páginas, ordenadas por temas, conexiones y lugares.'} {pages.length < 10 && <Link to="/guia">¿Primera vez? Lee la guía de uso</Link>}</p>
        {pages.length > 0 && <Progress done={pages.filter((p) => p.done).length} total={pages.length} to="/paginas?estado=pendiente" />}</section>
      <CopyReminder pages={pages.length} />
      <div className="start">
        <button onClick={newPage}><FilePlus /><strong>Crear una página</strong><span>Escribe sobre cualquier tema</span></button>
        <button onClick={async () => nav(`/albumes/${await createAlbum()}?editar`)}><FolderPlus /><strong>Crear un álbum</strong><span>Agrupa páginas por temas</span></button>
        <Link to="/traer"><FileDown /><strong>Traer contenido</strong><span>De Wikipedia, Word o Markdown</span></Link>
        <Link to="/nodos"><Waypoints /><strong>Ver conexiones</strong><span>Cómo se relacionan tus páginas</span></Link>
        <Link to="/mapa"><Globe /><strong>Explorar el mapa</strong><span>Tus páginas, por lugares</span></Link>
      </div>
      {!pages.length ? (
        <section className="box"><h2>¿Prefieres ver primero cómo queda?</h2>
          <p>Carga unas páginas de ejemplo sobre Egipto y el Tíbet. Podrás eliminarlas desde Ajustes.</p>
          <button className="btn" onClick={() => loadDemo().catch(fail)}>Cargar ejemplos</button></section>
      ) : (
        <div className="boxes">
          {featured && <section className="box"><h2>Página destacada</h2>
            {cover && <img src={cover} alt="" />}
            <p className="feature"><Link to={`/paginas/${featured.id}`}><strong>{featured.title || 'Sin título'}</strong></Link>{featured.excerpt}{featured.excerpt.length >= 220 && '…'}</p>
            <p><Link to={`/paginas/${featured.id}`}>Leer la página</Link></p></section>}
          <section className="box"><h2>Cambios recientes</h2>
            <ul className="recent">{recent.map((p) => <li key={p.id}><Link to={`/paginas/${p.id}`}>{p.title || 'Sin título'}</Link> <small className="muted">{ago(p.updatedAt)}</small></li>)}</ul></section>
          {favs.length > 0 && <section className="box full"><h2>Favoritos</h2><div className="chips">{favs.map((f) => <Link key={f.kind + f.id} to={f.to}>{f.kind === 'album' ? <Folder color={f.color} /> : <FileText color={f.color} />}{f.title}</Link>)}</div></section>}
          <section className="box full"><h2>Explorar por álbumes</h2>
            {top.length ? <div className="chips">{top.map((a) => { const n = albumProgress(a.id, placements, pageMap); return <Link key={a.id} to={`/albumes/${a.id}`}><Folder color={a.color} />{a.title || 'Sin título'}<small className="muted" title={`${n.done} de ${n.total} completadas`}>{n.done}/{n.total}</small></Link> })}</div>
              : <p className="muted">Todavía no hay álbumes. Sirven para reunir páginas del mismo tema.</p>}</section>
          <section className="box full tools"><h2>Herramientas</h2><div className="chips">{TOOLS.map(([to, label, I]) => <Link key={to} to={to}><I />{label}{to === '/repaso' && due > 0 && <small className="muted">{due}</small>}</Link>)}</div></section>
        </div>
      )}
    </div></main>
  )
}
