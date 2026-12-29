import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { FilePlus, FileText, Trash2 } from 'lucide-react'
import { db } from '../db'
import { addJot, jotIntoPage, jotToPage } from '../lib/ops'
import { Empty, LiveText, Modal, Picker, fail } from '../ui'

/** Ventana mínima para apuntar algo sin salir de donde se está. */
export function QuickJot({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState(() => sessionStorage.getItem('nota-a-medias') ?? ''), field = useRef<HTMLTextAreaElement>(null)
  // Lo que se cierre sin guardar sigue ahí al volver a abrir.
  useEffect(() => { sessionStorage.setItem('nota-a-medias', text) }, [text])
  const save = async () => { if (!text.trim()) return field.current?.focus(); try { await addJot(text); sessionStorage.removeItem('nota-a-medias'); onClose() } catch (e) { fail(e) } }
  return (
    <Modal title="Nota rápida" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save() }}>
        <textarea ref={field} autoFocus rows={6} value={text} placeholder="Apunta la idea. Ya la ordenarás después." aria-label="Nota" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save() } }} />
        <div className="row"><button className="btn primary">Guardar nota</button><span className="muted small">Ctrl + Intro también guarda</span></div>
      </form>
    </Modal>
  )
}

const date = (t: number) => new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

export function Jots() {
  const nav = useNavigate(), jots = useLiveQuery(async () => (await db.jots.toArray()).sort((a, b) => b.createdAt - a.createdAt))
  const [adding, setAdding] = useState(''), [text, setText] = useState('')
  if (!jots) return null
  return (
    <main className="page narrow">
      <header className="head"><h1>Notas rápidas</h1></header>
      <form className="stack jot-new" onSubmit={async (e) => { e.preventDefault(); if (text.trim()) { await addJot(text); setText('') } }}>
        <textarea rows={3} value={text} placeholder="Apunta la idea. Ya la ordenarás después." aria-label="Nota nueva" onChange={(e) => setText(e.target.value)} />
        <div className="row"><button className="btn primary" disabled={!text.trim()}>Guardar nota</button></div></form>
      {!jots.length && <Empty title="No tienes notas pendientes"><p>Desde cualquier pantalla, pulsa el icono de la nota o la tecla N.</p></Empty>}
      {jots.map((j) => <section className="jot" key={j.id}>
        <LiveText area value={j.text} onSave={(t) => db.jots.update(j.id, { text: t, updatedAt: Date.now() })} aria-label="Texto de la nota" />
        <div className="row"><small className="muted grow">{date(j.createdAt)}</small>
          <button className="btn" onClick={() => jotToPage(j.id).then((id) => id && nav(`/paginas/${id}?editar`)).catch(fail)}><FilePlus />Convertir en página</button>
          <button className="btn" onClick={() => setAdding(j.id)}><FileText />Añadir a una página</button>
          <button className="icon" aria-label="Eliminar nota" title="Eliminar nota" onClick={() => confirm('¿Eliminar esta nota? No pasa por la papelera.') && db.jots.delete(j.id)}><Trash2 /></button></div>
      </section>)}
      {adding && <Picker title="Añadir la nota a…" kinds={['page']} onClose={() => setAdding('')} onPick={async (_k, id) => { await jotIntoPage(adding, id); nav(`/paginas/${id}`) }} />}
    </main>
  )
}
