import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Minus, Plus } from 'lucide-react'
import type { Page } from '../db'
import { NO_FILTER, compare, pageFilter, usePages, usePlacements, type Filter } from '../hooks'
import { updatePage } from '../lib/ops'
import { axis, lanes, parseWhen, yearLabel } from '../lib/when'
import { Empty, FilterFields } from '../ui'

const ROW = 38, HEAD = 38, MAX = 120_000
let memory: Filter = NO_FILTER
const niceStep = (years: number) => { const p = 10 ** Math.floor(Math.log10(years)); return Math.max(1, [1, 2, 5, 10].map((m) => m * p).find((s) => s >= years)!) }

/** Escribe una época y muestra cómo se ha entendido. */
export function WhenInput({ value, onChange, label = 'Fecha o época', hint = true }: { value?: Page['when']; onChange: (w?: Page['when']) => unknown; label?: string; hint?: boolean }) {
  const [text, setText] = useState(value?.text ?? '')
  const typing = useRef(false)
  useEffect(() => { if (!typing.current) setText(value?.text ?? '') }, [value?.text])
  const read = parseWhen(text)
  const save = () => { typing.current = false; if (!text.trim()) { if (value) onChange(undefined) } else if (read && (read.text !== value?.text)) onChange(read) }
  return (
    <div className="field"><input value={text} aria-label={label} placeholder="3150 a. C., siglo VII, 1200-1350…" onChange={(e) => { typing.current = true; setText(e.target.value) }} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save() } }} />
      {text.trim() && (!read ? <small className="danger">No reconozco esa fecha. Prueba con «3150 a. C.» o «siglo VII».</small>
        : hint && <small className="muted">{read.from === read.to ? yearLabel(read.from) : `De ${yearLabel(read.from)} a ${yearLabel(read.to)}`}</small>)}</div>
  )
}

