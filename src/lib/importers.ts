import type { JSONContent } from '@tiptap/core'
import { db } from '../db'
import { htmlToDoc, webLink } from './convert'
import { createPage, storeImage } from './ops'
import { normalize, plainText, slug, walk } from './text'

const body = (html: string) => new DOMParser().parseFromString(html, 'text/html').body
const isMd = (f: File) => /\.(md|markdown|txt)$/i.test(f.name)
export const DOC_TYPES = '.docx,.md,.markdown,.txt'

/** Imágenes incrustadas (data:) → almacén propio. Las enlazadas en internet no se descargan. */
async function storeEmbedded(root: Element, near: Map<string, File>) {
  const ids = new Map<Element, string>()
  for (const img of root.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? ''
    try {
      const local = near.get(decodeURIComponent(src).split(/[\\/]/).pop()!.toLowerCase())
      if (/^data:image\//.test(src)) { const blob = await (await fetch(src)).blob(); ids.set(img, await storeImage(new File([blob], img.alt || 'imagen', { type: blob.type }))) }
      else if (local) ids.set(img, await storeImage(local))
    } catch { /* se omite */ }
  }
  return ids
}

/** El primer encabezado hace de título si abre el documento. */
export function splitTitle(doc: JSONContent[], fallback: string) {
  const at = doc.findIndex((n) => n.type !== 'horizontalRule')
  const first = doc[at]
  if (first?.type === 'heading' && first.attrs?.level === 1) return { title: plainText(first), doc: doc.filter((_, i) => i !== at) }
  return { title: fallback, doc }
}

/** Crea una página por archivo. Los enlaces entre los propios Markdown pasan a ser enlaces internos. */
export async function importFiles(files: File[], albumId?: string) {
  const docs = files.filter((f) => isMd(f) || /\.docx$/i.test(f.name)), skipped = files.filter((f) => !docs.includes(f) && !f.type.startsWith('image/')).map((f) => f.name)
  const near = new Map(files.filter((f) => f.type.startsWith('image/')).map((f) => [f.name.toLowerCase(), f]))
  const own = new Map((await db.pages.toArray()).map((p) => [normalize(p.title), p.id]))
  const ready: { id: string; name: string; title: string; doc: JSONContent[] }[] = []
  for (const f of docs) {
    let html: string
    try {
      if (isMd(f)) {
        const { marked } = await import('marked')
        const text = (await f.text()).replace(/^---\n[\s\S]*?\n---\n/, '') // cabecera de Obsidian y similares
          .replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, to, label) => `[${label ?? to}](<wiki:${to}>)`)
        html = await marked.parse(text, { gfm: true })
      } else {
        const mammoth = await import('mammoth')
        html = (await mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() }, { styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Título'] => h1:fresh"] })).value
      }
    } catch { skipped.push(f.name); continue }
    const root = body(html), ids = await storeEmbedded(root, near)
    const doc = htmlToDoc(root, {
      link: (a) => { const h = a.getAttribute('href') ?? ''; return /^wiki:|\.(md|markdown)$/i.test(h) ? { type: 'pageLink', attrs: { pageId: h } } : webLink(a) },
      image: (img, alt) => (ids.has(img) ? { type: 'storedImage', attrs: { imageId: ids.get(img), alt, size: 'completa' } } : null),
    })
    const name = f.name.replace(/\.[^.]+$/, ''), { title, doc: rest } = splitTitle(doc, name)
    ready.push({ id: await createPage({ title }, albumId), name, title, doc: rest })
  }
  const target = (h: string) => {
    let t = h.replace(/^wiki:/i, '').replace(/\.(md|markdown)$/i, '').split(/[\\/]/).pop()!.split('#')[0]
    try { t = decodeURIComponent(t) } catch { /* tal cual */ }
    const n = normalize(t)
    return ready.find((r) => normalize(r.name) === n || normalize(r.title) === n || slug(r.title) === t)?.id ?? own.get(n)
  }
  const { saveContent } = await import('./ops')
  for (const r of ready) {
    const doc = { type: 'doc', content: r.doc.length ? r.doc : [{ type: 'paragraph' }] }
    walk(doc, (n) => { if (n.marks) n.marks = n.marks.flatMap((m) => { if (m.type !== 'pageLink') return [m]; const id = target(m.attrs!.pageId); return id ? [{ ...m, attrs: { pageId: id } }] : [] }) })
    await saveContent(r.id, doc, false)
  }
  return { ids: ready.map((r) => r.id), skipped }
}
