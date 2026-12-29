import { db } from '../db'
import { descendantAlbums } from './ops'

/** Páginas de un álbum en su orden, subálbumes incluidos y sin repetir ninguna. */
export async function albumContents(id: string) {
  const placements = (await db.placements.toArray()).sort((a, b) => a.order - b.order), inside = descendantAlbums(id, placements)
  const albums = new Map((await db.albums.bulkGet([...inside])).flatMap((a) => (a ? [[a.id, a]] : []))), seen = new Set<string>()
  const out: { albumId: string; title: string; pages: string[] }[] = []
  const visit = (a: string) => {
    if (seen.has(a) || !albums.has(a)) return
    seen.add(a)
    const pages = placements.filter((p) => p.parentId === a && p.kind === 'page' && !seen.has(p.refId)).map((p) => p.refId)
    pages.forEach((p) => seen.add(p))
    out.push({ albumId: a, title: albums.get(a)!.title || 'Sin título', pages })
    placements.filter((p) => p.parentId === a && p.kind === 'album').forEach((p) => visit(p.refId))
  }
  visit(id)
  return { album: albums.get(id), parts: out }
}
