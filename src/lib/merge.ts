import { ROOT } from '../db'
import { usedImages, linkedPages } from './text'

/** Tablas que viajan entre dispositivos. `contents` va unida a su página. */
export const SYNCED = ['pages', 'albums', 'placements', 'tags', 'relations', 'relationTypes', 'links', 'places', 'placeRefs', 'templates', 'views', 'positions', 'sources', 'cards', 'routes', 'overlays', 'jots', 'pageTypes'] as const
export type Data = Record<string, Record<string, any>>
/** Resumen de cada elemento en la última sincronización: `tabla/id` → huella. */
export type Base = Record<string, string>

/** Texto estable: no depende del orden de las claves. */
const stable = (x: any): string => (Array.isArray(x) ? `[${x.map(stable).join()}]`
  : x && typeof x === 'object' ? `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(x[k])}`).join()}}` : JSON.stringify(x) ?? 'null')
export function print(x: any) {
  const s = stable(x)
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${s.length.toString(36)}`
}
export function baseOf(d: Data): Base {
  const out: Base = {}
  for (const t of SYNCED) for (const id in d[t]) out[`${t}/${id}`] = print(d[t][id])
  return out
}

/**
 * Une lo de aquí y lo de allí comparando con la última vez que estuvieron iguales, para distinguir
 * «borrado» de «todavía no recibido». Editar gana a borrar; entre dos ediciones, la más reciente.
 * `lost` son las páginas de aquí cuya edición queda sustituida.
 */
export function merge(mine: Data, theirs: Data, base: Base) {
  const out: Data = {}, lost: string[] = [], gone: string[] = []
  for (const t of SYNCED) {
    const a = mine[t] ?? {}, b = theirs[t] ?? {}, r: Record<string, any> = (out[t] = {})
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const x = a[id], y = b[id], old = base[`${t}/${id}`], px = x && print(x), py = y && print(y)
      let win: any
      if (px === py) win = x
      else if (px === old) win = y // aquí no ha cambiado
      else if (py === old) win = x
      else if (!x || !y) win = x ?? y
      else {
        const age = (v: any) => (v.updatedAt ?? v.page?.updatedAt ?? v.due ?? 0)
        win = age(x) > age(y) ? x : y
        if (t === 'pages' && win === y) lost.push(id)
      }
      if (win) r[id] = win
      else if (x && t === 'pages') gone.push(id)
    }
  }
  return { data: tidy(out), lost, gone }
}

/** Quita referencias a lo que ya no existe y asegura que todo álbum sea accesible. */
export function tidy(d: Data) {
  const page = (id: string) => id in d.pages, album = (id: string) => id in d.albums, ref = (r: any) => (r.kind === 'page' ? page : album)(r.refId)
  const keep = (t: string, ok: (x: any) => boolean) => { for (const id in d[t]) if (!ok(d[t][id])) delete d[t][id] }
  keep('placements', (x) => ref(x) && (x.parentId === ROOT || album(x.parentId)))
  keep('relations', (x) => page(x.from) && page(x.to))
  keep('links', (x) => page(x.from) && page(x.to) && linkedPages(d.pages[x.from].doc).includes(x.to))
  keep('placeRefs', (x) => x.placeId in d.places && ref(x))
  keep('cards', (x) => page(x.pageId))
  const reach = new Set<string>(), visit = (id: string) => {
    for (const k in d.placements) { const p = d.placements[k]; if (p.parentId === id && p.kind === 'album' && !reach.has(p.refId)) { reach.add(p.refId); visit(p.refId) } }
  }
  visit(ROOT)
  for (const id in d.albums) if (!reach.has(id)) {
    const k = `${ROOT}|album|${id}`
    d.placements[k] = { id: k, parentId: ROOT, kind: 'album', refId: id, order: 9999 }
    reach.add(id); visit(id)
  }
  return d
}

export function imagesOf(d: Data) {
  const out = new Set<string>()
  for (const id in d.pages) { const p = d.pages[id]; usedImages(p.doc).forEach((i) => out.add(i)); if (p.page.coverId) out.add(p.page.coverId) }
  for (const id in d.albums) if (d.albums[id].coverId) out.add(d.albums[id].coverId)
  for (const id in d.overlays ?? {}) out.add(d.overlays[id].imageId)
  return out
}
