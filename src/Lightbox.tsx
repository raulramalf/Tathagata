import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react'

export interface Shot { src: string; text: string; to?: string; from?: string }
/** Imagen a pantalla completa, con ampliación y paso a la anterior y la siguiente. */
export function Lightbox({ shots, index, onIndex, onClose }: { shots: Shot[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), [zoom, setZoom] = useState(1), start = useRef<[number, number] | null>(null)
  const shot = shots[index], many = shots.length > 1
  useEffect(() => { box.current?.showModal() }, [])
  const move = (d: number) => { if (many) { setZoom(1); onIndex((index + d + shots.length) % shots.length) } }
  if (!shot) return null
  return (
    <dialog className="light" ref={box} aria-label="Imagen ampliada" onClose={onClose} onKeyDown={(e) => { if (e.key === 'ArrowRight') move(1); if (e.key === 'ArrowLeft') move(-1); if (e.key === '+') setZoom(Math.min(4, zoom + 1)); if (e.key === '-') setZoom(Math.max(1, zoom - 1)) }}>
      <div className={zoom > 1 ? 'light-pic big' : 'light-pic'} onPointerDown={(e) => { start.current = zoom === 1 && e.pointerType !== 'mouse' ? [e.clientX, e.clientY] : null }}
        onPointerUp={(e) => { const s = start.current; start.current = null; if (s && Math.abs(e.clientX - s[0]) > 50 && Math.abs(e.clientX - s[0]) > Math.abs(e.clientY - s[1])) move(e.clientX < s[0] ? 1 : -1) }}
        onClick={(e) => { if (e.target === e.currentTarget && zoom === 1) box.current?.close() }}>
        <img src={shot.src} alt={shot.text} style={zoom > 1 ? { width: `${zoom * 100}%` } : undefined} onDoubleClick={() => setZoom(zoom > 1 ? 1 : 2)} draggable={false} />
      </div>
      <footer>{many && <button className="icon" aria-label="Imagen anterior" onClick={() => move(-1)}><ChevronLeft /></button>}
        <p className="grow">{shot.text}{shot.to && <> <Link to={shot.to} onClick={() => box.current?.close()}>{shot.from}</Link></>}{many && <small> {index + 1} de {shots.length}</small>}</p>
        <button className="icon" aria-label="Reducir" disabled={zoom === 1} onClick={() => setZoom(zoom - 1)}><ZoomOut /></button><button className="icon" aria-label="Ampliar" disabled={zoom === 4} onClick={() => setZoom(zoom + 1)}><ZoomIn /></button>
        {many && <button className="icon" aria-label="Imagen siguiente" onClick={() => move(1)}><ChevronRight /></button>}
        <button className="icon" aria-label="Cerrar" onClick={() => box.current?.close()}><X /></button></footer>
    </dialog>
  )
}
