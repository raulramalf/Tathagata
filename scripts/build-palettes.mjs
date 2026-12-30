// Genera src/palettes.css y comprueba que todos los textos se lean bien (contraste WCAG).
import { writeFileSync } from 'node:fs'
const lin = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)
function rgb(L, C, H) {
  const h = (H * Math.PI) / 180, a = C * Math.cos(h), b = C * Math.sin(h)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
}
/** Si el color no existe en pantalla, se le quita viveza hasta que exista. */
function hex(L, C, H) {
  let c = C
  while (c > 0 && rgb(L, c, H).some((v) => v < -0.001 || v > 1.001)) c -= 0.002
  return '#' + rgb(L, Math.max(0, c), H).map((v) => Math.round(255 * lin(Math.min(1, Math.max(0, v)))).toString(16).padStart(2, '0')).join('')
}
const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

// tono y viveza del color principal, tono de los grises, tono del marcapáginas; `paper`: fondo crema.
const P = {
  granate: { h: 15, c: 0.15, n: 20, mark: 80 },
  terracota: { h: 42, c: 0.13, n: 55, mark: 200 },
  ocre: { h: 72, c: 0.1, n: 80, mark: 30 },
  bosque: { h: 150, c: 0.1, n: 145, mark: 80 },
  turquesa: { h: 200, c: 0.09, n: 205, mark: 50 },
  violeta: { h: 300, c: 0.16, n: 295, mark: 80 },
  rosa: { h: 355, c: 0.15, n: 350, mark: 280 },
  grafito: { h: 260, c: 0.012, n: 260, mark: 60 },
  pergamino: { h: 50, c: 0.09, n: 75, mark: 20, paper: true },
}
const out = [`/* Generado por scripts/build-palettes.mjs: no editar a mano. */`]
const write = (name, v) => out.push(`[data-palette='${name}'] { ${Object.entries(v).map(([k, [a, b]]) => `--${k}: light-dark(${a}, ${b})`).join('; ')} }`)
write('azul', { bg: ['#ffffff', '#12141c'], raise: ['#ffffff', '#1a1d28'], soft: ['#f5f6fa', '#1f2330'], ink: ['#1c1f2b', '#eceef5'], dim: ['#5b6072', '#a3a9bd'], line: ['#e1e4ec', '#313647'], link: ['#2a4bb5', '#a3b6ff'], blue: ['#2a4bb5', '#4c69d6'], tint: ['#e9edfb', '#262d49'], edge: ['#c6cad6', '#454c62'], logo: ['#1f3a93', '#a9b8ff'], mark: ['#d9961a', '#f0b33c'] })
write('contraste', { bg: ['#ffffff', '#000000'], raise: ['#ffffff', '#0d0d0d'], soft: ['#f0f0f0', '#1a1a1a'], ink: ['#000000', '#ffffff'], dim: ['#333333', '#dddddd'], line: ['#8a8a8a', '#7d7d7d'], link: ['#0033aa', '#ffe14d'], blue: ['#0033aa', '#2f5bd8'], tint: ['#dfe8ff', '#33300f'], edge: ['#444444', '#bbbbbb'], logo: ['#000000', '#ffffff'], mark: ['#b85c00', '#ffe14d'] })
let bad = 0
for (const [name, { h, c, n, mark, paper }] of Object.entries(P)) {
  const g = name === 'grafito' ? 0.4 : 1, k = paper ? 3.2 : g
  const v = {
    bg: [paper ? hex(0.968, 0.022, n) : '#ffffff', hex(0.19, 0.012 * g, n)], raise: [paper ? hex(0.985, 0.014, n) : '#ffffff', hex(0.232, 0.015 * g, n)],
    soft: [hex(paper ? 0.945 : 0.973, 0.007 * k, n), hex(0.262, 0.018 * g, n)], ink: [hex(0.24, 0.02 * g, n), hex(0.945, 0.008, n)],
    dim: [hex(paper ? 0.45 : 0.48, 0.028 * g, n), hex(0.74, 0.022 * g, n)], line: [hex(paper ? 0.88 : 0.915, 0.012 * (paper ? 2.4 : g), n), hex(0.335, 0.02 * g, n)],
    link: [hex(0.43, c, h), hex(0.82, c * 0.62, h)], blue: [hex(0.43, c, h), hex(0.5, c * 0.95, h)],
    tint: [hex(paper ? 0.91 : 0.945, name === 'grafito' ? 0.006 : 0.032, h), hex(0.31, name === 'grafito' ? 0.012 : 0.05, h)], edge: [hex(paper ? 0.79 : 0.845, 0.018 * (paper ? 2 : g), n), hex(0.43, 0.024 * g, n)],
    logo: [hex(0.36, c, h), hex(0.82, c * 0.62, h)], mark: [hex(0.7, 0.14, mark), hex(0.8, 0.13, mark)],
  }
  write(name, v)
  for (const m of [0, 1]) {
    const pairs = [['ink', 'bg', 7], ['dim', 'bg', 4.5], ['dim', 'soft', 4.5], ['link', 'bg', 4.5], ['link', 'soft', 4.5], ['link', 'tint', 4.5]]
    for (const [a, b, min] of pairs) { const r = contrast(v[a][m], v[b][m]); if (r < min) { bad++; console.error(`${name} ${m ? 'oscuro' : 'claro'}: ${a} sobre ${b} = ${r.toFixed(2)}`) } }
    const r = contrast('#ffffff', v.blue[m]); if (r < 4.5) { bad++; console.error(`${name}: botón ${r.toFixed(2)}`) }
  }
}
writeFileSync(new URL('../src/palettes.css', import.meta.url), out.join('\n') + '\n')
console.log(`${Object.keys(P).length + 2} paletas${bad ? `, ${bad} contrastes insuficientes` : ''}`)
process.exit(bad ? 1 : 0)
