export type Pt = [number, number]
export interface Handlers {
  /** Devuelve true si el gesto actúa sobre un objeto; si no, se desplaza el lienzo. */
  grab?: (p: Pt) => boolean
  drag?: (p: Pt) => void
  drop?: () => void
  pan: (dx: number, dy: number) => void
  zoom: (at: Pt, factor: number) => void
  click?: (p: Pt) => void
  dbl?: (p: Pt) => void
  hover?: (p: Pt | null) => void
}

/** Ratón, táctil y lápiz con un único código. `get` permite leer siempre los manejadores actuales. */
export function attachGestures(el: HTMLElement, get: () => Handlers) {
  const ps = new Map<number, Pt>()
  let start: Pt | null = null, moved = false, grabbed = false, pinch = 0, mid: Pt = [0, 0], many = false
  const at = (e: MouseEvent): Pt => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const two = () => {
    const [a, b] = [...ps.values()]
    pinch = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1
    mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  }
  const down = (e: PointerEvent) => {
    if (e.button > 0) return
    el.setPointerCapture(e.pointerId)
    const p = at(e)
    ps.set(e.pointerId, p)
    if (ps.size === 1) { start = p; moved = false; many = false; grabbed = !!get().grab?.(p) }
    else if (ps.size === 2) { if (grabbed) { get().drop?.(); grabbed = false } many = true; two() }
  }
  const move = (e: PointerEvent) => {
    const p = at(e), last = ps.get(e.pointerId)
    if (!last) return get().hover?.(p)
    ps.set(e.pointerId, p)
    if (ps.size === 2) {
      const [d, m] = [pinch, mid]
      two()
      get().pan(mid[0] - m[0], mid[1] - m[1])
      get().zoom(mid, pinch / d)
    } else if (ps.size === 1 && start) {
      if (!moved && Math.hypot(p[0] - start[0], p[1] - start[1]) < 4) { ps.set(e.pointerId, last); return }
      moved = true
      if (grabbed) get().drag?.(p)
      else get().pan(p[0] - last[0], p[1] - last[1])
    }
  }
  const up = (e: PointerEvent) => {
    if (!ps.delete(e.pointerId)) return
    if (grabbed) { grabbed = false; get().drop?.() }
    if (!moved && !many && e.type === 'pointerup' && start) get().click?.(start)
    if (!ps.size) start = null
    else moved = true
  }
  const wheel = (e: WheelEvent) => { e.preventDefault(); get().zoom(at(e), Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : e.ctrlKey ? 0.01 : 0.0018))) }
  const dbl = (e: MouseEvent) => get().dbl?.(at(e))
  const leave = () => get().hover?.(null)
  const on: [string, any][] = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['wheel', wheel], ['dblclick', dbl], ['pointerleave', leave]]
  on.forEach(([n, f]) => el.addEventListener(n, f, n === 'wheel' ? { passive: false } : undefined))
  return () => on.forEach(([n, f]) => el.removeEventListener(n, f))
}

/** Ajusta el lienzo al contenedor y a la densidad de píxeles. */
export function fitCanvas(canvas: HTMLCanvasElement, onSize: (w: number, h: number) => void) {
  const ro = new ResizeObserver(() => {
    const r = canvas.parentElement!.getBoundingClientRect(), d = devicePixelRatio || 1
    canvas.width = Math.max(1, Math.round(r.width * d))
    canvas.height = Math.max(1, Math.round(r.height * d))
    canvas.style.width = `${r.width}px`
    canvas.style.height = `${r.height}px`
    onSize(r.width, r.height)
  })
  ro.observe(canvas.parentElement!)
  return () => ro.disconnect()
}

export const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** Redibuja cuando cambia el tema claro u oscuro. */
export function onTheme(fn: () => void) {
  const mq = matchMedia('(prefers-color-scheme: dark)')
  const mo = new MutationObserver(fn)
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette'] })
  mq.addEventListener('change', fn)
  // Los rótulos del lienzo se repintan cuando termina de cargar la letra.
  document.fonts.addEventListener('loadingdone', fn)
  return () => { document.fonts.removeEventListener('loadingdone', fn); mo.disconnect(); mq.removeEventListener('change', fn) }
}
