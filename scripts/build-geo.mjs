// Genera los archivos de src/geo a partir de datos abiertos.
// Ciudades y pueblos: GeoNames (CC BY 4.0). Población de países: Banco Mundial, 2018 (CC BY 4.0), vía country-json. Nombres de países: i18n-iso-countries (MIT).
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

const settlements = require('all-the-cities').filter((c) => c.featureCode !== 'PPLX' && c.featureCode !== 'PPLH' && c.featureCode !== 'PPLQ')
const cities = settlements.filter((c) => c.population >= 50000)
  .sort((a, b) => b.population - a.population)
  .map((c) => {
    const name = translate(c.name, c.country)
    const row = [name, +c.loc.coordinates[0].toFixed(3), +c.loc.coordinates[1].toFixed(3), c.population, c.country]
    return name === c.name ? row : [...row, c.name] // el original permite buscar «London»
  })
if (pending.size) throw new Error(`Sin ciudad correspondiente: ${[...pending].join(', ')}`)

// Pueblos: archivo aparte que solo se carga al acercarse o al buscar.
const towns = settlements.filter((c) => c.population < 50000).sort((a, b) => b.population - a.population)
  .map((c) => [translate(c.name, c.country), +c.loc.coordinates[0].toFixed(3), +c.loc.coordinates[1].toFixed(3), c.population, c.country])

// Barrios y distritos, que solo se rotulan muy de cerca.
const districts = require('all-the-cities').filter((c) => c.featureCode === 'PPLX').sort((a, b) => b.population - a.population)
  .map((c) => [c.name, +c.loc.coordinates[0].toFixed(3), +c.loc.coordinates[1].toFixed(3), c.population, c.country])

const es = require('i18n-iso-countries/langs/es.json').countries
const codes = require('i18n-iso-countries/codes.json')
const names = {}
for (const [a2, , num] of codes) if (es[a2]) names[num] = Array.isArray(es[a2]) ? es[a2][0] : es[a2]

// country-json no trae Taiwán y algunos de sus códigos son erróneos.
const population = { 158: 23588932 }
const FIXED = { 'Fiji Islands': '242', Kazakhstan: '398', 'The Democratic Republic of Congo': '180', Russia: '643', Congo: '178', Myanmar: '104', 'Sri Lanka': '144', Libya: '434', Montenegro: '499', 'Cabo Verde': '132' }
const iso = new Map(require('country-json/src/country-by-iso-numeric.json').map((x) => [x.country, String(x.iso).padStart(3, '0')]).concat(Object.entries(FIXED)))
for (const x of require('country-json/src/country-by-population.json')) if (iso.get(x.country) && x.population) population[iso.get(x.country)] = x.population

writeFileSync('src/geo/towns.json', JSON.stringify({ towns, districts }))
writeFileSync('src/geo/population.json', JSON.stringify(population))
writeFileSync('src/geo/cities.json', JSON.stringify(cities))
writeFileSync('src/geo/countries-es.json', JSON.stringify(names))
console.log(cities.length, 'ciudades,', towns.length, 'pueblos,', districts.length, 'barrios,', Object.keys(population).length, 'países con población,', Object.keys(names).length, 'países')
