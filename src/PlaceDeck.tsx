import { useRef, type Ref } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight, Folder, Pencil, X } from 'lucide-react'
import { db, type PlaceRef } from './db'
import { compare, useImage } from './hooks'
import { descendantAlbums } from './lib/ops'

export interface Slide { kind: 'page' | 'album'; id: string; title: string; note: string; text: string; color: string; coverId?: string }

/** Todo lo que hay en un lugar: sus álbumes, sus páginas y, después, las páginas de esos álbumes. */
export function usePlaceSlides(refs: PlaceRef[]): Slide[] {
  const key = refs.map((r) => r.id).sort().join()
  const found = useLiveQuery(async () => {
    const ids = (kind: string) => [...new Set(refs.filter((r) => r.kind === kind).map((r) => r.refId))]
    const some = <T,>(x: (T | undefined)[]) => x.filter((v): v is T => !!v)
    const own = ids('page'), albums = some(await db.albums.bulkGet(ids('album'))).sort((a, b) => compare(a.title, b.title))
    // Cada álbum cuenta también con las páginas de sus subálbumes.
    const all = albums.length ? (await db.placements.toArray()).sort((a, b) => a.order - b.order) : []
    const inside = new Map(albums.map((a) => {
      const tree = descendantAlbums(a.id, all)
      return [a.id, [...new Set(all.filter((x) => x.kind === 'page' && x.parentId && tree.has(x.parentId)).map((x) => x.refId))]]
    }))
    const rest = [...new Set([...inside.values()].flat())].filter((id) => !own.includes(id))
    const pages = [...some(await db.pages.bulkGet(own)).sort((a, b) => compare(a.title, b.title)), ...some(await db.pages.bulkGet(rest))]
    return { key, slides: [
      ...albums.map((a): Slide => {
        const ids = inside.get(a.id)!, n = ids.length, names = ids.map((id) => pages.find((p) => p.id === id)?.title).filter(Boolean)
        return { kind: 'album', id: a.id, title: a.title, note: `Álbum · ${n} ${n === 1 ? 'página' : 'páginas'}`, text: a.description || names.slice(0, 12).join(' · '), color: a.color, coverId: a.coverId }
      }),
      ...pages.map((p): Slide => ({ kind: 'page', id: p.id, title: p.title, note: p.subtitle, text: p.excerpt, color: p.color, coverId: p.coverId })),
    ] }
  }, [key])
  return found?.key === key ? found.slides : []
}

/** Tarjeta que acompaña al punto pulsado y pasa por todo lo que hay en el lugar. */
export function PlaceDeck({ ref, name, slides, index, onIndex, onRead, onEdit, onClose }: {
  ref: Ref<HTMLElement>; name: string; slides: Slide[]; index: number
  onIndex: (i: number) => void; /** Abre la vista previa al lado; sin ella se va a la página. */ onRead?: (id: string) => void; /** Abre la ficha del lugar cuando no está a la vista. */ onEdit?: () => void; onClose: () => void
}) {
  const n = slides.length, i = Math.min(index, n - 1), s = slides[i], cover = useImage(s.coverId), start = useRef<number | null>(null)
  const move = (d: number) => n > 1 && onIndex((i + d + n) % n)
  const to = s.kind === 'page' ? `/paginas/${s.id}` : `/albumes/${s.id}`
  return (
    <section ref={ref} className="deck" aria-label={`Contenido de ${name}`} aria-roledescription="carrusel" style={{ '--accent': s.color } as React.CSSProperties}
      onKeyDown={(e) => { if (e.key === 'ArrowRight') move(1); else if (e.key === 'ArrowLeft') move(-1); else if (e.key === 'Escape') onClose() }}
      onTouchStart={(e) => { start.current = e.touches[0].clientX }}
      onTouchEnd={(e) => { const d = start.current === null ? 0 : e.changedTouches[0].clientX - start.current; start.current = null; if (Math.abs(d) > 40) move(d < 0 ? 1 : -1) }}>
      <header>{onEdit ? <button className="deck-name" aria-label={`Editar ${name}`} onClick={onEdit}><span>{name}</span><Pencil /></button> : <span>{name}</span>}<button className="icon" aria-label="Cerrar tarjeta" onClick={onClose}><X /></button></header>
      <Link key={s.id} className="deck-body" to={to} draggable={false} onClick={(e) => { if (onRead && s.kind === 'page' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); onRead(s.id) } }}>
        {cover && <img src={cover} alt="" draggable={false} />}
        <h3>{s.kind === 'album' && <Folder />}{s.title || 'Sin título'}</h3>
        {s.note && <small>{s.note}</small>}
        {s.text && <p>{s.text}</p>}
      </Link>
      <footer>
        <Link to={to}>{s.kind === 'page' ? 'Abrir página' : 'Abrir álbum'}</Link>
        {n > 1 && <div className="deck-nav"><button className="icon" aria-label="Anterior" onClick={() => move(-1)}><ChevronLeft /></button><output aria-live="polite">{i + 1}/{n}</output><button className="icon" aria-label="Siguiente" onClick={() => move(1)}><ChevronRight /></button></div>}
      </footer>
    </section>
  )
}
