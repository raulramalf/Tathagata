import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Download, Trash2, Upload } from 'lucide-react'
import { DEFAULT_RELATIONS, db } from '../db'
import { useRelationTypes, useTags } from '../hooks'
import { exportLibrary, importLibrary } from '../lib/backup'
import { articlesMissing, demoCount, loadArticles, removeDemo } from '../lib/demo'
import { deleteTag } from '../lib/ops'
import { Field, LiveText, fail } from '../ui'

export function Settings() {
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [theme, setTheme] = useState(localStorage.getItem('tema') ?? '')
  const [info, setInfo] = useState<{ used?: number; safe?: boolean }>({})
  const [last, setLast] = useState(localStorage.getItem('ultima-copia'))
  const demo = useLiveQuery(demoCount), noArticles = useLiveQuery(articlesMissing)
  const counts = useLiveQuery(async () => ({ paginas: await db.pages.count(), albumes: await db.albums.count(), relaciones: await db.relations.count(), lugares: await db.places.count(), imagenes: await db.images.count() }))
  const tags = useTags() ?? [], types = useRelationTypes() ?? []
  useEffect(() => {
    (async () => setInfo({ used: (await navigator.storage?.estimate?.())?.usage, safe: await navigator.storage?.persisted?.() }))().catch(() => {})
  }, [msg])

  const run = async (label: string, fn: () => Promise<string>) => {
    setBusy(label); setMsg('')
    try { setMsg(await fn()) } catch (e) { fail(e) } finally { setBusy('') }
  }
  const save = () => run('Preparando la copia…', async () => {
    const url = URL.createObjectURL(await exportLibrary()), day = new Date().toLocaleDateString('sv')
    Object.assign(document.createElement('a'), { href: url, download: `tathagata-${day}.zip` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    localStorage.setItem('ultima-copia', day); setLast(day)
    return 'Copia descargada.'
  })
  const load = (mode: 'fusionar' | 'reemplazar') => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f || (mode === 'reemplazar' && !confirm('Se borrará toda la biblioteca de este dispositivo y se sustituirá por la copia. ¿Continuar?'))) return
    await run('Importando…', async () => `Importación terminada: ${await importLibrary(f, mode)} páginas.`)
  }
  return (
    <main className="page narrow">
      <header className="head"><h1>Ajustes</h1></header>
      <section className="set"><h2>Tus datos</h2>
        <p>Todo se guarda en este navegador y no se envía a ningún servidor. Otro navegador, dispositivo o dirección web tendrá su propia biblioteca vacía: usa las copias para trasladarla.</p>
        {counts && <p>{counts.paginas} páginas, {counts.albumes} álbumes, {counts.relaciones} relaciones, {counts.lugares} lugares y {counts.imagenes} imágenes{info.used ? ` (${(info.used / 1e6).toFixed(1).replace('.', ',')} MB en uso, mapas incluidos)` : ''}.</p>}
        <p>{last ? `Última copia: ${last}.` : 'Todavía no has hecho ninguna copia.'} {info.safe === false && 'El navegador podría borrar los datos si falta espacio: haz copias con frecuencia.'}</p>
        <div className="row">
          <button className="btn primary" disabled={!!busy} onClick={save}><Download />Descargar copia</button>
          <label className="btn"><Upload />Importar y fusionar<input type="file" accept=".zip" hidden disabled={!!busy} onChange={load('fusionar')} /></label>
          <label className="btn ghost danger">Importar y reemplazar todo<input type="file" accept=".zip" hidden disabled={!!busy} onChange={load('reemplazar')} /></label>
        </div>
        <p role="status">{busy || msg}</p>
        <p className="muted">La copia es un ZIP abierto: datos en JSON, imágenes originales y cada página en Markdown.</p>
      </section>
      {noArticles && <section className="set"><h2>Artículos de muestra</h2><p>Añade dos artículos largos de Wikipedia, «Himalaya» y «Antiguo Egipto», con sus fotos y su zona en el mapa. No cambia nada de lo que ya tienes.</p>
        <button className="btn" onClick={() => run('Añadiendo artículos…', async () => { await loadArticles(); return 'Artículos añadidos. Los verás en Páginas y al pulsar sus zonas en el mapa.' })}>Añadir artículos</button></section>}
      {!!demo && <section className="set"><h2>Ejemplos</h2><p>Hay {demo} páginas de ejemplo en la biblioteca.</p>
        <button className="btn" onClick={() => confirm('¿Eliminar las páginas, álbumes y lugares de ejemplo, incluidos los cambios que hayas hecho en ellos?') && run('Eliminando…', async () => { await removeDemo(); return 'Ejemplos eliminados.' })}><Trash2 />Eliminar ejemplos</button></section>}
      <section className="set"><h2>Apariencia</h2>
        <Field label="Tema"><select value={theme} onChange={(e) => {
          const t = e.target.value
          setTheme(t)
          if (t) { localStorage.setItem('tema', t); document.documentElement.dataset.theme = t } else { localStorage.removeItem('tema'); delete document.documentElement.dataset.theme }
        }}><option value="">Según el dispositivo</option><option value="light">Claro</option><option value="dark">Oscuro</option></select></Field></section>
      <section className="set"><h2>Etiquetas</h2>
        {tags.map((t) => <div className="row fact" key={t.id}><input type="color" value={t.color} aria-label={`Color de ${t.name}`} onChange={(e) => db.tags.update(t.id, { color: e.target.value })} />
          <LiveText value={t.name} aria-label="Nombre de la etiqueta" onSave={(name) => name.trim() && db.tags.update(t.id, { name: name.trim() })} />
          <button className="icon" aria-label={`Eliminar ${t.name}`} onClick={() => confirm(`¿Quitar la etiqueta «${t.name}» de todas las páginas?`) && deleteTag(t.id)}><Trash2 /></button></div>)}
        {!tags.length && <p className="muted">Las etiquetas se crean al editar una página.</p>}</section>
      <section className="set"><h2>Categorías de relación</h2>
        {types.map((t) => <div className="row fact" key={t.id}><input type="color" value={t.color} aria-label={`Color de ${t.name}`} onChange={(e) => db.relationTypes.update(t.id, { color: e.target.value })} />
          <LiveText value={t.name} aria-label="Nombre de la categoría" onSave={(name) => name.trim() && db.relationTypes.update(t.id, { name: name.trim() })} />
          <label className="check"><input type="checkbox" checked={t.directed} onChange={(e) => db.relationTypes.update(t.id, { directed: e.target.checked })} />Flecha</label>
          {!DEFAULT_RELATIONS.some((d) => d.id === t.id) && <button className="icon" aria-label={`Eliminar ${t.name}`} onClick={async () => {
            const n = await db.relations.where('typeId').equals(t.id).count()
            if (n) return alert(`Hay ${n} relaciones con esta categoría. Cámbialas antes de eliminarla.`)
            await db.relationTypes.delete(t.id)
          }}><Trash2 /></button>}</div>)}</section>
      <p className="muted">Mapas: Natural Earth (dominio público). Ciudades y pueblos: GeoNames (CC BY 4.0). Población por país: Banco Mundial, 2018 (CC BY 4.0). Con conexión, relieve: Terrain Tiles (Mapzen y otras fuentes); satélite: Esri; calles: colaboradores de OpenStreetMap (ODbL). Monumentos y búsqueda: Wikipedia (CC BY-SA 4.0) y Nominatim, de OpenStreetMap.</p>
    </main>
  )
}
