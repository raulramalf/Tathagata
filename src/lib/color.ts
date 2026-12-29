/** Conversión entre #rrggbb y tono (0-360), saturación y brillo (0-1). */
export type Hsv = [h: number, s: number, v: number]
export function toHsv(hex: string): Hsv {
  const n = parseInt(hex.slice(1), 16), [r, g, b] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b)
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, max ? d / max : 0, max]
}
export function toHex([h, s, v]: Hsv) {
  const f = (n: number) => { const k = (n + h / 60) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0') }
  return `#${f(5)}${f(3)}${f(1)}`
}
export function parseHex(text: string) {
  const t = text.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{3}$/.test(t)) return `#${[...t].map((c) => c + c).join('')}`
  return /^[0-9a-f]{6}$/.test(t) ? `#${t}` : null
}
