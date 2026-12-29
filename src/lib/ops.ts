import type { JSONContent } from '@tiptap/core'
import { COLORS, ROOT, db, type Album, type Kind, type Page, type Place, type Placement, type Relation } from '../db'
import { linkedPages, normalize, plainText, usedImages } from './text'

export const uid = () => crypto.randomUUID()
export const EMPTY_DOC: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }
const pick = () => COLORS[Math.floor(Math.random() * COLORS.length)]

// Identificadores deterministas: la misma referencia no puede existir dos veces.
export const placementId = (parentId: string, kind: Kind, refId: string) => `${parentId}|${kind}|${refId}`
export const placeRefId = (placeId: string, kind: Kind, refId: string) => `${placeId}|${kind}|${refId}`
export const linkId = (from: string, to: string) => `${from}>${to}`

/* ---------- Páginas ---------- */

export async function createPage(init: Partial<Page> = {}, albumId?: string, doc: JSONContent = EMPTY_DOC) {
  const now = Date.now()
  const page: Page = {
    id: uid(), title: '', subtitle: '', tagIds: [], color: pick(), templateId: 'lamina',
    fields: [], excerpt: '', createdAt: now, updatedAt: now, ...init,
  }
  await db.transaction('rw', [db.pages, db.contents, db.links, db.placements], async () => {
    await db.pages.add(page)
    await db.contents.add({ id: page.id, doc, text: '' })
    await saveContent(page.id, doc)
    if (albumId) await place(albumId, 'page', page.id)
  })
  return page.id
}

export const updatePage = (id: string, changes: Partial<Page>) => db.pages.update(id, { ...changes, updatedAt: Date.now() })

export async function saveContent(id: string, doc: JSONContent) {
  await db.transaction('rw', [db.pages, db.contents, db.links], async () => {
    if (!(await db.pages.get(id))) return // eliminada mientras se editaba
    const text = plainText(doc)
    await db.contents.put({ id, doc, text: normalize(text) })
    await db.pages.update(id, { excerpt: text.slice(0, 220), updatedAt: Date.now() })
    // Sincroniza los hipervínculos conservando qué enlaces decidió mostrar el usuario.
    const wanted = (await db.pages.bulkGet(linkedPages(doc))).filter((p) => p && p.id !== id).map((p) => p!.id)
    const old = await db.links.where('from').equals(id).toArray()
    await db.links.bulkDelete(old.filter((l) => !wanted.includes(l.to)).map((l) => l.id))
    const known = new Set(old.map((l) => l.to))
    await db.links.bulkAdd(wanted.filter((t) => !known.has(t)).map((to) => ({ id: linkId(id, to), from: id, to, visible: false })))
  })
}

export async function deletePage(id: string) {
  await db.transaction('rw', [db.pages, db.contents, db.links, db.placements, db.relations, db.placeRefs, db.positions], async () => {
    await db.pages.delete(id)
    await db.contents.delete(id)
    await db.positions.delete(id)
    await db.links.where('from').equals(id).or('to').equals(id).delete()
    await db.relations.where('from').equals(id).or('to').equals(id).delete()
    await db.placements.where('[kind+refId]').equals(['page', id]).delete()
    await db.placeRefs.where('[kind+refId]').equals(['page', id]).delete()
  })
}

/* ---------- Álbumes ---------- */

export async function createAlbum(init: Partial<Album> = {}, parentId = ROOT) {
  const now = Date.now()
  const album: Album = { id: uid(), title: '', description: '', color: pick(), createdAt: now, updatedAt: now, ...init }
  await db.transaction('rw', db.albums, db.placements, async () => {
    await db.albums.add(album)
    await place(parentId, 'album', album.id)
  })
  return album.id
}

export const updateAlbum = (id: string, changes: Partial<Album>) => db.albums.update(id, { ...changes, updatedAt: Date.now() })

/** Todos los álbumes contenidos en `rootId`, incluido él mismo. Tolera ciclos. */
export function descendantAlbums(rootId: string, placements: Placement[]): Set<string> {
  const kids = new Map<string, string[]>()
  for (const p of placements) if (p.kind === 'album') kids.set(p.parentId, [...(kids.get(p.parentId) ?? []), p.refId])
  const seen = new Set<string>()
  const stack = [rootId]
  while (stack.length) {
    const id = stack.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    stack.push(...(kids.get(id) ?? []))
  }
  return seen
}

