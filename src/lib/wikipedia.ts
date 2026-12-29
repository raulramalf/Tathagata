import type { JSONContent } from '@tiptap/core'
import { COLORS, db } from '../db'
import { htmlToDoc } from './convert'
import { createPage, linkPlace, savePlace, storeImage, uid } from './ops'
import { normalize } from './text'
import { parseWhen } from './when'

const API = 'https://es.wikipedia.org/w/api.php'
async function wiki(params: Record<string, string>) {
  let r = await fetch(`${API}?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params })}`)
  if (r.status === 429) { await wait(4000); r = await fetch(r.url) }
  if (!r.ok) throw new Error(r.status === 429 ? 'Wikipedia ha recibido demasiadas peticiones. Espera un minuto y vuelve a intentarlo.' : 'Wikipedia no responde. Inténtalo de nuevo en un momento.')
  const d = await r.json()
  if (d.error) throw new Error(d.error.code === 'missingtitle' ? 'Ese artículo no existe en Wikipedia en español.' : `Wikipedia: ${d.error.info}`)
  return d
}
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

export interface Found { title: string; note: string; thumb?: string }
export async function findArticles(q: string): Promise<Found[]> {
  const d = await wiki({ action: 'query', generator: 'search', gsrsearch: q, gsrlimit: '10', prop: 'description|pageimages', piprop: 'thumbnail', pithumbsize: '120' })
  return (d.query?.pages ?? []).sort((a: any, b: any) => a.index - b.index).map((p: any): Found => ({ title: p.title, note: p.description ?? '', thumb: p.thumbnail?.source }))
}

const STOP = /^(Véase también|Notas|Referencias|Bibliografía|Enlaces externos|Notas y referencias|Citas|Referencias y notas|Notas al pie|Fuentes)$/i
const JUNK = '[style*="display:none"],[style*="display: none"],.flagicon,.sortkey,style,script,sup.reference,.reference,.mw-editsection,.navbox,.metadata,.VT,.rellink,.hatnote,.noprint,.ambox,.mw-empty-elt,link,meta,.mw-kartographer-map,.reflist,.mw-references-wrap,.toc,.gallery,.thumbcaption .magnify,.navigation-not-searchable'
/** Campos de la ficha con interés para fechar el tema. */
const DATES = /^(periodo|epoca|fecha|fechas|datacion|construccion|fundacion|creacion|siglo|nacimiento|reinado|cronologia|inicio|existencia|duracion|origen)/

export interface Article { title: string; revision: number; fields: { name: string; value: string }[]; doc: JSONContent[]; images: { key: string; src: string; file: string; caption: string }[]; cover?: string; more: number }

/** Lee el HTML de un artículo. `pages`: título de Wikipedia normalizado → página propia, para enlazarlas. */
export function readArticle(parse: { title: string; revid: number; text: string }, pages: Map<string, string>, maxImages = 12): Article {
  const root = new DOMParser().parseFromString(parse.text, 'text/html').querySelector('.mw-parser-output') ?? new DOMParser().parseFromString(parse.text, 'text/html').body
  root.querySelectorAll(JUNK).forEach((x) => x.remove())
  const images: Article['images'] = []
  let more = 0
  const note = (img: Element | null, caption: string) => {
    const a = img?.closest('a')?.getAttribute('href') ?? '', src = img?.getAttribute('src') ?? ''
    const file = decodeURIComponent(a.split(/(?:Archivo|File):/)[1] ?? '').replace(/_/g, ' ')
    if (!file || !src || /\.svg$/i.test(file) && +(img!.getAttribute('width') ?? 0) < 60) return null
    if (images.length >= maxImages) { more++; return null }
    const old = images.find((x) => x.file === file)
    if (old) return null
    const x = { key: uid(), src: src.startsWith('//') ? `https:${src}` : src, file, caption }
    images.push(x)
    return x
  }
  const box = root.querySelector('.infobox, .infobox_v2, table[class*="infobox"]')
  const fields: Article['fields'] = []
  const pic = [...box?.querySelectorAll('img') ?? []].find((i) => +(i.getAttribute('width') ?? 0) >= 100)
  const cover = note(pic ?? null, '')?.key
  box?.querySelectorAll('tr').forEach((tr) => {
    const h = tr.querySelector('th'), v = tr.querySelector('td')
    const name = h?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
    if (!h || !v || !name || fields.length >= 14) return
    v.querySelectorAll('sup').forEach((x) => x.remove())
    v.querySelectorAll('br, li').forEach((x) => x.append(', '))
    v.querySelectorAll('br').forEach((x) => x.replaceWith(', '))
    const value = v.textContent!.replace(/\s+/g, ' ').replace(/(\s*,\s*)+/g, ', ').replace(/^, |, $/g, '').trim()
    if (value && value.length < 260) fields.push({ name, value })
  })
  box?.remove()
  // Los apartados finales son listas de referencias, no contenido.
  let skip = false
  for (const el of [...root.children]) {
    const h = el.matches('h2') ? el : el.classList.contains('mw-heading') ? el.querySelector('h2') : null
    if (h) skip = STOP.test(h.textContent!.trim())
    if (skip) el.remove()
  }
  const doc = htmlToDoc(root, {
    link: (a) => { const id = pages.get(normalize(a.getAttribute('title') ?? '')); return id ? { type: 'pageLink', attrs: { pageId: id } } : null },
    image: (img, caption) => { const x = note(img, caption); return x && { type: 'storedImage', attrs: { imageId: x.key, alt: caption, size: 'media' } } },
    skip: (el) => el.tagName === 'SUP' && !/^\d+$|^[a-zªº]{1,2}$/i.test(el.textContent ?? ''),
  })
  return { title: parse.title, revision: parse.revid, fields, doc, images, cover, more }
}

