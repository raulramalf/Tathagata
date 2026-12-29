import { Link, useNavigate } from 'react-router-dom'
import { FilePlus, Folder, FolderPlus, Globe, Waypoints } from 'lucide-react'
import { ROOT } from '../db'
import { compare, useAlbums, usePages, usePlaces, usePlacements } from '../hooks'
import { loadDemo } from '../lib/demo'
import { createAlbum, createPage, pagesInAlbum } from '../lib/ops'
import { useImage } from '../hooks'
import { fail } from '../ui'

export const ago = (t: number) => new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })

export function Home() {
  const nav = useNavigate()
  const pages = usePages(), albums = useAlbums(), placements = usePlacements(), places = usePlaces()
  const written = (pages ?? []).filter((p) => p.excerpt)
  const featured = written[Math.floor(Date.now() / 86_400_000) % (written.length || 1)] // cambia cada día
  const cover = useImage(featured?.coverId)
  if (!pages || !albums || !placements || !places) return null
  const top = placements.filter((p) => p.parentId === ROOT && p.kind === 'album').sort((a, b) => a.order - b.order)
    .flatMap((p) => albums.find((a) => a.id === p.refId) ?? [])
  const recent = [...pages].sort((a, b) => b.updatedAt - a.updatedAt || compare(a.title, b.title)).slice(0, 8)
  const newPage = async () => nav(`/paginas/${await createPage()}?editar`)
  return (
    <main className="page"><div className="home">
      <section className="welcome"><h1>Tu biblioteca</h1>
        <p>{pages.length ? <><Link to="/paginas">{pages.length} páginas</Link>, <Link to="/albumes">{albums.length} álbumes</Link> y <Link to="/mapa">{places.length} lugares</Link>.</> : 'Aquí reunirás tus páginas, ordenadas por temas, conexiones y lugares.'}</p></section>
      <div className="start">
        <button onClick={newPage}><FilePlus /><strong>Crear una página</strong><span>Escribe sobre cualquier tema</span></button>
        <button onClick={async () => nav(`/albumes/${await createAlbum()}?editar`)}><FolderPlus /><strong>Crear un álbum</strong><span>Agrupa páginas por temas</span></button>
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
          <section className="box full"><h2>Explorar por álbumes</h2>
            {top.length ? <div className="chips">{top.map((a) => <Link key={a.id} to={`/albumes/${a.id}`}><Folder color={a.color} />{a.title || 'Sin título'}<small className="muted">{pagesInAlbum(a.id, placements).size}</small></Link>)}</div>
              : <p className="muted">Todavía no hay álbumes. Sirven para reunir páginas del mismo tema.</p>}</section>
        </div>
      )}
    </div></main>
  )
}
