import { slug } from '../lib/text'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, Copy, FolderPlus, GitCompare, LayoutGrid, Link2, ListTree, MapPin, Network, Pencil, Plus, Presentation, Printer, Trash2, Unlink, Download, Images, Share2 } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ROOT, db, type Album, type Page, type Placement } from '../db'
import { albumTree, compare, locations, useImage, useAlbums, usePages, usePlaces, usePlacements } from '../hooks'
import { albumProgress, createAlbum, createPage, deleteAlbum, dropPlacement, duplicateAlbum, movePlacement, pagesInAlbum, place, unplace, updateAlbum, setFav } from '../lib/ops'
import { OrgChart } from '../Chart'
import { AlbumSelect, Colors, Empty, Field, ImageInput, LiveText, Modal, Picker, Progress, Side, fail, FavButton } from '../ui'
import { PageCard } from './Pages'

const STEP = 24

/** Álbum como librillo: lomo de su color y tapa en un tono suave. */
function Book({ album, to, info, progress }: { album: Album; to: string; info: string; progress: { done: number; total: number } }) {
  const cover = useImage(album.coverId, 280)
  return <Link className="book" draggable={false} style={{ '--c': album.color } as React.CSSProperties} to={to}>{cover && <img src={cover} alt="" draggable={false} />}<h3>{album.title || 'Sin título'}</h3><p>{info}{progress.total > 0 && <span>{progress.done}/{progress.total} completadas</span>}</p></Link>
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

interface Box { id: string; text: string; color: string; to?: string; leaf?: boolean; children: Box[] }
/** Esquema de un álbum con sus subálbumes y sus primeras páginas. */
function outline(parent: string, path: string[], albums: Map<string, Album>, pages: Map<string, Page>, placements: Placement[]): Box[] {
  const kids = placements.filter((p) => p.parentId === parent).sort((a, b) => a.order - b.order)
  const subs = kids.filter((k) => k.kind === 'album' && albums.has(k.refId) && !path.includes(k.refId)).map((k): Box => {
    const a = albums.get(k.refId)!, next = [...path, a.id]
    return { id: k.id, text: a.title || 'Sin título', color: a.color, to: `/albumes/${next.join('/')}`, children: outline(a.id, next, albums, pages, placements) }
  })
  const own = kids.filter((k) => k.kind === 'page' && pages.has(k.refId)), color = albums.get(parent)?.color ?? 'var(--edge)'
  const some = own.slice(0, own.length > 6 ? 5 : 6).map((k): Box => ({ id: k.id, text: pages.get(k.refId)!.title || 'Sin título', color, leaf: true, to: `/paginas/${k.refId}`, children: [] }))
  if (own.length > 6) some.push({ id: `${parent}+`, text: `${own.length - 5} páginas más`, color, leaf: true, to: `/albumes/${path.join('/')}`, children: [] })
  return [...subs, ...some]
}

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
  const [modal, setModal] = useState<'editar' | 'incluir' | null | 'compartir'>(useSearchParams()[0].has('editar') ? 'editar' : null)
  const [sorting, setSorting] = useState(false)
  const [scheme, setScheme] = useState(false)
  const [drag, setDrag] = useState({ id: '', over: '' })
  const [shown, setShown] = useState({ id, count: STEP })
  const count = shown.id === id ? shown.count : STEP
  if (!albumList || !pages || !placements) return null

  const albums = new Map(albumList.map((a) => [a.id, a]))
  const album = albums.get(id)
  const kids = placements.filter((p) => p.parentId === id).sort((a, b) => a.order - b.order)
  const subs = kids.filter((k) => k.kind === 'album' && albums.has(k.refId))
  const pageMap = new Map(pages.map((p) => [p.id, p]))
  const items = kids.filter((k) => k.kind === 'page' && pageMap.has(k.refId))
  const progress = albumProgress(id, placements, pageMap)
  const to = (ids: string[]) => `/albumes/${ids.join('/')}`
  const others = album ? locations('album', id, albumTree(albumList, placements), placements).filter((l) => l.path.join() !== path.slice(0, -1).join()) : []

  const newAlbum = async () => { const a = await createAlbum({}, id); nav(to([...path, a])); setModal('editar') }
  // En «Organizar», cada elemento se arrastra sobre otro de su misma lista. Las flechas sirven en pantallas táctiles.
  const movable = (k: Placement) => (sorting ? {
    className: `card-box${drag.over === k.id && drag.id !== k.id ? ' over-drop' : ''}${drag.id === k.id ? ' moving' : ''}`, draggable: true,
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', k.id); setDrag({ id: k.id, over: '' }) },
    onDragOver: (e: React.DragEvent) => { if (drag.id.split('|')[1] !== k.kind) return; e.preventDefault(); if (drag.over !== k.id) setDrag({ ...drag, over: k.id }) },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); if (drag.id) dropPlacement(drag.id, k.id).catch(fail) },
    onDragEnd: () => setDrag({ id: '', over: '' }),
  } : { className: 'card-box' })
  const duplicate = async (a: string) => { try { return await duplicateAlbum(a, id) } catch (e) { fail(e) } }
  const tools = (k: Placement, list: Placement[], name: string) => sorting && (
    <div className="card-tools">
      <button className="icon" aria-label={`Subir ${name}`} title="Mover antes" disabled={list[0] === k} onClick={() => movePlacement(k, -1)}><ArrowUp /></button>
      <button className="icon" aria-label={`Bajar ${name}`} title="Mover después" disabled={list.at(-1) === k} onClick={() => movePlacement(k, 1)}><ArrowDown /></button>
      {k.kind === 'album' && <button className="icon" aria-label={`Duplicar ${name}`} title="Duplicar" onClick={() => duplicate(k.refId)}><Copy /></button>}
      {id !== ROOT && <button className="icon" aria-label={`Quitar ${name} de este álbum`} title="Quitar de este álbum (no se elimina)" onClick={() => unplace(id, k.kind, k.refId)}><Unlink /></button>}
    </div>
  )
  const view = kids.length > 0 && <button className="btn ghost" onClick={() => setScheme(!scheme)}>{scheme ? <><LayoutGrid />Ver como librillos</> : <><ListTree />Ver como esquema</>}</button>
  const organize = kids.length > 0 && !scheme && <button className="btn ghost" aria-pressed={sorting} onClick={() => setSorting(!sorting)}><ArrowUpDown />{sorting ? 'Terminar de organizar' : 'Organizar'}</button>
  const boxes = scheme ? outline(id, path, albums, pageMap, placements) : []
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
                {!album && albumList.length > 1 && <Link className="btn" to="/comparar"><GitCompare />Comparar</Link>}
              </div>
            </header>
            {!album && kids.length > 0 && <div className="row meta">{view}{organize}</div>}
            {album && <>
              {album.description && <p className="lead">{album.description}</p>}
              <div className="row meta">
                {progress.total ? <Progress {...progress} to={`/paginas?album=${id}&estado=falta`} /> : <span className="muted">Sin páginas</span>}
                <FavButton on={!!album.fav} onChange={(on) => setFav('album', id, on)} />
                <button className="btn ghost" onClick={() => setModal('editar')}><Pencil />Editar álbum</button>
                <button className="btn ghost" onClick={async () => { const copy = await duplicateAlbum(id, path.at(-2) ?? ROOT); nav(`${to([...path.slice(0, -1), copy])}?editar`); setModal('editar') }}><Copy />Duplicar</button>
                {view}{organize}
                <Link className="btn ghost" to={`/presentar/album/${id}`}><Presentation />Presentar</Link>
                <Link className="btn ghost" to={`/imprimir/album/${id}`}><Printer />Imprimir o PDF</Link>
                <Link className="btn ghost" to={`/galeria?album=${id}`}><Images />Galería</Link>
                <button className="btn ghost" disabled={!progress.total} onClick={() => setModal('compartir')}><Share2 />Compartir</button>
                <Link className="btn ghost" to={`/comparar?a=${id}`}><GitCompare />Comparar</Link>
                <Link className="btn ghost" to={`/nodos?album=${id}`}><Network />Ver en nodos</Link>
                {places.filter((p) => refs.some((r) => r.placeId === p.id)).map((p) => <Link key={p.id} className="btn ghost" to={`/mapa?lugar=${p.id}`}><MapPin color={p.color} />{p.name}</Link>)}
              </div>
              {others.length > 0 && <p className="muted">También está en: {others.map((o, i) => <span key={i}>{i > 0 && ', '}<Link to={to([...o.path, id])}>{o.label}</Link></span>)}</p>}
            </>}
            {sorting && !scheme && <p className="hint">Arrastra cada elemento al lugar que prefieras, o usa las flechas.</p>}
            {scheme && <div className="org-scroll"><OrgChart nodes={album ? [{ id, text: album.title || 'Sin título', color: album.color, children: boxes }] : boxes}
              box={(b: Box) => { const x = { className: b.leaf ? 'org-box leaf' : 'org-box', style: { '--c': b.color } as React.CSSProperties }; return b.to ? <Link {...x} to={b.to}>{b.text}</Link> : <div {...x}>{b.text}</div> }} /></div>}
            {!scheme && subs.length > 0 && <>{album && <h2 className="sec">Subálbumes</h2>}<div className="cards albums">{subs.map((k) => {
              const a = albums.get(k.refId)!
              const n = albumProgress(a.id, placements, pageMap)
              const inner = placements.filter((p) => p.parentId === a.id && p.kind === 'album').length
              return <div key={k.id} {...movable(k)}><Book album={a} to={to([...path, a.id])} info={`${inner ? `${plural(inner, 'álbum', 'álbumes')}, ` : ''}${plural(n.total, 'página', 'páginas')}`} progress={n} />{tools(k, subs, a.title)}</div>
            })}</div></>}
            {!scheme && items.length > 0 && <><h2 className="sec">Páginas en este álbum</h2><div className="cards rows">{items.slice(0, count).map((k) =>
              <div key={k.id} {...movable(k)}><PageCard page={pageMap.get(k.refId)!} />{tools(k, items, pageMap.get(k.refId)!.title)}</div>)}</div></>}
            {!scheme && items.length > count && <button className="btn more" onClick={() => setShown({ id, count: count + STEP })}>Mostrar más ({items.length - count})</button>}
            {!subs.length && !items.length && <Empty title={album ? 'Este álbum está vacío' : 'Aún no hay álbumes'}>
              <p>{album ? 'Crea una página aquí o incluye una que ya exista: seguirá siendo la misma en todos sus álbumes.' : 'Un álbum reúne páginas y otros álbumes sin duplicarlos.'}</p></Empty>}
          </>
        )}
      </div>
      {modal === 'incluir' && <Picker title="Incluir en este álbum" kinds={['page', 'album']} exclude={new Set([id, ...kids.map((k) => k.refId)])} onClose={() => setModal(null)} onPick={(kind, ref) => place(id, kind, ref)} />}
      {modal === 'compartir' && album && <Share id={id} title={album.title || 'Sin título'} count={progress.total} onClose={() => setModal(null)} />}
      {modal === 'editar' && album && (
        <Modal title="Editar álbum" onClose={() => setModal(null)}>
          <div className="stack">
            <Field label="Nombre"><LiveText value={album.title} onSave={(title) => updateAlbum(id, { title })} aria-label="Nombre" /></Field>
            <Field label="Descripción"><LiveText area value={album.description} onSave={(description) => updateAlbum(id, { description })} aria-label="Descripción" /></Field>
            <span className="label">Imagen</span><ImageInput value={album.coverId} onChange={(coverId) => updateAlbum(id, { coverId })} />
            <span className="label">Color</span><Colors value={album.color} onChange={(color) => updateAlbum(id, { color })} />
            <button className="btn ghost danger" onClick={async () => {
              if (!confirm(`¿Eliminar el álbum «${album.title || 'Sin título'}»? Sus páginas y subálbumes se conservan, y podrás recuperarlo desde la papelera.`)) return
              setModal(null); await deleteAlbum(id); nav(to(path.slice(0, -1)))
            }}><Trash2 />Eliminar álbum</button>
          </div>
        </Modal>
      )}
    </main>
  )
}

