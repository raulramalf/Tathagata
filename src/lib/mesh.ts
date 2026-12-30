import earcut from 'earcut'
import { RAD, unit } from './camera'

/**
 * Convierte contornos geográficos en triángulos y segmentos para la tarjeta gráfica.
 * Todo se trocea en celdas: así se curva bien sobre el globo y solo se dibuja lo que está a la vista.
 */
type P = [number, number]
/** Anillo exterior seguido de sus huecos, en grados. */
export type Poly = P[][]
/** Datos por grupo: comienzo, cantidad, elemento, clase, centro (x, y, z), coseno y seno del radio, lon, lat, medio ancho y medio alto (radianes). */
export const STRIDE = 13
export interface Fill { verts: Float32Array<ArrayBuffer>; cls: Uint8Array<ArrayBuffer>; index: Uint32Array<ArrayBuffer>; groups: Float64Array<ArrayBuffer>; origin: P }
export interface Lines { segs: Float32Array<ArrayBuffer>; groups: Float64Array<ArrayBuffer>; origin: P }

/** Longitudes seguidas: al cruzar el antimeridiano no se salta de 180 a -180. */
export function follow(line: P[]): P[] {
  let shift = 0
  return line.map(([x, y], i) => { if (i) { const d = x - line[i - 1][0]; if (d > 180) shift -= 360; else if (d < -180) shift += 360 } return [x + shift, y] })
}

/** Desenrolla un anillo que cruza el antimeridiano y cierra por el polo el que lo rodea. */
export function unroll(ring: P[]): P[] {
  const out = follow(ring)
  const a = out[0], b = out[out.length - 1]
  let turn = b[0] - a[0]
  const closed = Math.abs(ring[0][0] - ring[ring.length - 1][0]) < 1e-9 && ring[0][1] === ring[ring.length - 1][1]
  if (!closed && Math.abs(turn) > 180) { out.push([a[0] + 360 * Math.round(turn / 360), a[1]]); turn = out[out.length - 1][0] - a[0] }
  if (Math.abs(turn) > 359) {
    const pole = out.reduce((s, p) => s + p[1], 0) > 0 ? 90 : -90, end = out[out.length - 1]
    out.push([end[0], pole], [a[0], pole])
  }
  return out
}

/** Añade puntos a los tramos largos. `arc` sigue el camino más corto sobre la esfera; si no, la línea recta del plano. */
export function dense(line: P[], step: number, arc = false): P[] {
  const out: P[] = []
  for (let i = 0; i < line.length; i++) {
    const a = line[i], b = line[i + 1]
    out.push(a)
    if (!b) break
    const n = Math.ceil(Math.max(Math.abs(b[0] - a[0]) * (arc ? Math.cos(Math.min(Math.abs(a[1]), Math.abs(b[1])) * RAD) : 1), Math.abs(b[1] - a[1])) / step)
    if (n < 2) continue
    if (!arc || Math.abs(a[1]) === 90 || Math.abs(b[1]) === 90) { for (let j = 1; j < n; j++) out.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]); continue }
    const u = unit(...a), v = unit(...b), d = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))), s = Math.sin(d)
    if (s < 1e-9) continue
    let last = a[0]
    for (let j = 1; j < n; j++) {
      const p = Math.sin((1 - j / n) * d) / s, q = Math.sin((j / n) * d) / s, x = u[0] * p + v[0] * q, y = u[1] * p + v[1] * q, z = u[2] * p + v[2] * q
      let lon = Math.atan2(y, x) / RAD
      lon += 360 * Math.round((last - lon) / 360); last = lon
      out.push([lon, Math.asin(Math.max(-1, Math.min(1, z))) / RAD])
    }
  }
  return out
}

/** Recorta un anillo por una recta vertical (eje 0) u horizontal (eje 1). */
function cut(ring: P[], axis: 0 | 1, at: number, below: boolean): P[] {
  const out: P[] = [], other = axis ? 0 : 1
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], ina = below ? a[axis] <= at : a[axis] >= at, inb = below ? b[axis] <= at : b[axis] >= at
    if (ina) out.push(a)
    if (ina !== inb && a[axis] !== at && b[axis] !== at) {
      // Siempre en el mismo sentido, para que las dos mitades compartan exactamente el mismo punto.
      const [p, q] = a[axis] < b[axis] ? [a, b] : [b, a], m = p[other] + ((q[other] - p[other]) * (at - p[axis])) / (q[axis] - p[axis])
      out.push(axis ? [m, at] : [at, m])
    }
  }
  return out
}

