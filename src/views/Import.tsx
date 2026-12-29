import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { FileUp, Search } from 'lucide-react'
import { DOC_TYPES, importFiles } from '../lib/importers'
import { findArticles, importArticle, type Found } from '../lib/wikipedia'
import { AlbumSelect, Field, fail } from '../ui'

const offline = (e: unknown) => fail(e instanceof TypeError ? new Error(navigator.onLine ? 'Wikipedia no responde ahora mismo. Suele ser un límite de peticiones: espera un minuto y vuelve a intentarlo.' : 'Hace falta conexión para consultar Wikipedia.') : e)
export function Import() {
  const nav = useNavigate(), [params] = useSearchParams()
  const [album, setAlbum] = useState(params.get('album') ?? '')
  const [q, setQ] = useState(params.get('q') ?? '')
  const [list, setList] = useState<Found[] | null>(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const find = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!q.trim()) return
    setBusy('Buscando…'); setMsg('')
    try { setList(await findArticles(q.trim())) } catch (err) { offline(err) } finally { setBusy('') }
  }
  const take = async (title: string) => {
    try { const { id } = await importArticle(title, setBusy, album || undefined); nav(`/paginas/${id}`) } catch (err) { offline(err); setBusy('') }
  }
  const files = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = [...(e.target.files ?? [])]
    e.target.value = ''
    if (!f.length) return
    setBusy('Importando…'); setMsg('')
    try {
      const { ids, skipped } = await importFiles(f, album || undefined)
      if (ids.length === 1 && !skipped.length) return nav(`/paginas/${ids[0]}`)
      setMsg(`${ids.length === 1 ? 'Se ha creado 1 página' : `Se han creado ${ids.length} páginas`}.${skipped.length ? ` No se han podido leer: ${skipped.join(', ')}.` : ''}`)
    } catch (err) { fail(err) } finally { setBusy('') }
  }
  return (
    <main className="page narrow">
      <header className="head"><h1>Traer contenido</h1></header>
      <Field label="Guardar en el álbum (opcional)"><AlbumSelect value={album} empty="Ninguno" onChange={setAlbum} /></Field>
      <section className="set"><h2>De Wikipedia</h2>
        <p>Crea una página con el artículo entero: texto, tablas, imágenes, datos y su procedencia.</p>
        <form className="row wide" onSubmit={find}><input className="grow" type="search" value={q} placeholder="Por ejemplo: Templo de Karnak" aria-label="Artículo de Wikipedia" onChange={(e) => setQ(e.target.value)} /><button className="btn primary" disabled={!!busy}><Search />Buscar</button></form>
        {list && <ul className="list found">{list.map((x) => <li key={x.title}>{x.thumb ? <img src={x.thumb} alt="" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} /> : <i />}<span className="grow"><strong>{x.title}</strong><small className="muted">{x.note}</small></span><button className="btn" disabled={!!busy} onClick={() => take(x.title)}>Traer</button></li>)}
          {!list.length && <li className="muted">No hay ningún artículo con ese nombre. Prueba con otras palabras.</li>}</ul>}
      </section>
      <section className="set"><h2>De tus archivos</h2>
        <p>Word (.docx), Markdown (.md) o texto. Se crea una página por archivo. Si tus Markdown llevan imágenes, selecciónalas a la vez.</p>
        <label className="btn"><FileUp />Elegir archivos<input type="file" hidden multiple accept={`${DOC_TYPES},image/*`} disabled={!!busy} onChange={files} /></label>
      </section>
      <p role="status">{busy || msg}</p>
    </main>
  )
}
