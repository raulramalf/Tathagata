import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ImagePlus, MapPin, MapPinPlus, Move, Play, Plus, Route as RouteIcon, Square, Trash2, X } from 'lucide-react'
import { COLORS, db, type Overlay, type Place, type Route, type Stop } from '../db'
import { compare } from '../hooks'
import { uid } from '../lib/ops'
import { Colors, Field, LiveText, Modal } from '../ui'

export const saveRoute = (id: string, c: Partial<Route>) => db.routes.update(id, { ...c, updatedAt: Date.now() })
const change = (id: string, fn: (s: Stop[]) => Stop[]) => db.routes.where('id').equals(id).modify((r) => { r.stops = fn(r.stops); r.updatedAt = Date.now() })
export const addStop = (id: string, stop: Omit<Stop, 'id'>) => change(id, (s) => [...s, { id: uid(), ...stop }])
export const dropLast = (id: string) => change(id, (s) => s.slice(0, -1))
export async function newRoute(n: number) {
  const now = Date.now(), id = uid()
  await db.routes.add({ id, name: '', color: COLORS[n % COLORS.length], stops: [], createdAt: now, updatedAt: now })
  return id
}
/** Paradas con su posición actual: la del lugar, si existe, o la que se guardó. */
export function placed(route: Route, center: (placeId: string) => { name: string; point: [number, number] } | undefined) {
  return route.stops.flatMap((s) => { const p = s.placeId ? center(s.placeId) : undefined, point = p?.point ?? s.point; return point ? [{ ...s, name: p?.name ?? s.name ?? 'Parada', point }] : [] })
}
export type Placed = ReturnType<typeof placed>[number]

const SILK: [string, number, number, string][] = [
  ['Xi’an', 108.94, 34.34, 'La antigua Chang’an, punto de partida habitual de las caravanas.'], ['Dunhuang', 94.66, 40.14, 'Oasis junto al desierto. Cerca están las cuevas budistas de Mogao.'],
  ['Kasgar', 75.99, 39.47, 'Cruce de caminos al pie del Pamir.'], ['Samarcanda', 66.97, 39.65, 'Gran mercado de Asia Central.'], ['Merv', 62.17, 37.66, 'Ciudad oasis del actual Turkmenistán.'],
  ['Bagdad', 44.36, 33.31, 'Capital del califato abasí desde el siglo VIII.'], ['Palmira', 38.27, 34.55, 'Ciudad de caravanas en el desierto sirio.'], ['Antioquía', 36.16, 36.2, 'Salida al Mediterráneo.'],
]
export const SILK_ID = 'ej-ruta-seda'
export async function sampleRoute() {
  const now = Date.now()
  await db.routes.put({ id: SILK_ID, name: 'Ruta de la Seda', color: COLORS[0], stops: SILK.map(([name, lon, lat, note]) => ({ id: uid(), name, point: [lon, lat], note })), createdAt: now, updatedAt: now })
  return SILK_ID
}

export function RouteList({ routes, onOpen, onTour }: { routes: Route[]; onOpen: (id: string) => void; onTour: (r: Route) => void }) {
  return <>
    <h2>Rutas</h2>
    <ul className="list">{routes.map((r) => <li key={r.id}><button className="grow" onClick={() => onOpen(r.id)}><RouteIcon color={r.color} /><span className="grow">{r.name || 'Ruta sin nombre'}</span><small className="muted">{r.stops.length}</small></button>
      {r.stops.length > 1 && <button className="icon" aria-label={`Recorrer ${r.name}`} title="Recorrer" onClick={() => onTour(r)}><Play /></button>}</li>)}</ul>
    <div className="row"><button className="btn" onClick={async () => onOpen(await newRoute(routes.length))}><Plus />Crear una ruta</button>
      {!routes.length && <button className="btn ghost" onClick={async () => onOpen(await sampleRoute())}>Ver un ejemplo</button>}</div>
  </>
}

