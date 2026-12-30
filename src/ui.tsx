import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Circle, CircleCheck, CircleDot, Bookmark, FileText, Folder, Plus, Star, Trash2, X } from 'lucide-react'
import { COLORS, db, type Kind, type SavedView, type Page } from './db'
import { albumTree, compare, useAlbums, useDebounced, useImage, usePages, usePlacements, useTags, type Filter } from './hooks'
import { createAlbum, createPage, ensureTag, storeImage, uid, STATES, setState, stateOf, type State } from './lib/ops'
import { matchRank, normalize } from './lib/text'

export const fail = (e: unknown) => alert(e instanceof Error ? e.message : String(e))

/** Texto con las palabras buscadas señaladas. */
export const Marked = ({ parts }: { parts: { t: string; hit: boolean }[] }) => <>{parts.map((p, i) => (p.hit ? <mark key={i}>{p.t}</mark> : p.t))}</>

const STATE_ICON = { pendiente: Circle, proceso: CircleDot, completada: CircleCheck }
export function Status({ page }: { page: Pick<Page, 'done' | 'doing'> }) {
  const s = stateOf(page), I = STATE_ICON[s]
  return <span className={`status ${s}`}><I />{STATES.find(([k]) => k === s)![1]}</span>
}
/** Estado de la página, que se cambia en el sitio. */
export function StatePick({ page }: { page: Page }) {
  const s = stateOf(page), I = STATE_ICON[s]
  return <label className={`status state ${s}`} title="Cambiar el estado"><I /><select value={s} aria-label="Estado de la página" onChange={(e) => setState(page.id, e.target.value as State)}>{STATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
}

/** Contador de páginas completadas, con enlace a las que faltan. */
export const Progress = ({ done, total, to }: { done: number; total: number; to: string }) => <span className="progress"><progress value={done} max={total} aria-label="Páginas completadas" /><strong>{done} de {total}</strong> {total === 1 ? 'completada' : 'completadas'}
  {done < total && <Link to={to}>Ver las que faltan</Link>}</span>

export function FavButton({ on, onChange }: { on: boolean; onChange: (on: boolean) => unknown }) {
  return <button className={on ? 'icon fav on' : 'icon fav'} aria-pressed={on} aria-label={on ? 'Quitar de favoritos' : 'Añadir a favoritos'} title={on ? 'Quitar de favoritos' : 'Añadir a favoritos'} onClick={() => onChange(!on)}><Star /></button>
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
    // showModal() enfoca el primer botón; interesa el primer campo de texto.
    ref.current?.querySelector<HTMLElement>('input:not([type=file], [type=color], [type=checkbox]), textarea')?.focus()
  }, [])
  return (
    <dialog ref={ref} className={wide ? 'modal wide' : 'modal'} aria-label={title} onClose={onClose}
      onMouseDown={(e) => { if (e.target === ref.current) ref.current?.close() }}>
      <div className="modal-in">
        <header><h2>{title}</h2><button type="button" className="icon" aria-label="Cerrar" onClick={() => ref.current?.close()}><X /></button></header>
        {children}
      </div>
    </dialog>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

export function Colors({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="colors" role="group" aria-label="Color">
      {COLORS.map((c) => <button type="button" key={c} style={{ background: c }} aria-label={`Color ${c}`} aria-pressed={c === value} onClick={() => onChange(c)} />)}
      <input type="color" value={value} aria-label="Otro color" onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

/** Imagen guardada o, si no hay, un icono con el color del elemento. */
export function Cover({ imageId, color, album }: { imageId?: string; color: string; album?: boolean }) {
  const url = useImage(imageId, 240)
  return (
    <div className="cover" aria-hidden>
      {url ? <img src={url} alt="" loading="lazy" /> : album ? <Folder color={color} /> : <FileText color={color} />}
    </div>
  )
}

export function ImageInput({ value, onChange }: { value?: string; onChange: (id?: string) => void }) {
  const url = useImage(value, 160)
  return (
    <div className="row">
      {url && <img src={url} alt="" className="thumb" />}
      <label className="btn">{value ? 'Cambiar imagen' : 'Elegir imagen'}
        <input type="file" accept="image/*" hidden onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) try { onChange(await storeImage(f)) } catch (err) { fail(err) }
        }} />
      </label>
      {value && <button type="button" className="btn ghost" onClick={() => onChange(undefined)}>Quitar</button>}
    </div>
  )
}

