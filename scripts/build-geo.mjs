// Genera src/geo/cities.json y src/geo/countries-es.json a partir de datos abiertos.
// Ciudades: GeoNames (CC BY 4.0). Nombres de países: i18n-iso-countries (MIT).
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
const require = createRequire(import.meta.url)

// «PAÍS Original=Español | …». Cada entrada debe corresponder a una ciudad: así se detectan erratas.
const spanish = new Map()
for (const line of readFileSync(new URL('./ciudades-es.txt', import.meta.url), 'utf8').split('\n')) {
  if (!line || line.startsWith('#')) continue
  for (const pair of line.slice(3).split(' | ')) {
    const [name, es] = pair.split('=')
    if (!es) throw new Error(`Entrada incorrecta: ${pair}`)
    spanish.set(`${line.slice(0, 2)} ${name}`, es)
  }
}
// Países cuyos nombres vienen transliterados con signos ajenos al español (Sūrat, Ḩamāh, Hamhŭng).
const TRANSLITERATED = new Set('IN PK BD NP LK IR IQ SY SA YE KW AE QA OM JO EG LY AF KP KR JP'.split(' '))
const pending = new Set(spanish.keys())
function translate(name, country) {
  const key = `${country} ${name}`
  if (spanish.has(key)) { pending.delete(key); return spanish.get(key) }
  if (!TRANSLITERATED.has(country)) return name
  const plain = name.normalize('NFD').replace(/[\u0300-\u036f‘’ʼ`]/g, '')
  return ['KR', 'AE'].includes(country) ? plain.replace(/(-si| City)$/, '') : plain
}

const cities = require('all-the-cities')
  .filter((c) => c.population >= 50000 && c.featureCode !== 'PPLX')
  .sort((a, b) => b.population - a.population)
  .map((c) => {
    const name = translate(c.name, c.country)
    const row = [name, +c.loc.coordinates[0].toFixed(3), +c.loc.coordinates[1].toFixed(3), c.population, c.country]
    return name === c.name ? row : [...row, c.name] // el original permite buscar «London»
  })
if (pending.size) throw new Error(`Sin ciudad correspondiente: ${[...pending].join(', ')}`)

const es = require('i18n-iso-countries/langs/es.json').countries
const codes = require('i18n-iso-countries/codes.json')
const names = {}
for (const [a2, , num] of codes) if (es[a2]) names[num] = Array.isArray(es[a2]) ? es[a2][0] : es[a2]

writeFileSync('src/geo/cities.json', JSON.stringify(cities))
writeFileSync('src/geo/countries-es.json', JSON.stringify(names))
console.log(cities.length, 'ciudades,', Object.keys(names).length, 'países')