export function Timeline() {
  const pages = usePages(), placements = usePlacements()
  const [filter, setFilter] = useState(memory)
  useEffect(() => { memory = filter }, [filter])
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [zoom, setZoom] = useState(1)
  const hold = useRef<{ year: number; at: number } | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const o = new ResizeObserver(() => setWidth(el.clientWidth))
    o.observe(el)
    return () => o.disconnect()
  }, [!!pages?.length])

  const { dated, undated } = useMemo(() => {
    const list = (pages ?? []).filter(pageFilter(filter, placements ?? []))
    return { dated: list.filter((p) => p.when).sort((a, b) => a.when!.from - b.when!.from), undated: list.filter((p) => !p.when).sort((a, b) => compare(a.title, b.title)) }
  }, [pages, placements, filter])
  const range = useMemo(() => {
    if (!dated.length) return null
    const a = Math.min(...dated.map((p) => axis(p.when!.from))), b = Math.max(...dated.map((p) => axis(p.when!.to))), pad = Math.max(2, (b - a) * 0.04)
    return { a: a - pad, b: b + pad }
  }, [dated])
  const fit = range && width ? (width - 4) / (range.b - range.a) : 0
  const top = range && fit ? Math.max(1, Math.min(MAX / width, 60 / fit)) : 1
  const k = fit * Math.min(zoom, top), total = range ? (range.b - range.a) * k : 0
  const place = useMemo(() => {
    if (!range || !k) return null
    const bars = dated.map((p) => {
      const x = (axis(p.when!.from) - range.a) * k, w = Math.max(8, (axis(p.when!.to) - axis(p.when!.from)) * k)
      const label = Math.min(230, 26 + (p.title || 'Sin título').length * 8)
      // Cerca del borde derecho, el nombre se escribe hacia la izquierda.
      const flip = x + label > total && x + w - label > 0
      return { p, x, w, flip, id: p.id, a: flip ? Math.min(x, x + w - label) : x, b: (flip ? x + w : x + Math.max(w, label)) + 10 }
    })
    return { bars, ...lanes(bars) }
  }, [dated, range, k, total])
  /** Solo se crean las páginas que caen en pantalla, con un margen. */
  const inner = useRef<HTMLDivElement>(null), [win, setWin] = useState([0, 0, 0, 0])
  const look = () => {
    const el = box.current, r = inner.current?.getBoundingClientRect()
    if (!el || !r) return
    const x = Math.floor(el.scrollLeft / 400) * 400, y = Math.floor(-r.top / 400) * 400, next = [x - 400, x + el.clientWidth + 800, y - 400, y + innerHeight + 800]
    setWin((o) => (o.every((v, i) => v === next[i]) ? o : next))
  }
  useEffect(() => { addEventListener('scroll', look, { capture: true, passive: true }); addEventListener('resize', look); return () => { removeEventListener('scroll', look, { capture: true }); removeEventListener('resize', look) } }, [])
  const change = (f: number, px = width / 2) => {
    const el = box.current
    if (!el || !range) return
    hold.current = { year: range.a + (el.scrollLeft + px) / k, at: px }
    setZoom((z) => Math.min(top, Math.max(1, Math.min(z, top) * f)))
  }
  useLayoutEffect(() => { const h = hold.current; if (h && box.current && range) { box.current.scrollLeft = (h.year - range.a) * k - h.at; hold.current = null } look() }, [k, place])
  const zoomBy = useRef(change)
  zoomBy.current = change
  useEffect(() => {
    const el = box.current
    if (!el) return
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomBy.current(Math.exp(-e.deltaY / 300), e.clientX - el.getBoundingClientRect().left) }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [!!pages?.length])
  if (!pages || !placements) return null
  const step = k ? niceStep(95 / k) : 1, ticks: number[] = []
  if (range && k) for (let t = Math.floor(range.a / step) * step; t <= range.b; t += step) { const y = t || 1; if (axis(y) >= range.a && axis(y) <= range.b) ticks.push(y) }
  return (
    <main className="page">
      <header className="head"><h1>Línea del tiempo</h1>
        <div className="row"><button className="icon" aria-label="Alejar" title="Alejar" disabled={zoom <= 1} onClick={() => change(1 / 1.6)}><Minus /></button><button className="icon" aria-label="Acercar" title="Acercar" disabled={zoom >= top} onClick={() => change(1.6)}><Plus /></button></div></header>
      <div className="filters"><FilterFields value={filter} onChange={setFilter} /></div>
      {!pages.length ? <Empty title="Aún no hay páginas"><p>Cuando pongas fecha a tus páginas, aparecerán aquí en orden.</p></Empty> : <>
        <div className="time" ref={box} tabIndex={0} aria-label="Páginas ordenadas por época" hidden={!dated.length}>
          {place && <div className="time-in" ref={inner} style={{ width: total, height: HEAD + place.count * ROW + 14 }}>
            {ticks.filter((t) => { const x = (axis(t) - range!.a) * k; return x > win[0] - 200 && x < win[1] }).map((t) => <span key={t} className="tick" style={{ left: (axis(t) - range!.a) * k }}><b>{yearLabel(t)}</b></span>)}
            {place.bars.filter((b) => { const y = HEAD + place.rows.get(b.id)! * ROW; return b.b > win[0] && b.a < win[1] && y > win[2] && y < win[3] }).map(({ p, x, w, flip }) => (
              <Link key={p.id} to={`/paginas/${p.id}`} className={flip ? 'span flip' : 'span'} title={`${p.title || 'Sin título'} · ${p.when!.text}`} style={{ left: x, width: w, top: HEAD + place.rows.get(p.id)! * ROW + 4, '--c': p.color } as React.CSSProperties}><span>{p.title || 'Sin título'}</span></Link>
            ))}
          </div>}
        </div>
        {!dated.length && <Empty title="Todavía no hay páginas con fecha"><p>Escribe la época junto a cualquiera de las páginas de abajo, por ejemplo «3150 a. C.» o «siglo VII».</p></Empty>}
        {undated.length > 0 && <section className="undated"><h2 className="sec">Sin fecha ({undated.length})</h2>
          <ul className="list">{undated.slice(0, 40).map((p) => <li key={p.id}><Link className="grow" to={`/paginas/${p.id}`}>{p.title || 'Sin título'}</Link><WhenInput label={`Época de ${p.title || 'Sin título'}`} value={p.when} hint={false} onChange={(when) => updatePage(p.id, { when })} /></li>)}</ul>
          {undated.length > 40 && <p className="muted">{undated.length - 40} más. Usa los filtros o ponles fecha al editarlas.</p>}</section>}
      </>}
    </main>
  )
}
