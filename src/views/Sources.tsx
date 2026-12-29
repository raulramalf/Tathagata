import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { db, type Source } from '../db'
import { compare } from '../hooks'
import { SourceFields, SourceLine } from '../Notes'
import { uid } from '../lib/ops'
import { citation } from '../lib/sources'
import { normalize, usedSources } from '../lib/text'
import { Empty, Modal } from '../ui'

const blank = (): Source => ({ id: uid(), type: 'libro', title: '', authors: '', year: '', publisher: '', url: '', createdAt: Date.now() })
export function Sources() {
  const [q, setQ] = useState('')
  const [draft, setDraft] = useState<Source | null>(null)
  const data = useLiveQuery(async () => {
    const list = (await db.sources.toArray()).sort((a, b) => compare(citation(a), citation(b))), uses = new Map<string, { id: string; title: string }[]>()
    if (list.length) {
      const titles = new Map((await db.pages.toArray()).map((p) => [p.id, p.title]))
      await db.contents.each((c) => usedSources(c.doc).forEach((s) => uses.set(s, [...(uses.get(s) ?? []), { id: c.id, title: titles.get(c.id) || 'Sin título' }])))
    }
    return { list, uses }
  })
  if (!data) return null
  const shown = data.list.filter((s) => normalize(`${citation(s)} ${s.url}`).includes(normalize(q.trim())))
  return (
    <main className="page narrow">
      <header className="head"><h1>Fuentes</h1><button className="btn primary" onClick={() => setDraft(blank())}><Plus />Añadir fuente</button></header>
      <p className="muted">Libros, artículos y webs que citas. Para citarlos en una página, edítala y pulsa «Nota al pie o fuente» en la barra.</p>
      {data.list.length > 6 && <input type="search" value={q} placeholder="Buscar en las fuentes" aria-label="Buscar en las fuentes" onChange={(e) => setQ(e.target.value)} />}
      {!data.list.length ? <Empty title="Todavía no hay fuentes" /> : <ul className="list">{shown.map((s) => {
        const used = data.uses.get(s.id) ?? []
        return <li key={s.id}><div className="grow"><p><SourceLine source={s} /></p>{used.length > 0 && <small className="muted">Citada en {used.map((p, i) => <span key={p.id}>{i > 0 && ', '}<Link to={`/paginas/${p.id}`}>{p.title}</Link></span>)}</small>}</div>
          <button className="icon" aria-label={`Editar ${s.title}`} onClick={() => setDraft(s)}><Pencil /></button>
          <button className="icon" aria-label={`Eliminar ${s.title}`} onClick={() => confirm(used.length ? `Esta fuente se cita en ${used.length} páginas. Las notas quedarán sin ella. ¿Eliminarla?` : '¿Eliminar esta fuente?') && db.sources.delete(s.id)}><Trash2 /></button></li>
      })}</ul>}
      {draft && <Modal title={data.list.some((s) => s.id === draft.id) ? 'Editar fuente' : 'Nueva fuente'} onClose={() => setDraft(null)}>
        <form className="stack" onSubmit={async (e) => { e.preventDefault(); if (!draft.title.trim()) return; await db.sources.put({ ...draft, title: draft.title.trim() }); setDraft(null) }}>
          <SourceFields value={draft} onChange={(v) => setDraft({ ...draft, ...v })} /><div className="row"><button className="btn primary" disabled={!draft.title.trim()}>Guardar fuente</button></div></form>
      </Modal>}
    </main>
  )
}
