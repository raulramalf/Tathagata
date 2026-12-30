import { fillMesh, inside, outlines, unroll } from './mesh'
import { RAD, camera } from './camera'
import { parseHex, toHex, toHsv } from './color'
import { tileLat, tileX, tileY, tileZoom } from './tiles'
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { geoArea, geoContains } from 'd3-geo'
import { ROOT, db } from '../db'
import { albumTree, locations } from '../hooks'
import { exportLibrary, importLibrary } from './backup'
import { demoCount, loadDemo, removeDemo } from './demo'
import { feature } from 'topojson-client'
import world from 'world-atlas/countries-50m.json'
import cities from '../geo/cities.json'
import { mainPart, parseCoords, ringContains, ringToPolygon } from './geo'
import * as ops from './ops'
import { loadDeck, pickSlides } from './deck'
import { plainText, toMarkdown } from './text'

const link = (id: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Véase Órbita', marks: [{ type: 'pageLink', attrs: { pageId: id } }] }] }] })
beforeEach(async () => { for (const t of db.tables) if (t.name !== 'relationTypes') await t.clear() })

describe('páginas y álbumes', () => {
  it('una página existe una sola vez aunque esté en varios álbumes', async () => {
    const [a, b] = [await ops.createAlbum({ title: 'A' }), await ops.createAlbum({ title: 'B' })]
    const p = await ops.createPage({ title: 'Ra' }, a)
    await ops.place(b, 'page', p)
    await ops.place(b, 'page', p)
    expect(await db.pages.count()).toBe(1)
    expect(await db.placements.where('refId' as never).equals(p as never).count().catch(() => db.placements.filter((x) => x.refId === p).count())).toBe(2)
    await ops.unplace(a, 'page', p)
    expect(await db.pages.get(p)).toBeTruthy()
    expect(ops.pagesInAlbum(b, await db.placements.toArray()).has(p)).toBe(true)
  })
  it('impide ciclos y rescata los subálbumes al eliminar el padre', async () => {
    const a = await ops.createAlbum({ title: 'A' }), b = await ops.createAlbum({ title: 'B' }, a), c = await ops.createAlbum({ title: 'C' }, b)
    await expect(ops.place(c, 'album', a)).rejects.toThrow()
    await expect(ops.place(a, 'album', a)).rejects.toThrow()
    await ops.deleteAlbum(a)
    const pl = await db.placements.toArray()
    expect(pl.find((x) => x.refId === b)?.parentId).toBe(ROOT)
    expect(ops.descendantAlbums(b, pl).has(c)).toBe(true)
  })
  it('muestra todas las ubicaciones', async () => {
    const a = await ops.createAlbum({ title: 'A' }), b = await ops.createAlbum({ title: 'B' }, a), p = await ops.createPage({}, b)
    await ops.place(a, 'page', p)
    const pl = await db.placements.toArray()
    expect(locations('page', p, albumTree(await db.albums.toArray(), pl), pl).map((l) => l.label)).toEqual(['A', 'A → B'])
  })
  it('reordena', async () => {
    const a = await ops.createAlbum(), [p, q] = [await ops.createPage({}, a), await ops.createPage({}, a)]
    await ops.movePlacement((await db.placements.get(ops.placementId(a, 'page', q)))!, -1)
    const l = await db.placements.where('parentId').equals(a).sortBy('order')
    expect(l.map((x) => x.refId)).toEqual([q, p])
  })
})

describe('enlaces, búsqueda y borrado', () => {
  it('coloca un elemento arrastrado en el lugar de otro', async () => {
    const a = await ops.createAlbum({ title: 'A' })
    for (const id of ['x', 'y', 'z']) { await ops.createPage({ id, title: id }); await ops.place(a, 'page', id) }
    const order = async () => (await db.placements.where('parentId').equals(a).sortBy('order')).map((p) => p.refId).join('')
    await ops.dropPlacement(`${a}|page|x`, `${a}|page|z`)
    expect(await order()).toBe('yzx')
    await ops.dropPlacement(`${a}|page|x`, `${a}|page|y`)
    expect(await order()).toBe('xyz')
  })

  it('duplica un álbum y sus subálbumes sin duplicar páginas', async () => {
    const a = await ops.createAlbum({ title: 'A', color: '#123456' }), b = await ops.createAlbum({ title: 'B' }, a), p = await ops.createPage({ title: 'Ra' }, b)
    const before = await db.pages.count(), copy = await ops.duplicateAlbum(a)
    expect(await db.pages.count()).toBe(before)
    expect(await db.albums.get(copy)).toMatchObject({ title: 'A (copia)', color: '#123456' })
    const all = await db.placements.toArray(), inner = [...ops.descendantAlbums(copy, all)].find((x) => x !== copy)!
    expect(inner).not.toBe(b)
    expect([...ops.pagesInAlbum(copy, all)]).toEqual([p])
    await ops.unplace(inner, 'page', p) // reorganizar la copia no toca el original
    expect([...ops.pagesInAlbum(a, await db.placements.toArray())]).toEqual([p])
  })

  it('conserva la visibilidad de los enlaces al volver a guardar', async () => {
    const a = await ops.createPage({ title: 'A' }), b = await ops.createPage({ title: 'B' })
    await ops.saveContent(a, link(b))
    expect((await db.links.toArray())[0].visible).toBe(false)
    await db.links.update(ops.linkId(a, b), { visible: true })
    await ops.saveContent(a, link(b))
    expect((await db.links.toArray()).map((l) => l.visible)).toEqual([true])
    await ops.saveContent(a, ops.EMPTY_DOC)
    expect(await db.links.count()).toBe(0)
  })
  it('busca sin acentos en título y contenido, con el título primero', async () => {
    const a = await ops.createPage({ title: 'Otra' }), b = await ops.createPage({ title: 'Órbita' })
    await ops.saveContent(a, link(b))
    expect(await ops.searchPages('orbita')).toEqual([b, a])
    expect(await ops.searchPages('nada')).toEqual([])
  })
  it('eliminar una página no deja restos', async () => {
    await loadDemo({ images: false })
    const [id] = await db.pages.toCollection().primaryKeys()
    await ops.deletePage(id)
    for (const t of ['links', 'relations', 'placements', 'placeRefs', 'contents']) expect(JSON.stringify(await db.table(t).toArray()).includes(`"refId":"${id}"`) || !!(await db.table(t).filter((x) => x.from === id || x.to === id || x.id === id).count())).toBe(false)
  })
  it('los ejemplos se eliminan por completo', async () => {
    await loadDemo({ images: false })
    expect(await demoCount()).toBe(8)
    expect(await db.links.count()).toBeGreaterThan(4)
    await removeDemo()
    for (const t of ['pages', 'contents', 'albums', 'placements', 'relations', 'links', 'places', 'placeRefs']) expect([t, await db.table(t).count()]).toEqual([t, 0])
  })
  it('solo descarta imágenes sin uso', async () => {
    const img = async () => ops.storeImage(new File(['x'], 'x.png', { type: 'image/png' }))
    const [used, cover, lost] = [await img(), await img(), await img()]
    await ops.createPage({ coverId: cover }, undefined, { type: 'doc', content: [{ type: 'storedImage', attrs: { imageId: used } }] })
    expect(await ops.collectImages()).toBe(0)
    expect(await ops.collectImages(0)).toBe(1)
    expect(await db.images.get(lost)).toBeUndefined()
  })
})

describe('copias de seguridad', () => {
  it('recupera todo, incluidas las imágenes', async () => {
    await loadDemo({ images: false })
    const id = await ops.storeImage(new File([new Uint8Array([1, 2, 250])], 'a.png', { type: 'image/png' }))
    const before = await Promise.all(db.tables.filter((t) => !['images', 'versions'].includes(t.name)).map((t) => t.toArray()))
    const zip = await exportLibrary()
    for (const t of db.tables) await t.clear()
    await importLibrary(zip, 'reemplazar')
    expect(await Promise.all(db.tables.filter((t) => !['images', 'versions'].includes(t.name)).map((t) => t.toArray()))).toEqual(before)
    expect([...new Uint8Array(await (await db.images.get(id))!.blob.arrayBuffer())]).toEqual([1, 2, 250])
  })
  it('al fusionar gana la versión más reciente y no se pierde lo local', async () => {
    const a = await ops.createPage({ title: 'Vieja' })
    const zip = await exportLibrary()
    await db.pages.update(a, { title: 'Nueva', updatedAt: Date.now() + 1000 })
    await ops.createPage({ title: 'Local' })
    await importLibrary(zip, 'fusionar')
    expect((await db.pages.toArray()).map((p) => p.title).sort()).toEqual(['Local', 'Nueva'])
  })
  it('un archivo dañado no borra nada', async () => {
    await ops.createPage()
    await expect(importLibrary(new Blob(['basura']), 'reemplazar')).rejects.toThrow()
    expect(await db.pages.count()).toBe(1)
  })
  it('convierte a Markdown', () => {
    const md = toMarkdown({ type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'T' }] }, ...link('x').content,
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'uno ', marks: [{ type: 'bold' }] }] }] }] }] }, () => 'x.md', String)
    expect(md).toBe('## T\n\n[Véase Órbita](x.md)\n\n- **uno** ')
  })
})

