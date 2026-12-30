import Dexie from 'dexie'
import type { JSONContent } from '@tiptap/core'
import { COLORS, ROOT, db, type Album, type Kind, type Page, type PageType, type Place, type Placement, type Relation, type Trash } from '../db'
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
  await db.transaction('rw', [db.pages, db.contents, db.links, db.placements, db.versions], async () => {
    await db.pages.add(page)
    await db.contents.add({ id: page.id, doc, text: '' })
    await saveContent(page.id, doc, false)
    if (albumId) await place(albumId, 'page', page.id)
  })
  return page.id
}

const EVERY = 10 * 60_000, VERSIONS = 40
const HEAD = ['title', 'subtitle', 'fields', 'notes', 'coverId', 'when'] as const
/** Guarda cómo estaba la página antes del cambio, como mucho una vez cada diez minutos. */
async function snapshot(id: string) {
  const old = (await db.versions.where('pageId').equals(id).toArray()).sort((a, b) => b.at - a.at)
  if (old[0] && Date.now() - old[0].at < EVERY) return
  const [page, content] = await Promise.all([db.pages.get(id), db.contents.get(id)])
  if (!page || !content || (!page.title && !page.excerpt)) return
  const { title, subtitle, fields, notes, coverId, when } = page
  const head = { title, subtitle, fields, notes, coverId, when }
  if (old[0] && JSON.stringify([old[0].page, old[0].doc]) === JSON.stringify([head, content.doc])) return
  await db.versions.add({ id: uid(), pageId: id, at: Date.now(), page: head, doc: content.doc })
  await db.versions.bulkDelete(old.slice(VERSIONS - 1).map((v) => v.id))
}

export const updatePage = (id: string, changes: Partial<Page>, keep = true) => db.transaction('rw', db.pages, db.contents, db.versions, async () => {
  if (keep && HEAD.some((k) => k in changes)) await snapshot(id)
  return db.pages.update(id, { ...changes, updatedAt: Date.now() })
})
/** Fijar no es editar: no cambia la fecha de modificación. */
export type State = 'pendiente' | 'proceso' | 'completada'
export const STATES: [State, string][] = [['pendiente', 'Pendiente'], ['proceso', 'En proceso'], ['completada', 'Completada']]
export const stateOf = (p: Pick<Page, 'done' | 'doing'>): State => (p.done ? 'completada' : p.doing ? 'proceso' : 'pendiente')
export const setState = (ids: string | string[], state: State) => db.pages.where('id').anyOf(ids).modify((p) => {
  const was = p.done
  p.done = state === 'completada'; p.doing = state === 'proceso'
  if (!p.done) delete p.doneAt
  else if (!was) p.doneAt = Date.now()
})
/** Páginas de un álbum y sus subálbumes, y cuántas están completadas. Cada página cuenta una vez. */
export function albumProgress(albumId: string, placements: Placement[], pages: Map<string, Page>) {
  const list = [...pagesInAlbum(albumId, placements)].flatMap((id) => pages.get(id) ?? [])
  return { total: list.length, done: list.filter((p) => p.done).length }
}
export const setFav = (kind: Kind, id: string, fav: boolean) => (kind === 'page' ? db.pages.update(id, { fav }) : db.albums.update(id, { fav }))

