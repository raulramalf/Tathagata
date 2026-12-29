import type { Page, Place, PlaceRef, When } from '../db'
import { normalize } from './text'

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }
function roman(s: string) {
  let n = 0
  for (let i = 0; i < s.length; i++) { const a = ROMAN[s[i]], b = ROMAN[s[i + 1]] ?? 0; n += a < b ? -a : a }
  return n
}
type Span = [number, number]
type Era = 'ac' | 'dc' | ''

/** Une unidad de tiempo (año, siglo, milenio, década) con su era. */
function unit(kind: string, n: number, era: Era): Span {
  const size = kind === 'milenio' ? 1000 : 100
  return era === 'ac' ? [-n * size, -(n - 1) * size - 1] : [(n - 1) * size + 1, n * size]
}
function part(raw: string, kindHint: string, eraHint: Era): { span: Span; kind: string; era: Era } | null {
  const own: Era = /\ba\.? ?(c|n\.? ?e)\b|\bantes de cristo\b/.test(raw) ? 'ac' : /\bd\.? ?(c|n\.? ?e)\b|\bdespues de cristo\b/.test(raw) ? 'dc' : ''
  const era = own || eraHint
  const s = raw.replace(/\b[ad]\.? ?(c|n\.? ?e)\b\.?|\b(antes|despues) de cristo\b/g, ' ').trim()
  if (/^(hoy|actualidad|presente|la actualidad|el presente|nuestros dias)$/.test(s)) { const y = new Date().getFullYear(); return { span: [y, y], kind: 'anio', era: 'dc' } }
  const kind = /\bmilenio/.test(s) ? 'milenio' : /\b(siglos?|s\.|ss\.)/.test(s) ? 'siglo' : /\b(decada|anos \d+0\b)/.test(s) ? 'decada' : kindHint
  if (kind === 'siglo' || kind === 'milenio') {
    const r = s.replace(/\b(siglos?|milenio|ss?\.)/g, ' ').match(/\b([ivxlcdm]+)\b|\b(\d{1,2})\b/)
    const n = r ? (r[1] ? roman(r[1]) : +r[2]) : 0
    if (!n || n > 99) return null
    let [a, b] = unit(kind, n, era)
    const third = (b - a + 1) / 3
    if (/\b(principios|comienzos|inicios)\b/.test(s)) b = Math.round(a + third)
    else if (/\b(mediados)\b/.test(s)) { a = Math.round(a + third); b = Math.round(b - third) }
    else if (/\b(finales|fines|fin)\b/.test(s)) a = Math.round(b - third)
    return { span: [a, b], kind, era }
  }
  // En una fecha completa el año es el último número: 14/07/1789, 14 de julio de 1789.
  const nums = s.replace(/(\d)[. ](?=\d{3}\b)/g, '$1').match(/\d+/g)
  if (!nums) return null
  const y = +nums.at(-1)!
  if (!y || y > 20_000_000) return null
  const v = era === 'ac' ? -y : y
  return { span: kind === 'decada' ? [v, v + 9] : [v, v], kind: kind === 'decada' ? kind : '', era }
}

/** Entiende «3150 a. C.», «siglo VII», «siglos III-I a. C.», «1200-1350», «h. 2600 a. C.», «III milenio a. C.» o «14 de julio de 1789». */
export function parseWhen(input: string): When | null {
  const text = input.trim()
  const s = normalize(text).replace(/\b(hacia|circa|aprox\.?|aproximadamente|alrededor de|ca?\.|h\.)(?= ?(el |[\divxlcdm]))/g, ' ').replace(/\s+/g, ' ').trim()
  if (!s) return null
  const cut = s.match(/^(?:desde |entre |del? |el )?(.+?)(?:\s*[–—]\s*|\s*-\s*| hasta | al? (?=el |\d|siglo|la act|actual|presente|hoy|[ivxl]+\b)| y (?:el )?)(.+)$/)
  if (cut && !/\d\/\d|^\d{1,2}-\d{1,2}-\d+$/.test(s)) {
    const last = part(cut[2], '', '') ?? part(cut[2], 'siglo', '')
    const first = part(cut[1], last?.kind ?? '', last?.era === 'ac' ? 'ac' : '')
    const b = first && last ? part(cut[2], first.kind, last.era) : null
    if (first && b) {
      const from = Math.min(first.span[0], b.span[0]), to = Math.max(first.span[1], b.span[1])
      return { text, from, to }
    }
  }
  const one = part(s, '', '')
  return one && { text, from: one.span[0], to: one.span[1] }
}

