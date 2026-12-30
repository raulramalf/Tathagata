import { db, type StoredImage } from '../db'
import { onDataChange } from './folder'
import { SYNCED, baseOf, imagesOf, merge, print, type Base, type Data } from './merge'
import { deletePage, uid } from './ops'
import { pickHead } from './safety'
import { normalize, plainText, safeType } from './text'

/**
 * Misma biblioteca en varios dispositivos a través de un repositorio privado de GitHub del propio usuario.
 * Es opcional: sin activarla, la aplicación no se conecta a GitHub. La clave no sale de este dispositivo
 * salvo hacia api.github.com, y no entra en las copias.
 */
const API = 'https://api.github.com'
export interface SyncConfig { repo: string; token: string }
export interface SyncStatus { state: 'apagada' | 'lista' | 'trabajando' | 'error'; text: string; at?: number }
type Meta = Omit<StoredImage, 'blob'>
interface Remote { format: 'tathagata-sync'; version: 1 | 2; data: Data; images: Record<string, Meta> }

let status: SyncStatus = { state: 'apagada', text: '' }
export const syncStatus = () => status
export function onSync(fn: () => void) { addEventListener('sincronizacion', fn); return () => removeEventListener('sincronizacion', fn) }
const tell = (s: SyncStatus) => { status = { at: status.at, ...s }; dispatchEvent(new Event('sincronizacion')) }

export class HttpError extends Error { constructor(public status: number, message: string) { super(message) } }
async function gh(c: SyncConfig, path: string, init: RequestInit = {}, raw = false) {
  const r = await fetch(`${API}/repos/${c.repo}${path}`, {
    ...init, cache: 'no-store',
    headers: { Authorization: `Bearer ${c.token}`, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  if (!r.ok) throw new HttpError(r.status, r.status === 401 ? 'GitHub no acepta la clave: puede estar mal copiada o haber caducado.'
    : r.status === 404 ? 'No se encuentra ese repositorio, o la clave no tiene acceso a él.'
      : r.status === 403 || r.status === 429 ? 'GitHub ha rechazado la petición: a la clave le falta el permiso «Contents: Read and write», o se ha alcanzado el límite por ahora.' : `GitHub ha respondido con un error (${r.status}).`)
  return raw ? r.blob() : r.json()
}
const post = (body: unknown, method = 'POST'): RequestInit => ({ method, body: JSON.stringify(body) })
const base64 = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok((r.result as string).split(',')[1] ?? ''); r.onerror = () => no(r.error); r.readAsDataURL(b) })

export const cleanRepo = (s: string) => s.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$|\/$/g, '')

const config = async () => (await db.kv.get('sync'))?.value as SyncConfig | undefined
/** Comprueba la clave y que el repositorio sea privado antes de guardar nada. */
export async function connect(input: SyncConfig) {
  const c = { repo: cleanRepo(input.repo), token: input.token.trim() }
  if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) throw new Error('Escribe el repositorio como «usuario/nombre».')
  const r = await gh(c, '')
  if (!r.private) throw new Error('Ese repositorio es público: cualquiera podría leer tu biblioteca. Usa uno privado.')
  await db.kv.bulkDelete(['sync-base'])
  await db.kv.put({ key: 'sync', value: c })
  await syncNow()
}
export async function disconnect() { await db.kv.bulkDelete(['sync', 'sync-base']); tell({ state: 'apagada', text: '' }) }
export const syncRepo = async () => (await config())?.repo

export async function readLocal(): Promise<Data> {
  return db.transaction('r', db.tables, async () => {
    const d: Data = {}
    for (const t of SYNCED) if (t !== 'pages') d[t] = Object.fromEntries((await db.table(t).toArray()).map((x) => [x.id, x]))
    const docs = new Map((await db.contents.toArray()).map((c) => [c.id, c.doc]))
    d.pages = Object.fromEntries((await db.pages.toArray()).map((p) => [p.id, { page: p, doc: docs.get(p.id) }]))
    return d
  })
}