/** Crea el archivo que se puede enviar a cualquiera. */
function Share({ id, title, count, onClose }: { id: string; title: string; count: number; onClose: () => void }) {
  const [text, setText] = useState(''), [size, setSize] = useState(0)
  const make = async () => {
    setSize(0); setText('Preparando el archivo…')
    try {
      const { shareAlbum } = await import('../lib/share'), r = await shareAlbum(id, setText), blob = new Blob([r.html], { type: 'text/html' }), url = URL.createObjectURL(blob)
      Object.assign(document.createElement('a'), { href: url, download: `${slug(r.name)}.html` }).click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      setSize(blob.size); setText('')
    } catch (e) { setText(''); fail(e) }
  }
  return (
    <Modal title="Compartir álbum" onClose={onClose}>
      <p>Se descargará un archivo con «{title}» y {plural(count, 'página', 'páginas')}, subálbumes incluidos. Quien lo reciba lo abre en su navegador, sin instalar nada y sin conexión.</p>
      <p className="muted">Incluye textos, datos, notas al margen, fuentes e imágenes. No incluye tus comentarios, tus preguntas de repaso ni los archivos de audio, vídeo y PDF. Es una copia: los cambios que hagas después no le llegarán.</p>
      <div className="row"><button className="btn primary" disabled={!!text} onClick={make}><Download />Descargar archivo</button></div>
      <p role="status" className="muted">{text || (size ? `Archivo descargado (${size < 1e6 ? `${Math.ceil(size / 1000)} KB` : `${(size / 1e6).toLocaleString('es', { maximumFractionDigits: 1 })} MB`}). Envíalo por correo o por mensaje.` : '')}</p>
    </Modal>
  )
}

