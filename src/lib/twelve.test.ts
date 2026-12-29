import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import { PAGE_TYPES, db, type Page } from '../db'
import * as ops from './ops'
import { findName, ignoreMention, linkIn, linkMention, mentions, pending } from './mentions'
import { weekOf, weekly } from './progress'
import { pace } from './when'
import { dragCorner, moveCorners, spread, startCorners } from './overlays'
import { sentences } from './speech'
import { shareAlbum, toHtml } from './share'
import { exportLibrary, importLibrary } from './backup'
import { linkedPages, plainText } from './text'
import { fieldNames, sortRows } from '../views/PageTable'

const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content })
const t = (text: string, ...marks: any[]): JSONContent => ({ type: 'text', text, ...(marks.length && { marks }) })
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })
vi.stubGlobal('dispatchEvent', () => true)
beforeEach(async () => { await db.delete(); await db.open() })

describe('menciones', () => {
  it('busca palabras completas sin acentos ni mayúsculas', () => {
    expect(findName('La diosa ísis reina', 'Isis')).toEqual([9, 13])
    expect(findName('Crisis de Isis', 'Isis')).toEqual([10, 14])
    expect(findName('Ramsés', 'Ra')).toBeNull()
    expect('Güímar y Ra'.slice(...findName('Güímar y Ra', 'Ra')!)).toBe('Ra')
  })
  it('ignora enlaces, títulos y código, y prefiere el nombre largo', () => {
    const names = [{ id: 'a', title: 'Disco' }, { id: 'b', title: 'Disco solar' }, { id: 'c', title: 'Ra' }]
    expect(mentions(doc(p(t('El disco solar brilla'))), names, new Set()).map((x) => x.id)).toEqual(['b'])
    expect(mentions(doc({ type: 'heading', content: [t('Ra')] }, p(t('Ra', { type: 'code' }))), names, new Set())).toEqual([])
    expect(mentions(doc(p(t('Ra', { type: 'pageLink', attrs: { pageId: 'c' } }), t(' y Ra'))), names, new Set())).toEqual([])
  })
  it('enlaza sin perder texto ni formato', () => {
    const before = doc(p(t('Hijo de '), t('gran Osiris eterno', { type: 'bold' }))), after = linkMention(before, { id: 'o', title: 'Osiris' })!
    expect(plainText(after)).toBe(plainText(before)); expect(linkedPages(after)).toEqual(['o'])
    expect(after.content![0].content![2].marks!.map((m) => m.type)).toEqual(['bold', 'pageLink'])
  })
  it('avisa en las dos direcciones y respeta lo descartado', async () => {
    const o = await ops.createPage({ title: 'Osiris' }), h = await ops.createPage({ title: 'Horus' }, undefined, doc(p(t('Hijo de Osiris.'))))
    expect((await pending(h)).here.map((x) => x.id)).toEqual([o]); expect((await pending(o)).there.map((x) => x.id)).toEqual([h])
    await linkIn(h, [{ id: o, title: 'Osiris' }])
    expect((await pending(h)).here).toEqual([]); expect((await pending(o)).there).toEqual([]); expect(await db.links.count()).toBe(1)
    const k = await ops.createPage({ title: 'Seth' }, undefined, doc(p(t('Mató a Osiris.'))))
    await ignoreMention(k, o)
    expect((await pending(k)).here).toEqual([]); expect((await pending(o)).there).toEqual([])
  })
})

