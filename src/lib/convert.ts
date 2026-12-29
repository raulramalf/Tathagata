import type { JSONContent } from '@tiptap/core'

export interface Options {
  /** Marca para un enlace; `null` lo deja como texto. */
  link?: (a: HTMLAnchorElement) => JSONContent | null
  /** Guarda la imagen y devuelve su bloque, o nada si no se incluye. */
  image?: (img: HTMLImageElement, caption: string) => JSONContent | null
  skip?: (el: Element) => boolean
}
type M = NonNullable<JSONContent['marks']>
const MARKS: Record<string, string> = { B: 'bold', STRONG: 'bold', I: 'italic', EM: 'italic', U: 'underline', S: 'strike', DEL: 'strike', STRIKE: 'strike', CODE: 'code' }
const BLOCK = /^(P|H[1-6]|UL|OL|DL|BLOCKQUOTE|FIGURE|TABLE|PRE|HR|DIV|SECTION|ARTICLE|CENTER|MAIN)$/

export const safeHref = (href: string | null) => (href && /^(https?:|mailto:)/i.test(href.trim()) ? href.trim() : null)
export const webLink = (a: HTMLAnchorElement): JSONContent | null => { const href = safeHref(a.getAttribute('href')); return href ? { type: 'link', attrs: { href } } : null }

/** Convierte HTML ajeno (Wikipedia, Word, Markdown) al formato propio. Solo pasa lo que se reconoce aquí. */
export function htmlToDoc(root: Element, o: Options = {}): JSONContent[] {
  const link = o.link ?? webLink
  const inline = (n: Node, marks: M, out: JSONContent[]) => n.childNodes.forEach((c) => {
    if (c.nodeType === 3) { const t = (c.textContent ?? '').replace(/\s+/g, ' '); if (t) out.push({ type: 'text', text: t, ...(marks.length && { marks }) }); return }
    if (c.nodeType !== 1) return
    const el = c as Element, tag = el.tagName
    if (o.skip?.(el) || /^(STYLE|SCRIPT|IMG|FIGURE|UL|OL|TABLE|MATH|SVG)$/i.test(tag)) return
    if (tag === 'BR') { out.push({ type: 'hardBreak' }); return }
    const mark = tag === 'A' ? link(el as HTMLAnchorElement) : MARKS[tag] ? { type: MARKS[tag] } : null
    inline(el, mark && !marks.some((m) => m.type === mark.type) ? [...marks, mark as M[number]] : marks, out)
  })
  const text = (n: Node): JSONContent[] => {
    const raw: JSONContent[] = []
    inline(n, [], raw)
    const out: JSONContent[] = []
    for (const x of raw) {
      const last = out.at(-1)
      if (x.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks) === JSON.stringify(x.marks)) last.text += x.text!
      else out.push({ ...x })
    }
    let prev = ' '
    for (const x of out) {
      if (x.type !== 'text') { prev = ' '; continue }
      let t = x.text!.replace(/\s+/g, ' ')
      if (/\s$/.test(prev)) t = t.replace(/^\s+/, '')
      x.text = t.replace(/\s+([,.;:)])/g, '$1')
      if (x.text) prev = x.text
    }
    while (out.length && (out.at(-1)!.type === 'hardBreak' || !out.at(-1)!.text?.trim())) out.pop()
    const end = out.at(-1)
    if (end?.text) end.text = end.text.trimEnd()
    return out.filter((x) => x.type !== 'text' || x.text)
  }
  const para = (n: Node): JSONContent => { const content = text(n); return content.length ? { type: 'paragraph', content } : { type: 'paragraph' } }
  const list = (n: Element): JSONContent => ({
    type: n.tagName === 'OL' ? 'orderedList' : 'bulletList',
    content: [...n.children].filter((x) => x.tagName === 'LI').map((li) => ({
      type: 'listItem',
      content: [[...li.children].some((c) => c.tagName === 'P') ? para(li.querySelector(':scope > p')!) : para(li), ...[...li.children].filter((x) => /^(UL|OL)$/.test(x.tagName)).map(list).filter((x) => x.content?.length)],
    })),
  })
  const table = (n: HTMLTableElement): JSONContent | null => {
    const rows = [...n.rows].filter((r) => r.cells.length)
    if (!rows.length || n.querySelector('table')) return null
    const span = (c: HTMLTableCellElement) => ({ colspan: Math.min(c.colSpan || 1, 20), rowspan: Math.min(c.rowSpan || 1, rows.length) })
    return { type: 'table', content: rows.map((r) => ({ type: 'tableRow', content: [...r.cells].map((c) => ({ type: c.tagName === 'TH' ? 'tableHeader' : 'tableCell', attrs: span(c), content: [para(c)] })) })) }
  }
  const doc: JSONContent[] = []
  const add = (img: Element | null, caption = '') => { const x = img && o.image?.(img as HTMLImageElement, caption.replace(/\s+/g, ' ').trim()); if (x) doc.push(x) }
  const visit = (el: Element) => {
    if (o.skip?.(el)) return
    const tag = el.tagName
    if (/^H[1-6]$/.test(tag)) { const content = text(el); if (content.length) doc.push({ type: 'heading', attrs: { level: Math.min(3, +tag[1]) }, content }) }
    else if (tag === 'P') { el.querySelectorAll('img').forEach((i) => add(i, i.getAttribute('alt') ?? '')); const p = para(el); if (p.content) doc.push(p) }
    else if (tag === 'UL' || tag === 'OL') { const l = list(el); if (l.content?.length) doc.push(l) }
    else if (tag === 'DL') [...el.children].forEach((c) => { const p = para(c); if (p.content) doc.push(p) })
    else if (tag === 'BLOCKQUOTE') { const inner = htmlToDoc(el, o); if (inner.length) doc.push({ type: 'blockquote', content: inner.filter((x) => x.type !== 'storedImage' && x.type !== 'table') }) }
    else if (tag === 'PRE') { const t = el.textContent?.replace(/\n$/, ''); if (t) doc.push({ type: 'codeBlock', content: [{ type: 'text', text: t }] }) }
    else if (tag === 'HR') doc.push({ type: 'horizontalRule' })
    else if (tag === 'IMG') add(el, el.getAttribute('alt') ?? '')
    else if (tag === 'FIGURE') add(el.querySelector('img'), el.querySelector('figcaption')?.textContent ?? '')
    else if (tag === 'TABLE') { const t = table(el as HTMLTableElement); if (t) doc.push(t) }
    else if ([...el.children].some((c) => BLOCK.test(c.tagName))) children(el)
    else if (!/^(STYLE|SCRIPT)$/.test(tag)) { const p = para(el); if (p.content) doc.push(p) }
  }
  /** Bloques y texto suelto entre ellos. */
  const children = (el: Element) => {
    let loose: Element | null = null
    const flush = () => { if (loose) { const p = para(loose); if (p.content) doc.push(p) } loose = null }
    el.childNodes.forEach((c) => {
      if (c.nodeType === 1 && (BLOCK.test((c as Element).tagName) || (c as Element).tagName === 'IMG')) { flush(); visit(c as Element) }
      else { loose ??= el.ownerDocument.createElement('p'); loose.append(c.cloneNode(true)) }
    })
    flush()
  }
  children(root)
  // Una cita no puede quedar vacía.
  return doc.filter((x) => x.type !== 'blockquote' || x.content?.length)
}
