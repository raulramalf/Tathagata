import { strFromU8, strToU8, unzip, zip, type AsyncZippable } from 'fflate'
import { DEFAULT_RELATIONS, db, type StoredImage } from '../db'
import { WrongKey, isSealed, keyFrom, seal, unseal } from './crypt'
import { citation } from './sources'
import { safeType, slug, toMarkdown } from './text'

const TABLES = ['pages', 'contents', 'albums', 'placements', 'tags', 'relations', 'relationTypes', 'links',
  'places', 'placeRefs', 'templates', 'views', 'positions', 'sources', 'cards', 'routes', 'overlays', 'jots', 'pageTypes'] as const
type ImageMeta = Omit<StoredImage, 'blob'> & { file: string }
interface Dump { format: 'tathagata'; version: 1; exportedAt: string; tables: Record<string, any[]>; images: ImageMeta[] }

const ext = (type: string) => type.split('/')[1]?.replace('jpeg', 'jpg').replace(/\+.*/, '') || 'bin'

/** ZIP con datos.json (completo y reimportable), imágenes originales y cada página en Markdown. */
export async function exportLibrary(password?: string): Promise<Blob> {
  const files: AsyncZippable = {}
  const { tables, images } = await db.transaction('r', db.tables, async () => {
    const tables: Dump['tables'] = {}
    for (const t of TABLES) tables[t] = await db.table(t).toArray()
    return { tables, images: await db.images.toArray() }
  })
  const meta: ImageMeta[] = []
  for (const { blob, ...m } of images) {
    const file = `imagenes/${m.id}.${ext(m.type)}`
    meta.push({ ...m, file })
    files[file] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }]
  }
  const dump: Dump = { format: 'tathagata', version: 1, exportedAt: new Date().toISOString(), tables, images: meta }
  files['datos.json'] = strToU8(JSON.stringify(dump, null, 1))

  const paths = new Map<string, string>()
  const taken = new Set<string>()
  for (const p of tables.pages) {
    const base = slug(p.title)
    let name = base
    for (let i = 2; taken.has(name); i++) name = `${base}-${i}`
    taken.add(name)
    paths.set(p.id, `${name}.md`)
  }
  const books = new Map(tables.sources.map((s) => [s.id, citation(s)]))
  const docs = new Map(tables.contents.map((c) => [c.id, c.doc]))
  const imgPath = (id: string) => `../${meta.find((m) => m.id === id)?.file ?? 'imagenes/desconocida'}`
  for (const p of tables.pages) {
    const head = [`# ${p.title || 'Sin título'}`, p.subtitle && `*${p.subtitle}*`, p.coverId && `![](${imgPath(p.coverId)})`,
      p.when && `- **Época:** ${p.when.text}`, p.fields.filter((f: { value: string }) => f.value.trim()).map((f: { name: string; value: string }) => `- **${f.name}:** ${f.value}`).join('\n'), p.notes].filter(Boolean).join('\n\n')
    const doc = docs.get(p.id)
    files[`paginas/${paths.get(p.id)}`] = strToU8(`${head}\n\n${doc ? toMarkdown(doc, (id) => paths.get(id), imgPath, (id) => books.get(id)) : ''}\n`)
  }
  const out = await new Promise<Uint8Array>((ok, no) => zip(files, { level: 6 }, (e, d) => (e ? no(e) : ok(d))))
  const plain = new Blob([out as BlobPart], { type: 'application/zip' })
  return password ? seal(plain, await keyFrom(password)) : plain
}

export async function importLibrary(file: Blob, mode: 'fusionar' | 'reemplazar', password?: string) {
  if (await isSealed(file)) {
    if (!password) throw new WrongKey('Esta copia está protegida con contraseña.')
    file = await unseal(file, await keyFrom(password))
  }
  const raw = new Uint8Array(await file.arrayBuffer())
  let files: Record<string, Uint8Array>
  let dump: Dump
  try {
    // Un archivo preparado con mala intención podría ocupar muchísimo al descomprimirse.
    let total = 0
    files = await new Promise((ok, no) => unzip(raw, { filter: (f) => { if ((total += f.originalSize) > 3e9) throw new Error('demasiado grande'); return !f.name.startsWith('paginas/') } }, (e, d) => (e ? no(e) : ok(d))))
    dump = JSON.parse(strFromU8(files['datos.json']))
  } catch {
    throw new Error('El archivo no es una copia de seguridad válida.')
  }
  if (dump.format !== 'tathagata' || !Array.isArray(dump.tables?.pages) || !Array.isArray(dump.tables?.contents))
    throw new Error('El archivo no es una copia de seguridad de Tathagata.')
  if (dump.version > 1) throw new Error('La copia procede de una versión más reciente de la aplicación.')

  // Se comprueba todo antes de tocar la base de datos.
  const images: StoredImage[] = (dump.images ?? []).map(({ file: path, ...m }) => {
    if (!files[path]) throw new Error(`Falta la imagen ${path} en la copia.`)
    return { ...m, blob: new Blob([files[path] as BlobPart], { type: safeType(m.type) }) }
  })
  for (const n of TABLES) for (const x of dump.tables[n] ?? []) if (!x || typeof x !== 'object' || typeof x.id !== 'string') throw new Error('La copia está dañada: hay datos que no se pueden leer.')
  const t = Object.fromEntries(TABLES.map((n) => [n, dump.tables[n] ?? []])) as Record<(typeof TABLES)[number], any[]>

  await db.transaction('rw', db.tables, async () => {
    if (mode === 'reemplazar') {
      for (const n of [...TABLES, 'images']) await db.table(n).clear()
      if (!t.relationTypes.length) t.relationTypes = DEFAULT_RELATIONS
    } else {
      // Si ambos lados tienen el mismo elemento, gana la versión más reciente.
      for (const n of ['pages', 'albums', 'places', 'routes', 'overlays', 'jots'] as const) {
        const mine = new Map((await db.table(n).toArray()).map((x) => [x.id, x.updatedAt]))
        const older = new Set(t[n].filter((x) => (mine.get(x.id) ?? -1) > x.updatedAt).map((x) => x.id))
        t[n] = t[n].filter((x) => !older.has(x.id))
        if (n === 'pages') {
          t.contents = t.contents.filter((c) => !older.has(c.id))
          t.links = t.links.filter((l) => !older.has(l.from))
          await db.links.where('from').anyOf(t.pages.map((p) => p.id)).delete()
        }
      }
      const byName = new Map((await db.tags.toArray()).map((x) => [x.name, x.id]))
      const remap = new Map(t.tags.filter((x) => byName.has(x.name)).map((x) => [x.id, byName.get(x.name)!]))
      t.tags = t.tags.filter((x) => !remap.has(x.id))
      for (const p of t.pages) p.tagIds = [...new Set(p.tagIds.map((i: string) => remap.get(i) ?? i))]
    }
    // Al fusionar, el progreso del repaso de este dispositivo no retrocede.
    if (mode === 'fusionar') { const mine = new Map((await db.cards.toArray()).map((x) => [x.id, x.due])); t.cards = t.cards.filter((x) => (mine.get(x.id) ?? -1) <= x.due) }
    for (const n of TABLES) await db.table(n).bulkPut(t[n])
    await db.images.bulkPut(images)
  })
  return t.pages.length
}
