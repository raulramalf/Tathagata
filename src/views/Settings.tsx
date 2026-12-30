import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { MonitorDown, Download, FolderSync, Plus, RefreshCw, Trash2, Upload } from 'lucide-react'
import { isDesktopApp, isInstalled } from '../lib/install'
import { DEFAULT_RELATIONS, PAGE_TYPES, db, type PageType } from '../db'
import { usePageTypes, useRelationTypes, useTags } from '../hooks'
import { exportLibrary, importLibrary } from '../lib/backup'
import { articlesMissing, demoCount, loadArticles, removeDemo } from '../lib/demo'
import { WORLD, loadWorld, worldMissing } from '../lib/world'
import { deleteTag, uid } from '../lib/ops'
import { chooseFolder, folderState, folderSupported, forgetFolder, markCopied, resumeFolder, type FolderState } from '../lib/folder'
import { connect, disconnect, onSync, syncNow, syncRepo, syncStatus } from '../lib/sync'
import { Field, LiveText, fail } from '../ui'

function AutoCopy() {
  const [state, setState] = useState<FolderState>(null), [busy, setBusy] = useState(false)
  const load = () => folderState().then(setState).catch(() => setState(null))
  useEffect(() => { load(); addEventListener('copia', load); return () => removeEventListener('copia', load) }, [])
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn() } catch (e) { if ((e as Error).name !== 'AbortError') fail(e) } finally { setBusy(false); load() } }
  return (
    <section className="set"><h2>Copia automática</h2>
      {!folderSupported() ? <p>Este navegador no permite guardar en una carpeta por su cuenta. Funciona en Chrome y Edge de ordenador. Aquí la portada te recordará hacer una copia cada mes.</p>
        : !state ? <><p>Elige una carpeta del ordenador y la copia se guardará sola un minuto después de cada cambio. Si eliges una de Google Drive, OneDrive o Dropbox, también quedará en tu nube.</p>
          <button className="btn" disabled={busy} onClick={() => run(chooseFolder)}><FolderSync />Elegir carpeta</button></>
          : <><p>{state.state === 'activa' ? `Se guarda en la carpeta «${state.name}». Se conservan las 10 últimas copias, una por día.` : `El navegador ha retirado el permiso para la carpeta «${state.name}».`}</p>
            <div className="row"><button className="btn" disabled={busy} onClick={() => run(resumeFolder)}><FolderSync />{busy ? 'Guardando…' : state.state === 'activa' ? 'Guardar ahora' : 'Volver a activar'}</button><button className="btn ghost" disabled={busy} onClick={() => run(forgetFolder)}>Dejar de copiar</button></div></>}
    </section>
  )
}

