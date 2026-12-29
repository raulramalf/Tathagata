import type { JSONContent } from '@tiptap/core'
import { db, type Page, type Source } from '../db'
import { albumContents } from './contents'
import { safeHref } from './convert'
import { citation } from './sources'
import { usedImages, usedSources, type Branch, type Shape } from './text'

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** Solo valores de estilo simples: nada que pueda cerrar el atributo o cargar algo externo. */
const css = (v: unknown) => (typeof v === 'string' && /^[\w#(),.%\s'"-]+$/.test(v) && !/url|expression/i.test(v) ? v.replace(/"/g, "'") : '')
const num = (v: unknown) => (Number.isFinite(+(v as number)) ? +(v as number) : 0)

function figure(s: Shape) {
  const [x, y, w, h] = [num(s.x), num(s.y), num(s.w), num(s.h)], sw = num(s.width), color = css(s.color)
  const look = `stroke="${color}" stroke-width="${sw}" stroke-opacity="${num(s.lineAlpha ?? 1)}" stroke-linejoin="round" stroke-linecap="round"${s.dash ? ` stroke-dasharray="${sw * 3} ${sw * 2.5}"` : ''} fill="${s.fill ? css(s.fillColor ?? s.color) : 'none'}" fill-opacity="${num(s.fillAlpha ?? 0.18)}"`
  let out = ''
  if (s.type === 'line' || s.type === 'arrow') {
    const a = Math.atan2(h, w), size = 7 + sw * 3, tip = (d: number) => `${x + w - size * Math.cos(a + d)},${y + h - size * Math.sin(a + d)}`, back = s.type === 'arrow' ? size * 0.8 : 0
    return `<line ${look} x1="${x}" y1="${y}" x2="${x + w - back * Math.cos(a)}" y2="${y + h - back * Math.sin(a)}"/>${s.type === 'arrow' ? `<polygon points="${x + w},${y + h} ${tip(0.42)} ${tip(-0.42)}" fill="${color}" fill-opacity="${num(s.lineAlpha ?? 1)}"/>` : ''}`
  }
  if (s.type === 'rect') out = `<rect ${look} x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/>`
  if (s.type === 'ellipse') out = `<ellipse ${look} cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}"/>`
  if (s.type === 'triangle') out = `<polygon ${look} points="${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}"/>`
  if (s.type === 'diamond') out = `<polygon ${look} points="${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}"/>`
  return out + (s.text ? `<foreignObject x="${x}" y="${y + (s.type === 'triangle' ? h * 0.35 : 0)}" width="${w}" height="${h * (s.type === 'triangle' ? 0.65 : 1)}"><div xmlns="http://www.w3.org/1999/xhtml" class="t"${s.type === 'text' ? ` style="color:${color}"` : ''}>${esc(s.text)}</div></foreignObject>` : '')
}
const tree = (b: Branch): string => `<li>${esc(b.text)}${b.children.length ? `<ul>${b.children.map(tree).join('')}</ul>` : ''}</li>`

export interface HtmlOptions { page: (id: string) => boolean; image: (id: string) => string | undefined; source: (id: string) => string | undefined; note: (key: number) => string }
/** Convierte el contenido en HTML autónomo. Los comentarios personales no salen. */
export function toHtml(doc: JSONContent, o: HtmlOptions): string {
  const feet: string[] = []
  const all = (n: JSONContent) => (n.content ?? []).map(one).join('')
  const block = (n: JSONContent) => {
    const a = n.attrs ?? {}, st = [a.textAlign && `text-align:${css(a.textAlign)}`, a.indent && `margin-left:${num(a.indent) * 2}em`, a.lineHeight && `line-height:${css(String(a.lineHeight))}`].filter(Boolean).join(';')
    return st ? ` style="${st}"` : ''
  }
  const one = (n: JSONContent): string => {
    const a = n.attrs ?? {}
    switch (n.type) {
      case 'text': {
        let t = esc(n.text)
        for (const m of n.marks ?? []) {
          const v = m.attrs ?? {}
          if (m.type === 'bold') t = `<strong>${t}</strong>`
          else if (m.type === 'italic') t = `<em>${t}</em>`
          else if (m.type === 'underline') t = `<u>${t}</u>`
          else if (m.type === 'strike') t = `<s>${t}</s>`
          else if (m.type === 'code') t = `<code>${t}</code>`
          else if (m.type === 'highlight') t = `<mark${css(v.color) ? ` style="background:${css(v.color)}"` : ''}>${t}</mark>`
          else if (m.type === 'textStyle') { const st = [css(v.color) && `color:${css(v.color)}`, css(v.fontFamily) && `font-family:${css(v.fontFamily)}`, css(v.fontSize) && `font-size:${css(v.fontSize)}`].filter(Boolean).join(';'); if (st) t = `<span style="${st}">${t}</span>` }
          else if (m.type === 'link' && safeHref(v.href)) t = `<a href="${esc(safeHref(v.href))}" rel="noreferrer noopener" target="_blank">${t}</a>`
          else if (m.type === 'pageLink' && o.page(v.pageId)) t = `<a href="#${esc(`p-${v.pageId}`)}">${t}</a>`
        }
        return t
      }
      case 'paragraph': return `<p${block(n)}>${all(n)}</p>`
      // El título de la página ocupa el primer nivel.
      case 'heading': { const l = Math.min(5, num(a.level) + 2); return `<h${l}${block(n)}>${all(n)}</h${l}>` }
      case 'hardBreak': return '<br>'
      case 'horizontalRule': return '<hr>'
      case 'bulletList': return `<ul>${all(n)}</ul>`
      case 'orderedList': return `<ol${a.start > 1 ? ` start="${num(a.start)}"` : ''}>${all(n)}</ol>`
      case 'listItem': return `<li>${all(n)}</li>`
      case 'blockquote': return `<blockquote>${all(n)}</blockquote>`
      case 'codeBlock': return `<pre><code>${all(n)}</code></pre>`
      case 'table': return `<div class="wide"><table>${all(n)}</table></div>`
      case 'tableRow': return `<tr>${all(n)}</tr>`
      case 'tableCell': case 'tableHeader': { const tag = n.type === 'tableCell' ? 'td' : 'th'; return `<${tag}${a.colspan > 1 ? ` colspan="${num(a.colspan)}"` : ''}${a.rowspan > 1 ? ` rowspan="${num(a.rowspan)}"` : ''}${css(a.cellColor) ? ` style="background:${css(a.cellColor)}"` : ''}>${all(n)}</${tag}>` }
      case 'columns': return `<div class="cols">${all(n)}</div>`
      case 'column': return `<div>${all(n)}</div>`
      case 'storedImage': { const src = o.image(a.imageId); return src ? `<figure class="${esc(a.size)}"><img loading="lazy" src="${src}" alt="${esc(a.alt)}">${a.alt ? `<figcaption>${esc(a.alt)}</figcaption>` : ''}</figure>` : '' }
      case 'media': return `<p class="dim">[Archivo no incluido: ${esc(a.name)}]</p>`
      case 'drawing': return `<svg viewBox="0 0 800 ${num(a.height) || 400}" role="img">${((a.shapes ?? []) as Shape[]).map(figure).join('')}</svg>`
      case 'hierarchy': return a.tree ? `<ul class="tree">${tree(a.tree as Branch)}</ul>` : ''
      case 'footnote': { feet.push([o.source(a.sourceId), a.text].filter(Boolean).map(esc).join('. ')); const id = o.note(feet.length); return `<sup><a href="#${id}" id="r-${id}">${feet.length}</a></sup>` }
      default: return all(n)
    }
  }
  const body = one(doc)
  return body + (feet.length ? `<ol class="feet">${feet.map((f, i) => `<li id="${o.note(i + 1)}">${f} <a href="#r-${o.note(i + 1)}" aria-label="Volver al texto">↩</a></li>`).join('')}</ol>` : '')
}

const dataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(r.error); r.readAsDataURL(b) })
/** Imagen incrustada. Las grandes se reducen para que el archivo se pueda enviar. */
async function embed(id: string, max = 1400): Promise<string | undefined> {
  const x = await db.images.get(id)
  if (!x || !x.type.startsWith('image/')) return
  if (x.blob.size < 300_000 || /svg|gif/.test(x.type)) return dataUrl(x.blob)
  try {
    const bmp = await createImageBitmap(x.blob), k = Math.min(1, max / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas')
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k)
    const g = cv.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height)
    bmp.close()
    return cv.toDataURL('image/jpeg', 0.82)
  } catch { return dataUrl(x.blob) }
}

