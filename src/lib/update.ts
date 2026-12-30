import { registerSW } from 'virtual:pwa-register'
import { isDesktopApp } from './install'

let ready = false, reg: ServiceWorkerRegistration | undefined, apply: ((reload?: boolean) => Promise<void>) | undefined
const tell = () => dispatchEvent(new Event('version-nueva'))
export const updateReady = () => ready
export const onUpdate = (fn: () => void) => { addEventListener('version-nueva', fn); return () => removeEventListener('version-nueva', fn) }

/** La versión nueva se descarga sola, pero espera a que el usuario la acepte: así no se recarga a mitad de una edición. */
export function startUpdates() {
  apply = registerSW({ onNeedRefresh() { ready = true; tell() }, onRegisteredSW(_url, r) { reg = r } })
  // El programa de escritorio se actualiza por su cuenta.
  if (isDesktopApp()) return
  const look = () => { if (navigator.onLine) reg?.update().catch(() => {}) }
  setInterval(look, 3600_000)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look() })
}
export async function applyUpdate() {
  // Si el aviso llega de otra pestaña que ya la aplicó, basta con recargar.
  setTimeout(() => location.reload(), 4000)
  await apply?.(true)
}
/** Busca ahora. Devuelve si hay una versión preparada. */
export async function lookForUpdate() {
  if (!reg) return ready
  await reg.update()
  const next = reg.installing
  if (next) await new Promise<void>((ok) => { const f = () => { if (next.state !== 'installing') ok() }; next.addEventListener('statechange', f); setTimeout(ok, 60_000); f() })
  if (reg.waiting) { ready = true; tell() }
  return ready
}
