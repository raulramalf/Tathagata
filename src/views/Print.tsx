import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, Printer } from 'lucide-react'
import type { JSONContent } from '@tiptap/core'
import { db, type Album, type Page } from '../db'
import { useImage } from '../hooks'
import { Reader } from '../Editor'
import { Empty } from '../ui'
import { albumContents } from '../lib/contents'

interface Book { album?: Album; parts: { albumId: string; title: string; pages: { page: Page; doc: JSONContent }[] }[] }
function Sheet({ page, doc }: { page: Page; doc: JSONContent }) {
  const cover = useImage(page.coverId)
  const facts = [...(page.when ? [{ name: 'Época', value: page.when.text }] : []), ...page.fields.filter((f) => f.value.trim())]
  return (
    <article className="leaf">
      <h1>{page.title || 'Sin título'}</h1>{page.subtitle && <p className="sub">{page.subtitle}</p>}
      {(cover || facts.length > 0) && <aside>{cover && <img src={cover} alt="" />}{facts.length > 0 && <dl className="facts">{facts.map((f, i) => <div key={i}><dt>{f.name}</dt><dd>{f.value}</dd></div>)}</dl>}</aside>}
      <Reader doc={doc} />
      {page.notes?.trim() && <div className="leaf-notes">{page.notes.trim().split(/\n\s*\n/).map((x, i) => <p key={i}>{x}</p>)}</div>}
    </article>
  )
}

/** Vista lista para imprimir o guardar como PDF: una página, o un álbum entero con portada e índice. */
export function Print() {
  const { kind = '', id = '' } = useParams(), nav = useNavigate(), box = useRef<HTMLElement>(null)
  const [ready, setReady] = useState(false)
  const book = useLiveQuery(async (): Promise<Book> => {
    const load = async (ids: string[]) => { const [p, c] = await Promise.all([db.pages.bulkGet(ids), db.contents.bulkGet(ids)]); return p.flatMap((page, i) => (page && c[i] ? [{ page, doc: c[i]!.doc }] : [])) }
    if (kind === 'pagina') return { parts: [{ albumId: '', title: '', pages: await load([id]) }] }
    const { album, parts } = await albumContents(id)
    return { album, parts: await Promise.all(parts.map(async (p) => ({ ...p, pages: await load(p.pages) }))) }
  }, [kind, id])
  const cover = useImage(book?.album?.coverId)
  const all = book?.parts.flatMap((p) => p.pages) ?? [], name = book?.album?.title || all[0]?.page.title || 'Sin título'
  // El título de la pestaña es el nombre que el navegador propone para el PDF.
  useEffect(() => { document.title = name; return () => { document.title = 'Tathagata' } }, [name])
  // Se espera a que carguen las imágenes: las que falten al imprimir saldrían en blanco.
  useEffect(() => {
    if (!book) return
    let live = true, calm = 0
    const t = setInterval(() => {
      const list = [...box.current?.querySelectorAll('img') ?? []]
      calm = list.every((x) => x.complete) ? calm + 1 : 0
      if (live && calm >= 3) { setReady(true); clearInterval(t) }
    }, 200)
    return () => { live = false; clearInterval(t) }
  }, [book])
  if (!book) return null
  if (!all.length) return <main className="page"><Empty title="No hay páginas que imprimir"><button className="btn" onClick={() => nav(-1)}>Volver</button></Empty></main>
  return (
    <main className="page print" ref={box}>
      <div className="print-bar"><button className="btn" onClick={() => nav(-1)}><ArrowLeft />Volver</button>
        <button className="btn primary" disabled={!ready} onClick={() => print()}><Printer />{ready ? 'Imprimir o guardar en PDF' : 'Preparando…'}</button>
        <span className="muted">En la ventana que se abre, elige «Guardar como PDF» como destino.</span></div>
      <div className="tome">
        {book.album && <>
          <section className="tome-cover"><h1>{name}</h1>{book.album.description && <p>{book.album.description}</p>}{cover && <img src={cover} alt="" />}</section>
          <section className="tome-index"><h2>Índice</h2>{book.parts.map((p) => <div key={p.albumId}>{p.albumId !== id && <h3>{p.title}</h3>}<ul>{p.pages.map(({ page }) => <li key={page.id}>{page.title || 'Sin título'}</li>)}</ul></div>)}</section>
        </>}
        {book.parts.map((p) => <div key={p.albumId}>{book.album && p.albumId !== id && p.pages.length > 0 && <h2 className="tome-part">{p.title}</h2>}{p.pages.map((x) => <Sheet key={x.page.id} {...x} />)}</div>)}
      </div>
    </main>
  )
}
