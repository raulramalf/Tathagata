import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, FolderPlus, Link2, MapPin, Network, Pencil, Plus, Trash2, Unlink } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ROOT, db, type Album, type Placement } from '../db'
import { albumTree, locations, useAlbums, usePages, usePlaces, usePlacements } from '../hooks'
import { createAlbum, createPage, deleteAlbum, movePlacement, pagesInAlbum, place, unplace, updateAlbum } from '../lib/ops'
import { Colors, Cover, Empty, Field, ImageInput, LiveText, Modal, Picker, Side } from '../ui'
import { PageCard } from './Pages'

const STEP = 24

function Tree({ parent, path, albums, placements, active }: { parent: string; path: string[]; albums: Map<string, Album>; placements: Placement[]; active: string[] }) {
  const kids = placements.filter((p) => p.parentId === parent && p.kind === 'album' && albums.has(p.refId) && !path.includes(p.refId)).sort((a, b) => a.order - b.order)
  if (!kids.length) return null
  return <ul className="tree">{kids.map((k) => <Branch key={k.id} album={albums.get(k.refId)!} path={[...path, k.refId]} albums={albums} placements={placements} active={active} />)}</ul>
}

function Branch({ album, path, albums, placements, active }: { album: Album; path: string[]; albums: Map<string, Album>; placements: Placement[]; active: string[] }) {
  const onPath = path.every((p, i) => active[i] === p)
  const [open, setOpen] = useState<boolean | null>(null)
  const isOpen = open ?? onPath
  const has = placements.some((p) => p.parentId === album.id && p.kind === 'album')
  return (
    <li>
      <div className={onPath && active.length === path.length ? 'on' : ''}>
        {has ? <button className="icon" aria-label={isOpen ? 'Plegar' : 'Desplegar'} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>{isOpen ? <ChevronDown /> : <ChevronRight />}</button> : <i className="gap" />}
        <Link to={`/albumes/${path.join('/')}`}>{album.title || 'Sin título'}</Link>
      </div>
      {has && isOpen && <Tree parent={album.id} path={path} albums={albums} placements={placements} active={active} />}
    </li>
  )
}