describe('estados, tipos y grupos', () => {
  it('guarda cuándo se completó y no lo cambia al repetir', async () => {
    const id = await ops.createPage({ title: 'A' })
    await ops.setState(id, 'proceso'); expect(ops.stateOf((await db.pages.get(id))!)).toBe('proceso')
    await ops.setState(id, 'completada'); const at = (await db.pages.get(id))!.doneAt!
    expect(at).toBeGreaterThan(0); await db.pages.update(id, { doneAt: 5 }); await ops.setState(id, 'completada'); expect((await db.pages.get(id))!.doneAt).toBe(5)
    await ops.setState(id, 'pendiente'); expect((await db.pages.get(id))!.doneAt).toBeUndefined()
  })
  it('cuenta por semanas, de lunes a domingo', () => {
    const now = new Date(2026, 5, 10, 12).getTime(), sunday = new Date(2026, 5, 7, 23).getTime()
    expect(new Date(weekOf(now)).getDay()).toBe(1)
    const w = weekly([{ done: true, doneAt: now }, { done: true, doneAt: sunday }, { done: true }, { done: false, doneAt: now }], 3, now)
    expect(w.map((x) => x.n)).toEqual([0, 1, 1])
  })
  it('el tipo añade datos sin borrar los escritos', () => {
    const [person, , place] = PAGE_TYPES, first = ops.typeFields({ fields: [{ name: 'origen', value: 'Tebas' }] }, undefined, person)
    expect(first.filter((f) => /origen/i.test(f.name))).toHaveLength(1); expect(first).toHaveLength(5)
    const next = ops.typeFields({ fields: first }, person, place)
    expect(next[0]).toEqual({ name: 'origen', value: 'Tebas' }); expect(next.some((f) => f.name === 'Muerte')).toBe(false)
  })
  it('cambia varias a la vez sin duplicar', async () => {
    const ids = [await ops.createPage({ title: 'A' }), await ops.createPage({ title: 'B' })], album = await ops.createAlbum({ title: 'X' }), tag = await ops.ensureTag('Sol')
    await ops.tagPages(ids, tag, true); await ops.tagPages(ids, tag, true); await ops.placePages(album, ids); await ops.placePages(album, ids); await ops.typePages(ids, 'libro', PAGE_TYPES)
    for (const x of await db.pages.toArray()) { expect(x.tagIds).toEqual([tag]); expect(x.fields.map((f) => f.name)).toContain('Autor') }
    expect(await db.placements.where('parentId').equals(album).count()).toBe(2)
    await ops.tagPages([ids[0]], tag, false); expect((await db.pages.get(ids[1]))!.tagIds).toEqual([tag])
  })
  it('ordena la tabla con lo vacío al final', () => {
    const mk = (title: string, v = '', from?: number) => ({ title, tagIds: [], fields: v ? [{ name: 'Autor', value: v }] : [{ name: 'Editorial', value: '' }], when: from === undefined ? undefined : { text: '', from, to: from } }) as unknown as Page
    const list = [mk('a', 'Zeta', 100), mk('b'), mk('c', 'Alfa', -50)], names = (key: string, down: boolean) => sortRows(list, { key, down }, [], []).map((x) => x.title).join('')
    expect(fieldNames(list)).toEqual(['Autor']); expect(names('dato:Autor', false)).toBe('cab'); expect(names('dato:Autor', true)).toBe('acb'); expect(names('epoca', false)).toBe('cab')
  })
})

describe('notas rápidas', () => {
  it('se convierten en página o se añaden a otra', async () => {
    await ops.addJot('Leer sobre Thot\nDios de la escritura'); const [j] = await db.jots.toArray(), id = (await ops.jotToPage(j.id))!
    expect((await db.pages.get(id))!.title).toBe('Leer sobre Thot'); expect(plainText((await db.contents.get(id))!.doc)).toContain('Dios de la escritura'); expect(await db.jots.count()).toBe(0)
    await ops.addJot('Otra idea'); await ops.jotIntoPage((await db.jots.toArray())[0].id, id)
    expect(plainText((await db.contents.get(id))!.doc)).toMatch(/escritura[\s\S]*Otra idea/)
  })
})

