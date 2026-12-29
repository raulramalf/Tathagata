import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { JSONContent } from '@tiptap/core'
import { useLiveQuery } from 'dexie-react-hooks'
import { BookOpen, X } from 'lucide-react'
import { db, type PlaceRef } from './db'
import { compare, useImage } from './hooks'
import { plainText } from './lib/text'
import { Editor } from './Editor'

const LENGTH = 1800
/** Comienzo de un artículo: bloques enteros hasta llegar a una longitud cómoda de hojear. */
export function opening(doc: JSONContent, length = LENGTH): { doc: JSONContent; cut: boolean } {
  const all = doc.content ?? [], out: JSONContent[] = []
  let n = 0
  for (const b of all) {
    if (n >= length) break
    out.push(b)
    n += plainText(b).length + (b.type === 'paragraph' ? 0 : 60)
  }
  while (out.length > 1 && out.length < all.length && out[out.length - 1].type === 'heading') out.pop()
  return { doc: { type: 'doc', content: out }, cut: out.length < all.length }
}

/** Artículos de un lugar: sus páginas y, después, las de sus álbumes. */
export function usePlacePages(refs: PlaceRef[]) {
  const key = refs.map((r) => r.id).sort().join()
  const found = useLiveQuery(async () => {
    const own = refs.filter((r) => r.kind === 'page').map((r) => r.refId)
    const inside = await db.placements.where('parentId').anyOf(refs.filter((r) => r.kind === 'album').map((r) => r.refId)).filter((x) => x.kind === 'page').sortBy('order')
    const get = async (ids: string[]) => (await db.pages.bulkGet(ids)).filter((p) => !!p)
    const first = (await get([...new Set(own)])).sort((a, b) => compare(a.title, b.title))
    return { key, pages: [...first, ...await get([...new Set(inside.map((x) => x.refId))].filter((id) => !own.includes(id)).slice(0, 30))] }
  }, [key])
  return found?.key === key ? found.pages : []
}

export function PagePeek({ pages, onClose }: { pages: { id: string; title: string }[]; onClose: () => void }) {
  const [chosen, setChosen] = useState('')
  const id = pages.some((p) => p.id === chosen) ? chosen : pages[0].id
  const data = useLiveQuery(async () => ({ id, page: await db.pages.get(id), content: await db.contents.get(id) }), [id])
  const page = data?.id === id ? data.page : undefined
  const cover = useImage(page?.coverId)
  const start = page && data?.content && opening(data.content.doc)
  useEffect(() => { document.querySelector('.peek')?.scrollTo(0, 0) }, [id])
  return (
    <aside className="peek" aria-label="Vista previa del artículo">
      <div className="peek-bar">
        {pages.length > 1 ? <select value={id} aria-label="Artículos de este lugar" onChange={(e) => setChosen(e.target.value)}>{pages.map((p) => <option key={p.id} value={p.id}>{p.title || 'Sin título'}</option>)}</select> : <span className="muted grow">Vista previa</span>}
        <button className="icon" aria-label="Cerrar vista previa" onClick={onClose}><X /></button>
      </div>
      {page && <>
        {cover && <img className="peek-cover" src={cover} alt="" />}
        <div className="peek-text" style={{ '--accent': page.color } as React.CSSProperties}>
          <h2><Link to={`/paginas/${id}`}>{page.title || 'Sin título'}</Link></h2>
          {page.subtitle && <p className="muted">{page.subtitle}</p>}
          {page.fields.length > 0 && <dl className="facts">{page.fields.slice(0, 6).map((f, i) => <div key={i}><dt>{f.name}</dt><dd>{f.value}</dd></div>)}</dl>}
          {start && (page.excerpt || start.cut ? <div className={start.cut ? 'peek-doc cut' : 'peek-doc'}><Editor key={`${id}-${page.updatedAt}`} doc={start.doc} editable={false} onSave={() => {}} onEdit={() => {}} /></div>
            : <p className="muted">Esta página todavía no tiene texto.</p>)}
        </div>
        <div className="peek-go"><Link className="btn primary" to={`/paginas/${id}`}><BookOpen />Leer la página completa</Link></div>
      </>}
    </aside>
  )
}
