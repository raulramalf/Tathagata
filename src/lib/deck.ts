import { db, type DeckChoice, type PlaceRef } from '../db'

const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base', numeric: true })

export interface Slide { kind: 'page' | 'album'; id: string; title: string; note: string; text: string; color: string; coverId?: string }
/** Álbum con páginas en el lugar; `pages` son solo las del lugar, en el orden del álbum. */
export interface DeckAlbum { id: string; title: string; color: string; pages: string[] }
export interface Deck { slides: Slide[]; albums: DeckAlbum[] }

const some = <T,>(x: (T | undefined)[]) => x.filter((v): v is T => !!v)

/** Todo lo que hay en un lugar: sus álbumes, sus páginas y, después, las páginas de esos álbumes. */
export async function loadDeck(refs: PlaceRef[]): Promise<Deck> {
  const ids = (kind: string) => [...new Set(refs.filter((r) => r.kind === kind).map((r) => r.refId))]
  const own = ids('page'), direct = some(await db.albums.bulkGet(ids('album'))).sort(byTitle)
  const all = (await db.placements.toArray()).sort((a, b) => a.order - b.order)
  const up = new Map<string, string[]>()
  for (const x of all) if (x.kind === 'album') up.set(x.refId, [...(up.get(x.refId) ?? []), x.parentId])
  /** El álbum y todos los que lo contienen: una página cuenta también en los álbumes superiores. */
  const line = new Map<string, Set<string>>()
  const above = (id: string) => {
    let seen = line.get(id)
    if (!seen) {
      line.set(id, seen = new Set())
      for (const stack = [id]; stack.length;) { const x = stack.pop()!; if (!seen.has(x)) { seen.add(x); stack.push(...(up.get(x) ?? [])) } }
    }
    return seen
  }
  const inside = new Map<string, Set<string>>()
  for (const x of all) if (x.kind === 'page') for (const a of above(x.parentId)) (inside.get(a) ?? inside.set(a, new Set()).get(a)!).add(x.refId)

  const rest = [...new Set(direct.flatMap((a) => [...(inside.get(a.id) ?? [])]))].filter((id) => !own.includes(id))
  const pages = [...some(await db.pages.bulkGet(own)).sort(byTitle), ...some(await db.pages.bulkGet(rest))], here = new Map(pages.map((p) => [p.id, p]))
  const first = new Set(direct.map((a) => a.id))
  const others = some(await db.albums.bulkGet([...inside].filter(([id, x]) => !first.has(id) && [...x].some((p) => here.has(p))).map(([id]) => id))).sort(byTitle)
  const albums = [...direct, ...others].map((a) => ({ id: a.id, title: a.title, color: a.color, pages: [...(inside.get(a.id) ?? [])].filter((p) => here.has(p)) }))
  return {
    albums,
    slides: [
      ...direct.map((a, i): Slide => {
        const list = albums[i].pages, n = list.length
        return { kind: 'album', id: a.id, title: a.title, note: `Álbum · ${n} ${n === 1 ? 'página' : 'páginas'}`, text: a.description || list.slice(0, 12).map((id) => here.get(id)!.title).filter(Boolean).join(' · '), color: a.color, coverId: a.coverId }
      }),
      ...pages.map((p): Slide => ({ kind: 'page', id: p.id, title: p.title, note: p.subtitle, text: p.excerpt, color: p.color, coverId: p.coverId })),
    ],
  }
}

/** Lo elegido que sigue existiendo en el lugar; si ya no queda nada, todo. */
export function validChoice(deck: Deck, choice: DeckChoice | undefined): DeckChoice | undefined {
  if (choice === 'albumes') return deck.slides.some((s) => s.kind === 'album') ? choice : undefined
  const ids = choice?.filter((id) => deck.albums.some((a) => a.id === id && a.pages.length))
  return ids?.length ? ids : undefined
}

/** Tarjetas del carrusel: todas, solo los álbumes, o las páginas de los álbumes elegidos, álbum por álbum y sin repetir. */
export function pickSlides(deck: Deck, choice: DeckChoice | undefined): Slide[] {
  const c = validChoice(deck, choice)
  if (!c) return deck.slides
  if (c === 'albumes') return deck.slides.filter((s) => s.kind === 'album')
  const page = new Map(deck.slides.filter((s) => s.kind === 'page').map((s) => [s.id, s])), out = new Map<string, Slide>()
  for (const a of deck.albums) if (c.includes(a.id)) for (const id of a.pages) if (!out.has(id)) out.set(id, { ...page.get(id)!, ...(c.length > 1 && { note: a.title }) })
  return [...out.values()]
}