export function Albums() {
  const nav = useNavigate()
  const path = (useParams()['*'] ?? '').split('/').filter(Boolean)
  const id = path.at(-1) ?? ROOT
  const albumList = useAlbums(), pages = usePages(), placements = usePlacements()
  const places = usePlaces() ?? []
  const refs = useLiveQuery(() => db.placeRefs.where('[kind+refId]').equals(['album', id]).toArray(), [id]) ?? []
  const [modal, setModal] = useState<'editar' | 'incluir' | null>(useSearchParams()[0].has('editar') ? 'editar' : null)
  const [sorting, setSorting] = useState(false)
  const [shown, setShown] = useState({ id, count: STEP })
  const count = shown.id === id ? shown.count : STEP
  if (!albumList || !pages || !placements) return null

  const albums = new Map(albumList.map((a) => [a.id, a]))
  const album = albums.get(id)
  const kids = placements.filter((p) => p.parentId === id).sort((a, b) => a.order - b.order)
  const subs = kids.filter((k) => k.kind === 'album' && albums.has(k.refId))
  const pageMap = new Map(pages.map((p) => [p.id, p]))
  const items = kids.filter((k) => k.kind === 'page' && pageMap.has(k.refId))
  const to = (ids: string[]) => `/albumes/${ids.join('/')}`
  const others = album ? locations('album', id, albumTree(albumList, placements), placements).filter((l) => l.path.join() !== path.slice(0, -1).join()) : []

  const newAlbum = async () => { const a = await createAlbum({}, id); nav(to([...path, a])); setModal('editar') }
  const tools = (k: Placement, list: Placement[], name: string) => sorting && (
    <div className="card-tools">
      <button className="icon" aria-label={`Subir ${name}`} title="Mover antes" disabled={list[0] === k} onClick={() => movePlacement(k, -1)}><ArrowUp /></button>
      <button className="icon" aria-label={`Bajar ${name}`} title="Mover después" disabled={list.at(-1) === k} onClick={() => movePlacement(k, 1)}><ArrowDown /></button>
      {id !== ROOT && <button className="icon" aria-label={`Quitar ${name} de este álbum`} title="Quitar de este álbum (no se elimina)" onClick={() => unplace(id, k.kind, k.refId)}><Unlink /></button>}
    </div>
  )
  return (
    <main className="page">
      <Side><nav className="tree-nav" aria-label="Jerarquía de álbumes"><h2>Álbumes</h2>
        <Link className={id === ROOT ? 'all on' : 'all'} to="/albumes">Todos los álbumes</Link>
        <Tree parent={ROOT} path={[]} albums={albums} placements={placements} active={path} />
      </nav></Side>
      <div className="grow">
        {album && <nav className="crumbs" aria-label="Ruta"><Link to="/albumes">Álbumes</Link>{path.map((p, i) => <span key={i}> → {i < path.length - 1 ? <Link to={to(path.slice(0, i + 1))}>{albums.get(p)?.title || 'Sin título'}</Link> : albums.get(p)?.title || 'Sin título'}</span>)}</nav>}
        {id !== ROOT && !album ? <Empty title="Este álbum ya no existe"><Link className="btn" to="/albumes">Ver todos los álbumes</Link></Empty> : (
          <>
            <header className="head"><h1>{album ? album.title || 'Sin título' : 'Álbumes'}</h1>
              <div className="row">
                {album && <button className="btn primary" onClick={async () => nav(`/paginas/${await createPage({}, id)}?editar`)}><Plus />Nueva página</button>}
                <button className={album ? 'btn' : 'btn primary'} onClick={newAlbum}><FolderPlus />{album ? 'Nuevo subálbum' : 'Nuevo álbum'}</button>
                {album && <button className="btn" onClick={() => setModal('incluir')}><Link2 />Incluir existente</button>}
              </div>
            </header>
            {album && <>
              {album.description && <p className="lead">{album.description}</p>}
              <div className="row meta">
                <span className="muted">{pagesInAlbum(id, placements).size} páginas en total</span>
                <button className="btn ghost" onClick={() => setModal('editar')}><Pencil />Editar álbum</button>
                {kids.length > 0 && <button className="btn ghost" aria-pressed={sorting} onClick={() => setSorting(!sorting)}><ArrowUpDown />{sorting ? 'Terminar de organizar' : 'Organizar'}</button>}
                <Link className="btn ghost" to={`/nodos?album=${id}`}><Network />Ver en nodos</Link>
                {places.filter((p) => refs.some((r) => r.placeId === p.id)).map((p) => <Link key={p.id} className="btn ghost" to={`/mapa?lugar=${p.id}`}><MapPin color={p.color} />{p.name}</Link>)}
              </div>
              {others.length > 0 && <p className="muted">También está en: {others.map((o, i) => <span key={i}>{i > 0 && ', '}<Link to={to([...o.path, id])}>{o.label}</Link></span>)}</p>}
            </>}
            {subs.length > 0 && <>{album && <h2 className="sec">Subálbumes</h2>}<div className="cards albums">{subs.map((k) => {
              const a = albums.get(k.refId)!
              return <div className="card-box" key={k.id}><Link className="card album" to={to([...path, a.id])}><Cover album imageId={a.coverId} color={a.color} />
                <div><h3>{a.title || 'Sin título'}</h3><p>{pagesInAlbum(a.id, placements).size} páginas</p></div></Link>{tools(k, subs, a.title)}</div>
            })}</div></>}
            {items.length > 0 && <><h2 className="sec">Páginas en este álbum</h2><div className="cards rows">{items.slice(0, count).map((k) =>
              <div className="card-box" key={k.id}><PageCard page={pageMap.get(k.refId)!} />{tools(k, items, pageMap.get(k.refId)!.title)}</div>)}</div></>}
            {items.length > count && <button className="btn more" onClick={() => setShown({ id, count: count + STEP })}>Mostrar más ({items.length - count})</button>}
            {!subs.length && !items.length && <Empty title={album ? 'Este álbum está vacío' : 'Aún no hay álbumes'}>
              <p>{album ? 'Crea una página aquí o incluye una que ya exista: seguirá siendo la misma en todos sus álbumes.' : 'Un álbum reúne páginas y otros álbumes sin duplicarlos.'}</p></Empty>}
          </>
        )}
      </div>
      {modal === 'incluir' && <Picker title="Incluir en este álbum" kinds={['page', 'album']} exclude={new Set([id, ...kids.map((k) => k.refId)])} onClose={() => setModal(null)} onPick={(kind, ref) => place(id, kind, ref)} />}
      {modal === 'editar' && album && (
        <Modal title="Editar álbum" onClose={() => setModal(null)}>
          <div className="stack">
            <Field label="Nombre"><LiveText value={album.title} onSave={(title) => updateAlbum(id, { title })} aria-label="Nombre" /></Field>
            <Field label="Descripción"><LiveText area value={album.description} onSave={(description) => updateAlbum(id, { description })} aria-label="Descripción" /></Field>
            <span className="label">Imagen</span><ImageInput value={album.coverId} onChange={(coverId) => updateAlbum(id, { coverId })} />
            <span className="label">Color</span><Colors value={album.color} onChange={(color) => updateAlbum(id, { color })} />
            <button className="btn ghost danger" onClick={async () => {
              if (!confirm(`¿Eliminar el álbum «${album.title || 'Sin título'}»? Sus páginas y subálbumes se conservan.`)) return
              setModal(null); await deleteAlbum(id); nav(to(path.slice(0, -1)))
            }}><Trash2 />Eliminar álbum</button>
          </div>
        </Modal>
      )}
    </main>
  )
}