export function RouteCard({ route, stops, places, onBack, onPick, onTour, onStop }: { route: Route; stops: Placed[]; places: Place[]; onBack: () => void; onPick: () => void; onTour: () => void; onStop: (i: number) => void }) {
  const [open, setOpen] = useState('')
  const move = (i: number, d: number) => change(route.id, (s) => { const n = [...s]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n })
  const add = (id: string) => { const p = places.find((x) => x.id === id); if (p) void addStop(route.id, { placeId: id, name: p.name }) }
  return (
    <div className="spot">
      <header className="head"><h2>Ruta</h2><button className="icon" aria-label="Volver a la lista" onClick={onBack}><X /></button></header>
      <Field label="Nombre"><LiveText key={route.id} value={route.name} placeholder="Por ejemplo, Viajes de Marco Polo" aria-label="Nombre de la ruta" onSave={(name) => saveRoute(route.id, { name })} /></Field>
      <Colors value={route.color} onChange={(color) => { void saveRoute(route.id, { color }) }} />
      {!route.stops.length && <p className="muted">Añade las paradas en orden: púlsalas en el mapa o elígelas entre tus lugares.</p>}
      <ol className="stops">{route.stops.map((s, i) => { const at = stops.findIndex((x) => x.id === s.id), name = stops[at]?.name ?? s.name ?? 'Parada'; return <li key={s.id}>
        <div className="row"><button className="link grow" disabled={at < 0} onClick={() => { onStop(at); setOpen(open === s.id ? '' : s.id) }} aria-expanded={open === s.id}>{i + 1}. {name}</button>
          <button className="icon" aria-label={`Subir ${name}`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp /></button><button className="icon" aria-label={`Bajar ${name}`} disabled={i === route.stops.length - 1} onClick={() => move(i, 1)}><ArrowDown /></button>
          <button className="icon" aria-label={`Quitar ${name}`} onClick={() => change(route.id, (x) => x.filter((y) => y.id !== s.id))}><X /></button></div>
        {open === s.id && <div className="stack">{!places.some((p) => p.id === s.placeId) && <Field label="Nombre de la parada"><LiveText value={s.name ?? ''} aria-label="Nombre de la parada" onSave={(v) => change(route.id, (x) => x.map((y) => (y.id === s.id ? { ...y, name: v } : y)))} /></Field>}
          <Field label="Qué pasó aquí"><LiveText area value={s.note ?? ''} aria-label="Nota de la parada" onSave={(note) => change(route.id, (x) => x.map((y) => (y.id === s.id ? { ...y, note } : y)))} /></Field></div>}</li> })}</ol>
      <button className="btn" onClick={onPick}><MapPinPlus />Añadir paradas en el mapa</button>
      {places.length > 0 && <select value="" aria-label="Añadir un lugar guardado" onChange={(e) => add(e.target.value)}><option value="">Añadir un lugar guardado…</option>{[...places].sort((a, b) => compare(a.name, b.name)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
      <div className="row"><button className="btn primary" disabled={stops.length < 2} onClick={onTour}><Play />Recorrer</button>
        <button className="icon danger" aria-label="Eliminar ruta" onClick={() => { if (confirm(`¿Eliminar la ruta «${route.name || 'sin nombre'}»? Los lugares se conservan. No pasa por la papelera.`)) { void db.routes.delete(route.id); onBack() } }}><Trash2 /></button></div>
    </div>
  )
}

/** Tarjeta que acompaña el recorrido, parada a parada. */
export function Tour({ route, stops, index, onIndex, onClose }: { route: Route; stops: Placed[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const stop = stops[index]
  const pages = useLiveQuery(async () => {
    if (!stop?.placeId) return []
    const refs = await db.placeRefs.where('placeId').equals(stop.placeId).filter((r) => r.kind === 'page').toArray()
    return (await db.pages.bulkGet(refs.map((r) => r.refId))).filter((p) => !!p)
  }, [stop?.placeId]) ?? []
  if (!stop) return null
  return (
    <div className="float tour" role="region" aria-label="Recorrido" onKeyDown={(e) => { if (e.key === 'ArrowRight' && index < stops.length - 1) onIndex(index + 1); if (e.key === 'ArrowLeft' && index) onIndex(index - 1) }}>
      <div className="row"><small className="muted grow">{route.name || 'Ruta'}, parada {index + 1} de {stops.length}</small><button className="icon" aria-label="Terminar el recorrido" onClick={onClose}><X /></button></div>
      <strong aria-live="polite">{stop.name}</strong>{stop.note && <p>{stop.note}</p>}
      {pages.length > 0 && <p className="chips">{pages.slice(0, 4).map((p) => <Link key={p!.id} to={`/paginas/${p!.id}`}>{p!.title || 'Sin título'}</Link>)}</p>}
      <div className="row"><button className="btn" disabled={!index} onClick={() => onIndex(index - 1)}><ChevronLeft />Anterior</button><i className="grow" />
        {index < stops.length - 1 ? <button className="btn primary" autoFocus onClick={() => onIndex(index + 1)}>Siguiente<ChevronRight /></button> : <button className="btn primary" onClick={onClose}><Square />Terminar</button>}</div>
    </div>
  )
}

export function OverlayList({ list, onAdd, onPlace, onShow }: { list: Overlay[]; onAdd: (f: File) => void; onPlace: (o: Overlay) => void; onShow: (o: Overlay) => void }) {
  const [edit, setEdit] = useState(''), one = list.find((o) => o.id === edit)
  const save = (id: string, c: Partial<Overlay>) => db.overlays.update(id, { ...c, updatedAt: Date.now() })
  return <>
    <h2>Mapas antiguos</h2>
    {!list.length && <p className="muted">Pon la imagen de un mapa antiguo encima del actual y ajusta su transparencia.</p>}
    <ul className="list">{list.map((o) => <li key={o.id} className="overlay-row"><input type="checkbox" checked={o.visible} aria-label={`Mostrar ${o.name}`} onChange={(e) => save(o.id, { visible: e.target.checked })} />
      <button className="grow" onClick={() => { void save(o.id, { visible: true }); onShow(o) }}>{o.name}</button><button className="icon" aria-label={`Ajustar ${o.name}`} title="Ajustar" onClick={() => setEdit(o.id)}><Move /></button></li>)}</ul>
    <label className="btn"><ImagePlus />Añadir un mapa antiguo<input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onAdd(f) }} /></label>
    {one && <Modal title="Mapa antiguo" onClose={() => setEdit('')}><div className="stack">
      <Field label="Nombre"><LiveText value={one.name} aria-label="Nombre del mapa" onSave={(name) => name.trim() && save(one.id, { name: name.trim() })} /></Field>
      <button className="btn" onClick={() => { setEdit(''); onPlace(one) }}><MapPin />Colocar y cambiar la transparencia</button>
      <button className="btn ghost danger" onClick={() => { if (confirm(`¿Quitar «${one.name}» del mapa? La imagen se borrará si no la usas en otra parte.`)) { void db.overlays.delete(one.id); setEdit('') } }}><Trash2 />Eliminar</button></div></Modal>}
  </>
}