async function readRemote(c: SyncConfig) {
  const branch = (await gh(c, '')).default_branch as string
  let head: string
  try { head = (await gh(c, `/git/ref/heads/${branch}`)).object.sha } catch (e) {
    if (!(e instanceof HttpError) || ![404, 409].includes(e.status)) throw e
    // Repositorio recién creado, sin ningún archivo.
    const text = '# Biblioteca de Tathagata\n\nLa aplicación guarda aquí la biblioteca para compartirla entre dispositivos. No edites los archivos a mano.\n'
    head = (await gh(c, '/contents/README.md', post({ message: 'Primera sincronización', content: btoa(String.fromCharCode(...new TextEncoder().encode(text))) }, 'PUT'))).commit.sha
  }
  const tree = (await gh(c, `/git/trees/${head}?recursive=1`)).tree as { path: string; type: string; sha: string; mode: string }[]
  const files = new Map(tree.filter((x) => x.type === 'blob').map((x) => [x.path, x]))
  const dump = files.get('datos.json')
  let remote: Remote = { format: 'tathagata-sync', version: 2, data: {}, images: {} }
  if (dump) {
    remote = JSON.parse(await ((await gh(c, `/git/blobs/${dump.sha}`, {}, true)) as Blob).text())
    if (remote.format !== 'tathagata-sync') throw new Error('Ese repositorio contiene otra cosa. Usa uno vacío y solo para la biblioteca.')
    if (remote.version > 2) throw new Error('Otro dispositivo usa una versión más nueva. Recarga la aplicación para actualizarla.')
  }
  return { branch, head, files, remote }
}

const imagePath = (id: string) => `archivos/${id}`

async function once(c: SyncConfig) {
  const { branch, head, files, remote } = await readRemote(c)
  const mine = await readLocal(), before = print(mine), base = ((await db.kv.get('sync-base'))?.value ?? {}) as Base
  const { data, lost, gone } = merge(mine, remote.data, base)

  // Imágenes: cada una es inmutable, así que basta con llevar las que faltan a cada lado.
  const wanted = imagesOf(data), local = new Set(await db.images.toCollection().primaryKeys()), images: Remote['images'] = {}
  const fresh: StoredImage[] = [], tree: { path: string; mode: string; type: string; sha: string }[] = []
  let n = 0
  for (const id of wanted) {
    n++
    const there = files.get(imagePath(id)), meta = remote.images[id]
    if (there && meta) {
      images[id] = meta
      tree.push({ path: imagePath(id), mode: '100644', type: 'blob', sha: there.sha })
      if (!local.has(id)) { tell({ state: 'trabajando', text: `Recibiendo archivos (${n} de ${wanted.size})…` }); const b = await gh(c, `/git/blobs/${there.sha}`, {}, true) as Blob; fresh.push({ ...meta, blob: new Blob([b], { type: meta.type }) }) }
    } else if (local.has(id)) {
      const x = (await db.images.get(id))!
      if (x.blob.size > 70e6) continue // GitHub no admite archivos tan grandes; se queda en este dispositivo
      tell({ state: 'trabajando', text: `Enviando archivos (${n} de ${wanted.size})…` })
      const { sha } = await gh(c, '/git/blobs', post({ content: await base64(x.blob), encoding: 'base64' }))
      images[id] = { id, name: x.name, type: x.type, createdAt: x.createdAt }
      tree.push({ path: imagePath(id), mode: '100644', type: 'blob', sha })
    }
  }

  // Se envía primero: si otro dispositivo se ha adelantado, GitHub lo rechaza y se empieza de nuevo sin haber tocado nada aquí.
  const next = { data, images }
  if (print(next) !== print({ data: remote.data, images: remote.images })) {
    const blob = new Blob([JSON.stringify({ format: 'tathagata-sync', version: 2, ...next } satisfies Remote)])
    if (blob.size > 70e6) throw new Error('El texto de la biblioteca es demasiado grande para sincronizarlo por GitHub.')
    const { sha } = await gh(c, '/git/blobs', post({ content: await base64(blob), encoding: 'base64' }))
    const other = [...files.values()].filter((f) => f.path !== 'datos.json' && !f.path.startsWith('archivos/')).map(({ path, mode, sha: s }) => ({ path, mode, type: 'blob', sha: s }))
    const t = await gh(c, '/git/trees', post({ tree: [...other, ...tree, { path: 'datos.json', mode: '100644', type: 'blob', sha }] }))
    const commit = await gh(c, '/git/commits', post({ message: 'Sincroniza la biblioteca', tree: t.sha, parents: [head] }))
    await gh(c, `/git/refs/heads/${branch}`, post({ sha: commit.sha, force: false }, 'PATCH'))
  }

  const changed = await apply(before, data, fresh, lost, gone, [{ key: 'sync-base', value: baseOf(data) }])
  return { changed, arrived: Object.keys(data.pages).length }
}

