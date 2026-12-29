import { useState } from 'react'
import { COLORS } from './db'
import { parseHex, toHex, toHsv, type Hsv } from './lib/color'

const clamp = (n: number) => Math.max(0, Math.min(1, n))

/** Botón con el color actual que despliega un selector con color y transparencia. */
export function ColorAlpha({ name, color, alpha, onColor, onAlpha }: { name: string; color: string; alpha: number; onColor: (c: string) => void; onAlpha: (a: number) => void }) {
  const [open, setOpen] = useState(false)
  // El tono se recuerda aparte: en grises y negro no se puede deducir del color.
  const [hsv, setHsv] = useState<Hsv>(() => toHsv(color))
  const [text, setText] = useState<string | null>(null)
  const now: Hsv = toHex(hsv) === color ? hsv : toHsv(color), [h, s, v] = now
  const of = name.toLowerCase(), clear = Math.round((1 - alpha) * 100)
  const put = (x: Hsv) => { setHsv(x); setText(null); onColor(toHex(x)) }
  const pick = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    put([h, clamp((e.clientX - r.left) / r.width), 1 - clamp((e.clientY - r.top) / r.height)])
  }
  const tint = `color-mix(in srgb, ${color} ${100 - clear}%, transparent)`
  return (
    <div className="color-alpha">
      <button type="button" className="color-open" aria-expanded={open} aria-label={`Color y transparencia: ${of}`} onClick={() => setOpen(!open)}>
        <b>{name}</b><i className="checker"><i style={{ background: tint }} /></i><output>{clear ? `${clear} % transparente` : 'Opaco'}</output></button>
      {open && <div className="color-panel">
        <div className="color-square" role="slider" tabIndex={0} aria-label={`Intensidad del ${of}`} aria-valuenow={Math.round(s * 100)} aria-valuetext={color} style={{ backgroundColor: `hsl(${h} 100% 50%)` }}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pick(e) }} onPointerMove={(e) => e.buttons && pick(e)}
          onKeyDown={(e) => { const d = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key]; if (d) { e.preventDefault(); put([h, clamp(s + d[0]), clamp(v + d[1])]) } }}>
          <span style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, background: color }} /></div>
        <label>Tono<input type="range" className="hue" min={0} max={359} value={Math.round(h)} aria-label={`Tono del ${of}`} onChange={(e) => put([+e.target.value, s || 1, v || 1])} /></label>
        <div className="colors">{COLORS.map((c) => <button type="button" key={c} style={{ background: c }} aria-label={`Color ${c}`} aria-pressed={c === color} onClick={() => put(toHsv(c))} />)}</div>
        <label className="hex">Código<input value={text ?? color} aria-label={`Código del color del ${of}`} spellCheck={false} onBlur={() => setText(null)} onChange={(e) => { const c = parseHex(e.target.value); if (c) onColor(c); setText(e.target.value) }} /></label>
      </div>}
      <label>Transparencia<span className="checker alpha" style={{ '--c': color } as React.CSSProperties}><input type="range" min={0} max={100} value={clear} aria-label={`Transparencia del ${of}`} onChange={(e) => onAlpha(1 - +e.target.value / 100)} /></span></label>
    </div>
  )
}
