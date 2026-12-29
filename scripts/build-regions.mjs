// Genera src/geo/regions.json y src/geo/nature.json: regiones y provincias, ríos, lagos y nombres de sierras, islas y mares.
// Fuente: Natural Earth 5.1.2 (dominio público).
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { geoArea, geoCentroid, geoContains, geoDistance } from 'd3-geo'
import { topology } from 'topojson-server'
import { presimplify, quantile, simplify } from 'topojson-simplify'
import { quantize } from 'topojson-client'

const dir = join(tmpdir(), 'natural-earth-5.1.2')
mkdirSync(dir, { recursive: true })
async function load(name) {
  const file = join(dir, `${name}.json`)
  if (!existsSync(file)) {
    const r = await fetch(`https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/${name}.geojson`)
    if (!r.ok) throw new Error(`${name}: ${r.status}`)
    writeFileSync(file, Buffer.from(await r.arrayBuffer()))
  }
  return JSON.parse(readFileSync(file)).features.map((f) => ({ ...f, properties: Object.fromEntries(Object.entries(f.properties).map(([k, v]) => [k.toLowerCase(), v])) }))
}
const [states, lands, seas, capes, lakes, rivers] = await Promise.all(['ne_10m_admin_1_states_provinces', 'ne_10m_geography_regions_polys', 'ne_10m_geography_marine_polys', 'ne_10m_geography_regions_points', 'ne_10m_lakes', 'ne_10m_rivers_lake_centerlines'].map(load))

const NAMES = { Minho: 'Miño', Tejo: 'Tajo' }
const nameOf = (p) => { const n = (p.name_es || p.name || '').trim(); const t = n === n.toUpperCase() ? n.toLowerCase() : n; const s = t && t[0].toUpperCase() + t.slice(1); return NAMES[s] ?? s }
// Territorios que agrupan provincias. Natural Earth los trae solo como atributo y a veces abreviados.
const FIX = { 'Canary Is.': 'Canarias', 'Foral de Navarra': 'Navarra', Valenciana: 'Comunidad Valenciana', Bretagne: 'Bretaña', Corse: 'Córcega', Bourgogne: 'Borgoña', Picardie: 'Picardía', Aquitaine: 'Aquitania', Lorraine: 'Lorena', Alsace: 'Alsacia', 'Provence-Alpes-Côte-d\'Azur': 'Provenza-Alpes-Costa Azul', 'Rhône-Alpes': 'Ródano-Alpes', 'Franche-Comté': 'Franco Condado', 'Haute-Normandie': 'Alta Normandía', 'Basse-Normandie': 'Baja Normandía', 'Midi-Pyrénées': 'Mediodía-Pirineos', 'Languedoc-Roussillon': 'Languedoc-Rosellón', 'Poitou-Charentes': 'Poitou-Charentes', 'Pays de la Loire': 'Países del Loira', 'Champagne-Ardenne': 'Champaña-Ardenas', 'Île-de-France': 'Isla de Francia', Auvergne: 'Auvernia', Limousin: 'Lemosín', Sicily: 'Sicilia', Sardegna: 'Cerdeña', Toscana: 'Toscana', Lombardia: 'Lombardía', Piemonte: 'Piamonte', Apulia: 'Apulia', Lazio: 'Lacio', 'Emilia-Romagna': 'Emilia-Romaña', "Valle d'Aosta": 'Valle de Aosta', 'Trentino-Alto Adige': 'Trentino-Alto Adigio', 'Friuli-Venezia Giulia': 'Friul-Venecia Julia', Campania: 'Campania', Umbria: 'Umbría', Liguria: 'Liguria', Marche: 'Las Marcas', Veneto: 'Véneto' }
const count = {}
for (const f of states) if (['ES', 'FR', 'IT'].includes(f.properties.iso_a2) && f.properties.region) count[f.properties.region] = (count[f.properties.region] ?? 0) + 1

