import { detect } from './install'
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { ROOT, db } from '../db'
import * as ops from './ops'
import { purgeOld, restore, restoreVersion, versionsOf } from './safety'
import { axis, busiest, fromAxis, lanes, parseWhen, placeSpans } from './when'
import { fragment, toMarkdown } from './text'
import { baseOf, merge, type Data } from './merge'
import { schedule, suggestCards } from './study'
import { pageSlides } from './slides'
import { loadWorld, worldMissing, WORLD } from './world'
import { loadDemo, removeDemo } from './demo'
import { exportLibrary, importLibrary } from './backup'

const p = (t: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })
beforeEach(async () => { for (const t of db.tables) if (t.name !== 'relationTypes') await t.clear() })

describe('épocas', () => {
  it.each([
    ['3150 a. C.', -3150, -3150], ['siglo VII', 601, 700], ['s. VII a. C.', -700, -601], ['siglos III-I a. C.', -300, -1], ['1200-1350', 1200, 1350], ['300–200 a. C.', -300, -200],
    ['h. 2600 a. C.', -2600, -2600], ['III milenio a. C.', -3000, -2001], ['14 de julio de 1789', 1789, 1789], ['14/07/1789', 1789, 1789], ['c. 1450', 1450, 1450], ['1645', 1645, 1645],
    ['siglo III a. C. - siglo I d. C.', -300, 100], ['3150 a. C. - 30 a. C.', -3150, -30], ['del siglo V al siglo VIII', 401, 800], ['siglo V al VIII', 401, 800], ['entre 1914 y 1918', 1914, 1918], ['años 1920', 1920, 1929],
    ['27 a. C. - 476 d. C.', -27, 476], ['27 a. C. - 476', -27, 476], ['finales del siglo XV', 1467, 1500], ['12.000 a. C.', -12000, -12000], ['siglo XXI', 2001, 2100], ['500 a.C.', -500, -500], ['3150 a. C. hasta 30 a. C.', -3150, -30],
  ])('%s', (t, from, to) => expect(parseWhen(t)).toEqual({ text: t, from, to }))
  it('rechaza lo que no es una fecha', () => { for (const t of ['', 'hace mucho', 'desconocida', 'Egipto']) expect(parseWhen(t)).toBeNull() })
  it('no hay año cero', () => { expect(axis(1) - axis(-1)).toBe(1); for (const y of [-3150, -1, 1, 1789]) expect(fromAxis(axis(y))).toBe(y) })
  it('elige el año con más periodos', () => expect(busiest([[-9500, -8000], [-300, 100], [-27, 476], [50, 60]])).toBe(50))
  it('reparte en filas lo que se solapa', () => { const l = lanes([{ id: 'a', a: 0, b: 10 }, { id: 'b', a: 5, b: 8 }, { id: 'c', a: 10, b: 12 }]); expect(l.count).toBe(2); expect(l.rows.get('c')).toBe(0) })
  it('un lugar toma la época de sus páginas', async () => {
    const a = await ops.createPage({ title: 'A', when: parseWhen('siglo V')! }), b = await ops.createPage({ title: 'B', when: parseWhen('siglo VII')! })
    await ops.savePlace({ id: 'l', name: 'L', description: '', color: '#000', scale: 'territorio', countries: [], rings: [] })
    await ops.linkPlace('l', 'page', a); await ops.linkPlace('l', 'page', b)
    expect(placeSpans(await db.places.toArray(), await db.placeRefs.toArray(), await db.pages.toArray()).get('l')).toEqual([401, 700])
  })
})