/** Lleva contenido propio de cada sección al menú lateral. */
export function Side({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useEffect(() => setSlot(document.getElementById('side-slot')), [])
  return slot && createPortal(children, slot)
}

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) =>
  <div className="empty"><h2>{title}</h2>{children}</div>

/** Selector de páginas o álbumes existentes, con opción de crear uno nuevo. */
export function Picker({ title, kinds, exclude, onPick, onClose }: {
  title: string; kinds: Kind[]; exclude?: Set<string>; onPick: (kind: Kind, id: string, title: string) => unknown; onClose: () => void
}) {
  const [q, setQ] = useState('')
  const pages = usePages(), albums = useAlbums()
  const n = normalize(q.trim())
  const all = [
    ...(kinds.includes('album') ? albums ?? [] : []).map((a) => ({ kind: 'album' as Kind, id: a.id, title: a.title, color: a.color })),
    ...(kinds.includes('page') ? pages ?? [] : []).map((p) => ({ kind: 'page' as Kind, id: p.id, title: p.title, color: p.color })),
  ].filter((x) => !exclude?.has(x.id) && normalize(x.title).includes(n)).sort((a, b) => matchRank(a.title, q) - matchRank(b.title, q) || compare(a.title, b.title))
  const pick = async (kind: Kind, id: string, t: string) => { try { await onPick(kind, id, t); onClose() } catch (e) { fail(e) } }
  const make = async (kind: Kind) => pick(kind, kind === 'page' ? await createPage({ title: q.trim() }) : await createAlbum({ title: q.trim() }), q.trim())
  return (
    <Modal title={title} onClose={onClose}>
      <input autoFocus type="search" placeholder="Buscar o escribir un nombre nuevo" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && all[0]) { e.preventDefault(); pick(all[0].kind, all[0].id, all[0].title) } }} />
      <ul className="list pick">
        {all.slice(0, 40).map((x) => (
          <li key={x.kind + x.id}><button type="button" onClick={() => pick(x.kind, x.id, x.title)}>
            {x.kind === 'album' ? <Folder color={x.color} /> : <FileText color={x.color} />}{x.title || 'Sin título'}
          </button></li>
        ))}
        {all.length > 40 && <li className="muted">{all.length - 40} más. Escribe para acotar la lista.</li>}
      </ul>
      {q.trim() && <div className="row">{kinds.map((k) => <button type="button" key={k} className="btn" onClick={() => make(k)}><Plus />Crear {k === 'page' ? 'página' : 'álbum'} «{q.trim()}»</button>)}</div>}
    </Modal>
  )
}

