import { ROOT, db, type Page, type Trash, type Version } from '../db'
import { place, uid, updatePage, saveContent, placementId } from './ops'
import { plainText } from './text'

/* ---------- Papelera ---------- */

export const TRASH_DAYS = 30

/** Devuelve un elemento a su sitio: recupera sus álbumes, relaciones y lugares que sigan existiendo. */
export async function restore(id: string) {
  await db.transaction('rw', db.tables, async () => {
    const t = await db.trash.get(id)
    if (!t) return
    const get = (n: string) => (t.rows[n] ?? []) as any[]
    const main = { page: 'pages', album: 'albums', place: 'places' }[t.kind]
    await db.table(main).bulkPut(get(main))
    const pages = new Set(await db.pages.toCollection().primaryKeys()), albums = new Set(await db.albums.toCollection().primaryKeys()), places = new Set(await db.places.toCollection().primaryKeys())
    await db.contents.bulkPut(get('contents'))
    await db.positions.bulkPut(get('positions'))
    await db.cards.bulkPut(get('cards'))
    await db.links.bulkPut(get('links').filter((x) => pages.has(x.from) && pages.has(x.to)))
    await db.relations.bulkPut(get('relations').filter((x) => pages.has(x.from) && pages.has(x.to)))
    const has = (x: { kind: string; refId: string }) => (x.kind === 'page' ? pages : albums).has(x.refId)
    await db.placeRefs.bulkPut(get('placeRefs').filter((x) => places.has(x.placeId) && has(x)))
    for (const x of get('placements').filter((x) => (x.parentId === ROOT || albums.has(x.parentId)) && has(x)).sort((a, b) => a.order - b.order)) {
      if (x.kind === 'page') await db.placements.put(x)
      else {
        // Mientras tanto la jerarquía puede haber cambiado: se descarta lo que formaría un ciclo.
        const ok = await place(x.parentId, 'album', x.refId).then(() => true, () => false)
        if (ok) await db.placements.update(x.id, { order: x.order })
      }
    }
    if (t.kind === 'album' && !(await db.placements.where('[kind+refId]').equals(['album', t.refId]).count())) await place(ROOT, 'album', t.refId)
    const home = placementId(ROOT, 'album', t.refId)
    if (t.kind === 'album' && await db.placements.get(home) && await db.placements.where('[kind+refId]').equals(['album', t.refId]).count() > 1) await db.placements.delete(home)
    await db.trash.delete(id)
  })
}

export async function purge(ids: string[]) {
  await db.transaction('rw', db.trash, db.versions, async () => {
    for (const t of await db.trash.bulkGet(ids)) if (t?.kind === 'page') await db.versions.where('pageId').equals(t.refId).delete()
    await db.trash.bulkDelete(ids)
  })
}
export async function purgeOld(now = Date.now()) {
  await purge((await db.trash.where('at').below(now - TRASH_DAYS * 86_400_000).primaryKeys()) as string[])
  // Versiones de páginas que ya no están ni en la biblioteca ni en la papelera.
  const alive = new Set([...await db.pages.toCollection().primaryKeys(), ...(await db.trash.toArray()).map((t) => t.refId)])
  await db.versions.where('pageId').noneOf([...alive]).delete()
}

/* ---------- Versiones ---------- */

export const versionsOf = (pageId: string) => db.versions.where('pageId').equals(pageId).reverse().sortBy('at')

/** Vuelve a una versión anterior. La actual queda guardada, así que también se puede deshacer. */
export async function restoreVersion(v: Version) {
  await db.transaction('rw', db.tables, async () => {
    const page = await db.pages.get(v.pageId), content = await db.contents.get(v.pageId)
    if (!page || !content) return
    await db.versions.add({ id: uid(), pageId: v.pageId, at: Date.now(), page: pickHead(page), doc: content.doc })
    await updatePage(v.pageId, v.page, false)
    await saveContent(v.pageId, v.doc, false)
  })
}
export const pickHead = (p: Page): Version['page'] => ({ title: p.title, subtitle: p.subtitle, fields: p.fields, notes: p.notes, coverId: p.coverId, when: p.when })
export const wordCount = (v: Pick<Version, 'doc'>) => plainText(v.doc).split(/\s+/).filter(Boolean).length
export const trashId = (kind: Trash['kind'], id: string) => `${kind}:${id}`