describe('papelera y versiones', () => {
  it('recuperar una página devuelve álbumes, relaciones, enlaces y texto', async () => {
    const al = await ops.createAlbum({ title: 'Al' }), a = await ops.createPage({ title: 'A' }, al, p('hola')), b = await ops.createPage({ title: 'B' })
    await ops.createRelation({ from: a, to: b, typeId: 'influencia', description: '' })
    await ops.deletePage(a)
    expect(await db.pages.get(a)).toBeUndefined(); expect(await db.relations.count()).toBe(0)
    await restore(`page:${a}`)
    expect((await db.contents.get(a))!.text).toBe('hola'); expect(await db.relations.count()).toBe(1); expect(await db.placements.get(`${al}|page|${a}`)).toBeTruthy(); expect(await db.trash.count()).toBe(0)
  })
  it('no recupera conexiones con lo que ya no existe', async () => {
    const a = await ops.createPage({ title: 'A' }), b = await ops.createPage({ title: 'B' })
    await ops.createRelation({ from: a, to: b, typeId: 'influencia', description: '' })
    await ops.deletePage(a); await ops.deletePage(b); await restore(`page:${a}`)
    expect(await db.relations.count()).toBe(0)
  })
  it('recuperar un álbum le devuelve su contenido sin sacarlo de sitio', async () => {
    const top = await ops.createAlbum({ title: 'T' }), sub = await ops.createAlbum({ title: 'S' }, top), pg = await ops.createPage({ title: 'P' }, sub)
    await ops.deleteAlbum(sub); await restore(`album:${sub}`)
    expect((await db.placements.toArray()).map((x) => x.id).sort()).toEqual([`${ROOT}|album|${top}`, `${sub}|page|${pg}`, `${top}|album|${sub}`].sort())
    await ops.deleteAlbum(top); await restore(`album:${top}`)
    expect((await db.placements.toArray()).map((x) => x.id).sort()).toEqual([`${ROOT}|album|${top}`, `${sub}|page|${pg}`, `${top}|album|${sub}`].sort())
  })
  it('vacía lo que lleva más de 30 días y conserva las imágenes de lo recuperable', async () => {
    const img = await ops.storeImage(new File(['x'], 'a.png', { type: 'image/png' })), a = await ops.createPage({ title: 'A', coverId: img })
    await ops.deletePage(a); expect(await ops.collectImages(-1)).toBe(0)
    await purgeOld(Date.now() + 29 * 86_400_000); expect(await db.trash.count()).toBe(1)
    await purgeOld(Date.now() + 31 * 86_400_000); expect(await db.trash.count()).toBe(0); expect(await ops.collectImages(-1)).toBe(1)
  })
  it('guarda la versión previa y permite volver y deshacerlo', async () => {
    const a = await ops.createPage({ title: 'A' }, undefined, p('uno'))
    await ops.saveContent(a, p('dos')); await ops.saveContent(a, p('tres')); await ops.updatePage(a, { title: 'Z' })
    let v = await versionsOf(a)
    expect(v).toHaveLength(1)
    await restoreVersion(v[0])
    expect((await db.contents.get(a))!.text).toBe('uno'); expect((await db.pages.get(a))!.title).toBe('A')
    v = await versionsOf(a); expect(v).toHaveLength(2); await restoreVersion(v[0])
    expect((await db.contents.get(a))!.text).toBe('tres'); expect((await db.pages.get(a))!.title).toBe('Z')
  })
})

describe('texto', () => {
  it('muestra el fragmento original con tildes', () => {
    const f = fragment('El dios Óbito vivía en la ribera del Nilo', 'obito nilo')!
    expect(f.filter((x) => x.hit).map((x) => x.t)).toEqual(['Óbito', 'Nilo']); expect(f.map((x) => x.t).join('')).toBe('El dios Óbito vivía en la ribera del Nilo')
    expect(fragment('nada', 'otra')).toBeNull()
  })
  it('exporta las notas al pie a Markdown', () => {
    const d = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hola' }, { type: 'footnote', attrs: { sourceId: 's', text: 'p. 4' } }] }] }
    expect(toMarkdown(d, () => undefined, (x) => x, () => 'Wilkinson (2003). Dioses')).toBe('Hola[^1]\n\n[^1]: Wilkinson (2003). Dioses. p. 4')
  })
  it('las copias incluyen fuentes, tarjetas, épocas y favoritos', async () => {
    const a = await ops.createPage({ title: 'A', fav: true, when: parseWhen('siglo V')!, subtitle: 'Dios' })
    await db.sources.add({ id: 's', type: 'libro', title: 'T', authors: '', year: '', publisher: '', url: '', createdAt: 1 }); expect(await suggestCards((await db.pages.get(a))!)).toBe(2)
    expect(await suggestCards((await db.pages.get(a))!)).toBe(0)
    const zip = await exportLibrary(); for (const t of db.tables) await t.clear(); await importLibrary(zip, 'reemplazar')
    expect((await db.pages.get(a))!.when!.from).toBe(401); expect(await db.sources.count()).toBe(1); expect(await db.cards.count()).toBe(2)
  })
  it('separa las diapositivas por apartados', () => {
    const doc = { type: 'doc', content: [...p('intro').content, { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Uno' }] }, ...p('a').content, { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Vacío' }] }] }
    const page = { id: 'x', title: 'P', subtitle: '', color: '#000' } as any
    expect(pageSlides(page, doc, true).map((s) => s.title)).toEqual(['P', 'Uno']); expect(pageSlides(page, doc, false)).toHaveLength(1)
  })
  it('espacia el repaso según la respuesta', () => {
    let c = { step: 0, ease: 2.5 }; const steps = []
    for (let i = 0; i < 4; i++) { const s = schedule(c, 2, 0); steps.push(s.step); c = s }
    expect(steps).toEqual([1, 3, 8, 20]); expect(schedule(c, 0, 0).step).toBe(0)
  })
})

