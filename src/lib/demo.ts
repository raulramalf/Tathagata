import type { JSONContent } from '@tiptap/core'
import { db, type Page, type Place } from '../db'
import { createAlbum, createPage, createRelation, deleteAlbum, deletePage, deletePlace, linkPlace, place, savePlace, saveContent } from './ops'
import type { Branch } from './text'

const P = 'ejemplo-'
type Inline = string | [text: string, page: string]
const text = (x: Inline): JSONContent => (typeof x === 'string' ? { type: 'text', text: x } : { type: 'text', text: x[0], marks: [{ type: 'pageLink', attrs: { pageId: P + x[1] } }] })
const p = (...x: Inline[]): JSONContent => ({ type: 'paragraph', content: x.map(text) })
const h = (t: string): JSONContent => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: t }] })
const table = (rows: string[][]): JSONContent => ({ type: 'table', content: rows.map((r, i) => ({ type: 'tableRow', content: r.map((c) => ({ type: i ? 'tableCell' : 'tableHeader', content: [p(c)] })) })) })

let boxes = 0
const tree = (t: string, ...children: Branch[]): Branch => ({ id: `caja-${boxes++}`, text: t, children })

const PAGES: [id: string, page: Partial<Page>, doc: JSONContent[]][] = [
  ['ra', { title: 'Ra', subtitle: 'Dios solar del antiguo Egipto', color: '#d99a12', fields: [{ name: 'Centro de culto', value: 'Heliópolis' }, { name: 'Símbolo', value: 'Disco solar' }] }, [
    p('Ra es la divinidad solar más importante de la religión egipcia. Se le representa a menudo con cabeza de halcón coronada por el ', ['disco solar', 'disco'], '.'),
    h('El viaje del sol'), p('Durante el día recorre el cielo en su barca; de noche atraviesa el mundo subterráneo, donde se une a ', ['Osiris', 'osiris'], ' antes de renacer al amanecer.'),
    h('Formas del dios'), table([['Momento', 'Forma'], ['Amanecer', 'Jepri'], ['Mediodía', 'Ra'], ['Atardecer', 'Atum']])]],
  ['osiris', { title: 'Osiris', subtitle: 'Señor del más allá', color: '#1f8a70', fields: [{ name: 'Centro de culto', value: 'Abidos' }] }, [
    p('Dios de la muerte, la regeneración y la fertilidad. Preside el juicio de los difuntos. Su ciclo de muerte y renacimiento complementa el de ', ['Ra', 'ra'], '.'),
    h('Genealogía'), { type: 'hierarchy', attrs: { tree: tree('Geb y Nut', tree('Osiris e Isis', tree('Horus')), tree('Seth'), tree('Neftis')) } }]],
  ['disco', { title: 'Disco solar', subtitle: 'Símbolo de la luz y del poder divino', color: '#d9442c' }, [
    p('El disco aparece en numerosas culturas como imagen del sol. En Egipto corona a varias divinidades, entre ellas ', ['Ra', 'ra'], '.')]],
  ['rueda', { title: 'Rueda del dharma', subtitle: 'Dharmachakra', color: '#2450b2' }, [
    p('Símbolo de la enseñanza de Buda. La rueda de ocho radios suele asociarse con el noble óctuple sendero.')]],
  ['potala', { title: 'Palacio de Potala', subtitle: 'Lhasa, Tíbet', color: '#a83262', fields: [{ name: 'Construcción', value: 'Desde 1645' }] }, [
    p('Fue residencia de los dalái lamas. Su nombre remite al monte Potalaka, morada mítica del bodhisattva ', ['Avalokiteshvara', 'avalo'], '.')]],
  ['avalo', { title: 'Avalokiteshvara', subtitle: 'Bodhisattva de la compasión', color: '#2b8fc0', notes: 'Sánscrito: Avalokiteśvara\nTibetano: Chenrezig\nChino: Guanyin\n\nMantra: Om mani padme hum' }, [
    p('Encarna la compasión de todos los budas. En el Tíbet se le conoce como Chenrezig, y los dalái lamas se consideran manifestaciones suyas.')]],
]
const ALBUMS: [id: string, title: string, color: string, parents: string[], pages: string[]][] = [
  ['egipto', 'Mitología egipcia', '#d99a12', [], []],
  ['dioses', 'Dioses', '#d9442c', ['egipto'], ['ra', 'osiris']],
  ['simbologia', 'Simbología', '#2450b2', [], ['rueda']],
  ['solares', 'Símbolos solares', '#d99a12', ['simbologia'], ['ra', 'disco']],
  ['religiones', 'Religiones antiguas', '#8a5a3c', [], []],
  ['divinidades', 'Divinidades', '#a83262', ['religiones'], ['ra', 'osiris']],
  ['tibet', 'Budismo tibetano', '#1f8a70', [], ['avalo', 'potala', 'rueda']],
]
const RELATIONS: [string, string, string, string][] = [
  ['disco', 'ra', 'representacion', ''], ['osiris', 'ra', 'contraste', 'Noche y día, muerte y renacimiento'],
  ['potala', 'avalo', 'influencia', 'El palacio toma su nombre de la morada del bodhisattva'], ['rueda', 'disco', 'relacionado', 'Formas circulares sagradas'],
]
const PLACES: [string, Partial<Place>, string[], string[]][] = [
  ['himalaya', { name: 'Himalaya budista', color: '#1f8a70', scale: 'territorio', description: 'Zona cultural aproximada que atraviesa varios países actuales.', rings: [[[76, 34.5], [80, 35], [86, 34], [92, 33.5], [98, 32], [99, 28.5], [95, 28.5], [91.5, 26.9], [88, 27], [84, 28.2], [80, 30.5], [77, 32]]] }, ['rueda'], ['tibet']],
  ['lhasa', { name: 'Palacio de Potala', color: '#a83262', scale: 'edificio', point: [91.117, 29.658] }, ['potala', 'avalo'], []],
  ['helio', { name: 'Heliópolis', color: '#d99a12', scale: 'localidad', point: [31.307, 30.129] }, ['ra', 'disco'], []],
  ['egipto', { name: 'Egipto', color: '#d9442c', scale: 'territorio', countries: ['818'] }, [], ['egipto']],
]

