import type { JSONContent } from '@tiptap/core'

export const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Orden de coincidencia: exacta, por el principio, por el principio de una palabra, en cualquier parte. */
export function matchRank(title: string, query: string) {
  const t = normalize(title), q = normalize(query.trim())
  return t === q ? 0 : t.startsWith(q) ? 1 : t.includes(` ${q}`) ? 2 : 3
}

export function walk(node: JSONContent | undefined, fn: (n: JSONContent) => void) {
  if (!node) return
  fn(node)
  node.content?.forEach((c) => walk(c, fn))
}

/** Caja de una jerarquía insertada en el texto. */
export interface Branch { id: string; text: string; children: Branch[] }
const branches = (b: Branch | null | undefined, fn: (b: Branch, depth: number) => void, depth = 0) => {
  if (!b) return
  fn(b, depth)
  b.children.forEach((c) => branches(c, fn, depth + 1))
}

/** Forma de un dibujo. En líneas y flechas, `w` y `h` son el desplazamiento hasta el final. */
export interface Shape { id: string; type: 'rect' | 'ellipse' | 'triangle' | 'diamond' | 'line' | 'arrow' | 'text'; x: number; y: number; w: number; h: number; color: string; width: number; dash: boolean; fill: boolean; text: string
  /** Color propio del relleno (si falta, `color`) y opacidades de 0 a 1. */
  fillColor?: string; lineAlpha?: number; fillAlpha?: number }
const shapeTexts = (n: JSONContent) => ((n.attrs?.shapes ?? []) as Shape[]).map((s) => s.text).filter(Boolean)

/** Fragmento del texto original alrededor de la primera palabra encontrada, con las coincidencias señaladas. */
export function fragment(text: string, query: string, size = 170): { t: string; hit: boolean }[] | null {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (!words.length) return null
  // Normalizado letra a letra para que las posiciones correspondan al original.
  let flat = ''
  const at: number[] = []
  for (let i = 0; i < text.length; i++) for (const c of normalize(text[i])) { flat += c; at.push(i) }
  const hits: [number, number][] = []
  for (const w of words) for (let i = flat.indexOf(w); i >= 0; i = flat.indexOf(w, i + w.length)) hits.push([at[i], at[i + w.length - 1] + 1])
  if (!hits.length) return null
  hits.sort((a, b) => a[0] - b[0])
  let from = Math.max(0, hits[0][0] - 50)
  while (from > 0 && text[from - 1] !== ' ') from--
  const to = Math.min(text.length, from + size)
  const out = from ? [{ t: '…', hit: false }] : []
  let pos = from
  for (const [a, b] of hits) {
    if (a < pos || b > to) continue
    if (a > pos) out.push({ t: text.slice(pos, a), hit: false })
    out.push({ t: text.slice(a, b), hit: true })
    pos = b
  }
  if (pos < to) out.push({ t: text.slice(pos, to), hit: false })
  if (to < text.length) out.push({ t: '…', hit: false })
  return out
}

const BLOCKS = new Set(['paragraph', 'heading', 'tableCell', 'tableHeader', 'codeBlock', 'listItem', 'hardBreak'])

export function plainText(doc: JSONContent | undefined): string {
  let out = ''
  walk(doc, (n) => {
    if (n.type && BLOCKS.has(n.type)) out += ' '
    if (n.text) out += n.text
    if (n.type === 'footnote' && n.attrs?.text) out += ` (${n.attrs.text}) `
    if (n.type === 'media') out += ` ${n.attrs?.name ?? ''}`
    if (n.type === 'drawing') out += ` ${shapeTexts(n).join(' ')}`
    if (n.type === 'hierarchy') branches(n.attrs?.tree, (b) => { out += ` ${b.text}` })
  })
  return out.replace(/\s+/g, ' ').trim()
}

export function linkedPages(doc: JSONContent | undefined): string[] {
  const ids = new Set<string>()
  walk(doc, (n) => n.marks?.forEach((m) => {
    if (m.type === 'pageLink' && m.attrs?.pageId) ids.add(m.attrs.pageId)
  }))
  return [...ids]
}

export function usedImages(doc: JSONContent | undefined): string[] {
  const ids: string[] = []
  walk(doc, (n) => { if ((n.type === 'storedImage' || n.type === 'media') && n.attrs?.imageId) ids.push(n.attrs.imageId) })
  return ids
}
export function usedSources(doc: JSONContent | undefined): string[] {
  const ids = new Set<string>()
  walk(doc, (n) => { if (n.type === 'footnote' && n.attrs?.sourceId) ids.add(n.attrs.sourceId) })
  return [...ids]
}

