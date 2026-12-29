import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import type { JSONContent } from '@tiptap/core'
import { useLiveQuery } from 'dexie-react-hooks'
import { BookOpen, X } from 'lucide-react'
import { db } from './db'
import { useImage } from './hooks'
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

export function PagePeek({ id, pages, onPick, onClose }: { id: string; pages: { id: string; title: string }[]; onPick: (id: string) => void; onClose: () => void }) {
  const data = useLiveQuery(async () => ({ id, page: await db.pages.get(id), content: await db.contents.get(id) }), [id])
  const page = data?.id === id ? data.page : undefined
  const cover = useImage(page?.coverId), facts = page?.fields.filter((f) => f.value.trim()) ?? []
  const start = page && data?.content && opening(data.content.doc)
  useEffect(() => { document.querySelector('.peek')?.scrollTo(0, 0) }, [id])
  return (
    <aside className="peek" aria-label="Vista previa del artículo">
      <div className="peek-bar">
        {pages.length > 1 ? <select value={id} aria-label="Artículos de este lugar" onChange={(e) => onPick(e.target.value)}>{pages.map((p) => <option key={p.id} value={p.id}>{p.title || 'Sin título'}</option>)}</select> : <span className="muted grow">Vista previa</span>}
        <button className="icon" aria-label="Cerrar vista previa" onClick={onClose}><X /></button>
      </div>
      {page && <>
        {cover && <img className="peek-cover" src={cover} alt="" />}
        <div className="peek-text" style={{ '--accent': page.color } as React.CSSProperties}>
          <h2><Link to={`/paginas/${id}`}>{page.title || 'Sin título'}</Link></h2>
          {page.subtitle && <p className="muted">{page.subtitle}</p>}
          {facts.length > 0 && <dl className="facts">{facts.slice(0, 6).map((f, i) => <div key={i}><dt>{f.name}</dt><dd>{f.value}</dd></div>)}</dl>}
          {start && (page.excerpt || start.cut ? <div className={start.cut ? 'peek-doc cut' : 'peek-doc'}><Editor key={`${id}-${page.updatedAt}`} doc={start.doc} editable={false} onSave={() => {}} onEdit={() => {}} /></div>
            : <p className="muted">Esta página todavía no tiene texto.</p>)}
        </div>
        <div className="peek-go"><Link className="btn primary" to={`/paginas/${id}`}><BookOpen />Leer la página completa</Link></div>
      </>}
    </aside>
  )
}
