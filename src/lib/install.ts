/** Dónde se ejecuta la aplicación y cómo se instala en cada dispositivo. */
export type System = 'windows' | 'mac' | 'ipad' | 'android' | 'otro'
export const isDesktopApp = () => typeof location !== 'undefined' && location.protocol === 'app:'
export const isInstalled = () => isDesktopApp() || matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

/** El iPad se presenta como un Mac: solo se distingue porque tiene pantalla táctil. */
export function detect(ua: string, touch: number): System {
  if (/android/i.test(ua)) return 'android'
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && touch > 1)) return 'ipad'
  if (/windows/i.test(ua)) return 'windows'
  return /macintosh/i.test(ua) ? 'mac' : 'otro'
}
export const system = () => detect(navigator.userAgent, navigator.maxTouchPoints)

interface Prompt extends Event { prompt: () => Promise<{ outcome: string }> }
let waiting: Prompt | null = null
const heard = new Set<() => void>()
const tell = () => heard.forEach((f) => f())
/** Chrome y Edge ofrecen instalar una sola vez, al arrancar: hay que guardarlo para el botón. */
export function listenInstall() {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); waiting = e as Prompt; tell() })
  addEventListener('appinstalled', () => { waiting = null; tell() })
}
export const canPrompt = () => !!waiting
export const onPrompt = (f: () => void) => { heard.add(f); return () => { heard.delete(f) } }
export async function promptInstall() { const e = waiting; waiting = null; await e?.prompt(); tell() }