export function TagInput({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const tags = useTags() ?? []
  const [text, setText] = useState('')
  const list = useId()
  const add = async () => {
    if (!text.trim()) return
    const id = await ensureTag(text)
    setText('')
    if (!value.includes(id)) onChange([...value, id])
  }
  return (
    <div className="tags">
      {tags.filter((t) => value.includes(t.id)).map((t) => (
        <span key={t.id} className="tag" style={{ '--c': t.color } as React.CSSProperties}>{t.name}
          <button type="button" aria-label={`Quitar ${t.name}`} onClick={() => onChange(value.filter((i) => i !== t.id))}><X /></button></span>
      ))}
      <form onSubmit={(e) => { e.preventDefault(); add() }}>
        <input value={text} list={list} placeholder="Añadir etiqueta" aria-label="Añadir etiqueta" onChange={(e) => setText(e.target.value)} onBlur={add} />
        <datalist id={list}>{tags.filter((t) => !value.includes(t.id)).map((t) => <option key={t.id} value={t.name} />)}</datalist>
      </form>
    </div>
  )
}

export function AlbumSelect({ value, onChange, empty = 'Todos los álbumes' }: { value: string; onChange: (id: string) => void; empty?: string }) {
  const albums = useAlbums(), placements = usePlacements()
  const tree = albumTree(albums ?? [], placements ?? [])
  return (
    <select value={value} aria-label="Álbum" onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {tree.map((n) => <option key={n.path.join('/')} value={n.album.id}>{'\u2003'.repeat(n.depth)}{n.album.title || 'Sin título'}</option>)}
    </select>
  )
}

export function FilterFields({ value, onChange, tagsOnly }: { value: Filter; onChange: (f: Filter) => void; tagsOnly?: boolean }) {
  const tags = useTags() ?? []
  return (
    <>
      {!tagsOnly && <AlbumSelect value={value.albumId} onChange={(albumId) => onChange({ ...value, albumId })} />}
      <select value="" aria-label="Filtrar por etiqueta" onChange={(e) => e.target.value && onChange({ ...value, tagIds: [...value.tagIds, e.target.value] })}>
        <option value="">{value.tagIds.length ? 'Otra etiqueta' : 'Todas las etiquetas'}</option>
        {tags.filter((t) => !value.tagIds.includes(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      {tags.filter((t) => value.tagIds.includes(t.id)).map((t) => (
        <span key={t.id} className="tag" style={{ '--c': t.color } as React.CSSProperties}>{t.name}
          <button type="button" aria-label={`Quitar filtro ${t.name}`} onClick={() => onChange({ ...value, tagIds: value.tagIds.filter((i) => i !== t.id) })}><X /></button></span>
      ))}
    </>
  )
}

export function SavedViews<T>({ section, current, onApply }: { section: SavedView['section']; current: () => T; onApply: (c: T) => void }) {
  const views = useLiveQuery(() => db.views.where('section').equals(section).sortBy('createdAt'), [section]) ?? []
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}><Bookmark />Vistas{views.length ? ` (${views.length})` : ''}</button>
      {open && (
        <Modal title="Vistas guardadas" onClose={() => setOpen(false)}>
          <ul className="list">
            {views.map((v) => (
              <li key={v.id}>
                <button type="button" className="grow" onClick={() => { onApply(v.config as T); setOpen(false) }}><Bookmark />{v.name}</button>
                <button type="button" className="icon" aria-label={`Eliminar vista ${v.name}`} onClick={() => confirm(`¿Eliminar la vista «${v.name}»?`) && db.views.delete(v.id)}><Trash2 /></button>
              </li>
            ))}
            {!views.length && <li className="muted">Guarda la combinación actual de filtros para recuperarla después.</li>}
          </ul>
          <form className="row" onSubmit={async (e) => {
            e.preventDefault()
            if (!name.trim()) return
            await db.views.add({ id: uid(), section, name: name.trim(), config: current(), createdAt: Date.now() })
            setName('')
          }}>
            <input className="grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre de la vista actual" aria-label="Nombre de la vista" />
            <button className="btn primary">Guardar vista</button>
          </form>
        </Modal>
      )}
    </>
  )
}

/** Campo de texto que guarda al escribir sin perder la posición del cursor. */
export function LiveText({ value, onSave, area, ...rest }: { value: string; onSave: (v: string) => unknown; area?: boolean; placeholder?: string; className?: string; 'aria-label': string }) {
  const [text, setText] = useState(value)
  const dirty = useRef(false)
  const save = useRef(onSave)
  save.current = onSave
  const latest = useRef(text)
  latest.current = text
  const debounced = useDebounced(text, 350)
  const flush = () => { if (dirty.current) { dirty.current = false; save.current(latest.current) } }
  useEffect(flush, [debounced])
  useEffect(() => { if (!dirty.current) setText(value) }, [value])
  useEffect(() => flush, [])
  const props = { ...rest, value: text, onBlur: flush, onChange: (e: { target: { value: string } }) => { dirty.current = true; setText(e.target.value) } }
  return area ? <textarea rows={2} {...props} /> : <input {...props} />
}