export async function loadDemo() {
  await db.transaction('rw', db.tables, async () => {
    for (const [id, page, doc] of PAGES) await createPage({ ...page, id: P + id }, undefined, { type: 'doc', content: doc })
    // Segunda pasada: ahora ya existen todas las páginas enlazadas.
    for (const [id, , doc] of PAGES) await saveContent(P + id, { type: 'doc', content: doc })
    for (const [id, title, color, parents, pages] of ALBUMS) {
      await createAlbum({ id: P + id, title, color }, parents[0] && P + parents[0])
      for (const x of pages) await place(P + id, 'page', P + x)
    }
    for (const [from, to, typeId, description] of RELATIONS) await createRelation({ from: P + from, to: P + to, typeId, description })
    for (const [id, x, pages, albums] of PLACES) {
      await savePlace({ id: P + id, name: '', description: '', color: '', scale: 'territorio', countries: [], rings: [], ...x })
      for (const i of pages) await linkPlace(P + id, 'page', P + i)
      for (const i of albums) await linkPlace(P + id, 'album', P + i)
    }
  })
}

export const demoCount = () => db.pages.where('id').startsWith(P).count()

export async function removeDemo() {
  for (const id of await db.pages.where('id').startsWith(P).primaryKeys()) await deletePage(id)
  for (const id of await db.albums.where('id').startsWith(P).primaryKeys()) await deleteAlbum(id)
  for (const id of await db.places.where('id').startsWith(P).primaryKeys()) await deletePlace(id)
}