const groupInfo = (start: number, count: number, item: number, cls: number, x0: number, y0: number, x1: number, y1: number) => {
  const lon = (x0 + x1) / 2, lat = (y0 + y1) / 2, c = unit(lon, lat)
  let r = 0
  for (const x of [x0, lon, x1]) for (const y of [y0, lat, y1]) { const v = unit(x, y); r = Math.max(r, Math.acos(Math.max(-1, Math.min(1, v[0] * c[0] + v[1] * c[1] + v[2] * c[2])))) }
  r = Math.min(Math.PI, r + 1e-4)
  return [start, count, item, cls, ...c, Math.cos(r), Math.sin(r), lon * RAD, lat * RAD, ((x1 - x0) / 2) * RAD, ((y1 - y0) / 2) * RAD]
}

/** Triángulos de una lista de elementos (países, zonas), cada uno con sus polígonos ya desenrollados. */
export function fillMesh(items: { polys: Poly[]; cls?: number }[], origin: P = [0, 0], cell = 6): Fill {
  const pieces: { cx: number; cy: number; item: number; rings: P[][] }[] = []
  items.forEach(({ polys }, item) => {
    const split = (rings: P[][], x0: number, y0: number, x1: number, y1: number) => { // en celdas
      const w = x1 - x0, h = y1 - y0
      if (w <= 1 && h <= 1) { pieces.push({ cx: x0, cy: y0, item, rings }); return }
      const axis = w >= h ? 0 : 1, mid = axis ? y0 + (h >> 1) : x0 + (w >> 1)
      for (const below of [true, false]) {
        const part = rings.map((r) => cut(r, axis, mid * cell, below))
        if (part[0].length < 3) continue
        split(part.filter((r, i) => !i || r.length > 2), axis || below ? x0 : mid, !axis || below ? y0 : mid, axis || !below ? x1 : mid, !axis || !below ? y1 : mid)
      }
    }
    for (const poly of polys) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
      for (const [x, y] of poly[0]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
      // Los huecos pueden haberse desenrollado hacia el otro lado.
      const rings = poly.map((r, i) => { const s = i ? 360 * Math.round(((x0 + x1) / 2 - r[0][0]) / 360) : 0; return s ? r.map(([x, y]): P => [x + s, y]) : r })
      split(rings, Math.floor(x0 / cell), Math.floor(y0 / cell), Math.max(Math.floor(x0 / cell) + 1, Math.ceil(x1 / cell)), Math.max(Math.floor(y0 / cell) + 1, Math.ceil(y1 / cell)))
    }
  })
  const per = 360 / cell
  for (const p of pieces) { const s = Math.floor((p.cx + per / 2) / per); if (s) { p.cx -= s * per; p.rings = p.rings.map((r) => r.map(([x, y]) => [x - s * 360, y])) } }
  pieces.sort((a, b) => a.cy - b.cy || a.cx - b.cx || a.item - b.item)
  const verts: number[] = [], cls: number[] = [], index: number[] = [], groups: number[] = []
  for (const p of pieces) {
    const flat: number[] = [], holes: number[] = []
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    p.rings.forEach((r, i) => { if (i) holes.push(flat.length / 2); for (const [x, y] of r) { flat.push(x, y); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y } })
    const tri = earcut(flat, holes)
    if (!tri.length) continue
    const base = verts.length / 2, start = index.length, kind = items[p.item].cls ?? 0
    for (let i = 0; i < flat.length; i += 2) { verts.push((flat[i] - origin[0]) * RAD, (flat[i + 1] - origin[1]) * RAD); cls.push(kind) }
    for (const t of tri) index.push(base + t)
    groups.push(...groupInfo(start, tri.length, p.item, kind, x0, y0, x1, y1))
  }
  return { verts: new Float32Array(verts), cls: new Uint8Array(cls), index: new Uint32Array(index), groups: new Float64Array(groups), origin }
}

