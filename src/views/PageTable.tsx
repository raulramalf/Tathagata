import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, Columns3, FolderPlus, Tag as TagIcon } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Page, type PageType, type Tag } from '../db'
import { compare, usePageTypes, useTags } from '../hooks'
import { STATES, deletePage, ensureTag, placePages, setState, stateOf, tagPages, typePages, type State } from '../lib/ops'
import { normalize } from '../lib/text'
import { Field, Modal, Picker, Status, fail } from '../ui'

export interface Order { key: string; down: boolean }
const FIXED = [['tipo', 'Tipo'], ['epoca', 'Época'], ['estado', 'Estado'], ['etiquetas', 'Etiquetas'], ['editada', 'Editada']] as const
const MAX = 6
const F = 'dato:'
const day = (t: number) => new Date(t).toLocaleDateString('es')

/** Nombres de los datos que usan estas páginas, del más al menos frecuente. Une «Autor» y «autor». */
export function fieldNames(pages: Pick<Page, 'fields'>[]) {
  const seen = new Map<string, { name: string; n: number }>()
  for (const p of pages) for (const k of new Set(p.fields.filter((f) => f.name.trim() && f.value.trim()).map((f) => f.name.trim()))) {
    const x = seen.get(normalize(k)) ?? { name: k, n: 0 }
    x.n++; seen.set(normalize(k), x)
  }
  return [...seen.values()].sort((a, b) => b.n - a.n || compare(a.name, b.name)).map((x) => x.name)
}
const valueOf = (p: Page, name: string) => p.fields.filter((f) => normalize(f.name.trim()) === normalize(name)).map((f) => f.value.trim()).filter(Boolean).join(', ')
/** Lo vacío queda siempre al final, se ordene en un sentido o en otro. */
export function sortRows(pages: Page[], order: Order, types: PageType[], tags: Tag[]) {
  const text = (p: Page): string | number | undefined => {
    switch (order.key) {
      case 'titulo': return p.title
      case 'tipo': return types.find((t) => t.id === p.typeId)?.name
      case 'epoca': return p.when?.from
      case 'estado': return STATES.findIndex(([s]) => s === stateOf(p))
      case 'etiquetas': return tags.filter((t) => p.tagIds.includes(t.id)).map((t) => t.name).join(', ')
      case 'editada': return p.updatedAt
      default: return valueOf(p, order.key.slice(F.length))
    }
  }
  const s = order.down ? -1 : 1, none = (v: unknown) => v === undefined || v === ''
  return pages.map((p) => ({ p, v: text(p) })).sort((a, b) => +none(a.v) - +none(b.v) || (typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : compare(String(a.v ?? ''), String(b.v ?? ''))) * s || compare(a.p.title, b.p.title)).map((x) => x.p)
}

export function PageTable({ pages, count, cols, order, onCols, onOrder, picked, toggle }: {
  pages: Page[]; count: number; cols: string[] | null; order: Order; onCols: (c: string[]) => void; onOrder: (o: Order) => void; picked: Set<string> | null; toggle: (ids: string[], on?: boolean) => void
}) {
  const types = usePageTypes(), tags = useTags() ?? [], [open, setOpen] = useState(false)
  const names = fieldNames(pages), all = [...FIXED.map(([k, l]) => [k, l] as [string, string]), ...names.map((n) => [F + n, n] as [string, string])]
  const wanted = cols ?? [...(pages.some((p) => p.typeId) ? ['tipo'] : []), 'epoca', 'estado', ...names.slice(0, MAX - 2).map((n) => F + n)]
  // Una columna elegida se conserva aunque ahora ninguna página la use.
  const shown = wanted.map((k) => all.find((x) => x[0] === k) ?? [k, k.replace(F, '')] as [string, string])
  const rows = sortRows(pages, order, types, tags).slice(0, count)
  const head = (key: string, label: string) => { const on = order.key === key; return <th key={key} aria-sort={on ? (order.down ? 'descending' : 'ascending') : undefined}><button onClick={() => onOrder({ key, down: on && !order.down })}>{label}{on && (order.down ? <ArrowDown /> : <ArrowUp />)}</button></th> }
  const cell = (p: Page, key: string) => {
    if (key === 'tipo') return types.find((t) => t.id === p.typeId)?.name
    if (key === 'epoca') return p.when?.text
    if (key === 'estado') return <Status page={p} />
    if (key === 'etiquetas') return tags.filter((t) => p.tagIds.includes(t.id)).map((t) => t.name).join(', ')
    if (key === 'editada') return day(p.updatedAt)
    return valueOf(p, key.slice(F.length))
  }
  if (!pages.length) return null
  return (
    <>
      <button className="btn ghost cols-btn" onClick={() => setOpen(true)}><Columns3 />Elegir columnas</button>
      <div className="table-wrap"><table className="page-table"><thead><tr>{picked && <th><input type="checkbox" aria-label="Seleccionar las que se ven" checked={rows.every((p) => picked.has(p.id))} onChange={(e) => toggle(rows.map((p) => p.id), e.target.checked)} /></th>}{head('titulo', 'Título')}{shown.map(([k, l]) => head(k, l))}</tr></thead>
        <tbody>{rows.map((p) => <tr key={p.id} className={picked?.has(p.id) ? 'picked' : undefined}>{picked && <td><input type="checkbox" aria-label={`Seleccionar ${p.title}`} checked={picked.has(p.id)} onChange={() => toggle([p.id])} /></td>}
          <th scope="row"><Link to={`/paginas/${p.id}`}>{p.title || 'Sin título'}</Link></th>{shown.map(([k]) => <td key={k}>{cell(p, k)}</td>)}</tr>)}</tbody></table></div>
      {open && <Modal title="Columnas" onClose={() => setOpen(false)}><p className="muted">Los datos salen de lo que hayas escrito en cada página.</p>
        <div className="pick">{all.map(([k, l]) => <label className="check" key={k}><input type="checkbox" checked={wanted.includes(k)} onChange={(e) => onCols(e.target.checked ? [...wanted, k] : wanted.filter((x) => x !== k))} />{l}</label>)}</div></Modal>}
    </>
  )
}