describe('geografía', () => {
  it('el carrusel de un lugar se puede limitar a uno o varios álbumes', async () => {
    const [a, b, away] = [await ops.createAlbum({ title: 'A' }), await ops.createAlbum({ title: 'B' }), await ops.createAlbum({ title: 'Ajeno' })]
    const child = await ops.createAlbum({ title: 'Sub' }, a)
    const p1 = await ops.createPage({ title: 'Uno' }, child), p3 = await ops.createPage({ title: 'Suelta' })
    await ops.createPage({ title: 'Dos' }, b)
    await ops.createPage({ title: 'Fuera' }, away)
    await ops.place(b, 'page', p1)
    for (const [k, id] of [['album', a], ['album', b], ['page', p3]] as const) await ops.linkPlace('z', k, id)
    const deck = await loadDeck(await db.placeRefs.toArray()), titles = (c?: any) => pickSlides(deck, c).map((s) => s.title)
    expect(titles()).toEqual(['A', 'B', 'Suelta', 'Uno', 'Dos'])
    expect(titles('albumes')).toEqual(['A', 'B'])
    expect(titles([a])).toEqual(['Uno'])
    expect(titles([b, a])).toEqual(['Uno', 'Dos'])
    expect(deck.albums.map((x) => x.title)).toEqual(['A', 'B', 'Sub'])
    expect(titles([away])).toEqual(titles())
  })
  it('una jerarquía se busca y se exporta como lista', () => {
    const doc = { type: 'doc', content: [{ type: 'columns', content: [{ type: 'column', content: [{ type: 'hierarchy', attrs: { tree: { id: '1', text: 'Geb', children: [{ id: '2', text: 'Osiris', children: [] }] } } }] }] }] }
    expect(plainText(doc)).toBe('Geb Osiris')
    expect(toMarkdown(doc, () => undefined, (i) => i)).toBe('- Geb\n  - Osiris')
  })
  it('acepta zonas dibujadas en cualquier sentido', () => {
    const r: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]]
    for (const x of [r, [...r].reverse()]) {
      expect(geoArea(ringToPolygon(x))).toBeLessThan(1)
      expect(ringContains(x, [5, 5])).toBe(true)
      expect(ringContains(x, [50, 5])).toBe(false)
    }
  })
  it('rotula cada país dentro de su territorio', () => {
    const { features } = feature(world as any, world.objects.countries as any) as any
    const outside = features.filter((f: any) => !geoContains(f.geometry, mainPart(f.geometry).label)).map((f: any) => f.properties.name)
    expect(outside).toEqual([])
    const [lon, lat] = mainPart(features.find((f: any) => f.properties.name === 'France').geometry).label
    expect(lat).toBeGreaterThan(45); expect(lat).toBeLessThan(48); expect(lon).toBeGreaterThan(1); expect(lon).toBeLessThan(4)
  })
  it('muestra las ciudades en español y conserva el nombre original', () => {
    const by = (cc: string, original: string) => cities.find((c) => c[4] === cc && c[5] === original)?.[0]
    expect(['PT Lisbon', 'GB London', 'EG Alexandria', 'CN Beijing', 'IN Sūrat'].map((k) => by(k.slice(0, 2), k.slice(3)))).toEqual(['Lisboa', 'Londres', 'Alejandría', 'Pekín', 'Surat'])
    expect(cities.find((c) => c[0] === 'London' && c[4] === 'CA')).toBeTruthy() // London (Ontario) no es Londres
  })
  it('lee coordenadas', () => {
    expect(parseCoords('27.98, 86.92')).toEqual([86.92, 27.98])
    expect(parseCoords('27,98 86,92')).toEqual([86.92, 27.98])
    expect(parseCoords('Lhasa')).toBeNull()
    expect(parseCoords('120, 10')).toBeNull()
  })
})

