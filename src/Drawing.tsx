import { useEffect, useRef, useState } from 'react'
import { Node } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { ArrowUpRight, BringToFront, Circle, Copy, Diamond, MousePointer2, Palette, SendToBack, Slash, Square, Trash2, Triangle, Type } from 'lucide-react'
import { ColorAlpha } from './ColorAlpha'
import { COLORS } from './db'
import { uid } from './lib/ops'
import type { Shape } from './lib/text'

const WIDTH = 800, FILL_ALPHA = 0.18
const TOOLS = [['rect', 'Rectángulo', Square], ['ellipse', 'Elipse', Circle], ['triangle', 'Triángulo', Triangle], ['diamond', 'Rombo', Diamond], ['line', 'Línea', Slash], ['arrow', 'Flecha', ArrowUpRight], ['text', 'Texto', Type]] as const
const isLine = (s: Pick<Shape, 'type'>) => s.type === 'line' || s.type === 'arrow'

function Figure({ s }: { s: Shape }) {
  const { x, y, w, h } = s
  const look = { stroke: s.color, strokeWidth: s.width, strokeDasharray: s.dash ? `${s.width * 3} ${s.width * 2.5}` : undefined, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const, strokeOpacity: s.lineAlpha ?? 1, fill: s.fill ? s.fillColor ?? s.color : 'transparent', fillOpacity: s.fillAlpha ?? FILL_ALPHA }
  if (isLine(s)) {
    const a = Math.atan2(h, w), size = 7 + s.width * 3, tip = (d: number) => `${x + w - size * Math.cos(a + d)},${y + h - size * Math.sin(a + d)}`
    const back = s.type === 'arrow' ? size * 0.8 : 0
    return <g opacity={s.lineAlpha ?? 1}>
      <line x1={x} y1={y} x2={x + w} y2={y + h} stroke="transparent" strokeWidth={22} />
      <line {...look} strokeOpacity={1} x1={x} y1={y} x2={x + w - back * Math.cos(a)} y2={y + h - back * Math.sin(a)} />
      {s.type === 'arrow' && <polygon points={`${x + w},${y + h} ${tip(0.42)} ${tip(-0.42)}`} fill={s.color} />}
    </g>
  }
  return <>
    {s.type === 'rect' && <rect {...look} x={x} y={y} width={w} height={h} rx={6} />}
    {s.type === 'ellipse' && <ellipse {...look} cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} />}
    {s.type === 'triangle' && <polygon {...look} points={`${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}`} />}
    {s.type === 'diamond' && <polygon {...look} points={`${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}`} />}
    {s.type === 'text' && <rect x={x} y={y} width={w} height={h} fill="transparent" />}
    {(s.text || s.type === 'text') && <foreignObject x={x} y={y + (s.type === 'triangle' ? h * 0.35 : 0)} width={w} height={h * (s.type === 'triangle' ? 0.65 : 1)} pointerEvents="none">
      <div className="shape-text" style={s.type === 'text' ? { color: s.color, opacity: s.lineAlpha ?? 1 } : undefined}>{s.text || 'Texto'}</div></foreignObject>}
  </>
}

