import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Plus, Sparkles, X } from 'lucide-react'
import { db, type Page } from '../db'
import { usePages, usePlacements } from '../hooks'
import { pagesInAlbum } from '../lib/ops'
import { addCard, inWords, schedule, suggestCards, type Grade } from '../lib/study'
import { AlbumSelect, Empty, LiveText } from '../ui'

const GRADES: [Grade, string][] = [[0, 'No la sabía'], [1, 'Difícil'], [2, 'Bien'], [3, 'Fácil']]
export function Study() {
  const [albumId, setAlbum] = useState('')
  const [open, setOpen] = useState(false)
  const [ahead, setAhead] = useState(false)
  const [done, setDone] = useState(0)
  const [now, setNow] = useState(Date.now)
  const pages = usePages(), placements = usePlacements(), cards = useLiveQuery(() => db.cards.toArray())
  const inside = useMemo(() => (albumId ? pagesInAlbum(albumId, placements ?? []) : null), [albumId, placements])
  if (!pages || !cards || !placements) return null
  const mine = cards.filter((c) => c.q.trim() && c.a.trim() && (!inside || inside.has(c.pageId)))
  const due = mine.filter((c) => ahead || c.due <= now).sort((a, b) => a.due - b.due), card = due[0]
  const page = card && pages.find((p) => p.id === card.pageId)
  const next = mine.length ? Math.min(...mine.map((c) => c.due)) : 0
  const answer = async (g: Grade) => { setOpen(false); setDone(done + 1); await db.cards.update(card.id, schedule(card, g)); setNow(Date.now()) }
  const make = async () => { for (const p of pages) if (!inside || inside.has(p.id)) await suggestCards(p); setNow(Date.now()) }
  return (
    <main className="page narrow">
      <header className="head"><h1>Repaso</h1><AlbumSelect value={albumId} onChange={(v) => { setAlbum(v); setOpen(false) }} /></header>
      {!mine.length ? <Empty title="Todavía no hay tarjetas"><p>Se pueden crear solas a partir de lo que ya tienes escrito: la descripción, la época, los datos y las relaciones de tus páginas.</p>
        <button className="btn primary" onClick={make}><Sparkles />Crear tarjetas de mis páginas</button><p className="muted">También puedes escribirlas una a una al editar cada página.</p></Empty>
        : !card ? <Empty title="Por ahora, todo repasado"><p>{done ? `Has repasado ${done === 1 ? 'una tarjeta' : `${done} tarjetas`}. ` : ''}La próxima toca el {new Date(next).toLocaleDateString('es', { day: 'numeric', month: 'long' })}.</p>
          <div className="row"><button className="btn" onClick={() => setAhead(true)}>Seguir repasando</button><button className="btn" onClick={make}><Sparkles />Buscar tarjetas nuevas</button></div></Empty>
          : <>
            <p className="muted">{ahead ? 'Repaso libre' : due.length === 1 ? 'Queda 1 tarjeta' : `Quedan ${due.length} tarjetas`}</p>
            <div className="study-card" key={card.id + card.due}>
              <h2>{card.q}</h2>
              {open ? <><p className="study-answer">{card.a}</p>{page && <Link to={`/paginas/${page.id}`}>Ver «{page.title || 'Sin título'}»</Link>}</> : <button className="btn primary" autoFocus onClick={() => setOpen(true)}>Ver la respuesta</button>}
            </div>
            {open && <div className="grades">{GRADES.map(([g, l]) => <button key={g} className="btn" onClick={() => answer(g)}><strong>{l}</strong><small className="muted">{inWords(card, g)}</small></button>)}</div>}
            {ahead && <button className="btn ghost" onClick={() => setAhead(false)}>Terminar el repaso libre</button>}
          </>}
    </main>
  )
}

/** Tarjetas de una página, al editarla. */
export function PageCards({ page }: { page: Page }) {
  const cards = useLiveQuery(async () => (await db.cards.where('pageId').equals(page.id).toArray()).sort((a, b) => a.createdAt - b.createdAt), [page.id]) ?? []
  const [msg, setMsg] = useState('')
  useEffect(() => { if (msg) { const t = setTimeout(() => setMsg(''), 4000); return () => clearTimeout(t) } }, [msg])
  return (
    <section><h2>Tarjetas de repaso</h2>
      {cards.map((c) => <div className="qa" key={c.id}>
        <LiveText value={c.q} onSave={(q) => db.cards.update(c.id, { q })} placeholder="Pregunta" aria-label="Pregunta" />
        <LiveText value={c.a} onSave={(a) => db.cards.update(c.id, { a })} placeholder="Respuesta" aria-label="Respuesta" />
        <button className="icon" aria-label="Eliminar tarjeta" onClick={() => db.cards.delete(c.id)}><X /></button></div>)}
      <div className="row"><button className="btn" onClick={() => addCard(page.id)}><Plus />Añadir tarjeta</button>
        <button className="btn ghost" onClick={async () => { const n = await suggestCards(page); setMsg(n ? `Se han creado ${n}.` : 'No hay más datos de los que sacar preguntas.') }}><Sparkles />Proponer</button></div>
      {msg && <p className="muted" role="status">{msg}</p>}
    </section>
  )
}