/** Segmentos sueltos con la distancia recorrida (para los trazos discontinuos), agrupados por clase y celda. */
export function lineMesh(lines: { line: P[]; cls?: number }[], origin: P = [0, 0], cell = 12): Lines {
  const cells = new Map<number, { cls: number; segs: number[]; box: [number, number, number, number] }>()
  for (const { line, cls = 0 } of lines) {
    let run = 0
    for (let i = 1; i < line.length; i++) {
      let [x0, y0] = line[i - 1], [x1, y1] = line[i]
      if (x1 - x0 > 180) x1 -= 360; else if (x0 - x1 > 180) x1 += 360
      // Cortes artificiales del mapa: el antimeridiano y el borde del polo.
      if ((Math.abs(x0) > 179.99 && Math.abs(x1) > 179.99 && Math.abs(x0 - x1) < 0.01) || (Math.abs(y0) > 89.9 && Math.abs(y1) > 89.9)) continue
      const s = 360 * Math.floor(((x0 + x1) / 2 + 180) / 360)
      x0 -= s; x1 -= s
      const len = Math.hypot((x1 - x0) * Math.cos(((y0 + y1) / 2) * RAD), y1 - y0) * RAD
      const key = cls * 1e4 + Math.floor((y0 + y1) / 2 / cell + 20) * 100 + Math.floor((x0 + x1) / 2 / cell + 40)
      let c = cells.get(key)
      if (!c) cells.set(key, (c = { cls, segs: [], box: [Infinity, Infinity, -Infinity, -Infinity] }))
      c.segs.push((x0 - origin[0]) * RAD, (y0 - origin[1]) * RAD, (x1 - origin[0]) * RAD, (y1 - origin[1]) * RAD, run)
      const b = c.box
      b[0] = Math.min(b[0], x0, x1); b[1] = Math.min(b[1], y0, y1); b[2] = Math.max(b[2], x0, x1); b[3] = Math.max(b[3], y0, y1)
      run += len
    }
  }
  const sorted = [...cells].sort((a, b) => a[0] - b[0]).map((x) => x[1]), segs = new Float32Array(sorted.reduce((n, c) => n + c.segs.length, 0)), groups: number[] = []
  let at = 0
  for (const c of sorted) { segs.set(c.segs, at); groups.push(...groupInfo(at / 5, c.segs.length / 5, 0, c.cls, ...c.box)); at += c.segs.length }
  return { segs, groups: new Float64Array(groups), origin }
}

/** Meridianos y paralelos cada `step` grados. */
export function gridMesh(step: number): Lines {
  const lines: { line: P[] }[] = [], seg = Math.min(3, step)
  for (let x = -180; x < 180; x += step) { const line: P[] = []; for (let y = -84; y <= 84; y += seg) line.push([x + 1e-6, y]); lines.push({ line }) }
  for (let y = -Math.floor(84 / step) * step; y <= 84; y += step) { const line: P[] = []; for (let x = -180; x <= 180; x += seg) line.push([x, y]); lines.push({ line }) }
  return lineMesh(lines)
}

/** Contornos planos de un conjunto de zonas: permiten saber qué hay bajo un punto sin recorrer objetos. */
export interface Outlines { coords: Float32Array<ArrayBuffer>; /** Final de cada anillo. */ ends: Uint32Array<ArrayBuffer>; outer: Uint8Array<ArrayBuffer>; /** Primer anillo de cada elemento, y el total. */ first: Uint32Array<ArrayBuffer> }
export function outlines(items: Poly[][]): Outlines {
  const coords: number[] = [], ends: number[] = [], outer: number[] = [], first: number[] = []
  for (const polys of items) { first.push(ends.length); for (const poly of polys) poly.forEach((r, i) => { for (const [x, y] of r) coords.push(x, y); ends.push(coords.length / 2); outer.push(i ? 0 : 1) }) }
  first.push(ends.length)
  return { coords: new Float32Array(coords), ends: new Uint32Array(ends), outer: new Uint8Array(outer), first: new Uint32Array(first) }
}
export function inside(o: Outlines, item: number, [lon, y]: P) {
  const { coords, ends, first } = o
  for (const x of [lon, lon + 360, lon - 360]) {
    let hit = false
    for (let r = first[item]; r < first[item + 1]; r++) {
      const a = r ? ends[r - 1] : 0, b = ends[r]
      for (let i = a, j = b - 1; i < b; j = i++) {
        const yi = coords[i * 2 + 1], yj = coords[j * 2 + 1]
        if (yi > y !== yj > y && x < ((coords[j * 2] - coords[i * 2]) * (y - yi)) / (yj - yi) + coords[i * 2]) hit = !hit
      }
    }
    if (hit) return true
  }
  return false
}
/** Anillos de un elemento, en grados. */
export function ringsOf(o: Outlines, item: number, onlyOuter = false): P[][] {
  const out: P[][] = []
  for (let r = o.first[item]; r < o.first[item + 1]; r++) {
    if (onlyOuter && !o.outer[r]) continue
    const ring: P[] = []
    for (let i = r ? o.ends[r - 1] : 0; i < o.ends[r]; i++) ring.push([o.coords[i * 2], o.coords[i * 2 + 1]])
    out.push(ring)
  }
  return out
}
