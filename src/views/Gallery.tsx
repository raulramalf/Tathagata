import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { compare, imageUrl, useImage } from '../hooks'
import { albumContents } from '../lib/contents'
import { walk } from '../lib/text'
import { Lightbox, type Shot } from '../Lightbox'
import { AlbumSelect, Empty } from '../ui'

interface Pic { key: string; imageId: string; text: string; pageId: string; page: string }
const STEP = 40

/** Imágenes de las páginas, cada una una vez por página: la principal y las del texto. */
async function pictures(albumId: string): Promise<Pic[]> {
  const ids = albumId ? (await albumContents(albumId)).parts.flatMap((p) => p.pages) : (await db.pages.toArray()).sort((a, b) => compare(a.title, b.title)).map((p) => p.id)
  const [pages, contents] = await Promise.all([db.pages.bulkGet(ids), db.contents.bulkGet(ids)])
  return pages.flatMap((p, i) => {
    if (!p) return []
    const own = new Map<string, string>()
    if (p.coverId) own.set(p.coverId, '')
    walk(contents[i]?.doc, (n) => { if (n.type === 'storedImage' && n.attrs?.imageId) own.set(n.attrs.imageId, n.attrs.alt || own.get(n.attrs.imageId) || '') })
    return [...own].map(([imageId, text]) => ({ key: `${p.id}${imageId}`, imageId, text, pageId: p.id, page: p.title || 'Sin título' }))
  })
}

function Tile({ pic, onOpen }: { pic: Pic; onOpen: () => void }) {
  const url = useImage(pic.imageId, 240)
  return <button className="tile" onClick={onOpen} aria-label={`Ampliar: ${pic.text || pic.page}`}>{url && <img src={url} alt="" loading="lazy" />}<span>{pic.page}</span></button>
}

export function Gallery() {
  const [params, setParams] = useSearchParams(), albumId = params.get('album') ?? ''
  const pics = useLiveQuery(() => pictures(albumId), [albumId]), [count, setCount] = useState(STEP), [at, setAt] = useState(-1)
  const [src, setSrc] = useState('')
  useEffect(() => { setCount(STEP); setAt(-1) }, [albumId])
  const pic = pics?.[at]
  useEffect(() => { let live = true; if (pic) imageUrl(pic.imageId).then((u) => live && setSrc(u ?? '')); return () => { live = false } }, [pic?.key])
  if (!pics) return null
  const shots = pics.map((x, i): Shot => ({ src: i === at ? src : '', text: x.text, from: x.page, to: `/paginas/${x.pageId}` }))
  return (
    <main className="page">
      <header className="head"><h1>Galería</h1><div className="gallery-pick"><AlbumSelect value={albumId} onChange={(v) => setParams(v ? { album: v } : {}, { replace: true })} /></div></header>
      {pics.length ? <p className="muted">{pics.length === 1 ? '1 imagen' : `${pics.length} imágenes`}</p> : <Empty title="Todavía no hay imágenes"><p>Aquí aparecerán las imágenes principales y las que insertes en el texto de tus páginas.</p></Empty>}
      <div className="tiles">{pics.slice(0, count).map((x, i) => <Tile key={x.key} pic={x} onOpen={() => setAt(i)} />)}</div>
      {pics.length > count && <button className="btn more" onClick={() => setCount(count + STEP)}>Mostrar {Math.min(STEP, pics.length - count)} más</button>}
      {pic && src && <Lightbox shots={shots} index={at} onIndex={setAt} onClose={() => { setAt(-1); setSrc('') }} />}
    </main>
  )
}