async function credits(files: string[]) {
  const out = new Map<string, { by: string; license: string }>()
  for (let i = 0; i < files.length; i += 40) {
    const d = await wiki({ action: 'query', titles: files.slice(i, i + 40).map((f) => `Archivo:${f}`).join('|'), prop: 'imageinfo', iiprop: 'extmetadata', iiextmetadatafilter: 'Artist|LicenseShortName' })
    for (const p of d.query?.pages ?? []) {
      const m = p.imageinfo?.[0]?.extmetadata ?? {}
      const by = new DOMParser().parseFromString(m.Artist?.value ?? '', 'text/html').body.textContent!.replace(/\s+/g, ' ').trim()
      out.set(normalize(p.title.replace(/^[^:]+:/, '')), { by: by.slice(0, 120) || 'autoría en Wikimedia Commons', license: m.LicenseShortName?.value ?? 'licencia en Wikimedia Commons' })
    }
  }
  return out
}

/** Descarga un artículo y lo guarda como página propia, con su procedencia. */
export async function importArticle(title: string, say: (m: string) => void = () => {}, albumId?: string) {
  say('Leyendo el artículo…')
  const [d, info] = await Promise.all([
    wiki({ action: 'parse', page: title, prop: 'text|revid', redirects: '1', disableeditsection: '1', disabletoc: '1' }),
    wiki({ action: 'query', titles: title, redirects: '1', prop: 'description|coordinates' }).catch(() => null),
  ])
  const own = new Map((await db.pages.toArray()).filter((p) => p.title).map((p) => [normalize(p.title), p.id]))
  const a = readArticle(d.parse, own)
  const cred = a.images.length ? await credits(a.images.map((x) => x.file)).catch(() => new Map()) : new Map()
  const stored = new Map<string, string>()
  // De una en una: Wikimedia limita las descargas seguidas.
  for (const [i, x] of a.images.entries()) {
    say(`Descargando imágenes (${i + 1} de ${a.images.length})…`)
    try {
      const src = x.src.replace(/\/\d+px-/, '/500px-')
      let r = await fetch(src, { signal: AbortSignal.timeout(12000) }).catch(() => null)
      if (r?.status === 429) { await wait(4000); r = await fetch(src, { signal: AbortSignal.timeout(12000) }) }
      if (!r?.ok) r = await fetch(x.src, { signal: AbortSignal.timeout(12000) })
      const blob = await r.blob()
      if (r.ok && blob.type.startsWith('image/')) stored.set(x.key, await storeImage(new File([blob], x.file, { type: blob.type })))
    } catch { /* la página sirve igual sin esa imagen */ }
  }
  const t = (text: string, href?: string): JSONContent => ({ type: 'text', text, ...(href && { marks: [{ type: 'link', attrs: { href } }] }) })
  const shown = a.images.filter((x) => stored.has(x.key))
  const coverKey = a.cover && stored.has(a.cover) ? a.cover : shown[0]?.key
  const doc: JSONContent = { type: 'doc', content: [
    ...a.doc.flatMap((n) => (n.type !== 'storedImage' ? [n] : stored.has(n.attrs!.imageId) && (n.attrs!.imageId !== coverKey) ? [{ ...n, attrs: { ...n.attrs, imageId: stored.get(n.attrs!.imageId) } }] : [])),
    { type: 'heading', attrs: { level: 2 }, content: [t('Fuente y créditos')] },
    { type: 'paragraph', content: [t('Texto adaptado del artículo '), t(`«${a.title}» de Wikipedia`, `https://es.wikipedia.org/w/index.php?oldid=${a.revision}`), t(', de sus colaboradores, con licencia '), t('CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/deed.es'), t('. Se han quitado las notas, la bibliografía y parte de las imágenes.')] },
    ...(shown.length ? [{ type: 'bulletList', content: shown.map((x) => {
      const c = cred.get(normalize(x.file)) ?? { by: 'Autoría y licencia en Wikimedia Commons', license: '' }
      return { type: 'listItem', content: [{ type: 'paragraph', content: [t('Imagen: '), t(x.file, `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(x.file.replace(/ /g, '_'))}`), t(`. ${[c.by, c.license].filter(Boolean).join(', ')}.`)] }] }
    }) }] : []),
  ] }
  const p = info?.query?.pages?.[0], about: string = p?.description ?? '', at = p?.coordinates?.[0]
  const dated = a.fields.find((f) => DATES.test(normalize(f.name)) && parseWhen(f.value.split(/[(,]/)[0]))
  const id = await createPage({
    title: a.title, subtitle: about && about[0].toUpperCase() + about.slice(1), fields: a.fields, coverId: coverKey && stored.get(coverKey),
    when: dated ? parseWhen(dated.value.split(/[(,]/)[0])! : undefined,
  }, albumId, doc)
  if (at) {
    const place = uid()
    await savePlace({ id: place, name: a.title, description: '', color: COLORS[1], scale: 'localidad', countries: [], rings: [], point: [at.lon, at.lat] })
    await linkPlace(place, 'page', id)
  }
  return { id, missing: a.images.length - stored.size }
}
