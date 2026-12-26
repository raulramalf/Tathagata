// Genera src/geo/cities.json y src/geo/countries-es.json a partir de datos abiertos.
// Ciudades: GeoNames (CC BY 4.0). Nombres de países: i18n-iso-countries (MIT).
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
const require = createRequire(import.meta.url)

const cities = require('all-the-cities')
  .filter((c) => c.population >= 50000 && c.featureCode !== 'PPLX')
  .sort((a, b) => b.population - a.population)
  .map((c) => [c.name, +c.loc.coordinates[0].toFixed(3), +c.loc.coordinates[1].toFixed(3), c.population, c.country])

const es = require('i18n-iso-countries/langs/es.json').countries
const codes = require('i18n-iso-countries/codes.json')
const names = {}
for (const [a2, , num] of codes) if (es[a2]) names[num] = Array.isArray(es[a2]) ? es[a2][0] : es[a2]

writeFileSync('src/geo/cities.json', JSON.stringify(cities))
writeFileSync('src/geo/countries-es.json', JSON.stringify(names))
console.log(cities.length, 'ciudades,', Object.keys(names).length, 'países')
