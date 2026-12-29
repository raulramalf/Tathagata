import { useLiveQuery } from 'dexie-react-hooks'
import { FileText, Folder, MapPin, RotateCcw, Trash2 } from 'lucide-react'
import { db } from '../db'
import { TRASH_DAYS, purge, restore } from '../lib/safety'
import { Empty, fail } from '../ui'

const ICON = { page: FileText, album: Folder, place: MapPin }, KIND = { page: 'Página', album: 'Álbum', place: 'Lugar' }
export function TrashView() {
  const list = useLiveQuery(() => db.trash.orderBy('at').reverse().toArray())
  if (!list) return null
  const left = (at: number) => { const d = Math.max(0, Math.ceil(TRASH_DAYS - (Date.now() - at) / 86_400_000)); return d <= 1 ? 'se borra hoy' : `quedan ${d} días` }
  return (
    <main className="page narrow">
      <header className="head"><h1>Papelera</h1>{list.length > 0 && <button className="btn ghost danger" onClick={() => confirm('¿Vaciar la papelera? Lo que contiene ya no se podrá recuperar.') && purge(list.map((t) => t.id)).catch(fail)}><Trash2 />Vaciar</button>}</header>
      <p className="muted">Lo que eliminas se guarda aquí {TRASH_DAYS} días. Al recuperarlo vuelve a sus álbumes, conexiones y lugares.</p>
      {!list.length ? <Empty title="La papelera está vacía" /> : <ul className="list">{list.map((t) => {
        const I = ICON[t.kind]
        return <li key={t.id}><I /><span className="grow">{t.title || 'Sin título'} <small className="muted">{KIND[t.kind]}, {left(t.at)}</small></span>
          <button className="btn" onClick={() => restore(t.id).catch(fail)}><RotateCcw />Recuperar</button>
          <button className="icon" aria-label={`Borrar para siempre ${t.title}`} title="Borrar para siempre" onClick={() => confirm(`¿Borrar «${t.title || 'Sin título'}» para siempre?`) && purge([t.id]).catch(fail)}><Trash2 /></button></li>
      })}</ul>}
    </main>
  )
}
