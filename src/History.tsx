import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { RotateCcw } from 'lucide-react'
import { Reader } from './Editor'
import type { Page } from './db'
import { restoreVersion, versionsOf, wordCount } from './lib/safety'
import { Modal, fail } from './ui'

const moment = (t: number) => new Date(t).toLocaleString('es', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', ...(new Date(t).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) })
export function History({ page, onClose, onRestore }: { page: Page; onClose: () => void; onRestore: () => void }) {
  const list = useLiveQuery(() => versionsOf(page.id), [page.id])
  const [id, setId] = useState('')
  if (!list) return null
  const v = list.find((x) => x.id === id) ?? list[0]
  return (
    <Modal title="Versiones anteriores" wide onClose={onClose}>
      {!v ? <p>Todavía no hay versiones anteriores. Se guarda una cada vez que empiezas a hacer cambios, como mucho cada diez minutos.</p> : <>
        <div className="versions"><select value={v.id} aria-label="Versión" onChange={(e) => setId(e.target.value)}>{list.map((x) => <option key={x.id} value={x.id}>{moment(x.at)} · {wordCount(x)} palabras</option>)}</select>
          <button className="btn primary" onClick={() => restoreVersion(v).then(onRestore).catch(fail)}><RotateCcw />Volver a esta versión</button></div>
        <p className="muted">La página actual también quedará guardada en esta lista.</p>
        <div className="version-doc"><h2>{v.page.title || 'Sin título'}</h2>{v.page.subtitle && <p className="muted">{v.page.subtitle}</p>}<Reader key={v.id} doc={v.doc} /></div></>}
    </Modal>
  )
}
