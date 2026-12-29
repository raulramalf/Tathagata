import Dexie, { type Table } from 'dexie'
import type { JSONContent } from '@tiptap/core'

export type Kind = 'page' | 'album'
export const ROOT = 'root'

/** Ficha: metadatos ligeros. El texto vive en `contents` para que los listados no lo carguen. */
export interface Page {
  id: string
  title: string
  subtitle: string
  tagIds: string[]
  color: string
  coverId?: string
  templateId: string
  fields: { name: string; value: string }[]
  /** Texto libre que acompaña a la imagen en el lateral. */
  notes?: string
  excerpt: string
  /** Fecha o época, para la línea del tiempo. */
  when?: When
  /** Completada, y cuándo. Sin `done` ni `doing`, la página está pendiente. */
  done?: boolean
  doneAt?: number
  doing?: boolean
  /** Persona, lugar, libro… Decide qué datos se proponen. */
  typeId?: string
  /** Menciones a otras páginas que el usuario no quiere enlazar. */
  ignored?: string[]
  fav?: boolean
  createdAt: number
  updatedAt: number
}
/** Periodo: el texto tal como se escribió y los años que abarca. Los años a. C. son negativos. */
export interface When { text: string; from: number; to: number }
export interface Content {
  id: string
  doc: JSONContent
  /** Texto normalizado (minúsculas, sin acentos) para la búsqueda. */
  text: string
}
export interface Album {
  id: string
  title: string
  description: string
  color: string
  coverId?: string
  fav?: boolean
  createdAt: number
  updatedAt: number
}
/** Referencia desde un álbum (o la raíz) a una página u otro álbum. Nunca contiene copias. */
export interface Placement {
  id: string
  parentId: string
  kind: Kind
  refId: string
  order: number
}
export interface Tag { id: string; name: string; color: string }
export interface RelationType { id: string; name: string; color: string; directed: boolean }
export interface Relation {
  id: string
  from: string
  to: string
  typeId: string
  description: string
  visible: boolean
}
/** Hipervínculo detectado en el contenido. `visible` decide si se dibuja en el atlas. */
export interface Link { id: string; from: string; to: string; visible: boolean }
export type Ring = [number, number][]
export type Scale = 'territorio' | 'localidad' | 'edificio'
/** Qué recorre el carrusel de un lugar: solo sus álbumes, o las páginas de los álbumes indicados. */
export type DeckChoice = 'albumes' | string[]
export interface Place {
  id: string
  name: string
  description: string
  color: string
  /** Aspecto de la zona. Sin `fill`, el relleno usa `color`; las opacidades van de 0 a 1. */
  fill?: string
  lineAlpha?: number
  fillAlpha?: number
  /** Sin valor, el carrusel lo recorre todo. */
  deck?: DeckChoice
  scale: Scale
  /** Un lugar puede ser un punto, o una zona formada por países y/o trazados propios. */
  point?: [number, number]
  countries: string[]
  rings: Ring[]
  /** Sin valor, su época es la de sus páginas. */
  when?: When
  createdAt: number
  updatedAt: number
}
export interface PlaceRef { id: string; placeId: string; kind: Kind; refId: string }
export interface StoredImage { id: string; name: string; type: string; blob: Blob; createdAt: number }
export interface Template {
  id: string
  name: string
  builtin?: boolean
  cover: 'ninguna' | 'banda' | 'lateral'
  columns: 1 | 2 | 3
  font: 'serif' | 'sans' | 'elegante'
  width: 'estrecha' | 'media' | 'ancha'
  fields: 'arriba' | 'lateral' | 'oculta'
  /** Aspecto del lateral: recuadro con fondo o imagen y notas sueltas. */
  aside?: 'caja' | 'limpia'
}
export interface SavedView {
  id: string
  section: 'paginas' | 'nodos' | 'mapa'
  name: string
  config: unknown
  createdAt: number
}
/** Elemento eliminado, con todo lo necesario para devolverlo a su sitio. */
export interface Trash { id: string; kind: Kind | 'place'; refId: string; title: string; at: number; rows: Record<string, unknown[]> }
export interface Version { id: string; pageId: string; at: number; page: Pick<Page, 'title' | 'subtitle' | 'fields' | 'notes' | 'coverId' | 'when'>; doc: JSONContent }
export interface Source { id: string; type: 'libro' | 'articulo' | 'web' | 'otro'; title: string; authors: string; year: string; publisher: string; url: string; createdAt: number }
/** Tarjeta de repaso. `step` es el intervalo actual en días. */
export interface Card { id: string; pageId: string; q: string; a: string; due: number; step: number; ease: number; createdAt: number }
export interface PageType { id: string; name: string; fields: string[]; builtin?: boolean }
/** Parada de una ruta: un lugar de la biblioteca o un punto suelto con nombre. */
export interface Stop { id: string; placeId?: string; name?: string; point?: [number, number]; note?: string }
export interface Route { id: string; name: string; color: string; stops: Stop[]; createdAt: number; updatedAt: number }
/** Imagen colocada sobre el mapa. Esquinas: arriba izquierda, arriba derecha, abajo derecha, abajo izquierda. */
export interface Overlay { id: string; name: string; imageId: string; corners: [number, number][]; alpha: number; visible: boolean; createdAt: number; updatedAt: number }
/** Idea apuntada deprisa, pendiente de ordenar. */
export interface Jot { id: string; text: string; createdAt: number; updatedAt: number }
export interface Position { id: string; x: number; y: number }

