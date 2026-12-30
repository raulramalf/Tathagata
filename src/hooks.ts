import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { liveQuery, type Subscription } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import { PAGE_TYPES, ROOT, TEMPLATES, db, type Album, type Kind, type Placement } from './db'
import { pagesInAlbum } from './lib/ops'
import { thumbUrl } from './lib/pictures'

const byTitle = new Intl.Collator('es', { sensitivity: 'base', numeric: true })
export const compare = byTitle.compare

/**
 * Consulta en vivo compartida: aunque la pidan cien tarjetas, la base se lee una sola vez.
 * Se conserva unos segundos al cambiar de sección, y así la siguiente aparece al momento.
 */
function shared<T>(query: () => Promise<T>) {
  let value: T | undefined, sub: Subscription | undefined, users = 0, timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()
  const subscribe = (f: () => void) => {
    listeners.add(f); users++; clearTimeout(timer)
    sub ??= liveQuery(query).subscribe({ next: (v) => { value = v; listeners.forEach((l) => l()) }, error: (e) => { console.error(e); sub = undefined } })
    return () => { listeners.delete(f); if (!--users) timer = setTimeout(() => { sub?.unsubscribe(); sub = value = undefined }, 10_000) }
  }
  const read = () => value
  return () => useSyncExternalStore(subscribe, read, read)
}
export const usePages = shared(() => db.pages.toArray())
export const useAlbums = shared(() => db.albums.toArray())
export const usePlacements = shared(() => db.placements.toArray())
export const useTags = shared(async () => (await db.tags.toArray()).sort((a, b) => compare(a.name, b.name)))
export const useRelationTypes = () => useLiveQuery(() => db.relationTypes.toArray())
export const usePlaces = () => useLiveQuery(async () => (await db.places.toArray()).sort((a, b) => compare(a.name, b.name)))
export const useTemplates = () => {
  const own = useLiveQuery(() => db.templates.toArray())
  return useMemo(() => [...TEMPLATES, ...(own ?? [])], [own])
}

/** Tipos propios y de serie; uno propio con el mismo identificador sustituye al de serie. */
export const usePageTypes = () => {
  const own = useLiveQuery(() => db.pageTypes.toArray())
  return useMemo(() => [...PAGE_TYPES.map((t) => own?.find((o) => o.id === t.id) ?? t), ...(own ?? []).filter((o) => !PAGE_TYPES.some((t) => t.id === o.id))], [own])
}
export const useRoutes = () => useLiveQuery(async () => (await db.routes.toArray()).sort((a, b) => compare(a.name, b.name)))

export interface Filter { albumId: string; tagIds: string[] }
export const NO_FILTER: Filter = { albumId: '', tagIds: [] }

/** Comprueba si una página cumple el filtro de álbum (con subálbumes) y etiquetas. */
export function pageFilter(f: Filter, placements: Placement[]) {
  const inside = f.albumId ? pagesInAlbum(f.albumId, placements) : null
  return (p: { id: string; tagIds: string[] }) =>
    (!inside || inside.has(p.id)) && f.tagIds.every((t) => p.tagIds.includes(t))
}

export interface AlbumNode { album: Album; path: string[]; depth: number }

/** Recorre la jerarquía en orden. Un álbum compartido aparece en cada una de sus ubicaciones. */
export function albumTree(albums: Album[], placements: Placement[]): AlbumNode[] {
  const byId = new Map(albums.map((a) => [a.id, a]))
  const kids = new Map<string, Placement[]>()
  for (const p of placements) if (p.kind === 'album') { const k = kids.get(p.parentId); if (k) k.push(p); else kids.set(p.parentId, [p]) }
  const out: AlbumNode[] = []
  const visit = (parent: string, path: string[]) => {
    for (const p of (kids.get(parent) ?? []).sort((a, b) => a.order - b.order)) {
      const album = byId.get(p.refId)
      if (!album || path.includes(p.refId)) continue
      const next = [...path, album.id]
      out.push({ album, path: next, depth: path.length })
      visit(album.id, next)
    }
  }
  visit(ROOT, [])
  return out
}

/** Rutas legibles de cada ubicación de una página o álbum. */
export function locations(kind: Kind, id: string, tree: AlbumNode[], placements: Placement[]) {
  const parents = new Set(placements.filter((p) => p.kind === kind && p.refId === id).map((p) => p.parentId))
  const names = new Map(tree.map((n) => [n.album.id, n.album.title || 'Sin título']))
  return tree.filter((n) => parents.has(n.album.id))
    .map((n) => ({ albumId: n.album.id, path: n.path, label: n.path.map((i) => names.get(i)).join(' → ') }))
}

const urls = new Map<string, Promise<string | undefined>>()
export function imageUrl(id: string) {
  if (!urls.has(id)) urls.set(id, db.images.get(id).then((i) => {
    if (!i) urls.delete(id)
    return i && URL.createObjectURL(i.blob)
  }))
  return urls.get(id)!
}
/** Dirección de una imagen guardada. Con `size` se usa una miniatura de ese tamaño, en píxeles de pantalla. */
export function useImage(id?: string, size?: number) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    let live = true
    setUrl(undefined)
    if (id) (size ? thumbUrl(id, Math.round(size * Math.min(2, devicePixelRatio || 1))).then((u) => u ?? imageUrl(id)) : imageUrl(id)).then((u) => live && setUrl(u))
    return () => { live = false }
  }, [id, size])
  return url
}

export function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches)
  useEffect(() => { const m = matchMedia(query), f = () => setOn(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [query])
  return on
}

export function useDebounced<T>(value: T, ms = 200) {
  const [v, set] = useState(value)
  useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}
