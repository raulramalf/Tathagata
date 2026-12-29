import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight, Maximize, Minimize, X } from 'lucide-react'
import { db } from '../db'
import { useImage } from '../hooks'
import { descendantAlbums } from '../lib/ops'
import { pageSlides, type Slide } from '../lib/slides'

/** Páginas de un álbum en su orden, subálbumes incluidos y sin repetir ninguna. */
export async function albumContents(id: string) {
  const placements = (await db.placements.toArray()).sort((a, b) => a.order - b.order), inside = descendantAlbums(id, placements)
  const albums = new Map((await db.albums.bulkGet([...inside])).flatMap((a) => (a ? [[a.id, a]] : []))), seen = new Set<string>()
  const out: { albumId: string; title: string; pages: string[] }[] = []
  const visit = (a: string) => {
    if (seen.has(a) || !albums.has(a)) return
    seen.add(a)
    const pages = placements.filter((p) => p.parentId === a && p.kind === 'page' && !seen.has(p.refId)).map((p) => p.refId)
    pages.forEach((p) => seen.add(p))
    out.push({ albumId: a, title: albums.get(a)!.title || 'Sin título', pages })
    placements.filter((p) => p.parentId === a && p.kind === 'album').forEach((p) => visit(p.refId))
  }
  visit(id)
  return { album: albums.get(id), parts: out }
}

export function Present() {
  const { kind = '', id = '' } = useParams(), nav = useNavigate(), [params, setParams] = useSearchParams()
  const sections = params.has('apartados') || kind === 'pagina', box = useRef<HTMLDivElement>(null)
  const [i, setI] = useState(0), [full, setFull] = useState(false), touch = useRef<[number, number] | null>(null)
  const slides = useLiveQuery(async (): Promise<Slide[]> => {
    const make = async (ids: string[]) => { const [p, c] = await Promise.all([db.pages.bulkGet(ids), db.contents.bulkGet(ids)]); return p.flatMap((x, j) => (x ? pageSlides(x, c[j]?.doc, sections) : [])) }
    if (kind === 'pagina') return make([id])
    const { album, parts } = await albumContents(id)
    if (!album) return []
    const out: Slide[] = [{ key: id, title: album.title || 'Sin título', sub: '', text: album.description ? [album.description] : [], imageId: album.coverId, color: album.color }]
    for (const p of parts) { if (p.albumId !== id && p.pages.length) out.push({ key: p.albumId, title: p.title, sub: '', text: [], color: album.color }); out.push(...await make(p.pages)) }
    return out
  }, [kind, id, sections])
  const n = slides?.length ?? 0, at = Math.min(i, Math.max(0, n - 1)), s = slides?.[at], url = useImage(s?.imageId)
  const go = (d: number) => setI(Math.max(0, Math.min(n - 1, at + d)))
  const close = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); if (history.length > 1) nav(-1); else nav('/') }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key) || (e.key === ' ' && !(e.target as HTMLElement).closest?.('button'))) { e.preventDefault(); go(1) }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); go(-1) }
      else if (e.key === 'Home') setI(0); else if (e.key === 'End') setI(n - 1)
      else if (e.key === 'Escape' && !document.fullscreenElement) close()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f) }, [])
  if (!slides) return null
  return (
    <div className="present" ref={box} role="region" aria-label="Presentación" style={{ '--c': s?.color } as React.CSSProperties}
      onPointerDown={(e) => { touch.current = e.pointerType === 'mouse' ? null : [e.clientX, e.clientY] }}
      onPointerUp={(e) => { const t = touch.current; touch.current = null; if (!t) return; const dx = e.clientX - t[0]; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - t[1]) * 1.5) go(dx < 0 ? 1 : -1) }}>
      {s ? <div className={`slide${s.imageId ? ' pic' : ''}${!s.text.length ? ' solo' : ''}`} key={s.key} aria-live="polite">
        {s.imageId && <div className="slide-img">{url && <img src={url} alt="" />}</div>}
        <div className="slide-text">{s.sub && <p className="slide-sub">{s.sub}</p>}<h1>{s.title}</h1>{s.text.map((t, j) => <p key={j}>{t}</p>)}</div>
      </div> : <div className="slide solo"><div className="slide-text"><h1>No hay nada que presentar</h1></div></div>}
      <div className="present-bar">
        {kind === 'album' && <label className="check"><input type="checkbox" checked={sections} onChange={(e) => { setI(0); setParams(e.target.checked ? { apartados: '' } : {}, { replace: true }) }} />Con apartados</label>}
        <i className="grow" />
        <button className="icon" aria-label="Anterior" disabled={!at} onClick={() => go(-1)}><ChevronLeft /></button><span>{n ? at + 1 : 0}/{n}</span><button className="icon" aria-label="Siguiente" disabled={at >= n - 1} onClick={() => go(1)}><ChevronRight /></button>
        <i className="grow" />
        {document.fullscreenEnabled && <button className="icon" aria-label={full ? 'Salir de pantalla completa' : 'Pantalla completa'} title={full ? 'Salir de pantalla completa' : 'Pantalla completa'} onClick={() => (full ? document.exitFullscreen() : box.current!.requestFullscreen()).catch(() => {})}>{full ? <Minimize /> : <Maximize />}</button>}
        <button className="icon" aria-label="Cerrar presentación" title="Cerrar" onClick={close}><X /></button>
      </div>
      <div className="present-line" style={{ width: `${n > 1 ? (at / (n - 1)) * 100 : 100}%` }} />
    </div>
  )
}
