import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { ROOT, db } from '../db'
import { exportLibrary, importLibrary } from './backup'
import { WrongKey, isSealed, keyFrom, seal, unseal } from './crypt'
import { bury, combine, type Dead, type Snapshot } from './drive'
import { checkLibrary } from './health'
import { SYNCED, baseOf, type Data } from './merge'
import * as ops from './ops'
import { safeType } from './text'

const lib = (pages: Record<string, any>): Data => ({ ...Object.fromEntries(SYNCED.map((t) => [t, {}])), pages: Object.fromEntries(Object.entries(pages).map(([id, at]) => [id, { page: { id, title: `${id}${at}`, updatedAt: at }, doc: { type: 'doc', content: [] } }])) })
const snap = (file: string, data: Data, dead: Dead = {}, stamp = '1') => ({ file, stamp, snap: { format: 'tathagata-drive', version: 1, device: 'X', at: 1, data, images: {}, dead } as Snapshot })
const ids = (d: Data) => Object.keys(d.pages).sort().join()

describe('Drive: unir varios dispositivos', () => {
  it('la primera vez junta lo de todos', () => expect(ids(combine(lib({ a: 1 }), [snap('B', lib({ b: 1 })), snap('C', lib({ c: 1 }))], {}, {}).data)).toBe('a,b,c'))
  it('lo eliminado en un dispositivo no reaparece por otro atrasado', () => {
    const old = lib({ a: 1, x: 1 })
    let r = combine(old, [snap('B', old)], {}, {})
    r = combine(r.data, [snap('B', lib({ a: 1 }), {}, '2')], r.seen, {})
    expect([ids(r.data), r.gone]).toEqual(['a', ['x']])
    // C sigue teniendo x y se lee por primera vez: la lista de borrados evita que vuelva.
    const dead = bury(baseOf(old), baseOf(r.data), {})
    expect(ids(combine(r.data, [snap('C', old)], r.seen, dead).data)).toBe('a')
    expect(ids(combine(lib({}), [snap('C', old), snap('B', lib({ a: 1 }), dead)], {}, {}).data)).toBe('a')
  })
  it('editar gana a borrar, y entre dos ediciones la más reciente', () => {
    const old = lib({ x: 1 }), seen = combine(old, [snap('B', old)], {}, {}).seen
    expect(combine(lib({}), [snap('B', lib({ x: 2 }), {}, '2')], seen, {}).data.pages.x.page.title).toBe('x2')
    const r = combine(lib({ x: 2 }), [snap('B', lib({ x: 3 }), {}, '2')], seen, {})
    expect([r.data.pages.x.page.title, r.lost]).toEqual(['x3', ['x']])
  })
  it('las listas de borrados olvidan lo que vuelve y lo muy antiguo', () => {
    const b = baseOf(lib({ x: 1 }))
    expect(Object.keys(bury(b, {}, {}))).toEqual(['pages/x'])
    expect(bury({}, b, bury(b, {}, {}))).toEqual({})
    expect(bury({}, {}, { 'pages/x': { print: '1', at: 1 } })).toEqual({})
  })
})

describe('Contraseñas y copias', () => {
  beforeEach(async () => { await db.open(); for (const t of db.tables) await t.clear() })
  it('cifra, abre y rechaza la contraseña equivocada o un archivo alterado', async () => {
    const key = await keyFrom('contraseña'), box = await seal(new Blob(['secreto']), key)
    expect(await box.text()).not.toContain('secreto')
    expect(await isSealed(box)).toBe(true); expect(await isSealed(new Blob(['PK']))).toBe(false)
    expect(await (await unseal(box, key)).text()).toBe('secreto')
    await expect(unseal(box, await keyFrom('otra'))).rejects.toBeInstanceOf(WrongKey)
    const raw = new Uint8Array(await box.arrayBuffer()); raw[raw.length - 1] ^= 1
    await expect(unseal(new Blob([raw]), key)).rejects.toBeInstanceOf(WrongKey)
  })
  it('una copia protegida se importa con su contraseña', async () => {
    const id = await ops.createPage({ title: 'Ra' }), box = await exportLibrary('contraseña')
    await db.pages.clear()
    await expect(importLibrary(box, 'fusionar')).rejects.toThrow(/protegida/)
    await expect(importLibrary(box, 'fusionar', 'mala')).rejects.toThrow(/no es correcta/)
    await importLibrary(box, 'fusionar', 'contraseña')
    expect((await db.pages.get(id))?.title).toBe('Ra')
  })
  it('un archivo que no sea imagen, audio, vídeo o PDF pierde su tipo', () => {
    expect([safeType('image/png'), safeType('application/pdf'), safeType('text/html'), safeType('image/x"y'), safeType(undefined)]).toEqual(['image/png', 'application/pdf', ...Array(3).fill('application/octet-stream')])
  })
  it('la revisión quita referencias rotas y no toca nada sano', async () => {
    const album = await ops.createAlbum({ title: 'A' }), p = await ops.createPage({ title: 'P' })
    await ops.place(album, 'page', p)
    expect((await checkLibrary()).fixed).toBe(0)
    await db.placements.add({ id: 'roto', parentId: ROOT, kind: 'page', refId: 'nadie', order: 1 } as any)
    await db.contents.delete(p)
    expect((await checkLibrary()).fixed).toBe(2)
    expect([await db.pages.count(), await db.albums.count(), await db.placements.count(), !!(await db.contents.get(p)), (await checkLibrary()).fixed]).toEqual([1, 1, 2, true, 0])
  })
})

it('la web y el programa de escritorio llevan la misma política de seguridad', () => {
  const web = JSON.parse(readFileSync('vercel.json', 'utf8')).headers[0].headers[0].value as string
  expect(readFileSync('desktop/main.cjs', 'utf8')).toContain(web.replace(' http://127.0.0.1:*', ''))
  expect(web).not.toMatch(/script-src[^;]*unsafe/)
})
