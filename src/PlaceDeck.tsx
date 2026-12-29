import { useRef, useState, type Ref } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown, ChevronLeft, ChevronRight, Folder, Pencil, X } from 'lucide-react'
import type { DeckChoice, PlaceRef } from './db'
import { useImage } from './hooks'
import { loadDeck, type Deck, type Slide } from './lib/deck'

const EMPTY: Deck = { slides: [], albums: [] }
export function usePlaceDeck(refs: PlaceRef[]): Deck {
  const key = refs.map((r) => r.id).sort().join()
  const found = useLiveQuery(async () => ({ key, deck: refs.length ? await loadDeck(refs) : EMPTY }), [key])
  return found?.key === key ? found.deck : EMPTY
}

/** Elige qué recorre el carrusel: todo, solo los álbumes, o uno o varios álbumes. */
function DeckMenu({ deck, choice, onChoice, onClose }: { deck: Deck; choice?: DeckChoice; onChoice: (c?: DeckChoice) => void; onClose: () => void }) {
  const own = deck.slides.filter((s) => s.kind === 'album').length, list = Array.isArray(choice) ? choice : []
  const toggle = (id: string) => { const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id]; onChoice(next.length ? next : undefined) }
  return (
    <div className="deck-menu" role="group" aria-label="Qué mostrar en el carrusel">
      <div className="deck-options">
        <label><input type="radio" name="deck" checked={!choice} onChange={() => onChoice(undefined)} /><span>Todo</span><small>{deck.slides.length}</small></label>
        {own > 0 && <label><input type="radio" name="deck" checked={choice === 'albumes'} onChange={() => onChoice('albumes')} /><span>Solo los álbumes</span><small>{own}</small></label>}
        <p>Páginas de estos álbumes</p>
        {deck.albums.filter((a) => a.pages.length).map((a) => <label key={a.id}><input type="checkbox" checked={list.includes(a.id)} onChange={() => toggle(a.id)} /><Folder color={a.color} /><span>{a.title || 'Sin título'}</span><small>{a.pages.length}</small></label>)}
      </div>
      <button className="btn primary" onClick={onClose}>Listo</button>
    </div>
  )
}

/** Tarjeta que acompaña al punto pulsado y pasa por todo lo que hay en el lugar. */
export function PlaceDeck({ ref, name, slides, deck, choice, onChoice, index, onIndex, onRead, onEdit, onClose }: {
  ref: Ref<HTMLElement>; name: string; slides: Slide[]; index: number
  deck: Deck; choice?: DeckChoice; onChoice: (c?: DeckChoice) => void
  onIndex: (i: number) => void; /** Abre la vista previa al lado; sin ella se va a la página. */ onRead?: (id: string) => void; /** Abre la ficha del lugar cuando no está a la vista. */ onEdit?: () => void; onClose: () => void
}) {
  const n = slides.length, i = Math.min(index, n - 1), s = slides[i], cover = useImage(s.coverId), start = useRef<number | null>(null)
  const [menu, setMenu] = useState(false)
  const label = !choice ? 'Todo' : choice === 'albumes' ? 'Solo los álbumes' : choice.length > 1 ? `${choice.length} álbumes` : deck.albums.find((a) => a.id === choice[0])?.title || 'Sin título'
  const move = (d: number) => n > 1 && onIndex((i + d + n) % n)
  const to = s.kind === 'page' ? `/paginas/${s.id}` : `/albumes/${s.id}`
  return (
    <section ref={ref} className="deck" aria-label={`Contenido de ${name}`} aria-roledescription="carrusel" style={{ '--accent': s.color } as React.CSSProperties}
      onKeyDown={(e) => { if (menu) { if (e.key === 'Escape') setMenu(false) } else if (e.key === 'ArrowRight') move(1); else if (e.key === 'ArrowLeft') move(-1); else if (e.key === 'Escape') onClose() }}
      onTouchStart={(e) => { start.current = e.touches[0].clientX }}
      onTouchEnd={(e) => { const d = start.current === null ? 0 : e.changedTouches[0].clientX - start.current; start.current = null; if (!menu && Math.abs(d) > 40) move(d < 0 ? 1 : -1) }}>
      <header>{onEdit ? <button className="deck-name" aria-label={`Editar ${name}`} onClick={onEdit}><span>{name}</span><Pencil /></button> : <span>{name}</span>}<button className="icon" aria-label="Cerrar tarjeta" onClick={onClose}><X /></button></header>
      {deck.albums.some((a) => a.pages.length) && <button className="deck-pick" aria-expanded={menu} onClick={() => setMenu(!menu)}><small>Ver</small><span>{label}</span><ChevronDown /></button>}
      {menu ? <DeckMenu deck={deck} choice={choice} onChoice={onChoice} onClose={() => setMenu(false)} /> : <><Link key={s.id} className="deck-body" to={to} draggable={false} onClick={(e) => { if (onRead && s.kind === 'page' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); onRead(s.id) } }}>
        {cover && <img src={cover} alt="" draggable={false} />}
        <h3>{s.kind === 'album' && <Folder />}{s.title || 'Sin título'}</h3>
        {s.note && <small>{s.note}</small>}
        {s.text && <p>{s.text}</p>}
      </Link>
      <footer>
        <Link to={to}>{s.kind === 'page' ? 'Abrir página' : 'Abrir álbum'}</Link>
        {n > 1 && <div className="deck-nav"><button className="icon" aria-label="Anterior" onClick={() => move(-1)}><ChevronLeft /></button><output aria-live="polite">{i + 1}/{n}</output><button className="icon" aria-label="Siguiente" onClick={() => move(1)}><ChevronRight /></button></div>}
      </footer></>}
    </section>
  )
}