describe('unión entre dispositivos', () => {
  const pg = (id: string, title: string, at: number) => ({ page: { id, title, updatedAt: at }, doc: p(title) })
  const lib = (pages: any, rest: Data = {}): Data => ({ pages, ...rest })
  it('sin historia común junta lo de los dos', () => expect(Object.keys(merge(lib({ a: pg('a', 'A', 1) }), lib({ b: pg('b', 'B', 1) }), {}).data.pages).sort()).toEqual(['a', 'b']))
  it('distingue borrado de no recibido', () => {
    const old = lib({ a: pg('a', 'A', 1), b: pg('b', 'B', 1) }), r = merge(old, lib({ a: pg('a', 'A', 1) }), baseOf(old))
    expect(Object.keys(r.data.pages)).toEqual(['a']); expect(r.gone).toEqual(['b'])
    expect(Object.keys(merge(lib({ a: pg('a', 'A', 1) }), old, baseOf(old)).data.pages)).toEqual(['a'])
  })
  it('editar gana a borrar, y entre dos ediciones la más reciente', () => {
    const old = lib({ a: pg('a', 'A', 1) }), base = baseOf(old)
    expect(merge(lib({ a: pg('a', 'A2', 2) }), lib({}), base).data.pages.a.page.title).toBe('A2')
    const r = merge(lib({ a: pg('a', 'mía', 2) }), lib({ a: pg('a', 'suya', 3) }), base)
    expect(r.data.pages.a.page.title).toBe('suya'); expect(r.lost).toEqual(['a'])
    expect(merge(lib({ a: pg('a', 'mía', 4) }), lib({ a: pg('a', 'suya', 3) }), base).lost).toEqual([])
  })
  it('un álbum enredado en un ciclo sigue accesible', () => {
    const pl = (parentId: string, refId: string) => ({ id: `${parentId}|album|${refId}`, parentId, kind: 'album', refId, order: 1 })
    const d = merge(lib({}, { albums: { a: { id: 'a' }, b: { id: 'b' } }, placements: { x: pl('a', 'b') } }), lib({}, { albums: { a: { id: 'a' }, b: { id: 'b' } }, placements: { y: pl('b', 'a') } }), {}).data
    expect(Object.values(d.placements).some((x: any) => x.parentId === ROOT)).toBe(true)
  })
  it('no arrastra referencias a páginas borradas', () => {
    const rel = { r: { id: 'r', from: 'a', to: 'b' } }, old = lib({ a: pg('a', 'A', 1), b: pg('b', 'B', 1) }, { relations: rel })
    expect(merge(old, lib({ a: pg('a', 'A', 1) }, { relations: rel }), baseOf(old)).data.relations).toEqual({})
  })
})

describe('páginas de muestra del mundo', () => {
  it('se añaden una vez, con fecha, lugar y etiqueta, y se quitan del todo', async () => {
    await loadDemo({ images: false }); const before = await db.pages.count(), mine = await ops.createPage({ title: 'Mía' })
    await loadWorld(); await loadWorld()
    expect(await db.pages.count()).toBe(before + 1 + WORLD); expect(await worldMissing()).toBe(0); expect(await db.links.count()).toBeGreaterThan(0)
    const list = (await db.pages.toArray()).filter((x) => x.tagIds.length); expect(list).toHaveLength(WORLD)
    for (const x of list) { expect(x.when, x.title).toBeTruthy(); expect(x.when!.from).toBeLessThanOrEqual(x.when!.to); expect(await db.placeRefs.where('[kind+refId]').equals(['page', x.id]).count()).toBe(1) }
    const n = await db.relations.count(); await ops.deletePage('ejemplo-taj'); await loadWorld(); expect(await db.relations.count()).toBe(n); expect(await worldMissing()).toBe(0)
    await removeDemo(); expect(await db.pages.toCollection().primaryKeys()).toEqual([mine]); expect(await db.tags.count()).toBe(0); expect(await db.albums.count()).toBe(0); expect(await db.places.count()).toBe(0)
  })
})

describe('páginas completadas', () => {
  it('cuenta cada página una vez, con subálbumes, y conserva el estado al editar', async () => {
    const a = await ops.createAlbum({ title: 'A' }), b = await ops.createAlbum({ title: 'B' }, a)
    const x = await ops.createPage({ title: 'X' }, a); await ops.createPage({ title: 'Y' }, b); await ops.place(b, 'page', x)
    const count = async () => ops.albumProgress(a, await db.placements.toArray(), new Map((await db.pages.toArray()).map((p) => [p.id, p])))
    expect(await count()).toEqual({ total: 2, done: 0 })
    await ops.setState(x, 'completada'); expect(await count()).toEqual({ total: 2, done: 1 })
    await ops.updatePage(x, { title: 'X2' }); expect((await db.pages.get(x))!.done).toBe(true)
    await ops.deletePage(x); expect(await count()).toEqual({ total: 1, done: 0 })
  })
})

it('reconoce cada dispositivo, también el iPad que se hace pasar por Mac', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15'
  expect([detect(mac, 0), detect(mac, 5), detect('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10), detect('Mozilla/5.0 (Linux; Android 15) Chrome/140', 5), detect('Mozilla/5.0 (X11; Linux x86_64)', 0)]).toEqual(['mac', 'ipad', 'windows', 'android', 'otro'])
})