/** Qué comparten dos álbumes, contando sus subálbumes, y qué tiene cada uno por separado. */
export function Compare() {
  const [params, setParams] = useSearchParams()
  const albums = useAlbums(), pages = usePages(), placements = usePlacements()
  if (!albums || !pages || !placements) return null
  const a = albums.find((x) => x.id === params.get('a')), b = albums.find((x) => x.id === params.get('b'))
  const set = (k: 'a' | 'b', v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }) }
  const inA = pagesInAlbum(a?.id ?? '', placements), inB = pagesInAlbum(b?.id ?? '', placements)
  const sorted = [...pages].sort((x, y) => compare(x.title, y.title)), name = (x: Album) => x.title || 'Sin título'
  const part = (title: string, color: string, test: (id: string) => boolean) => {
    const list = sorted.filter((p) => test(p.id))
    return <section style={{ '--c': color } as React.CSSProperties}><h2>{title}</h2><p className="muted">{plural(list.length, 'página', 'páginas')}</p>
      <ul className="list">{list.map((p) => <li key={p.id}><Link to={`/paginas/${p.id}`}>{p.title || 'Sin título'}</Link></li>)}</ul></section>
  }
  return (
    <main className="page">
      <nav className="crumbs"><Link to="/albumes">Álbumes</Link></nav>
      <header className="head"><h1>Comparar álbumes</h1>{a && b && a !== b && <Link className="btn" to={`/nodos?albumes=${a.id},${b.id}`}><Network />Ver los dos en nodos</Link>}</header>
      <div className="pickers">
        <Field label="Primer álbum"><AlbumSelect value={a?.id ?? ''} empty="Elige un álbum" onChange={(v) => set('a', v)} /></Field>
        <Field label="Segundo álbum"><AlbumSelect value={b?.id ?? ''} empty="Elige un álbum" onChange={(v) => set('b', v)} /></Field>
      </div>
      {a && b && a !== b ? <div className="versus">
        {part(`Solo en ${name(a)}`, a.color, (i) => inA.has(i) && !inB.has(i))}
        {part('En los dos', '#7c88a6', (i) => inA.has(i) && inB.has(i))}
        {part(`Solo en ${name(b)}`, b.color, (i) => inB.has(i) && !inA.has(i))}
      </div> : <Empty title="Elige dos álbumes distintos"><p>Verás qué páginas comparten y cuáles tiene solo cada uno.</p></Empty>}
    </main>
  )
}