describe('teselas del mapa', () => {
  it('sitúa coordenadas en la cuadrícula y vuelve', () => {
    expect([Math.floor(tileX(-3.7, 6)), Math.floor(tileY(40.4, 6))]).toEqual([31, 24])
    expect(tileLat(tileY(40.4, 9), 9)).toBeCloseTo(40.4, 6)
    expect(tileY(90, 3)).toBeCloseTo(0, 4)
  })
  it('pide más detalle al acercarse, sin pasar del máximo', () => {
    const z = (k: number) => tileZoom({ lat: 0, k, flat: true }, 18)
    expect(z(2000)).toBeGreaterThan(z(400))
    expect(z(1e9)).toBe(18)
  })
})

describe('dibujos y comentarios', () => {
  const doc = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Ra', marks: [{ type: 'comment', attrs: { id: 'c', text: 'ver -- fuente', at: 1 } }] }] },
    { type: 'drawing', attrs: { height: 320, shapes: [{ type: 'rect', text: 'Sol' }, { type: 'line', text: '' }] } },
  ] }
  it('su texto se busca y se exporta', () => {
    expect(plainText(doc)).toContain('Sol')
    const md = toMarkdown(doc, () => '', () => '')
    expect(md).toContain('*[Dibujo: Sol]*')
    expect(md).toContain('Ra <!-- Comentario: ver – fuente -->')
  })
})