type Pt = { x: number; y: number }
function DrawingView({ node, updateAttributes, editor, deleteNode }: NodeViewProps) {
  const saved = (node.attrs.shapes ?? []) as Shape[], height = node.attrs.height as number, editable = editor.isEditable
  const [draft, setDraft] = useState<Shape[] | null>(null)
  const [tool, setTool] = useState<Shape['type'] | null>(null)
  const [picked, setPicked] = useState('')
  const [style, setStyle] = useState<Pick<Shape, 'color' | 'width' | 'dash' | 'fill' | 'fillColor' | 'lineAlpha' | 'fillAlpha'>>({ color: COLORS[0], width: 2, dash: false, fill: true })
  const [colors, setColors] = useState(false)
  const svg = useRef<SVGSVGElement>(null), field = useRef<HTMLInputElement>(null)
  const drag = useRef<{ from: Pt; id: string; mode: 'new' | 'move' | 'start' | 'end'; base: Shape } | null>(null)
  const shapes = draft ?? saved, current = editable ? shapes.find((s) => s.id === picked) : undefined
  useEffect(() => { if (!editable) { setTool(null); setPicked('') } }, [editable])

  const at = (e: React.PointerEvent): Pt => { const r = svg.current!.getBoundingClientRect(); return { x: Math.round(((e.clientX - r.left) / r.width) * WIDTH), y: Math.round(((e.clientY - r.top) / r.height) * height) } }
  /** Cada gesto es un paso propio de «Deshacer»; escribir o elegir color se agrupa. */
  const save = (list: Shape[], join = false) => {
    if (!join) editor.view.dispatch(closeHistory(editor.state.tr))
    updateAttributes({ shapes: list })
  }
  const patch = (c: Partial<Shape>) => { const { text: _t, ...look } = c; setStyle({ ...style, ...look }); if (current) save(saved.map((s) => (s.id === picked ? { ...s, ...c } : s)), !('width' in c || 'dash' in c || 'fill' in c)) }
  const down = (e: React.PointerEvent) => {
    if (!editable || e.button) return
    const p = at(e), t = e.target as Element, handle = t.getAttribute('data-handle'), id = t.closest('[data-shape]')?.getAttribute('data-shape')
    svg.current!.setPointerCapture(e.pointerId)
    svg.current!.focus({ preventScroll: true })
    if (handle && current) drag.current = { from: p, id: picked, mode: handle as 'start' | 'end', base: current }
    else if (tool) {
      const base: Shape = { id: uid(), type: tool, x: p.x, y: p.y, w: 0, h: 0, ...style, text: '' }
      drag.current = { from: p, id: base.id, mode: 'new', base }
    } else {
      setPicked(id ?? '')
      const base = saved.find((s) => s.id === id)
      if (base) drag.current = { from: p, id: base.id, mode: 'move', base }
    }
  }
  const change = (p: Pt): Shape => {
    const { from, mode, base: b } = drag.current!, dx = p.x - from.x, dy = p.y - from.y
    if (mode === 'move') return { ...b, x: b.x + dx, y: b.y + dy }
    const [x1, y1, x2, y2] = mode === 'new' ? [from.x, from.y, p.x, p.y] : mode === 'start' ? [b.x + dx, b.y + dy, b.x + b.w, b.y + b.h] : [b.x, b.y, b.x + b.w + dx, b.y + b.h + dy]
    return isLine(b) ? { ...b, x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : { ...b, x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.max(12, Math.abs(x2 - x1)), h: Math.max(12, Math.abs(y2 - y1)) }
  }
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return
    const s = change(at(e))
    setDraft(drag.current.mode === 'new' ? [...saved, s] : saved.map((x) => (x.id === s.id ? s : x)))
  }
  const up = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const p = at(e), still = Math.hypot(p.x - d.from.x, p.y - d.from.y) < 5
    let s = change(p)
    drag.current = null
    setDraft(null)
    if (d.mode === 'new') {
      // Una pulsación sin arrastrar coloca la forma con un tamaño cómodo.
      if (still) s = isLine(s) ? { ...s, w: 140, h: 0 } : { ...s, x: d.from.x - 70, y: d.from.y - 35, w: 140, h: 70 }
      save([...saved, s]); setPicked(s.id); setTool(null)
      if (s.type === 'text') setTimeout(() => field.current?.focus())
    } else if (!still) save(saved.map((x) => (x.id === s.id ? s : x)))
  }
  const remove = () => { save(saved.filter((s) => s.id !== picked)); setPicked('') }
  const order = (front: boolean) => { const rest = saved.filter((s) => s.id !== picked); if (current) save(front ? [...rest, current] : [current, ...rest]) }
  const look = current ?? style, type = current?.type ?? tool
  return (
    <NodeViewWrapper className={editable ? 'drawing on' : 'drawing'} contentEditable={false}>
      {editable && <div className="draw-bar">
        <button type="button" className="icon" title="Seleccionar y mover" aria-label="Seleccionar y mover" aria-pressed={!tool} onClick={() => setTool(null)}><MousePointer2 /></button>
        {TOOLS.map(([t, l, Icon]) => <button type="button" className="icon" key={t} title={l} aria-label={l} aria-pressed={tool === t} onClick={() => { setTool(t); setPicked('') }}><Icon /></button>)}
        <i />
        <button type="button" className="btn" aria-expanded={colors} onClick={() => setColors(!colors)}><Palette />Color y transparencia</button>
        <select value={look.width} aria-label="Grosor" onChange={(e) => patch({ width: +e.target.value })}><option value={1}>Fina</option><option value={2}>Media</option><option value={4}>Gruesa</option><option value={8}>Muy gruesa</option></select>
        <label className="check"><input type="checkbox" checked={look.dash} onChange={(e) => patch({ dash: e.target.checked })} />Discontinua</label>
        <label className="check"><input type="checkbox" checked={look.fill} onChange={(e) => patch({ fill: e.target.checked })} />Relleno</label>
        {current && <>
          {!isLine(current) && <input ref={field} className="shape-field" value={current.text} placeholder="Texto de la forma" aria-label="Texto de la forma" onChange={(e) => patch({ text: e.target.value })} />}
          <button type="button" className="icon" title="Duplicar forma" aria-label="Duplicar forma" onClick={() => { const c = { ...current, id: uid(), x: current.x + 20, y: current.y + 20 }; save([...saved, c]); setPicked(c.id) }}><Copy /></button>
          <button type="button" className="icon" title="Traer al frente" aria-label="Traer al frente" onClick={() => order(true)}><BringToFront /></button>
          <button type="button" className="icon" title="Enviar al fondo" aria-label="Enviar al fondo" onClick={() => order(false)}><SendToBack /></button>
          <button type="button" className="icon danger" title="Quitar forma" aria-label="Quitar forma" onClick={remove}><Trash2 /></button>
        </>}
      </div>}
      {editable && colors && <div className="draw-colors" key={picked || 'nueva'}>
        <ColorAlpha name={type === 'text' ? 'Texto' : type === 'line' || type === 'arrow' ? 'Línea' : 'Contorno'} color={look.color} alpha={look.lineAlpha ?? 1} onColor={(color) => patch({ color })} onAlpha={(lineAlpha) => patch({ lineAlpha })} />
        {look.fill && type !== 'text' && type !== 'line' && type !== 'arrow' && <ColorAlpha name="Relleno" color={look.fillColor ?? look.color} alpha={look.fillAlpha ?? FILL_ALPHA} onColor={(fillColor) => patch({ fillColor })} onAlpha={(fillAlpha) => patch({ fillAlpha })} />}
      </div>}
      <svg ref={svg} viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label="Dibujo" tabIndex={editable ? 0 : undefined} style={{ cursor: tool ? 'crosshair' : undefined }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setDraft(null) }}
        onKeyDown={(e) => {
          const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key]
          if (!current) return
          if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove() }
          if (step) { e.preventDefault(); save(saved.map((s) => (s.id === picked ? { ...s, x: s.x + step[0], y: s.y + step[1] } : s))) }
        }}>
        {shapes.map((s) => <g key={s.id} data-shape={s.id}><Figure s={s} /></g>)}
        {current && <g className="handles">
          {!isLine(current) && <rect x={current.x - 4} y={current.y - 4} width={current.w + 8} height={current.h + 8} />}
          <circle data-handle="start" cx={current.x} cy={current.y} r={8} /><circle data-handle="end" cx={current.x + current.w} cy={current.y + current.h} r={8} />
        </g>}
        {editable && !shapes.length && <text x={WIDTH / 2} y={height / 2} textAnchor="middle" className="draw-hint">Elige una forma y arrastra aquí para dibujarla</text>}
      </svg>
      {editable && <div className="draw-foot"><label>Alto del dibujo<input type="range" min={120} max={900} step={20} value={height} onChange={(e) => updateAttributes({ height: +e.target.value })} /></label>
        <button type="button" className="btn ghost" onClick={() => deleteNode()}><Trash2 />Quitar dibujo</button></div>}
    </NodeViewWrapper>
  )
}

export const Drawing = Node.create({
  name: 'drawing',
  group: 'block',
  atom: true,
  addAttributes: () => ({
    shapes: {
      default: [],
      parseHTML: (el) => { try { const v = JSON.parse(el.getAttribute('data-shapes')!); return Array.isArray(v) ? v : [] } catch { return [] } },
      renderHTML: (a) => ({ 'data-shapes': JSON.stringify(a.shapes) }),
    },
    height: { default: 320, parseHTML: (el) => +(el.getAttribute('data-height') ?? 320) || 320, renderHTML: (a) => ({ 'data-height': a.height }) },
  }),
  parseHTML: () => [{ tag: 'div[data-shapes]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', HTMLAttributes],
  addNodeView: () => ReactNodeViewRenderer(DrawingView, { stopEvent: () => true }),
})
