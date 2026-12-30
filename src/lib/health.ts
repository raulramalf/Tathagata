import { ROOT, db } from '../db'
import { imagesOf, print, tidy } from './merge'
import { collectImages } from './ops'
import { apply, readLocal } from './sync'

/** Busca referencias rotas y las arregla. Nunca borra páginas, álbumes ni lugares. */
export async function checkLibrary() {
  // Páginas que se quedaron sin texto y textos que se quedaron sin página.
  const pages = new Set(await db.pages.toCollection().primaryKeys()), docs = new Set(await db.contents.toCollection().primaryKeys())
  const empty = [...pages].filter((id) => !docs.has(id)), loose = [...docs].filter((id) => !pages.has(id))
  await db.transaction('rw', db.contents, async () => {
    await db.contents.bulkPut(empty.map((id) => ({ id, doc: { type: 'doc', content: [{ type: 'paragraph' }] }, text: '' })))
    await db.contents.bulkDelete(loose)
  })
  const mine = await readLocal(), before = print(mine), size = (d: typeof mine) => Object.values(d).reduce((n, t) => n + Object.keys(t).length, 0)
  const homeless = Object.keys(mine.placements).filter((k) => mine.placements[k].parentId === ROOT).length
  const next = tidy({ ...mine, ...Object.fromEntries(['placements', 'relations', 'links', 'placeRefs', 'cards'].map((t) => [t, { ...mine[t] }])) })
  const removed = Math.max(0, size(mine) - size(next)), rescued = Math.max(0, Object.keys(next.placements).filter((k) => next.placements[k].parentId === ROOT).length - homeless)
  if (print(next) !== before) await apply(before, next, [], [], [])
  const have = new Set(await db.images.toCollection().primaryKeys()), missing = [...imagesOf(next)].filter((id) => !have.has(id)).length
  const unused = await collectImages()
  return { fixed: empty.length + loose.length + removed + rescued, missing, unused: Number(unused) || 0 }
}