export async function saveContent(id: string, doc: JSONContent, keep = true) {
  await db.transaction('rw', [db.pages, db.contents, db.links, db.versions], async () => {
    if (!(await db.pages.get(id))) return // eliminada mientras se editaba
    if (keep) await snapshot(id)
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

/** Guarda en la papelera las filas que se van a borrar. */
async function discard(kind: Trash['kind'], refId: string, title: string, rows: Trash['rows']) {
  await db.trash.put({ id: `${kind}:${refId}`, kind, refId, title, at: Date.now(), rows })
}

export async function deletePage(id: string, bin = true) {
  await db.transaction('rw', [db.pages, db.contents, db.links, db.placements, db.relations, db.placeRefs, db.positions, db.cards, db.versions, db.trash], async () => {
    const page = await db.pages.get(id)
    if (page && bin) await discard('page', id, page.title, {
      pages: [page], contents: await db.contents.where('id').equals(id).toArray(), positions: await db.positions.where('id').equals(id).toArray(),
      links: await db.links.where('from').equals(id).or('to').equals(id).toArray(), relations: await db.relations.where('from').equals(id).or('to').equals(id).toArray(),
      placements: await db.placements.where('[kind+refId]').equals(['page', id]).toArray(), placeRefs: await db.placeRefs.where('[kind+refId]').equals(['page', id]).toArray(),
      cards: await db.cards.where('pageId').equals(id).toArray(),
    })
    if (!bin) await db.versions.where('pageId').equals(id).delete()
    await db.cards.where('pageId').equals(id).delete()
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
export async function deleteAlbum(id: string, bin = true) {
  await db.transaction('rw', db.albums, db.placements, db.placeRefs, db.positions, db.trash, async () => {
    const album = await db.albums.get(id)
    if (album && bin) await discard('album', id, album.title, {
      albums: [album], positions: await db.positions.where('id').equals(albumNode(id)).toArray(), placeRefs: await db.placeRefs.where('[kind+refId]').equals(['album', id]).toArray(),
      placements: [...await db.placements.where('parentId').equals(id).toArray(), ...await db.placements.where('[kind+refId]').equals(['album', id]).toArray()],
    })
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

/** Aplica un tipo: añade los datos que le faltan a la página sin tocar los que ya tiene. */
export function typeFields(page: Pick<Page, 'fields'>, before: PageType | undefined, type: PageType | undefined): Page['fields'] {
  // Los datos vacíos que propuso el tipo anterior sobran al cambiarlo.
  const kept = page.fields.filter((f) => f.value.trim() || !before?.fields.includes(f.name) || type?.fields.includes(f.name))
  const has = new Set(kept.map((f) => normalize(f.name.trim())))
  return [...kept, ...(type?.fields ?? []).filter((n) => !has.has(normalize(n))).map((name) => ({ name, value: '' }))]
}

/* ---------- Cambios en grupo ---------- */

export const tagPages = (ids: string[], tagId: string, on: boolean) => db.pages.where('id').anyOf(ids).modify((p) => {
  const rest = p.tagIds.filter((t) => t !== tagId)
  if (on === p.tagIds.includes(tagId)) return
  p.tagIds = on ? [...rest, tagId] : rest
  p.updatedAt = Date.now()
})
export const placePages = (albumId: string, ids: string[]) => db.transaction('rw', db.placements, async () => { for (const id of ids) await place(albumId, 'page', id) })
export const typePages = (ids: string[], typeId: string | undefined, types: PageType[]) => db.transaction('rw', db.pages, async () => {
  for (const p of await db.pages.where('id').anyOf(ids).toArray()) {
    const find = (id?: string) => types.find((t) => t.id === id)
    await db.pages.update(p.id, { typeId, fields: typeFields(p, find(p.typeId), find(typeId)), updatedAt: Date.now() })
  }
})

/* ---------- Notas rápidas ---------- */

export const addJot = (text: string) => { const now = Date.now(); return db.jots.add({ id: uid(), text: text.trim(), createdAt: now, updatedAt: now }) }
const paragraphs = (text: string): JSONContent[] => text.split(/\n+/).filter((l) => l.trim()).map((l) => ({ type: 'paragraph', content: [{ type: 'text', text: l.trim() }] }))
/** La primera línea da el título, si es corta; el resto pasa al texto. */
export async function jotToPage(id: string) {
  return db.transaction('rw', [db.jots, db.pages, db.contents, db.links, db.placements, db.versions], async () => {
    const jot = await db.jots.get(id)
    if (!jot) return
    const [first, ...rest] = jot.text.split('\n'), short = first.length <= 80
    const body = paragraphs(short ? rest.join('\n') : jot.text)
    const page = await createPage({ title: short ? first.trim() : `${first.slice(0, 60).replace(/\s+\S*$/, '')}…` }, undefined, body.length ? { type: 'doc', content: body } : EMPTY_DOC)
    await db.jots.delete(id)
    return page
  })
}
export async function jotIntoPage(id: string, pageId: string) {
  await db.transaction('rw', [db.jots, db.pages, db.contents, db.links, db.versions], async () => {
    const [jot, content] = await Promise.all([db.jots.get(id), db.contents.get(pageId)])
    if (!jot || !content) return
    const old = (content.doc.content ?? []).filter((n, i, all) => !(i === all.length - 1 && n.type === 'paragraph' && !n.content?.length))
    await saveContent(pageId, { type: 'doc', content: [...old, ...paragraphs(jot.text)] })
    await db.jots.delete(id)
  })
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

export async function deletePlace(id: string, bin = true) {
  await db.transaction('rw', db.places, db.placeRefs, db.trash, async () => {
    const x = await db.places.get(id)
    if (x && bin) await discard('place', id, x.name, { places: [x], placeRefs: await db.placeRefs.where('placeId').equals(id).toArray() })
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

const MEDIA = { audio: /^audio\//, video: /^video\//, pdf: /^application\/pdf$/ }
export type MediaKind = keyof typeof MEDIA
const MAX_MEDIA = 200e6
/** Audio, vídeo y PDF se guardan junto a las imágenes: viajan igual en las copias. */
export async function storeMedia(file: File) {
  const kind = (Object.keys(MEDIA) as MediaKind[]).find((k) => MEDIA[k].test(file.type))
  if (!kind) throw new Error(`«${file.name}» no es un audio, un vídeo ni un PDF.`)
  if (file.size > MAX_MEDIA) throw new Error(`«${file.name}» ocupa más de 200 MB. Los archivos tan grandes harían muy pesadas las copias.`)
  const id = uid()
  await db.images.add({ id, name: file.name, type: file.type, blob: file, createdAt: Date.now() })
  return { id, kind, name: file.name }
}

/** Borra imágenes que ya no usa nadie. Respeta las recientes por si se deshace un cambio. */
export async function collectImages(minAge = 24 * 3600_000) {
  return db.transaction('rw', [db.images, db.pages, db.albums, db.contents, db.trash, db.versions, db.overlays], async () => {
    const used = new Set<string>()
    // Lo que se puede recuperar también conserva sus imágenes.
    await db.versions.each((v) => { usedImages(v.doc).forEach((i) => used.add(i)); if (v.page.coverId) used.add(v.page.coverId) })
    await db.trash.each((t) => {
      for (const c of (t.rows.contents ?? []) as { doc: JSONContent }[]) usedImages(c.doc).forEach((i) => used.add(i))
      for (const p of [...(t.rows.pages ?? []), ...(t.rows.albums ?? [])] as { coverId?: string }[]) if (p.coverId) used.add(p.coverId)
    })
    await db.contents.each((c) => usedImages(c.doc).forEach((i) => used.add(i)))
    await db.pages.each((p) => { if (p.coverId) used.add(p.coverId) })
    await db.albums.each((a) => { if (a.coverId) used.add(a.coverId) })
    await db.overlays.each((o) => { used.add(o.imageId) })
    const limit = Date.now() - minAge
    return db.images.filter((i) => !used.has(i.id) && i.createdAt <= limit).delete()
  })
}

/* ---------- Búsqueda ---------- */

/** Devuelve ids de página que contienen todas las palabras, primero las que coinciden en el título. */
interface Entry { id: string; title: string; rest: string; all: string }
let entries: Promise<Entry[]> | null = null, forget: ReturnType<typeof setTimeout> | undefined
Dexie.on('storagemutated', (parts) => { if (Object.keys(parts).some((k) => /\/(pages|contents|tags)\//.test(k))) entries = null })
/** Texto de toda la biblioteca listo para buscar. Se rehace solo si algo cambia y se suelta al dejar de usarlo. */
async function searchable(): Promise<Entry[]> {
  const tags = new Map((await db.tags.toArray()).map((t) => [t.id, normalize(t.name)])), heads = new Map<string, Entry>(), out: Entry[] = []
  await db.pages.each((p) => { heads.set(p.id, {
    id: p.id, title: normalize(p.title), all: '',
    rest: normalize([p.subtitle, p.notes ?? '', ...p.fields.flatMap((f) => [f.name, f.value])].join(' ')) + ' ' + p.tagIds.map((t) => tags.get(t)).join(' '),
  }) })
  await db.contents.each((c) => { const h = heads.get(c.id); if (h) { h.all = `${h.title} ${h.rest} ${c.text}`; out.push(h) } })
  return out
}
export async function searchPages(query: string, limit = Infinity): Promise<string[]> {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  clearTimeout(forget)
  forget = setTimeout(() => { entries = null }, 60_000)
  const mine = entries ??= searchable()
  mine.catch(() => { if (entries === mine) entries = null })
  const q = words.join(' '), hits: { id: string; score: number }[] = []
  for (const h of await mine) if (words.every((w) => h.all.includes(w)))
    hits.push({ id: h.id, score: h.title === q ? 4 : h.title.startsWith(q) ? 3 : words.every((w) => h.title.includes(w)) ? 2 : words.every((w) => h.rest.includes(w)) ? 1 : 0 })
  return hits.sort((a, b) => b.score - a.score).slice(0, limit).map((h) => h.id)
}
