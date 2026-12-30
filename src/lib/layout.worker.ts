import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force'

/* Colocación de los nodos fuera del hilo de la interfaz: el mapa se mueve con fluidez mientras se ordena. */
export interface LayoutNode { x: number; y: number; r: number; fx?: number; fy?: number; ax: number; ay: number }
export interface LayoutStart { run: number; nodes: LayoutNode[]; links: { source: number; target: number; member?: boolean }[]; grouped: boolean; ahead: number; still: boolean }
interface N extends SimulationNodeDatum, LayoutNode { x: number; y: number; fx?: number; fy?: number }

let sim: Simulation<N, undefined> | undefined, nodes: N[] = [], run = 0, timer: ReturnType<typeof setTimeout> | undefined
const send = (first = false) => {
  const at = new Float32Array(nodes.length * 2)
  nodes.forEach((n, i) => { at[i * 2] = n.x; at[i * 2 + 1] = n.y })
  ;(postMessage as (m: unknown, t: Transferable[]) => void)({ run, at, first }, [at.buffer])
}
const go = () => {
  clearTimeout(timer)
  if (!sim || sim.alpha() < sim.alphaMin()) return
  const t = performance.now()
  sim.tick(); send()
  timer = setTimeout(go, Math.max(0, 16 - (performance.now() - t)))
}
addEventListener('message', ({ data }: MessageEvent) => {
  if (data.start) {
    const s: LayoutStart = data.start
    clearTimeout(timer)
    run = s.run; nodes = s.nodes
    sim = forceSimulation(nodes)
      .force('charge', forceManyBody<N>().strength(-620).distanceMax(800))
      .force('link', forceLink<N, any>(s.links).distance((e) => (e.member ? 120 : 175)).strength((e) => (s.grouped ? 0.12 : e.member ? 0.3 : 0.45)))
      .force('hit', forceCollide<N>((n) => n.r + 24))
      .force('x', forceX<N>((n) => n.ax).strength(s.grouped ? 0.22 : 0.05))
      .force('y', forceY<N>((n) => n.ay).strength(s.grouped ? 0.22 : 0.05))
      .stop()
    sim.tick(s.ahead); send(true)
    if (!s.still) { sim.alpha(Math.max(0.15, sim.alpha())); go() }
  } else if (data.move && data.run === run) {
    const n = nodes[data.move.i]
    if (!n || !sim) return
    n.x = n.fx = data.move.x; n.y = n.fy = data.move.y
    sim.alpha(Math.max(0.12, sim.alpha())); go()
  } else if (data.stop) { clearTimeout(timer); sim = undefined }
})