/** Barra de acciones sobre las páginas elegidas. */
export function Bulk({ ids, total, types, onAll, onDone }: { ids: string[]; total: number; types: PageType[]; onAll: (on: boolean) => void; onDone: () => void }) {
  const tags = useTags() ?? [], [modal, setModal] = useState<'album' | 'etiqueta' | null>(null), [text, setText] = useState(''), [said, setSaid] = useState('')
  const used = useLiveQuery(async () => new Set((await db.pages.bulkGet(ids)).flatMap((p) => p?.tagIds ?? [])), [ids.join()]) ?? new Set<string>()
  const n = ids.length, some = n === 1 ? '1 página' : `${n} páginas`
  const run = async (fn: () => Promise<unknown>, done: string) => { try { await fn(); setSaid(done) } catch (e) { fail(e) } }
  const tag = async () => { if (!text.trim()) return; const id = await ensureTag(text); await run(() => tagPages(ids, id, true), `Etiqueta «${text.trim()}» puesta en ${some}.`); setText(''); setModal(null) }
  const remove = async () => {
    if (!confirm(`¿Eliminar ${some} de toda la biblioteca? Podrás recuperarlas desde la papelera durante 30 días.`)) return
    await run(async () => { for (const id of ids) await deletePage(id) }, ''); onDone()
  }
  return (
    <div className="bulk" role="region" aria-label="Cambios en grupo">
      <strong>{n ? `${some} ${n === 1 ? 'elegida' : 'elegidas'}` : 'Marca las páginas que quieras cambiar'}</strong>
      <button className="link" onClick={() => onAll(n < total)}>{n < total ? `Elegir todas (${total})` : 'Quitar todas'}</button>
      <div className="row">
        <button className="btn" disabled={!n} onClick={() => setModal('etiqueta')}><TagIcon />Etiquetas</button>
        <button className="btn" disabled={!n} onClick={() => setModal('album')}><FolderPlus />Añadir a un álbum</button>
        <select value="" disabled={!n} aria-label="Cambiar el estado" onChange={(e) => { const s = e.target.value as State; run(() => setState(ids, s), `Estado cambiado en ${some}.`) }}><option value="">Estado…</option>{STATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select value="" disabled={!n} aria-label="Cambiar el tipo" onChange={(e) => { const v = e.target.value; run(() => typePages(ids, v === 'ninguno' ? undefined : v, types), `Tipo cambiado en ${some}.`) }}><option value="">Tipo…</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}<option value="ninguno">Sin tipo</option></select>
        <button className="btn ghost danger" disabled={!n} onClick={remove}>Eliminar</button>
      </div>
      <p role="status" className="muted">{said}</p>
      {modal === 'album' && <Picker title={`Añadir ${some} a…`} kinds={['album']} onClose={() => setModal(null)} onPick={(_k, id, t) => run(() => placePages(id, ids), `${some[0].toUpperCase()}${some.slice(1)} en «${t}».`)} />}
      {modal === 'etiqueta' && <Modal title={`Etiquetas de ${some}`} onClose={() => setModal(null)}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); tag() }}><Field label="Poner una etiqueta"><input value={text} list="etiquetas-grupo" onChange={(e) => setText(e.target.value)} /></Field><datalist id="etiquetas-grupo">{tags.map((t) => <option key={t.id} value={t.name} />)}</datalist><div className="row"><button className="btn primary" disabled={!text.trim()}>Poner etiqueta</button></div></form>
        {used.size > 0 && <><span className="label">Quitar una etiqueta</span><div className="tags">{tags.filter((t) => used.has(t.id)).map((t) => <button key={t.id} className="btn" onClick={() => run(() => tagPages(ids, t.id, false), `Etiqueta «${t.name}» quitada.`)}>{t.name}</button>)}</div></>}</Modal>}
    </div>
  )
}
