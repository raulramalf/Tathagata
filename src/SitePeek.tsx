import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BookmarkPlus, ExternalLink, X } from 'lucide-react'
import { COLORS } from './db'
import { createPage, linkPlace, savePlace, storeImage, uid } from './lib/ops'
import { summary, type Guest, type Summary } from './lib/sites'
import { fail } from './ui'

/** Guarda el resumen como página propia, con su procedencia, y la asocia a un punto del mapa. */
async function keep(x: Guest, s: Summary) {
  let coverId: string | undefined
  if (s.image) try {
    const blob = await (await fetch(s.image)).blob()
    coverId = await storeImage(new File([blob], `${s.title}.jpg`, { type: blob.type }))
  } catch { /* sin imagen también es útil */ }
  const t = (text: string, href?: string) => ({ type: 'text', text, ...(href && { marks: [{ type: 'link', attrs: { href } }] }) })
  const page = await createPage({ title: s.title, subtitle: s.description ? s.description[0].toUpperCase() + s.description.slice(1) : '', coverId }, undefined, { type: 'doc', content: [
    ...s.text.split(/\n+/).filter(Boolean).map((p) => ({ type: 'paragraph', content: [t(p)] })),
    { type: 'heading', attrs: { level: 2 }, content: [t('Fuente')] },
    { type: 'paragraph', content: [t('Texto: '), t(`«${s.title}», Wikipedia`, s.url), t(', licencia CC BY-SA 4.0.'), ...(coverId && s.file ? [t(' Imagen: '), t('autoría y licencia en Wikimedia Commons', s.file), t('.')] : [])] },
  ] })
  const id = uid()
  await savePlace({ id, name: s.title, description: '', color: COLORS[1], scale: 'edificio', countries: [], rings: [], point: x.point })
  await linkPlace(id, 'page', page)
  return page
}

export function SitePeek({ site, onClose }: { site: Guest; onClose: () => void }) {
  const nav = useNavigate()
  const [data, setData] = useState<Summary | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    summary(site.wiki!).then((s) => live && setData(s)).catch((e) => live && setError(e instanceof TypeError ? 'Hace falta conexión para ver este artículo.' : e.message))
    return () => { live = false }
  }, [site.wiki])
  return (
    <aside className="peek" aria-label="Vista previa del sitio">
      <div className="peek-bar"><span className="muted grow">Wikipedia</span><button className="icon" aria-label="Cerrar vista previa" onClick={onClose}><X /></button></div>
      {data?.image && <img className="peek-cover" src={data.image} alt="" onError={(e) => { e.currentTarget.hidden = true }} />}
      <div className="peek-text">
        <h2>{data?.title ?? site.name}</h2>
        {data?.description && <p className="muted">{data.description}</p>}
        {data ? data.text.split(/\n+/).filter(Boolean).map((p, i) => <p key={i}>{p}</p>) : <p className="muted">{error || 'Cargando…'}</p>}
        {data && <p className="muted small">Texto de Wikipedia, CC BY-SA 4.0. <a href={data.url} target="_blank" rel="noreferrer">Artículo original <ExternalLink size={13} /></a></p>}
      </div>
      {data && <div className="peek-go"><button className="btn primary" disabled={busy} onClick={() => { setBusy(true); keep(site, data).then((id) => nav(`/paginas/${id}`)).catch((e) => { setBusy(false); fail(e) }) }}><BookmarkPlus />{busy ? 'Guardando…' : 'Guardar en mi biblioteca'}</button></div>}
    </aside>
  )
}
