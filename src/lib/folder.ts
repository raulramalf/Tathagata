import Dexie from 'dexie'
import { db } from '../db'
import { exportLibrary } from './backup'

/**
 * Copia automática en una carpeta elegida por el usuario. Si esa carpeta la sincroniza Google Drive,
 * OneDrive o similar, la copia queda además fuera del equipo. Solo existe en Chrome y Edge de escritorio.
 */
type Dir = FileSystemDirectoryHandle & {
  queryPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>
  values: () => AsyncIterable<FileSystemHandle>
}
const KEEP = 10
const NAME = /^tathagata-\d{4}-\d\d-\d\d\.zip$/

export const folderSupported = () => 'showDirectoryPicker' in window
export type FolderState = { name: string; state: 'activa' | 'permiso' } | null

const handle = async () => (await db.kv.get('carpeta'))?.value as Dir | undefined
export async function folderState(): Promise<FolderState> {
  const h = await handle()
  if (!h) return null
  const p = await h.queryPermission?.({ mode: 'readwrite' }) ?? 'granted'
  return { name: h.name, state: p === 'granted' ? 'activa' : 'permiso' }
}
export async function chooseFolder() {
  const h: Dir = await (window as any).showDirectoryPicker({ id: 'tathagata', mode: 'readwrite' })
  await db.kv.put({ key: 'carpeta', value: h })
  await writeCopy()
}
/** Tras cerrar el navegador puede volver a pedir permiso; solo se puede solicitar al pulsar un botón. */
export async function resumeFolder() {
  const h = await handle()
  if (h && (await h.requestPermission?.({ mode: 'readwrite' }) ?? 'granted') === 'granted') await writeCopy()
}
export const forgetFolder = () => db.kv.delete('carpeta')

export async function writeCopy() {
  const h = await handle()
  if (!h || (await folderState())?.state !== 'activa') return false
  const day = new Date().toLocaleDateString('sv'), blob = await exportLibrary()
  // Primero se escribe entera; el archivo anterior no se toca hasta que la nueva está completa.
  const file = await h.getFileHandle(`tathagata-${day}.zip`, { create: true }), w = await file.createWritable()
  await w.write(blob)
  await w.close()
  const old: string[] = []
  for await (const f of h.values()) if (f.kind === 'file' && NAME.test(f.name)) old.push(f.name)
  for (const n of old.sort().slice(0, -KEEP)) await h.removeEntry(n)
  markCopied()
  return true
}
export function markCopied() {
  localStorage.setItem('ultima-copia', new Date().toLocaleDateString('sv'))
  dispatchEvent(new Event('copia'))
}

/** Avisa cuando cambian los datos del usuario, no los auxiliares (versiones, papelera, ajustes). */
export function onDataChange(fn: () => void) {
  const mine = /^idb:\/\/tathagata\/(?!kv|versions|trash)/
  const listen = (parts: Record<string, unknown>) => { if (Object.keys(parts).some((k) => mine.test(k))) fn() }
  Dexie.on('storagemutated', listen as any)
  return () => Dexie.on('storagemutated').unsubscribe(listen as any)
}

let timer: ReturnType<typeof setTimeout> | undefined
export function startAutoCopy(wait = 60_000) {
  return onDataChange(() => { clearTimeout(timer); timer = setTimeout(() => { writeCopy().catch(console.error) }, wait) })
}