export function pagesInAlbum(albumId: string, placements: Placement[]): Set<string> {
  const albums = descendantAlbums(albumId, placements)
  return new Set(placements.filter((p) => p.kind === 'page' && albums.has(p.parentId)).map((p) => p.refId))
}

/** Añade una referencia. Un álbum no puede acabar dentro de sí mismo. */
export async function place(parentId: string, kind: Kind, refId: string) {
  await db.transaction('rw', db.placements, async () => {
    if (kind === 'album' && descendantAlbums(refId, await db.placements.toArray()).has(parentId))
      throw new Error('Un álbum no puede contenerse a sí mismo.')
    const id = placementId(parentId, kind, refId)
    if (await db.placements.get(id)) return
    const siblings = await db.placements.where('parentId').equals(parentId).toArray()
    await db.placements.add({ id, parentId, kind, refId, order: Math.max(0, ...siblings.map((s) => s.order)) + 1 })
    // Al entrar en otro álbum deja de estar suelto en el nivel principal.
    if (kind === 'album' && parentId !== ROOT) await db.placements.delete(placementId(ROOT, 'album', refId))
  })
}

/** Quita la referencia; el elemento original y sus otras ubicaciones permanecen. */
export async function unplace(parentId: string, kind: Kind, refId: string) {
  await db.transaction('rw', db.placements, async () => {
    await db.placements.delete(placementId(parentId, kind, refId))
    if (kind === 'album') await rescue(refId)
  })
}

/** Un álbum sin ubicación vuelve al nivel principal para no quedar inaccesible. */
async function rescue(albumId: string) {
  if (!(await db.placements.where('[kind+refId]').equals(['album', albumId]).count())) await place(ROOT, 'album', albumId)
}

/** Identificador de un álbum dibujado como nodo. */
export const albumNode = (id: string) => `a:${id}`

/** Copia el álbum y sus subálbumes. Las páginas no se copian: ambos apuntan a las mismas. */
export async function duplicateAlbum(id: string, parentId = ROOT) {
  return db.transaction('rw', db.albums, db.placements, async () => {
    const all = await db.placements.toArray(), now = Date.now()
    const source = (await db.albums.bulkGet([...descendantAlbums(id, all)])).filter((a) => !!a)
    const copy = new Map(source.map((a) => [a.id, uid()]))
    await db.albums.bulkAdd(source.map((a) => ({ ...a, id: copy.get(a.id)!, title: a.id === id ? `${a.title || 'Sin título'} (copia)` : a.title, createdAt: now, updatedAt: now })))
    await db.placements.bulkAdd(all.filter((p) => copy.has(p.parentId) && (p.kind === 'page' || copy.has(p.refId))).map((p) => {
      const parent = copy.get(p.parentId)!, refId = p.kind === 'album' ? copy.get(p.refId)! : p.refId
      return { ...p, id: placementId(parent, p.kind, refId), parentId: parent, refId }
    }))
    await place(parentId, 'album', copy.get(id)!)
    return copy.get(id)!
  })
}

/** Coloca un elemento en el lugar de otro de la misma lista. */
export async function dropPlacement(id: string, onto: string) {
  await db.transaction('rw', db.placements, async () => {
    const [a, b] = await db.placements.bulkGet([id, onto])
    if (!a || !b || a.id === b.id || a.parentId !== b.parentId || a.kind !== b.kind) return
    const list = (await db.placements.where('parentId').equals(a.parentId).toArray()).filter((x) => x.kind === a.kind).sort((x, y) => x.order - y.order)
    const to = list.findIndex((x) => x.id === onto)
    list.splice(list.findIndex((x) => x.id === id), 1)
    list.splice(to, 0, a)
    await db.placements.bulkPut(list.map((x, order) => ({ ...x, order: order + 1 })))
  })
}