it('los colores van y vuelven sin cambiar', () => {
  for (const c of ['#000000', '#ffffff', '#ff0000', '#2050b8', '#7a7a7a', '#da9a12', '#a8326b']) expect(toHex(toHsv(c))).toBe(c)
  expect([parseHex('f00'), parseHex(' #2050B8 '), parseHex('rojo')]).toEqual(['#ff0000', '#2050b8', null])
})

describe('mallas del mapa', () => {
  const area = (m: ReturnType<typeof fillMesh>) => { let sum = 0; for (let i = 0; i < m.index.length; i += 3) { const [a, b, c] = [0, 1, 2].map((j) => [m.verts[m.index[i + j] * 2] / RAD, m.verts[m.index[i + j] * 2 + 1] / RAD]); sum += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2 } return sum }
  it('cubre exactamente la zona, con huecos y a través del antimeridiano', () => {
    const box = (x0: number, y0: number, x1: number, y1: number): Pair[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]
    expect(area(fillMesh([{ polys: [[box(0, 0, 20, 10), box(5, 2, 15, 8)]] }]))).toBeCloseTo(140, 1)
    const over = unroll([[170, 0], [-170, 0], [-170, 10], [170, 10], [170, 0]])
    expect(area(fillMesh([{ polys: [[over]] }]))).toBeCloseTo(200, 1)
    const o = outlines([[[over]]])
    expect([inside(o, 0, [-175, 5]), inside(o, 0, [175, 5]), inside(o, 0, [160, 5])]).toEqual([true, true, false])
  })
  it('cierra por el polo un contorno que da la vuelta a la Tierra', () => {
    const coast: Pair[] = []
    for (let x = -180; x <= 180; x += 10) coast.push([x, -70])
    expect(area(fillMesh([{ polys: [[unroll(coast)]] }]))).toBeCloseTo(7200, 0)
  })
  it('la cámara va y vuelve entre pantalla y mapa', () => {
    for (const flat of [true, false]) { const c = camera({ lon: 170, lat: 40, k: 5000, w: 800, h: 600, flat }), p = c.project(c.locate([123, 456])!)!; expect(p[0]).toBeCloseTo(123, 6); expect(p[1]).toBeCloseTo(456, 6) }
  })
})
type Pair = [number, number]