const STYLE = `:root{color-scheme:light dark;--b:light-dark(#fff,#12141c);--i:light-dark(#1c1f2b,#eceef5);--d:light-dark(#5b6072,#a3a9bd);--l:light-dark(#e1e4ec,#313647);--s:light-dark(#f5f6fa,#1f2330);--a:light-dark(#2a4bb5,#a3b6ff)}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--b);color:var(--i);font:17px/1.6 Georgia,'Times New Roman',serif}main{max-width:860px;margin:0 auto;padding:40px 20px 80px}h1,h2,h3,h4,h5{font-family:Garamond,'Cormorant Garamond',Georgia,serif;line-height:1.15;margin:1.3em 0 .4em}h1{font-size:46px;margin:0 0 .2em}h2{font-size:36px;margin-top:0}h3{font-size:28px}h4{font-size:23px}h5{font-size:20px}a{color:var(--a)}img,svg{max-width:100%;height:auto;border-radius:3px}figure{margin:18px 0}figure.pequena{max-width:260px}figure.media{max-width:460px}figcaption,.dim{color:var(--d);font-size:15px}.toc{columns:2;column-gap:36px;list-style:none;padding:0}.toc li{margin:0 0 8px;break-inside:avoid}input{width:100%;font:inherit;padding:9px 12px;border:1px solid var(--l);border-radius:3px;background:var(--s);color:inherit}article{border-top:1px solid var(--l);margin-top:48px;padding-top:34px;display:flow-root}aside{float:right;width:270px;margin:0 0 18px 30px;padding:14px;background:var(--s);border-radius:3px;font-size:15px}aside dl{margin:0}aside dt{color:var(--d)}aside dd{margin:0 0 8px}aside p{white-space:pre-line}.wide{overflow-x:auto}table{border-collapse:collapse}td,th{border:1px solid var(--l);padding:6px 10px;text-align:left;vertical-align:top}td p,th p,li p{margin:0}.cols{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:28px}blockquote{margin:16px 0;padding-left:18px;border-left:3px solid var(--l);color:var(--d)}pre{background:var(--s);padding:12px;overflow-x:auto}.tree,.tree ul{list-style:none;padding-left:22px;border-left:1px solid var(--l)}.feet{font-size:15px;color:var(--d);border-top:1px solid var(--l);padding-top:12px}.t{height:100%;display:grid;place-items:center;text-align:center;font:18px/1.2 sans-serif}[hidden]{display:none}@media(max-width:640px){aside{float:none;width:auto;margin:0 0 18px}.toc{columns:1}.cols{grid-auto-flow:row}h1{font-size:36px}h2{font-size:30px}}`
const FILTER = `const q=document.getElementById('q'),n=s=>s.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase();q.hidden=false;q.oninput=()=>{const w=n(q.value).split(/\\s+/).filter(Boolean);document.querySelectorAll('article').forEach(a=>{const ok=w.every(x=>n(a.textContent).includes(x));a.hidden=!ok;const l=document.querySelector('.toc a[href="#'+a.id+'"]');if(l)l.parentNode.hidden=!ok})}`

