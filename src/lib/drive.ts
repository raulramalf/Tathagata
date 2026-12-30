import { gunzip, gzip } from 'fflate'
import { db, type StoredImage } from '../db'
import { WrongKey, isSealed, keyFrom, seal, unseal } from './crypt'
import { onDataChange } from './folder'
import { isDesktopApp, isInstalled, system } from './install'
import { baseOf, imagesOf, merge, print, type Base, type Data } from './merge'
import { uid } from './ops'
import { apply, readLocal, HttpError } from './sync'

/**
 * Misma biblioteca en varios dispositivos a través del Google Drive del usuario. Es opcional.
 * Cada dispositivo escribe solo su propio archivo y lee los de los demás, así que dos dispositivos a la vez
 * no pueden pisarse. El permiso pedido (drive.file) solo da acceso a los archivos creados por Tathagata.
 */
const API = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
/** Identificador público de la aplicación en Google. Si está puesto, el usuario no tiene que crear el suyo. */
export const BUILT_IN = (import.meta.env?.VITE_GOOGLE_CLIENT as string | undefined) ?? '617361163452-q826pfmj6o2d97ppgedr1qr7mncrk5ke.apps.googleusercontent.com'
export const CLIENT = /^[\w-]+\.apps\.googleusercontent\.com$/

type Meta = Omit<StoredImage, 'blob'>
interface Config { client: string; device: string; on: boolean; token?: string; until?: number; key?: CryptoKey; salt?: Uint8Array<ArrayBuffer> }
export type Dead = Record<string, { print: string; at: number }>
export interface Snapshot { format: 'tathagata-drive'; version: 1; device: string; at: number; data: Data; images: Record<string, Meta>; dead: Dead }
interface Seen { [file: string]: { stamp: string; base: Base } }
interface DriveFile { id: string; name: string; modifiedTime: string; md5Checksum?: string; appProperties?: { equipo?: string } }
export interface DriveStatus { state: 'apagado' | 'esperando' | 'listo' | 'trabajando' | 'permiso' | 'clave' | 'error'; text: string; at?: number; devices?: { name: string; at: string; own: boolean }[] }

let status: DriveStatus = { state: 'apagado', text: '' }
export const driveStatus = () => status
export function onDrive(fn: () => void) { addEventListener('drive', fn); return () => removeEventListener('drive', fn) }
const tell = (s: DriveStatus) => { status = { at: status.at, devices: status.devices, ...s }; dispatchEvent(new Event('drive')) }

const config = async () => (await db.kv.get('drive'))?.value as Config | undefined
const save = async (c: Partial<Config>) => { const next = { device: uid(), on: false, client: '', ...(await config()), ...c }; await db.kv.put({ key: 'drive', value: next }); return next }
export const driveClient = async () => { const c = await config(); return { on: !!c?.on, client: BUILT_IN || c?.client || '', sealed: !!c?.key } }

/* ---------- Permiso de Google ---------- */

