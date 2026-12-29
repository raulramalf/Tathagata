import type { JSONContent } from '@tiptap/core'
import { plainText } from './text'

const WHOLE = new Set(['paragraph', 'heading', 'tableRow', 'hierarchy', 'codeBlock'])
/** Texto en trozos cortos: los navegadores cortan las lecturas largas. */
export function sentences(doc: JSONContent, max = 220): string[] {
  const out: string[] = []
  const add = (n: JSONContent) => {
    // Las notas al pie interrumpirían la frase.
    const clean = (x: JSONContent): JSONContent => ({ ...x, content: x.content?.filter((c) => c.type !== 'footnote').map(clean) })
    const text = plainText(clean(n))
    let line = ''
    for (const part of text.split(/(?<=[.!?…»:;])\s+(?=[\p{Lu}¿¡«\d])/u)) {
      if (line && line.length + part.length > max) { out.push(line); line = '' }
      line = line ? `${line} ${part}` : part
      while (line.length > max) { const cut = Math.max(line.lastIndexOf(', ', max), 0) || line.lastIndexOf(' ', max); if (cut <= 0) break; out.push(line.slice(0, cut + 1).trim()); line = line.slice(cut + 1).trim() }
    }
    if (line.trim()) out.push(line.trim())
  }
  const visit = (n: JSONContent) => { if (n.type && WHOLE.has(n.type)) add(n); else n.content?.forEach(visit) }
  visit(doc)
  return out
}
