import { db } from '../db'

interface Reply { id: number; img?: ImageBitmap; blob?: Blob }
let worker: Worker | null | undefined, last = 0, open = 0
const waiting = new Map<number, (r: Reply) => void>(), queue: (() => void)[] = []
const reply = (r: Reply) => { const f = waiting.get(r.id); if (f) { waiting.delete(r.id); f(r) } }

/** Reduce una imagen guardada, unas pocas a la vez. Sin respuesta si el navegador no puede. */
async function reduce(imageId: string, size: number, square: boolean): Promise<Reply | undefined> {
  if (open >= 3) await new Promise<void>((ok) => queue.push(ok))
  open++
  try {
    const blob = (await db.images.get(imageId))?.blob
    if (!blob || (worker === undefined && !('OffscreenCanvas' in window))) return
    if (worker === undefined) {
      worker = new Worker(new URL('./pictures.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }) => reply(data)
      worker.onerror = () => { worker = null; for (const id of [...waiting.keys()]) reply({ id }) }
    }
    if (!worker || /svg|gif/.test(blob.type)) return
    const id = ++last
    return await new Promise<Reply>((ok) => { waiting.set(id, ok); worker!.postMessage({ id, blob, size, square }) })
  } finally { open--; queue.shift()?.() }
}

const thumbs = new Map<string, Promise<string | undefined>>()
/** Dirección de una miniatura cuyo lado corto mide como mucho `size`, o nada si no se puede reducir. */
export function thumbUrl(imageId: string, size: number) {
  const key = `${size}/${imageId}`
  let t = thumbs.get(key)
  if (!t) {
    t = reduce(imageId, size, false).then((r) => { if (!r?.blob) { thumbs.delete(key); return } return URL.createObjectURL(r.blob) }, () => { thumbs.delete(key); return undefined })
    thumbs.set(key, t)
    if (thumbs.size > 3000) { const [old, url] = thumbs.entries().next().value!; thumbs.delete(old); void url.then((u) => u && URL.revokeObjectURL(u)) }
  }
  return t
}
/** Recorte cuadrado listo para dibujar en un lienzo. */
export async function squarePicture(imageId: string, size: number): Promise<CanvasImageSource | undefined> {
  const r = await reduce(imageId, size, true)
  if (r?.img) return r.img
  const blob = (await db.images.get(imageId))?.blob
  if (!blob) return
  const url = URL.createObjectURL(blob), img = new Image()
  try {
    img.src = url; await img.decode()
    const c = document.createElement('canvas'), w = img.naturalWidth || size, h = img.naturalHeight || size, side = Math.min(w, h), g = c.getContext('2d')!
    c.width = c.height = size; g.imageSmoothingQuality = 'high'
    g.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size)
    return c
  } catch { return } finally { URL.revokeObjectURL(url) }
}