/** Escribe el resultado aquí. Si algo cambió mientras tanto, no aplica nada y se repite. */
export async function apply(before: string, data: Data, fresh: StoredImage[], lost: string[], gone: string[], notes: { key: string; value: unknown }[] = []) {
  return db.transaction('rw', db.tables, async () => {
    const now = await readLocal()
    if (print(now) !== before) throw new HttpError(409, 'cambio local')
    // Nada se pierde: lo que otro dispositivo borró va a la papelera, y lo sustituido queda como versión.
    for (const id of gone) await deletePage(id)
    await db.versions.bulkAdd(lost.map((id) => ({ id: uid(), pageId: id, at: Date.now(), page: pickHead(now.pages[id].page), doc: now.pages[id].doc })))
    await db.images.bulkPut(fresh.map((x) => ({ ...x, blob: x.blob.slice(0, x.blob.size, safeType(x.type)) })))
    const changed: string[] = []
    for (const t of SYNCED) {
      const a = now[t], b = data[t]
      const put = Object.keys(b).filter((id) => !a[id] || print(a[id]) !== print(b[id])), del = Object.keys(a).filter((id) => !b[id])
      if (t !== 'pages') { await db.table(t).bulkPut((gone.length ? Object.keys(b) : put).map((id) => b[id])); await db.table(t).bulkDelete(del); continue }
      changed.push(...put)
      await db.pages.bulkPut(put.map((id) => b[id].page))
      await db.contents.bulkPut(put.map((id) => ({ id, doc: b[id].doc, text: normalize(plainText(b[id].doc)) })))
    }
    await db.kv.bulkPut(notes)
    return changed
  })
}

let running: Promise<void> | null = null
/** Sincroniza ahora. Las llamadas simultáneas comparten el mismo trabajo. */
export function syncNow(): Promise<void> {
  running ??= (async () => {
    const c = await config()
    if (!c) return
    tell({ state: 'trabajando', text: 'Sincronizando…' })
    try {
      for (let i = 0; ; i++) try {
        const { changed } = await once(c)
        for (const id of changed) dispatchEvent(new CustomEvent('pagina-cambiada', { detail: id }))
        break
      } catch (e) {
        // 409 o 422: otro dispositivo, o el propio usuario, ha cambiado algo durante el proceso.
        if (i >= 4 || !(e instanceof HttpError) || ![409, 422].includes(e.status)) throw e
        await new Promise((ok) => setTimeout(ok, 700 * (i + 1)))
      }
      tell({ state: 'lista', text: 'Todo al día', at: Date.now() })
    } catch (e) {
      const text = e instanceof TypeError ? 'Sin conexión. Se volverá a intentar.' : e instanceof HttpError && [409, 422].includes(e.status) ? 'Hay cambios continuos. Se volverá a intentar.' : (e as Error).message
      tell({ state: 'error', text })
      throw new Error(text)
    }
  })().finally(() => { running = null })
  return running
}

export async function startSync(wait = 45_000) {
  const quiet = () => { if (navigator.onLine) syncNow().catch(() => {}) }
  let timer: ReturnType<typeof setTimeout> | undefined, last = 0
  onDataChange(() => { if (running) return; clearTimeout(timer); timer = setTimeout(quiet, wait) })
  addEventListener('online', quiet)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' ? timer !== undefined : Date.now() - last > 60_000) { clearTimeout(timer); timer = undefined; last = Date.now(); quiet() }
  })
  if (await config()) { tell({ state: 'lista', text: '' }); quiet() }
}