export async function movePlacement(p: Placement, delta: -1 | 1) {
  await db.transaction('rw', db.placements, async () => {
    const list = (await db.placements.where('parentId').equals(p.parentId).toArray())
      .filter((x) => x.kind === p.kind).sort((a, b) => a.order - b.order)
    const i = list.findIndex((x) => x.id === p.id)
    const j = i + delta
    if (i < 0 || j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    await db.placements.bulkPut(list.map((x, order) => ({ ...x, order: order + 1 })))
  })
}

/** Elimina el álbum, no lo que contiene. */
export async function deleteAlbum(id: string) {
  await db.transaction('rw', db.albums, db.placements, db.placeRefs, db.positions, async () => {
    await db.positions.delete(albumNode(id))
    const children = await db.placements.where('parentId').equals(id).toArray()
    await db.albums.delete(id)
    await db.placements.where('parentId').equals(id).delete()
    await db.placements.where('[kind+refId]').equals(['album', id]).delete()
    await db.placeRefs.where('[kind+refId]').equals(['album', id]).delete()
    for (const c of children) if (c.kind === 'album') await rescue(c.refId)
  })
}

/* ---------- Etiquetas, relaciones y lugares ---------- */

export async function ensureTag(name: string) {
  const clean = name.trim().replace(/^#/, '')
  const found = (await db.tags.toArray()).find((t) => normalize(t.name) === normalize(clean))
  if (found) return found.id
  const id = uid()
  await db.tags.add({ id, name: clean, color: pick() })
  return id
}

export async function deleteTag(id: string) {
  await db.transaction('rw', db.tags, db.pages, async () => {
    await db.tags.delete(id)
    await db.pages.where('tagIds').equals(id).modify((p) => { p.tagIds = p.tagIds.filter((t) => t !== id) })
  })
}

export async function createRelation(r: Omit<Relation, 'id' | 'visible'>) {
  if (r.from === r.to) throw new Error('Una página no puede relacionarse consigo misma.')
  const id = uid()
  await db.relations.add({ id, visible: true, ...r })
  return id
}

export async function savePlace(p: Omit<Place, 'createdAt' | 'updatedAt'>) {
  const old = await db.places.get(p.id)
  await db.places.put({ ...p, createdAt: old?.createdAt ?? Date.now(), updatedAt: Date.now() })
}

export type ZoneLook = Pick<Place, 'color' | 'fill' | 'lineAlpha' | 'fillAlpha'>
export const stylePlace = (id: string, look: Partial<ZoneLook>) => db.places.update(id, { ...look, updatedAt: Date.now() })

export const linkPlace = (placeId: string, kind: Kind, refId: string) =>
  db.placeRefs.put({ id: placeRefId(placeId, kind, refId), placeId, kind, refId })

export async function deletePlace(id: string) {
  await db.transaction('rw', db.places, db.placeRefs, async () => {
    await db.places.delete(id)
    await db.placeRefs.where('placeId').equals(id).delete()
  })
}

/* ---------- Imágenes ---------- */

export async function storeImage(file: File) {
  if (!file.type.startsWith('image/')) throw new Error('El archivo no es una imagen.')
  const id = uid()
  await db.images.add({ id, name: file.name, type: file.type, blob: file, createdAt: Date.now() })
  return id
}

/** Borra imágenes que ya no usa nadie. Respeta las recientes por si se deshace un cambio. */
export async function collectImages(minAge = 24 * 3600_000) {
  return db.transaction('rw', db.images, db.pages, db.albums, db.contents, async () => {
    const used = new Set<string>()
    await db.contents.each((c) => usedImages(c.doc).forEach((i) => used.add(i)))
    await db.pages.each((p) => { if (p.coverId) used.add(p.coverId) })
    await db.albums.each((a) => { if (a.coverId) used.add(a.coverId) })
    const limit = Date.now() - minAge
    return db.images.filter((i) => !used.has(i.id) && i.createdAt <= limit).delete()
  })
}

/* ---------- Búsqueda ---------- */

/** Devuelve ids de página que contienen todas las palabras, primero las que coinciden en el título. */
export async function searchPages(query: string, limit = Infinity): Promise<string[]> {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const tags = new Map((await db.tags.toArray()).map((t) => [t.id, normalize(t.name)]))
  const heads = new Map<string, { title: string; rest: string }>()
  await db.pages.each((p) => heads.set(p.id, {
    title: normalize(p.title),
    rest: normalize([p.subtitle, p.notes ?? '', ...p.fields.flatMap((f) => [f.name, f.value])].join(' ')) + ' ' + p.tagIds.map((t) => tags.get(t)).join(' '),
  }))
  const hits: { id: string; score: number }[] = []
  await db.contents.each((c) => {
    const h = heads.get(c.id)
    if (!h) return
    const all = `${h.title} ${h.rest} ${c.text}`
    if (!words.every((w) => all.includes(w))) return
    const q = words.join(' ')
    const score = h.title === q ? 4 : h.title.startsWith(q) ? 3 : words.every((w) => h.title.includes(w)) ? 2 : words.every((w) => h.rest.includes(w)) ? 1 : 0
    hits.push({ id: c.id, score })
  })
  return hits.sort((a, b) => b.score - a.score).slice(0, limit).map((h) => h.id)
}