export const slug = (s: string) => normalize(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'pagina'

/** Exporta el contenido a Markdown: formato abierto y legible sin la aplicación. */
export function toMarkdown(doc: JSONContent, pagePath: (id: string) => string | undefined, imagePath: (id: string) => string, cite: (id: string) => string | undefined = () => undefined): string {
  const foot: string[] = []
  const inline = (nodes: JSONContent[] = []): string => nodes.map((n) => {
    if (n.type === 'hardBreak') return '  \n'
    if (n.type === 'media') return `[${n.attrs?.name || 'Archivo'}](${imagePath(n.attrs?.imageId)})`
    if (n.type === 'footnote') { foot.push([cite(n.attrs?.sourceId), n.attrs?.text].filter(Boolean).join('. ').replace(/\n+/g, ' ')); return `[^${foot.length}]` }
    if (n.type === 'storedImage') return `![${n.attrs?.alt ?? ''}](${imagePath(n.attrs?.imageId)})`
    let t = n.text ?? ''
    if (!t.trim()) return t
    const [, pre, core, post] = t.match(/^(\s*)([\s\S]*?)(\s*)$/)!
    t = core
    for (const m of n.marks ?? []) {
      if (m.type === 'code') t = `\`${t}\``
      if (m.type === 'bold') t = `**${t}**`
      if (m.type === 'italic') t = `*${t}*`
      if (m.type === 'strike') t = `~~${t}~~`
      if (m.type === 'comment') t = `${t} <!-- Comentario: ${String(m.attrs?.text ?? '').replace(/--+/g, '–')} -->`
      if (m.type === 'link') t = `[${t}](${m.attrs?.href})`
      if (m.type === 'pageLink') { const p = pagePath(m.attrs?.pageId); if (p) t = `[${t}](${p})` }
    }
    return pre + t + post
  }).join('')
  const indent = (s: string, pad: string) => s.split('\n').map((l, i) => (i && l ? pad + l : l)).join('\n')
  const block = (n: JSONContent): string => {
    const kids = () => (n.content ?? []).map(block).join('\n\n')
    switch (n.type) {
      case 'heading': return `${'#'.repeat(n.attrs?.level ?? 1)} ${inline(n.content)}`
      case 'paragraph': return inline(n.content)
      case 'blockquote': return kids().split('\n').map((l) => `> ${l}`).join('\n')
      case 'codeBlock': return `\`\`\`\n${(n.content ?? []).map((c) => c.text).join('')}\n\`\`\``
      case 'horizontalRule': return '---'
      case 'storedImage': case 'media': return inline([n])
      case 'drawing': return `*[Dibujo${shapeTexts(n).length ? `: ${shapeTexts(n).join(', ')}` : ''}]*`
      case 'hierarchy': { const out: string[] = []; branches(n.attrs?.tree, (b, d) => out.push(`${'  '.repeat(d)}- ${b.text}`)); return out.join('\n') }
      case 'bulletList': return (n.content ?? []).map((li) => `- ${indent((li.content ?? []).map(block).join('\n'), '  ')}`).join('\n')
      case 'orderedList': return (n.content ?? []).map((li, i) => `${i + 1}. ${indent((li.content ?? []).map(block).join('\n'), '   ')}`).join('\n')
      case 'table': {
        const rows = (n.content ?? []).map((r) => (r.content ?? []).map((c) =>
          (c.content ?? []).map(block).join(' ').replace(/\n/g, ' ').replace(/\|/g, '\\|')))
        if (!rows.length) return ''
        const line = (r: string[]) => `| ${r.join(' | ')} |`
        return [line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n')
      }
      default: return kids()
    }
  }
  const text = block(doc)
  return foot.length ? `${text}\n\n${foot.map((f, i) => `[^${i + 1}]: ${f}`).join('\n')}` : text
}

/** Solo se admiten imágenes, audio, vídeo y PDF: otro tipo, como una página web, podría ejecutar código al abrirse. */
export const safeType = (type: unknown) => (/^(image|audio|video)\/[\w.+-]+$|^application\/pdf$/.test(String(type)) ? String(type) : 'application/octet-stream')