export const yearLabel = (y: number) => (y < 0 ? `${Math.abs(y)} a. C.` : y === 0 ? '1 d. C.' : y < 1000 ? `${y} d. C.` : `${y}`)
/** Posición continua en el eje: no existe el año cero, así que 1 a. C. y 1 d. C. son vecinos. */
export const axis = (y: number) => (y < 0 ? y + 1 : y)
export const fromAxis = (x: number) => (Math.round(x) <= 0 ? Math.round(x) - 1 : Math.round(x))

/** Época de cada lugar: la propia o la que abarcan sus páginas. */
export function placeSpans(places: Place[], refs: PlaceRef[], pages: Page[]) {
  const when = new Map(pages.map((p) => [p.id, p.when]))
  const out = new Map<string, Span>()
  for (const p of places) {
    const all = p.when ? [p.when] : refs.filter((r) => r.placeId === p.id && r.kind === 'page').flatMap((r) => when.get(r.refId) ?? [])
    if (all.length) out.set(p.id, [Math.min(...all.map((w) => w.from)), Math.max(...all.map((w) => w.to))])
  }
  return out
}

/** Reparte periodos en filas sin que se pisen. */
export function lanes(items: { id: string; a: number; b: number }[]) {
  const ends: number[] = [], out = new Map<string, number>()
  for (const x of [...items].sort((p, q) => p.a - q.a || q.b - p.b)) {
    let i = ends.findIndex((e) => e <= x.a)
    if (i < 0) i = ends.length
    ends[i] = x.b
    out.set(x.id, i)
  }
  return { rows: out, count: ends.length }
}

/** Año en el que coinciden más periodos: buen punto de partida para el mapa por épocas. */
export function busiest(spans: Span[]) {
  let best = new Date().getFullYear(), most = 0
  for (const [y] of spans) { const n = spans.filter(([a, b]) => a <= y && b >= y).length; if (n > most) { most = n; best = y } }
  return best
}

/** Ritmo para reproducir la historia: los siglos vacíos pasan deprisa y los llenos, despacio. */
export function pace(spans: Span[]) {
  const stops = [...new Set(spans.flatMap(([a, b]) => [axis(a), axis(b) + 1]))].sort((a, b) => a - b), at = [0]
  for (let i = 1; i < stops.length; i++) at.push(at[i - 1] + Math.sqrt(stops[i] - stops[i - 1]))
  const total = at.at(-1) || 1, between = (x: number, from: number[], to: number[]) => {
    const i = Math.min(from.length - 1, Math.max(1, from.findIndex((v) => v >= x)))
    return from.length < 2 ? to[0] ?? 0 : to[i - 1] + ((x - from[i - 1]) / (from[i] - from[i - 1])) * (to[i] - to[i - 1])
  }
  const last = stops.at(-1) ?? 0
  return {
    /** Momento de la reproducción, de 0 a 1, que corresponde a un año. */
    when: (year: number) => { const x = axis(year); return x <= stops[0] ? 0 : x >= last ? 1 : between(x, stops, at) / total },
    year: (t: number) => fromAxis(Math.floor(t >= 1 ? last - 1 : between(Math.max(0, t) * total, at, stops))),
    /** Segundos que dura a velocidad normal. */
    seconds: Math.max(12, Math.min(90, stops.length * 1.6)),
  }
}
