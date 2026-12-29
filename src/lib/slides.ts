import type { JSONContent } from '@tiptap/core'
import type { Page } from '../db'
import { plainText, walk } from './text'

export interface Slide { key: string; title: string; sub: string; text: string[]; imageId?: string; color: string; pageId?: string }

const paragraphs = (nodes: JSONContent[], max: number) => {
  const out: string[] = []
  let n = 0
  for (const b of nodes) {
    if (!b.type || ['heading', 'storedImage', 'media', 'table', 'drawing', 'hierarchy', 'horizontalRule'].includes(b.type)) continue
    for (const x of b.type === 'bulletList' || b.type === 'orderedList' ? (b.content ?? []).map((li) => `• ${plainText(li)}`) : [plainText(b)]) {
      if (!x || x === '•') continue
      if (n + x.length <= max) { out.push(x); n += x.length; continue }
      if (!n) { // un único párrafo largo se corta al final de una frase
        const cut = x.slice(0, max), end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '))
        out.push(end > max * 0.4 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`)
      }
      return out
    }
  }
  return out
}
const firstImage = (nodes: JSONContent[]) => { let id: string | undefined; nodes.forEach((b) => walk(b, (n) => { if (!id && n.type === 'storedImage') id = n.attrs?.imageId })); return id }

/** Una diapositiva por página o, con `sections`, también una por apartado. */
export function pageSlides(p: Page, doc: JSONContent | undefined, sections: boolean): Slide[] {
  const all = doc?.content ?? [], first = all.findIndex((n) => n.type === 'heading'), intro = first < 0 ? all : all.slice(0, first)
  const head: Slide = { key: p.id, pageId: p.id, title: p.title || 'Sin título', sub: [p.subtitle, p.when?.text].filter(Boolean).join(' · '), text: paragraphs(sections ? intro : all, 520), imageId: p.coverId ?? firstImage(sections ? intro : all), color: p.color }
  if (!sections) return [head]
  const out = [head]
  for (let i = first; i >= 0 && i < all.length;) {
    let j = i + 1
    while (j < all.length && all[j].type !== 'heading') j++
    const text = paragraphs(all.slice(i + 1, j), 620), imageId = firstImage(all.slice(i + 1, j)), title = plainText(all[i])
    if (title && (text.length || imageId) && !/^Fuente(s)?( y créditos)?$/.test(title)) out.push({ key: `${p.id}-${i}`, pageId: p.id, title, sub: p.title, text, imageId, color: p.color })
    i = j
  }
  return out
}