function Devices() {
  const [, tick] = useState(0), repo = useLiveQuery(async () => (await syncRepo()) ?? '')
  const [form, setForm] = useState({ repo: '', token: '' }), [busy, setBusy] = useState(false)
  useEffect(() => onSync(() => tick((n) => n + 1)), [])
  const s = syncStatus()
  if (repo === undefined) return null
  return (
    <section className="set" id="dispositivos"><h2>Usar en varios dispositivos</h2>
      {repo ? <>
        <p>Conectada a <a href={`https://github.com/${repo}`} target="_blank" rel="noreferrer">{repo}</a>. Se sincroniza al abrir la aplicación y tras cada cambio.</p>
        <p role="status" className={s.state === 'error' ? 'danger' : 'muted'}>{s.text}{s.state === 'lista' && s.at ? `, ${new Date(s.at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
        <div className="row"><button className="btn" disabled={s.state === 'trabajando'} onClick={() => syncNow().catch(() => {})}><RefreshCw />Sincronizar ahora</button>
          <button className="btn ghost" onClick={() => confirm('¿Desconectar este dispositivo? Tu biblioteca se queda aquí y también en GitHub.') && disconnect()}>Desconectar</button></div>
      </> : <>
        <p>Es opcional. Tu biblioteca se guarda en un repositorio privado de tu cuenta de GitHub, y cada dispositivo que conectes la mantiene al día.</p>
        <details><summary>Cómo prepararlo (una sola vez)</summary><ol className="steps">
          <li><a href="https://github.com/new?name=mi-biblioteca&visibility=private" target="_blank" rel="noreferrer">Crea un repositorio</a> vacío y márcalo como <b>Private</b>. No uses el del código de la aplicación.</li>
          <li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">Crea una clave</a>. En «Repository access» elige <b>Only select repositories</b> y marca solo ese repositorio.</li>
          <li>En «Permissions», añade <b>Contents</b> con <b>Read and write</b>. Genera la clave y cópiala.</li>
          <li>Pega aquí los dos datos. En los demás dispositivos solo tienes que repetir este paso.</li></ol></details>
        <form className="stack wide" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await connect(form); setForm({ repo: '', token: '' }) } catch (err) { fail(err instanceof TypeError ? new Error('No hay conexión con GitHub.') : err) } finally { setBusy(false) } }}>
          <Field label="Repositorio"><input value={form.repo} placeholder="usuario/mi-biblioteca" autoComplete="off" autoCapitalize="none" onChange={(e) => setForm({ ...form, repo: e.target.value })} /></Field>
          <Field label="Clave"><input type="password" value={form.token} autoComplete="off" onChange={(e) => setForm({ ...form, token: e.target.value })} /></Field>
          <div className="row"><button className="btn primary" disabled={busy || !form.repo.trim() || !form.token.trim()}>{busy ? s.text || 'Conectando…' : 'Conectar'}</button></div></form>
        <p className="muted">La clave se guarda solo en este dispositivo. Dale acceso únicamente a ese repositorio. Los archivos de más de 70 MB no se sincronizan.</p>
      </>}
    </section>
  )
}

const saveType = ({ builtin: _, ...t }: PageType) => db.pageTypes.put(t)
export function Settings() {
  const pageTypes = usePageTypes()
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [theme, setTheme] = useState(localStorage.getItem('tema') ?? '')
  const [info, setInfo] = useState<{ used?: number; safe?: boolean }>({})
  const [last, setLast] = useState(localStorage.getItem('ultima-copia'))
  const demo = useLiveQuery(demoCount), noArticles = useLiveQuery(articlesMissing), noWorld = useLiveQuery(worldMissing)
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
    markCopied(); setLast(day)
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
      <div className="duo"><div>
      <section className="set"><h2>Tus datos</h2>
        <p>Todo se guarda en {isDesktopApp() ? 'este ordenador' : 'este navegador'} y no se envía a ningún servidor, salvo que actives la sincronización de abajo. Otro navegador, dispositivo o dirección web empieza con una biblioteca vacía.</p>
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
      {!isInstalled() && <section className="set"><h2>Instalar la aplicación</h2><p>Tenla con su icono en Windows, Mac, iPad o Android.</p><Link className="btn" to="/instalar"><MonitorDown />Ver cómo instalarla</Link></section>}
      <AutoCopy />
      <Devices />
      {noArticles && <section className="set"><h2>Artículos de muestra</h2><p>Añade dos artículos largos de Wikipedia, «Himalaya» y «Antiguo Egipto», con sus fotos y su zona en el mapa. No cambia nada de lo que ya tienes.</p>
        <button className="btn" onClick={() => run('Añadiendo artículos…', async () => { await loadArticles(); return 'Artículos añadidos. Los verás en Páginas y al pulsar sus zonas en el mapa.' })}>Añadir artículos</button></section>}
      {!!noWorld && <section className="set"><h2>Páginas de todo el mundo</h2><p>Añade {noWorld === WORLD ? WORLD : `las ${noWorld} que faltan de ${WORLD}`} páginas breves de distintas regiones, temas y épocas, para ver llenas la línea del tiempo, el mapa y los nodos. No cambia nada de lo que ya tienes.</p>
        <button className="btn" disabled={!!busy} onClick={() => run('Añadiendo páginas…', async () => { await loadWorld(); return 'Páginas añadidas al álbum «Vuelta al mundo». Míralas en Tiempo.' })}>Añadir páginas</button></section>}
      {!!demo && <section className="set"><h2>Ejemplos</h2><p>Hay {demo} páginas de ejemplo en la biblioteca.</p>
        <button className="btn" onClick={() => confirm('¿Eliminar las páginas, álbumes y lugares de ejemplo, incluidos los cambios que hayas hecho en ellos?') && run('Eliminando…', async () => { await removeDemo(); return 'Ejemplos eliminados.' })}><Trash2 />Eliminar ejemplos</button></section>}
      </div><div>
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
      <section className="set"><h2>Tipos de página</h2>
        <p>Al elegir un tipo en «Editar», la página propone estos datos. Sepáralos con comas. Los cambios no tocan las páginas que ya tienes.</p>
        {pageTypes.map((t) => <div className="row fact type-row" key={t.id}>
          <LiveText value={t.name} aria-label="Nombre del tipo" onSave={(name) => name.trim() && saveType({ ...t, name: name.trim() })} />
          <LiveText value={t.fields.join(', ')} aria-label={`Datos de ${t.name}`} onSave={(text) => saveType({ ...t, fields: [...new Set(text.split(',').map((x) => x.trim()).filter(Boolean))] })} />
          {!PAGE_TYPES.some((d) => d.id === t.id) && <button className="icon" aria-label={`Eliminar ${t.name}`} onClick={async () => {
            const n = await db.pages.filter((p) => p.typeId === t.id).count()
            if (!confirm(`¿Eliminar el tipo «${t.name}»?${n ? ` ${n === 1 ? 'Una página lo usa' : `${n} páginas lo usan`}: se quedará sin tipo, pero conservará sus datos.` : ''}`)) return
            await db.transaction('rw', db.pages, db.pageTypes, async () => { await db.pages.filter((p) => p.typeId === t.id).modify((p) => { delete p.typeId }); await db.pageTypes.delete(t.id) })
          }}><Trash2 /></button>}</div>)}
        <button className="btn" onClick={() => db.pageTypes.add({ id: uid(), name: 'Tipo nuevo', fields: [] })}><Plus />Añadir un tipo</button></section>
      <section className="set"><h2>Categorías de relación</h2>
        {types.map((t) => <div className="row fact" key={t.id}><input type="color" value={t.color} aria-label={`Color de ${t.name}`} onChange={(e) => db.relationTypes.update(t.id, { color: e.target.value })} />
          <LiveText value={t.name} aria-label="Nombre de la categoría" onSave={(name) => name.trim() && db.relationTypes.update(t.id, { name: name.trim() })} />
          <label className="check"><input type="checkbox" checked={t.directed} onChange={(e) => db.relationTypes.update(t.id, { directed: e.target.checked })} />Flecha</label>
          {!DEFAULT_RELATIONS.some((d) => d.id === t.id) && <button className="icon" aria-label={`Eliminar ${t.name}`} onClick={async () => {
            const n = await db.relations.where('typeId').equals(t.id).count()
            if (n) return alert(`Hay ${n} relaciones con esta categoría. Cámbialas antes de eliminarla.`)
            await db.relationTypes.delete(t.id)
          }}><Trash2 /></button>}</div>)}</section>
      </div></div>
      <p className="muted">Mapas: Natural Earth (dominio público). Ciudades y pueblos: GeoNames (CC BY 4.0). Población por país: Banco Mundial, 2018 (CC BY 4.0). Con conexión, relieve: Terrain Tiles (Mapzen y otras fuentes); satélite: Esri; calles: colaboradores de OpenStreetMap (ODbL). Monumentos y búsqueda: Wikipedia (CC BY-SA 4.0) y Nominatim, de OpenStreetMap.</p>
    </main>
  )
}
