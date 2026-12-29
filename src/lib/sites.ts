import type { Ring, Scale } from '../db'

/**
 * Sitios que no están en los datos propios: se consultan en Wikipedia (monumentos cercanos)
 * y en OpenStreetMap (búsqueda de cualquier lugar y su contorno).
 */
export interface Guest { key: string; name: string; note: string; point: [number, number]; rings?: Ring[]; scale: Scale; wiki?: number; osm?: string; box?: [w: number, s: number, e: number, n: number] }
export interface Site { id: number; name: string; lon: number; lat: number }
export interface Summary { title: string; text: string; url: string; image?: string; file?: string; description?: string }

async function json(url: string) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(r.status === 429 ? 'El servicio está saturado. Espera un minuto y vuelve a probar.' : 'El servicio no responde ahora. Vuelve a probar más tarde.')
  return r.json()
}
const wiki = (q: Record<string, string>) => json(`https://es.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', ...q })}`)

/** Artículos con coordenadas alrededor de un punto. El radio máximo del servicio son 10 km. */
export async function sitesAround(lon: number, lat: number, metres: number): Promise<Site[]> {
  const r = await wiki({ list: 'geosearch', gscoord: `${lat.toFixed(4)}|${lon.toFixed(4)}`, gsradius: String(Math.round(Math.max(100, Math.min(10000, metres)))), gslimit: '200', gsprop: 'type' })
  // Pueblos y divisiones administrativas ya los muestra el mapa.
  return (r.query?.geosearch ?? []).filter((x: any) => !/^(city|adm|country|state)/.test(x.type ?? '')).map((x: any) => ({ id: x.pageid, name: x.title, lon: x.lon, lat: x.lat }))
}

export async function summary(id: number): Promise<Summary> {
  const r = await wiki({ pageids: String(id), prop: 'extracts|pageimages|info|description', exintro: '1', explaintext: '1', piprop: 'thumbnail|name', pithumbsize: '800', inprop: 'url' })
  const p = r.query.pages[0]
  return { title: p.title, text: p.extract ?? '', url: p.fullurl, image: p.thumbnail?.source, file: p.pageimage && `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(p.pageimage)}`, description: p.description }
}

const OSM = 'https://nominatim.openstreetmap.org'
/** Solo se llama cuando se pide expresamente: el servicio no admite búsquedas a cada tecla. */
export async function searchOnline(q: string): Promise<Guest[]> {
  const [articles, places] = await Promise.allSettled([searchArticles(q), searchPlaces(q)])
  if (articles.status === 'rejected' && places.status === 'rejected') throw places.reason
  return [...(articles.status === 'fulfilled' ? articles.value : []), ...(places.status === 'fulfilled' ? places.value : [])]
}
/** Monumentos y lugares con artículo: entiende nombres coloquiales que el buscador de mapas no encuentra. */
async function searchArticles(q: string): Promise<Guest[]> {
  const r = await wiki({ generator: 'search', gsrsearch: q, gsrlimit: '10', prop: 'coordinates|description' })
  return (r.query?.pages ?? []).filter((p: any) => p.coordinates).sort((a: any, b: any) => a.index - b.index).slice(0, 5).map((p: any): Guest =>
    ({ key: `wiki-${p.pageid}`, name: p.title, note: p.description ?? 'Artículo de Wikipedia', point: [p.coordinates[0].lon, p.coordinates[0].lat], scale: 'edificio', wiki: p.pageid }))
}
async function searchPlaces(q: string): Promise<Guest[]> {
  const list = await json(`${OSM}/search?${new URLSearchParams({ q, format: 'jsonv2', limit: '10', 'accept-language': 'es' })}`)
  return list.map((x: any): Guest => {
    const [s, n, w, e] = x.boundingbox.map(Number), wide = Math.max(n - s, e - w), all: string = x.display_name
    return { key: `osm-${x.osm_type}-${x.osm_id}`, name: x.name || all.split(',')[0], note: all.split(', ').slice(1).join(', '), point: [+x.lon, +x.lat], box: [w, s, e, n],
      scale: wide > 0.3 ? 'territorio' : wide > 0.01 ? 'localidad' : 'edificio', osm: `${x.osm_type[0].toUpperCase()}${x.osm_id}` }
  })
}

export function outerRings(g: { type: string; coordinates: any } | undefined): Ring[] {
  const parts: Ring[][] = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : []
  return parts.map((p) => p[0].slice(0, -1)).filter((r) => r.length > 2)
}
export async function outline(x: Guest): Promise<Ring[]> {
  if (!x.osm || x.osm[0] === 'N') return []
  const [w, s, e, n] = x.box!
  const [r] = await json(`${OSM}/lookup?${new URLSearchParams({ osm_ids: x.osm, format: 'jsonv2', polygon_geojson: '1', polygon_threshold: String(Math.max(e - w, n - s) / 500) })}`)
  // En lugares con cientos de islotes basta con las partes mayores.
  return outerRings(r?.geojson).sort((a, b) => b.length - a.length).slice(0, 40)
}