export class Library extends Dexie {
  pages!: Table<Page, string>
  contents!: Table<Content, string>
  albums!: Table<Album, string>
  placements!: Table<Placement, string>
  tags!: Table<Tag, string>
  relations!: Table<Relation, string>
  relationTypes!: Table<RelationType, string>
  links!: Table<Link, string>
  places!: Table<Place, string>
  placeRefs!: Table<PlaceRef, string>
  images!: Table<StoredImage, string>
  templates!: Table<Template, string>
  views!: Table<SavedView, string>
  positions!: Table<Position, string>
  trash!: Table<Trash, string>
  versions!: Table<Version, string>
  sources!: Table<Source, string>
  cards!: Table<Card, string>
  routes!: Table<Route, string>
  overlays!: Table<Overlay, string>
  jots!: Table<Jot, string>
  pageTypes!: Table<PageType, string>
  /** Ajustes de este dispositivo; no se copian ni se sincronizan. */
  kv!: Table<{ key: string; value: any }, string>

  constructor(name = 'tathagata') {
    super(name)
    this.version(1).stores({
      pages: 'id, title, updatedAt, *tagIds',
      contents: 'id',
      albums: 'id, title',
      placements: 'id, parentId, [kind+refId]',
      tags: 'id, name',
      relations: 'id, from, to, typeId',
      relationTypes: 'id',
      links: 'id, from, to',
      places: 'id, name',
      placeRefs: 'id, placeId, [kind+refId]',
      images: 'id',
      templates: 'id',
      views: 'id, section',
      positions: 'id',
    })
    this.version(2).stores({ trash: 'id, at', versions: 'id, pageId', sources: 'id', cards: 'id, pageId, due', kv: 'key' })
    this.version(3).stores({ routes: 'id', overlays: 'id', jots: 'id, createdAt', pageTypes: 'id' })
    this.on('populate', () => {
      this.relationTypes.bulkAdd(DEFAULT_RELATIONS)
    })
  }
}

export const DEFAULT_RELATIONS: RelationType[] = [
  { id: 'relacionado', name: 'relacionado con', color: '#7c88a6', directed: false },
  { id: 'influencia', name: 'influencia', color: '#d9442c', directed: true },
  { id: 'representacion', name: 'representación de', color: '#d99a12', directed: true },
  { id: 'pertenece', name: 'pertenece a', color: '#2f63d0', directed: true },
  { id: 'contraste', name: 'contraste con', color: '#9a3f86', directed: false },
]

const tpl = (id: string, name: string, o: Partial<Template>): Template => ({
  id, name, builtin: true, cover: 'banda', columns: 1, font: 'serif', width: 'media', fields: 'arriba', ...o,
})
export const TEMPLATES: Template[] = [
  tpl('lamina', 'Lámina', { cover: 'lateral', fields: 'lateral', width: 'ancha', font: 'elegante', aside: 'limpia' }),
  tpl('enciclopedia', 'Enciclopedia', { cover: 'lateral', fields: 'lateral', width: 'ancha', font: 'sans' }),
  tpl('ficha', 'Ficha sencilla', { cover: 'ninguna', font: 'sans' }),
  tpl('portada', 'Portada con imagen', {}),
  tpl('columnas', 'Columnas', { columns: 2, width: 'ancha', font: 'sans' }),
]

const type = (id: string, name: string, ...fields: string[]): PageType => ({ id, name, fields, builtin: true })
export const PAGE_TYPES: PageType[] = [
  type('persona', 'Persona', 'Nacimiento', 'Muerte', 'Origen', 'Ocupación', 'Conocida por'),
  type('divinidad', 'Divinidad', 'Cultura', 'Ámbito', 'Símbolo', 'Centro de culto', 'Parentesco'),
  type('lugar', 'Lugar', 'País actual', 'Región', 'Fundación', 'Estado actual'),
  type('obra', 'Obra de arte o edificio', 'Autor', 'Material', 'Estilo', 'Ubicación', 'Medidas'),
  type('libro', 'Libro o texto', 'Autor', 'Año', 'Idioma', 'Género', 'Editorial'),
  type('hecho', 'Hecho histórico', 'Lugar', 'Protagonistas', 'Causas', 'Consecuencias'),
  type('concepto', 'Concepto o símbolo', 'Significado', 'Tradición', 'Origen', 'Relacionado con'),
]

/** Pigmentos tradicionales: lapislázuli, cinabrio, malaquita, oropimente, índigo, granza, azurita, tierra. */
export const COLORS = ['#2450b2', '#d9442c', '#1f8a70', '#d99a12', '#3d3a8c', '#a83262', '#2b8fc0', '#8a5a3c']

export const db = new Library()
