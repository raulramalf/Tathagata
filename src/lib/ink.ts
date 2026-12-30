import type { Globe } from './globe'

const widths = new Map<string, number>()
let g: CanvasRenderingContext2D | undefined
/** Ancho de un texto; medir es lento, así que se recuerda. */
export function textWidth(text: string, font: string) {
  const key = `${font}|${text}`
  let w = widths.get(key)
  if (w === undefined) {
    g ??= document.createElement('canvas').getContext('2d')!
    g.font = font; w = g.measureText(text).width
    if (widths.size > 20000) widths.clear()
    widths.set(key, w)
  }
  return w
}
globalThis.document?.fonts?.addEventListener('loadingdone', () => widths.clear())

type Box = [number, number, number, number]
/** Zonas ocupadas de la pantalla, repartidas en casillas: comprobar un choque no depende de cuántas haya. */
export class Boxes {
  private cells = new Map<number, Box[]>()
  private each(b: Box, f: (key: number) => boolean | void) { for (let x = Math.floor(b[0] / 64); x <= b[2] / 64; x++) for (let y = Math.floor(b[1] / 32); y <= b[3] / 32; y++) if (f(x * 4096 + y)) return true; return false }
  hits(b: Box) { return this.each(b, (k) => this.cells.get(k)?.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) }
  add(b: Box) { this.each(b, (k) => { const c = this.cells.get(k); if (c) c.push(b); else this.cells.set(k, [b]) }) }
}

/** Texto centrado con contorno, sobre la línea de base `y`. */
export function inkText(globe: Globe, text: string, x: number, y: number, font: string, color: string, halo: string) {
  return globe.sprite(`${text}|${font}|${color}|${halo}`, x, y - 5, textWidth(text, font) + 8, 28, (g) => {
    g.font = font; g.textAlign = 'center'; g.lineJoin = 'round'; g.strokeStyle = halo; g.lineWidth = 3.5; g.strokeText(text, 0, 5); g.fillStyle = color; g.fillText(text, 0, 5)
  })
}
export function inkDot(globe: Globe, x: number, y: number, r: number, fill: string, stroke = '', width = 0, alpha = 1) {
  r = Math.round(r * 4) / 4
  return globe.sprite(`o${r}|${fill}|${stroke}|${width}|${alpha}`, x, y, 2 * r + width + 3, 2 * r + width + 3, (g) => {
    g.globalAlpha = alpha; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fillStyle = fill; g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke() } g.globalAlpha = 1
  })
}