/** Archivo HTML único con un álbum entero: se abre en cualquier navegador, sin conexión ni instalar nada. */
export async function shareAlbum(id: string, tell: (text: string) => void = () => {}) {
  const { album, parts } = await albumContents(id)
  if (!album) throw new Error('Este álbum ya no existe.')
  const ids = parts.flatMap((p) => p.pages)
  if (!ids.length) throw new Error('El álbum no tiene páginas que compartir.')
  const [pages, contents] = await Promise.all([db.pages.bulkGet(ids), db.contents.bulkGet(ids)])
  const list = new Map(pages.flatMap((p, i) => (p && contents[i] ? [[p.id, { page: p, doc: contents[i]!.doc }] as const] : [])))
  const books = new Map((await db.sources.bulkGet([...new Set([...list.values()].flatMap((x) => usedSources(x.doc)))])).filter((s): s is Source => !!s).map((s) => [s.id, citation(s)]))
  const wanted = [...new Set([album.coverId, ...[...list.values()].flatMap((x) => [x.page.coverId, ...usedImages(x.doc)])].filter((x): x is string => !!x))], images = new Map<string, string>()
  for (const [i, x] of wanted.entries()) { tell(`Preparando imágenes (${i + 1} de ${wanted.length})…`); const url = await embed(x); if (url) images.set(x, url) }
  const facts = (p: Page) => [...(p.when ? [{ name: 'Época', value: p.when.text }] : []), ...p.fields].filter((f) => f.value.trim())
  const name = (p: Page) => esc(p.title || 'Sin título')
  const article = ({ page: p, doc }: { page: Page; doc: JSONContent }) => {
    const cover = p.coverId && images.get(p.coverId), f = facts(p), notes = p.notes?.trim()
    return `<article id="p-${esc(p.id)}"><h2>${name(p)}</h2>${p.subtitle ? `<p class="dim">${esc(p.subtitle)}</p>` : ''}${cover || f.length || notes ? `<aside>${cover ? `<img src="${cover}" alt="">` : ''}${f.length ? `<dl>${f.map((x) => `<dt>${esc(x.name)}</dt><dd>${esc(x.value)}</dd>`).join('')}</dl>` : ''}${notes ? `<p>${esc(notes)}</p>` : ''}</aside>` : ''}${toHtml(doc, { page: (x) => list.has(x), image: (x) => images.get(x), source: (x) => books.get(x), note: (k) => `n-${esc(p.id)}-${k}` })}<p class="dim"><a href="#indice">Volver al índice</a></p></article>`
  }
  const own = parts.map((x) => ({ ...x, pages: x.pages.filter((p) => list.has(p)) })).filter((x) => x.pages.length), title = esc(album.title || 'Sin título'), cover = album.coverId && images.get(album.coverId)
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${STYLE}</style></head><body><main><h1>${title}</h1>${album.description ? `<p>${esc(album.description)}</p>` : ''}${cover ? `<img src="${cover}" alt="">` : ''}<section id="indice"><h3>Índice</h3><input id="q" type="search" placeholder="Buscar" aria-label="Buscar" hidden>${own.map((x) => `${x.albumId !== id ? `<h4>${esc(x.title)}</h4>` : ''}<ul class="toc">${x.pages.map((p) => `<li><a href="#p-${esc(p)}">${name(list.get(p)!.page)}</a></li>`).join('')}</ul>`).join('')}</section>${own.flatMap((x) => x.pages.map((p) => article(list.get(p)!))).join('')}</main><script>${FILTER}</script></body></html>`
  return { html, count: list.size, name: album.title || 'Álbum' }
}