describe('mapa', () => {
  it('reproduce de principio a fin sin retroceder', () => {
    const r = pace([[-9500, -8000], [1789, 1799], [1969, 1969]]); let last = -Infinity
    expect(r.year(0)).toBe(-9500); expect(r.year(1)).toBe(1969)
    for (let i = 0; i <= 200; i++) { const y = r.year(i / 200); expect(y).toBeGreaterThanOrEqual(last); expect(y).not.toBe(0); last = y }
    expect(r.year(r.when(1790))).toBeGreaterThanOrEqual(1788)
    expect(pace([[1969, 1969]]).year(0)).toBe(1969)
  })
  it('coloca, mueve y ajusta la imagen', () => {
    const a = startCorners([10, 40], 20, 2), mid = spread(a)(0.5, 0.5)
    expect(mid[0]).toBeCloseTo(10); expect(mid[1]).toBeCloseTo(40); expect(a[1][0] - a[0][0]).toBeCloseTo(20)
    const b = moveCorners(a, [10, 40], [30, 40]); expect(spread(b)(0.5, 0.5)[0]).toBeCloseTo(30)
    const c = dragCorner(a, 2, spread(a)(2, 2), true); expect(c[0][0]).toBeCloseTo(a[0][0]); expect(c[1][0] - c[0][0]).toBeCloseTo(40)
    expect(dragCorner(a, 1, [0, 0], false)[1]).toEqual([0, 0])
    const far = startCorners([178, 0], 20, 1); expect(Math.abs(spread(far)(0.5, 0.5)[0])).toBeCloseTo(178)
  })
})

it('trocea la lectura sin perder palabras', () => {
  const long = Array.from({ length: 80 }, (_, i) => `palabra${i}`).join(' '), list = sentences(doc(p(t('Hola. ¿Qué tal? Bien'), { type: 'footnote', attrs: { text: 'NOTA' } }), p(t(long))))
  expect(list.join(' ')).toBe(`Hola. ¿Qué tal? Bien ${long}`); expect(Math.max(...list.map((x) => x.length))).toBeLessThanOrEqual(221)
})

describe('compartir', () => {
  it('no deja pasar código ni comentarios', () => {
    const html = toHtml(doc(p(t('<script>alert(1)</script>', { type: 'comment', attrs: { text: 'PRIVADO' } }), t('x', { type: 'link', attrs: { href: 'javascript:alert(1)' } }), t('y', { type: 'textStyle', attrs: { color: 'red"onload="x' } }), t('z', { type: 'pageLink', attrs: { pageId: 'fuera' } }))),
      { page: () => false, image: () => undefined, source: () => undefined, note: (n) => `n${n}` })
    expect(html).not.toMatch(/<script|PRIVADO|javascript:|"onload|<a /); expect(html).toContain('&#60;script&#62;')
  })
  it('incluye subálbumes, enlaces internos y notas', async () => {
    const top = await ops.createAlbum({ title: 'Egipto' }), sub = await ops.createAlbum({ title: 'Dioses' }, top)
    const ra = await ops.createPage({ title: 'Ra' }, sub), other = await ops.createPage({ title: 'Oculta' })
    await ops.createPage({ title: 'Sol', fields: [{ name: 'Vacío', value: '' }] }, top, doc(p(t('Ver '), t('Ra', { type: 'pageLink', attrs: { pageId: ra } }), t('Oculta', { type: 'pageLink', attrs: { pageId: other } }), { type: 'footnote', attrs: { text: 'Al pie' } })))
    const r = await shareAlbum(top)
    expect(r.count).toBe(2); expect(r.html).toContain(`href="#p-${ra}"`); expect(r.html).toContain(`id="p-${ra}"`); expect(r.html).not.toContain(other); expect(r.html).toContain('Al pie'); expect(r.html).not.toContain('Vacío')
  })
})

it('las copias incluyen rutas, mapas antiguos, notas y tipos', async () => {
  const now = Date.now(); await ops.createPage({ title: 'A' })
  await db.images.add({ id: 'img', name: 'm.png', type: 'image/png', blob: new Blob(['x']), createdAt: 1 })
  await db.overlays.add({ id: 'o', name: 'M', imageId: 'img', corners: startCorners([0, 0], 10, 1), alpha: 1, visible: true, createdAt: now, updatedAt: now })
  await db.routes.add({ id: 'r', name: 'R', color: '#000', stops: [], createdAt: now, updatedAt: now }); await ops.addJot('n'); await db.pageTypes.add({ id: 't', name: 'T', fields: [] })
  await ops.collectImages(0); expect(await db.images.count()).toBe(1)
  const zip = await exportLibrary()
  await db.delete(); await db.open(); await importLibrary(new File([zip], 'x.zip'), 'reemplazar')
  for (const k of ['routes', 'overlays', 'jots', 'pageTypes', 'images'] as const) expect(await db.table(k).count(), k).toBe(1)
})
