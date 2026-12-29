import type { JSONContent } from '@tiptap/core'
import { db } from '../db'
import { saveContent } from './ops'
import { linkedPages, normalize } from './text'

/** Normaliza letra a letra, para que las posiciones correspondan al texto original. */
function flatten(text: string) {
  let flat = ''
  const at: number[] = []
  for (let i = 0; i < text.length; i++) for (const c of normalize(text[i])) { flat += c; at.push(i) }
  return { flat, at }
}
const LETTER = /[\p{L}\p{N}]/u
/** Primera aparición de `title` como palabra completa, sin distinguir mayúsculas ni acentos. */
export function findName(text: string, title: string): [number, number] | null {
  const { flat, at } = flatten(text), name = normalize(title.trim())
  if (!name) return null
  for (let i = flat.indexOf(name); i >= 0; i = flat.indexOf(name, i + 1)) {
    const end = i + name.length
    if (!(i && LETTER.test(flat[i - 1])) && !(flat[end] && LETTER.test(flat[end]))) return [at[i], at[end - 1] + 1]
  }
  return null
}

/** Nombres que se pueden buscar: los muy cortos o genéricos darían avisos sin sentido. */
const usable = (title: string) => normalize(title.trim()).length >= 2 && !/^(sin titulo|\d+)$/.test(normalize(title.trim()))
const CLOSED = new Set(['link', 'pageLink', 'code'])
const free = (n: JSONContent) => !!n.text && !n.marks?.some((m) => CLOSED.has(m.type))

/** Recorre el texto corrido: ni títulos ni código, que no conviene llenar de enlaces. */
function visit(n: JSONContent, fn: (parent: JSONContent, i: number) => boolean): boolean {
  if (n.type === 'heading' || n.type === 'codeBlock') return false
  return (n.content ?? []).some((c, i) => (c.text !== undefined ? free(c) && fn(n, i) : visit(c, fn)))
}

export interface Named { id: string; title: string }
/** Páginas nombradas en el texto que todavía no están enlazadas en ninguna parte de él. */
export function mentions(doc: JSONContent, names: Named[], skip: Set<string>): Named[] {
  const linked = new Set(linkedPages(doc)), out: Named[] = [], texts: string[] = []
  visit(doc, (p, i) => { texts.push(p.content![i].text!); return false })
  const all = normalize(texts.join('\n'))
  // Primero los nombres largos: «Disco solar» no debe avisar también de «Disco».
  let left = texts
  for (const x of [...names].filter((x) => usable(x.title)).sort((a, b) => b.title.length - a.title.length)) {
    if (!all.includes(normalize(x.title.trim()))) continue
    let hit = false
    left = left.map((t) => { let s = t; for (let r = findName(s, x.title); r; r = findName(s, x.title)) { hit = true; s = `${s.slice(0, r[0])}\u0001${s.slice(r[1])}` } return s })
    if (hit && !linked.has(x.id) && !skip.has(x.id)) out.push(x)
  }
  return out
}

/** Enlaza la primera mención y deja el resto del contenido igual. */
export function linkMention(doc: JSONContent, x: Named): JSONContent | null {
  const copy = structuredClone(doc)
  const done = visit(copy, (p, i) => {
    const n = p.content![i], r = findName(n.text!, x.title)
    if (!r) return false
    const cut = (a: number, b: number, extra: JSONContent['marks'] = []) => (b > a ? [{ ...n, text: n.text!.slice(a, b), marks: [...(n.marks ?? []), ...extra] }] : [])
    p.content!.splice(i, 1, ...cut(0, r[0]), ...cut(r[0], r[1], [{ type: 'pageLink', attrs: { pageId: x.id } }]), ...cut(r[1], n.text!.length))
    return true
  })
  return done ? copy : null
}

/** Enlaza en la página `from` las menciones a `to` y avisa para que se vuelva a abrir. */
export async function linkIn(from: string, to: Named[]) {
  await db.transaction('rw', [db.pages, db.contents, db.links, db.versions], async () => {
    let doc = (await db.contents.get(from))?.doc
    const before = doc
    for (const x of [...to].sort((a, b) => b.title.length - a.title.length)) doc = (doc && linkMention(doc, x)) || doc
    if (doc && doc !== before) await saveContent(from, doc)
  })
  dispatchEvent(new CustomEvent('pagina-cambiada', { detail: from }))
}

/** Lo que falta por enlazar en una página, y las páginas que la nombran sin enlazarla. */
export async function pending(id: string) {
  const [page, content] = await Promise.all([db.pages.get(id), db.contents.get(id)])
  if (!page || !content) return { here: [], there: [] }
  const pages = await db.pages.toArray(), others = pages.filter((p) => p.id !== id)
  const here = mentions(content.doc, others, new Set(page.ignored))
  const there: Named[] = []
  if (usable(page.title)) {
    const name = normalize(page.title.trim()), linked = new Set((await db.links.where('to').equals(id).toArray()).map((l) => l.from)), byId = new Map(others.map((p) => [p.id, p]))
    await db.contents.filter((c) => c.id !== id && !linked.has(c.id) && c.text.includes(name)).each((c) => {
      const p = byId.get(c.id)
      if (p && !p.ignored?.includes(id) && mentions(c.doc, [page, ...others.filter((o) => o.title.length > page.title.length && normalize(o.title).includes(name) && c.text.includes(normalize(o.title)))], new Set()).some((m) => m.id === id)) there.push({ id: p.id, title: p.title })
    })
  }
  return { here, there }
}
export const ignoreMention = (from: string, to: string) => db.pages.where('id').equals(from).modify((p) => { p.ignored = [...new Set([...(p.ignored ?? []), to])] })