interface Answer { state?: string; access_token?: string; expires_in?: string; error?: string }
/** Debe llamarse directamente al pulsar un botón: si no, el navegador bloquea la ventana de Google. */
export function askGoogle(client: string, extra: Partial<Config> = {}) {
  if (!CLIENT.test(client)) throw new Error('El identificador de Google termina en «.apps.googleusercontent.com». Revisa que esté completo.')
  const state = uid()
  localStorage.setItem('drive-ida', state)
  tell({ state: 'esperando', text: 'Esperando a que confirmes en la ventana de Google…' })
  if (isDesktopApp()) {
    save({ client, ...extra }).then(() => fetch('/__google', { method: 'POST', body: JSON.stringify({ client, state }) })).then((r) => r.json()).then(finish).catch(() => tell({ state: 'error', text: 'No se ha completado el acceso a Google. Inténtalo de nuevo.' }))
    return
  }
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: client, redirect_uri: `${location.origin}/drive.html`, response_type: 'token', scope: SCOPE, state })}`
  // La aplicación instalada en iPad y iPhone no comparte datos con ventanas nuevas: se va y se vuelve.
  const box = isInstalled() && system() === 'ipad' ? null : window.open(url, 'google', 'width=520,height=680')
  save({ client, ...extra }).then(() => { if (!box) location.assign(url) })
}

async function finish(a: Answer) {
  const sent = localStorage.getItem('drive-ida')
  localStorage.removeItem('drive-vuelta')
  // Solo se acepta la respuesta a la última petición hecha desde aquí.
  if (!sent || a.state?.split('.')[0] !== sent) return
  localStorage.removeItem('drive-ida')
  if (!a.access_token) return tell({ state: (await config())?.on ? 'permiso' : 'error', text: a.error === 'access_denied' ? 'No has dado permiso a Google Drive.' : 'Google no ha dado acceso. Revisa el identificador y la dirección de retorno.' })
  await save({ on: true, token: a.access_token, until: Date.now() + (Number(a.expires_in) || 3600) * 1000 - 60_000 })
  await driveNow().catch(() => {})
}
const readAnswer = () => { try { const a = localStorage.getItem('drive-vuelta'); if (a) return finish(JSON.parse(a)) } catch { localStorage.removeItem('drive-vuelta') } }

/** Vuelve a pedir permiso: Google lo concede por una hora. */
export async function renewDrive() { const c = await config(); if (c) askGoogle(BUILT_IN || c.client) }
export async function setDrivePassword(password: string) {
  await save({ key: await keyFrom(password), salt: crypto.getRandomValues(new Uint8Array(16)) })
  await db.kv.delete('drive-enviado')
  await driveNow()
}
/** Lo guardado en Drive no se toca. Se recuerda qué archivo es de este dispositivo por si se vuelve a conectar. */
export async function leaveDrive() {
  await save({ on: false, token: undefined, until: undefined, key: undefined, salt: undefined })
  await db.kv.delete('drive-enviado')
  status = { state: 'apagado', text: '' }
  dispatchEvent(new Event('drive'))
}

/* ---------- Archivos ---------- */

class NeedsPermission extends Error {}
/** Google atiende lo mismo en dos direcciones. Si una red o un bloqueador corta la primera, se usa la segunda. */
const HOSTS = ['https://www.googleapis.com/', 'https://content.googleapis.com/']
let host = 0
async function call(c: Config, url: string, init: RequestInit = {}) {
  const send = () => fetch(url.startsWith(HOSTS[0]) ? HOSTS[host] + url.slice(HOSTS[0].length) : url, { ...init, cache: 'no-store', headers: { Authorization: `Bearer ${c.token}`, ...(init.headers as Record<string, string>) } })
  let r: Response
  try { r = await send() } catch (e) {
    // Solo se repite aquí lo que no cambia nada en Drive; el resto lo repite la sincronización entera, tras mirar qué llegó.
    if (!navigator.onLine || (init.method ?? 'GET') !== 'GET') throw e
    host = 1 - host
    r = await send()
  }
  if (r.ok) return r
  if (r.status === 401) { await save({ token: undefined, until: undefined }); throw new NeedsPermission() }
  const why = await r.text().catch(() => '')
  throw new HttpError(r.status, /accessNotConfigured|SERVICE_DISABLED/.test(why) ? 'Falta activar «Google Drive API» en tu proyecto de Google: en console.cloud.google.com, busca esa API y pulsa «Habilitar».'
    : /storageQuotaExceeded/.test(why) ? 'No queda espacio en tu Google Drive.'
      : r.status === 429 || /rateLimit/i.test(why) ? 'Google pide esperar un poco. Se volverá a intentar.' : `Google Drive ha respondido con un error (${r.status}).`)
}
const quote = (s: string) => `'${s.replace(/[\\']/g, '\\$&')}'`
async function list(c: Config, q: string) {
  const out: DriveFile[] = []
  for (let page = ''; ;) {
    const r = await (await call(c, `${API}?${new URLSearchParams({ q: `${q} and trashed=false`, fields: 'nextPageToken,files(id,name,modifiedTime,md5Checksum,appProperties)', pageSize: '1000', orderBy: 'createdTime', ...(page && { pageToken: page }) })}`)).json()
    out.push(...r.files)
    if (!(page = r.nextPageToken ?? '')) return out
  }
}
async function folderOf(c: Config) {
  const [found] = await list(c, `name='Tathagata' and mimeType='application/vnd.google-apps.folder' and 'root' in parents`)
  if (found) return found.id
  return (await (await call(c, `${API}?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Tathagata', mimeType: 'application/vnd.google-apps.folder' }) })).json()).id as string
}
/** Sube un archivo en dos pasos, el método que admite cualquier tamaño. */
async function put(c: Config, folder: string, name: string, blob: Blob, old?: string, equipo?: string) {
  const start = await call(c, `${UPLOAD}${old ? `/${old}` : ''}?uploadType=resumable&fields=id`, {
    method: old ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...(old ? {} : { name, parents: [folder] }), ...(equipo && { appProperties: { equipo } }) }),
  })
  const to = start.headers.get('Location')
  if (!to || !HOSTS.some((h) => to.startsWith(h))) throw new Error('Google Drive no ha aceptado el archivo.')
  await call(c, to, { method: 'PUT', body: blob })
}
async function get(c: Config, id: string) {
  const blob = await (await call(c, `${API}/${id}?alt=media`)).blob()
  if (!await isSealed(blob)) return blob
  if (!c.key) throw new WrongKey('Tu biblioteca en Drive está protegida. Escribe su contraseña.')
  return unseal(blob, c.key)
}
const pack = async (c: Config, blob: Blob) => (c.key ? seal(blob, c.key, c.salt) : blob)
const squeeze = async (x: unknown) => new Blob([await new Promise<Uint8Array>((ok, no) => gzip(new TextEncoder().encode(JSON.stringify(x)), (e, d) => (e ? no(e) : ok(d)))) as BlobPart])
const expand = async (b: Blob) => JSON.parse(new TextDecoder().decode(await new Promise<Uint8Array>(async (ok, no) => gunzip(new Uint8Array(await b.arrayBuffer()), (e, d) => (e ? no(e) : ok(d))))))

/* ---------- Unir ---------- */

/**
 * Une lo de aquí con los archivos de los demás. De cada uno se compara con lo último que se leyó de él.
 * La primera vez que se lee un archivo no hay con qué comparar: ahí se usan las listas de lo borrado,
 * para que un dispositivo atrasado no haga reaparecer lo que otro eliminó.
 */
export function combine(mine: Data, others: { file: string; stamp: string; snap: Snapshot }[], seen: Seen, dead: Dead) {
  let data = mine
  const lost: string[] = [], gone: string[] = [], next: Seen = { ...seen }
  const erased: Base = {}
  for (const d of [...others.map((o) => o.snap.dead), dead]) for (const k in d) erased[k] = d[k].print
  for (const o of others) {
    const m = merge(data, o.snap.data, seen[o.file]?.base ?? erased)
    data = m.data; lost.push(...m.lost); gone.push(...m.gone)
    next[o.file] = { stamp: o.stamp, base: baseOf(o.snap.data) }
  }
  return { data, seen: next, lost: [...new Set(lost)].filter((id) => mine.pages[id]), gone: [...new Set(gone)].filter((id) => mine.pages[id] && !data.pages[id]) }
}
/** Anota lo que estaba en el último envío y ya no está. Se olvida a los seis meses. */
export function bury(before: Base, now: Base, dead: Dead, at = Date.now()) {
  const out: Dead = {}
  for (const k in dead) if (!(k in now) && at - dead[k].at < 180 * 86_400_000) out[k] = dead[k]
  for (const k in before) if (!(k in now)) out[k] = { print: before[k], at }
  return out
}

const own = (c: Config) => `biblioteca-${c.device}`
const LABEL = { windows: 'Windows', mac: 'Mac', ipad: 'iPad o iPhone', android: 'Android', otro: 'Otro equipo' }

async function once(c: Config) {
  // La carpeta se busca cada vez: si el usuario la ha tirado a la papelera, se crea otra.
  const folder = await folderOf(c)
  let files = await list(c, `${quote(folder)} in parents`)
  const kv = async <T,>(k: string, or: T) => ((await db.kv.get(k))?.value ?? or) as T
  const seen = await kv<Seen>('drive-leido', {}), sent = await kv<{ print: string; sealed?: boolean }>('drive-enviado', { print: '' })
  const memory = await kv<{ base: Base; dead: Dead }>('drive-propio', { base: {}, dead: {} })
  const mine = await readLocal(), before = print(mine)
  const others: Parameters<typeof combine>[1] = [], metas: Record<string, Meta> = {}
  for (const f of files) {
    const stamp = f.md5Checksum ?? f.modifiedTime
    if (!f.name.startsWith('biblioteca-') || f.name === own(c) || seen[f.id]?.stamp === stamp) continue
    tell({ state: 'trabajando', text: `Leyendo la copia de ${f.appProperties?.equipo ?? 'otro dispositivo'}…` })
    const snap = await expand(await get(c, f.id)) as Snapshot
    if (snap.format !== 'tathagata-drive') continue
    if (snap.version > 1) throw new Error('Otro dispositivo usa una versión más nueva. Actualiza la aplicación en este.')
    others.push({ file: f.id, stamp, snap }); Object.assign(metas, snap.images)
  }
  const dead = bury(memory.base, baseOf(mine), memory.dead)
  const { data, seen: next, lost, gone } = combine(mine, others, seen, dead)

  // Imágenes: no cambian nunca, así que basta con llevar las que faltan a cada lado.
  const wanted = imagesOf(data), local = new Set(await db.images.toCollection().primaryKeys()), there = new Map(files.map((f) => [f.name, f.id])), fresh: StoredImage[] = []
  let n = 0
  for (const id of wanted) {
    n++
    const file = there.get(`archivo-${id}.s`) ?? there.get(`archivo-${id}`)
    if (local.has(id) || !file || !metas[id]) continue
    tell({ state: 'trabajando', text: `Recibiendo archivos (${n} de ${wanted.size})…` })
    fresh.push({ ...metas[id], blob: new Blob([await get(c, file)], { type: metas[id].type }) })
  }
  const changed = others.length ? await apply(before, data, fresh, lost, gone, [{ key: 'drive-leido', value: next }]) : []

  // Los archivos van antes que la biblioteca, para que nadie lea una que apunte a imágenes que aún no están.
  const images: Record<string, Meta> = {}
  n = 0
  for (const id of wanted) {
    n++
    const x = await db.images.get(id)
    if (!x) continue
    images[id] = { id, name: x.name, type: x.type, createdAt: x.createdAt }
    const name = `archivo-${id}${c.key ? '.s' : ''}`, plain = there.get(`archivo-${id}`)
    if (there.has(name) || (!c.key && there.has(`${name}.s`))) continue
    tell({ state: 'trabajando', text: `Enviando archivos (${n} de ${wanted.size})…` })
    await put(c, folder, name, await pack(c, x.blob))
    if (c.key && plain) await call(c, `${API}/${plain}`, { method: 'DELETE' })
  }
  const mark = print({ data, images }), old = there.get(own(c))
  if (mark !== sent.print || !old) {
    tell({ state: 'trabajando', text: 'Guardando en Drive…' })
    const now = baseOf(data), buried = bury(memory.base, now, dead), snap: Snapshot = { format: 'tathagata-drive', version: 1, device: LABEL[system()], at: Date.now(), data, images, dead: buried }
    // Drive conserva versiones anteriores de cada archivo: al poner contraseña se sustituye por uno nuevo, para que no quede ninguna legible.
    const swap = !!c.key && !!old && !sent.sealed
    await put(c, folder, own(c), await pack(c, await squeeze(snap)), swap ? undefined : old, LABEL[system()])
    if (swap) await call(c, `${API}/${old}`, { method: 'DELETE' })
    await db.kv.bulkPut([{ key: 'drive-enviado', value: { print: mark, sealed: !!c.key } }, { key: 'drive-propio', value: { base: now, dead: buried } }])
    files = [...files.filter((f) => f.name !== own(c)), { id: old ?? own(c), name: own(c), modifiedTime: new Date().toISOString(), appProperties: { equipo: LABEL[system()] } }]
  }
  return { changed, devices: files.filter((f) => f.name.startsWith('biblioteca-')).map((f) => ({ name: f.appProperties?.equipo ?? 'Otro equipo', at: f.modifiedTime, own: f.name === own(c) })).sort((a, b) => b.at.localeCompare(a.at)) }
}

let running: Promise<void> | null = null
const alone = <T,>(fn: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request('tathagata-drive', fn) as Promise<T> : fn())
/** Sincroniza ahora. Las llamadas simultáneas comparten el mismo trabajo, también entre pestañas. */
export function driveNow(): Promise<void> {
  running ??= alone(async () => {
    const c = await config()
    if (!c?.on) return
    try {
      if (!c.token || Date.now() > (c.until ?? 0)) throw new NeedsPermission()
      tell({ state: 'trabajando', text: 'Sincronizando…' })
      for (let i = 0; ; i++) try {
        const { changed, devices } = await once((await config())!)
        for (const id of changed) dispatchEvent(new CustomEvent('pagina-cambiada', { detail: id }))
        tell({ state: 'listo', text: 'Todo al día', at: Date.now(), devices })
        break
      } catch (e) {
        // 409: el usuario ha cambiado algo durante el proceso. TypeError: se ha cortado la conexión.
        if (i >= 4 || !(e instanceof TypeError ? navigator.onLine : e instanceof HttpError && [409, 429, 500, 502, 503].includes(e.status))) throw e
        await new Promise((ok) => setTimeout(ok, 700 * (i + 1)))
      }
    } catch (e) {
      if (e instanceof NeedsPermission) return tell({ state: 'permiso', text: 'Google pide confirmar el acceso cada cierto tiempo. Pulsa «Sincronizar ahora».' })
      const text = e instanceof TypeError ? (navigator.onLine ? 'Se corta la conexión con Google Drive. Se volverá a intentar en un minuto. Si sigue igual, puede que un bloqueador de anuncios, un antivirus, una VPN o la red estén bloqueando googleapis.com.' : 'Sin conexión. Se volverá a intentar al recuperarla.') : (e as Error).message
      tell({ state: e instanceof WrongKey ? 'clave' : 'error', text })
      throw new Error(text)
    }
  }).finally(() => { running = null })
  return running
}

export async function startDrive(wait = 45_000, retry = 60_000) {
  addEventListener('storage', (e) => { if (e.key === 'drive-vuelta' && e.newValue) readAnswer() })
  let timer: ReturnType<typeof setTimeout> | undefined, last = Date.now()
  const quiet = () => { if (navigator.onLine) driveNow().catch(() => {}) }
  // Tras un error se insiste cada minuto, también si se pulsó el botón a mano.
  let again: ReturnType<typeof setTimeout> | undefined
  onDrive(() => { clearTimeout(again); if (status.state === 'error') again = setTimeout(quiet, retry) })
  onDataChange(() => { if (running) return; clearTimeout(timer); timer = setTimeout(quiet, wait) })
  addEventListener('online', quiet)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' ? timer !== undefined : Date.now() - last > 60_000) { clearTimeout(timer); timer = undefined; last = Date.now(); quiet() }
  })
  await readAnswer()
  if (status.state === 'apagado' && (await config())?.on) { tell({ state: 'listo', text: '' }); quiet() }
}