function thin(objects, keep, grid) {
  const topo = topology(objects)
  const pre = presimplify(topo)
  return quantize(simplify(pre, quantile(pre, keep)), grid)
}
const fc = (features) => ({ type: 'FeatureCollection', features })
const regions = thin({
  regions: fc(states.filter((f) => nameOf(f.properties) && f.geometry).map((f) => {
    const p = f.properties, r = count[p.region] > 1 ? FIX[p.region] ?? p.region : undefined
    return { type: 'Feature', geometry: f.geometry, properties: { n: nameOf(p), c: p.iso_a2 !== '-1' ? p.iso_a2 : p.admin, ...(p.name !== nameOf(p) && { o: p.name }), ...(r && { r }) } }
  })),
}, 0.13, 40000)
const water = thin({
  lakes: fc(lakes.filter((f) => f.geometry && f.properties.scalerank <= 8).map((f) => ({ type: 'Feature', geometry: f.geometry, properties: {} }))),
  rivers: fc(rivers.filter((f) => f.geometry && f.properties.scalerank <= 9).map((f) => ({ type: 'Feature', geometry: f.geometry, properties: { s: f.properties.scalerank } }))),
}, 0.16, 30000)

/** Rótulos: [nombre, lon, lat, radio en radianes, tipo]. t = tierra, i = isla, m = mar, a = agua dulce, c = cabo o cumbre. */
const labels = [], seen = new Set()
function label(f, kind) {
  const name = nameOf(f.properties)
  if (!name || /[\u0080-\u009f\ufffd]/.test(name) || !f.geometry?.coordinates.length || /dragons/i.test(name)) return
  const parts = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.map((coordinates) => ({ type: 'Polygon', coordinates })) : [f.geometry]
  const main = parts.length > 1 ? parts.reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a)) : parts[0]
  let at = f.geometry.type === 'Point' ? f.geometry.coordinates : geoCentroid(f.properties.featurecla === 'Island group' ? f.geometry : main)
  let size = 0.0015
  if (main.type === 'Polygon') {
    const area = Math.sqrt(parts.reduce((a, b) => a + geoArea(b), 0) / Math.PI)
    size = Math.max(area, 0.0008)
    if (kind !== 't' && f.properties.featurecla !== 'Island group' && !geoContains(main, at)) at = main.coordinates[0].reduce((a, b) => (geoDistance(b, at) < geoDistance(a, at) ? b : a))
  }
  if (kind === 'r') { const line = f.geometry.type === 'LineString' ? f.geometry.coordinates : f.geometry.coordinates.reduce((a, b) => (b.length > a.length ? b : a)); at = line[Math.floor(line.length / 2)]; size = 0.05 / (1 + f.properties.scalerank) }
  const key = `${name}${kind}${at.map(Math.round)}`
  if (seen.has(key)) return
  seen.add(key)
  labels.push([name, +at[0].toFixed(2), +at[1].toFixed(2), +size.toFixed(4), kind === 'r' ? 'a' : kind])
}
for (const f of lands) if (!['Continent', 'Lake'].includes(f.properties.featurecla)) label(f, /Island/.test(f.properties.featurecla) ? 'i' : 't')
for (const f of seas) label(f, 'm')
for (const f of capes) label(f, 'c')
for (const f of lakes) if (f.properties.scalerank <= 8) label(f, 'a')
for (const f of rivers) if (f.properties.featurecla === 'River') label(f, 'r')
labels.sort((a, b) => b[3] - a[3])

writeFileSync('src/geo/regions.json', JSON.stringify(regions))
writeFileSync('src/geo/nature.json', JSON.stringify({ labels, water }))
console.log(regions.objects.regions.geometries.length, 'regiones,', labels.length, 'rótulos naturales; agrupadas:', Object.keys(count).filter((k) => count[k] > 1).map((k) => FIX[k] ?? `¿${k}?`).join(', '))
