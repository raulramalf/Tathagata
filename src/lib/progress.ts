import type { Page } from '../db'

/** Lunes de la semana de `t`, a medianoche. */
export function weekOf(t: number) {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.getTime()
}
/** Páginas completadas en cada una de las últimas semanas; la actual es la última. */
export function weekly(pages: Pick<Page, 'done' | 'doneAt'>[], weeks = 8, now = Date.now()) {
  const starts = Array.from({ length: weeks }, (_, i) => { const d = new Date(weekOf(now)); d.setDate(d.getDate() - 7 * (weeks - 1 - i)); return d.getTime() })
  const out = starts.map((start) => ({ start, n: 0 }))
  for (const p of pages) if (p.done && p.doneAt) { const i = starts.indexOf(weekOf(p.doneAt)); if (i >= 0) out[i].n++ }
  return out
}
