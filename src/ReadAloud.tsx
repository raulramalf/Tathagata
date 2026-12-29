import { useEffect, useRef, useState } from 'react'
import type { JSONContent } from '@tiptap/core'
import { Pause, Play, Square } from 'lucide-react'
import { sentences } from './lib/speech'

export const canSpeak = () => typeof speechSynthesis !== 'undefined'
const RATES = [0.8, 1, 1.25, 1.5]
/** Lee la página con la voz del dispositivo, frase a frase para poder pausar en cualquier navegador. */
export function ReadAloud({ title, doc, onClose }: { title: string; doc: JSONContent; onClose: () => void }) {
  const [list] = useState(() => [title, ...sentences(doc)].filter(Boolean)), [i, setI] = useState(0), [on, setOn] = useState(true)
  const [rate, setRate] = useState(() => +(localStorage.getItem('voz-ritmo') ?? 1) || 1), [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]), [voice, setVoice] = useState(() => localStorage.getItem('voz') ?? '')
  const [error, setError] = useState(''), run = useRef(0)
  useEffect(() => {
    const load = () => setVoices(speechSynthesis.getVoices().filter((v) => /^es/i.test(v.lang)).sort((a, b) => +b.localService - +a.localService))
    load(); speechSynthesis.addEventListener?.('voiceschanged', load)
    return () => { speechSynthesis.removeEventListener?.('voiceschanged', load); run.current++; speechSynthesis.cancel() }
  }, [])
  useEffect(() => {
    const me = ++run.current
    speechSynthesis.cancel()
    if (!on) return
    if (i >= list.length) { onClose(); return }
    const u = new SpeechSynthesisUtterance(list[i]), v = voices.find((x) => x.voiceURI === voice) ?? voices[0]
    u.lang = v?.lang ?? 'es-ES'; u.rate = rate; if (v) u.voice = v
    u.onend = () => { if (run.current === me) setI(i + 1) }
    u.onerror = (e) => { if (run.current === me && !['interrupted', 'canceled'].includes(e.error)) { setOn(false); setError('Este dispositivo no ha podido leer el texto. Comprueba que tiene una voz en español instalada.') } }
    // Chrome ignora la petición si llega justo después de cancelar la anterior.
    const t = setTimeout(() => speechSynthesis.speak(u), 60)
    return () => clearTimeout(t)
  }, [i, on, rate, voice, voices.length])
  return (
    <div className="speech" role="region" aria-label="Lectura en voz alta">
      <div className="row"><button className="icon" aria-label={on ? 'Pausar' : 'Continuar'} onClick={() => { setError(''); setOn(!on) }}>{on ? <Pause /> : <Play />}</button>
        <input type="range" min={0} max={Math.max(0, list.length - 1)} value={Math.min(i, list.length - 1)} aria-label="Avance de la lectura" onChange={(e) => setI(+e.target.value)} />
        <select value={rate} aria-label="Velocidad" onChange={(e) => { setRate(+e.target.value); localStorage.setItem('voz-ritmo', e.target.value) }}>{RATES.map((r) => <option key={r} value={r}>{r.toLocaleString('es')}×</option>)}</select>
        {(voices.length > 1 || voices.some((v) => !v.localService)) && <select className="voice" value={voice || voices[0].voiceURI} aria-label="Voz" onChange={(e) => { setVoice(e.target.value); localStorage.setItem('voz', e.target.value) }}>{voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}{v.localService ? '' : ' (en línea)'}</option>)}</select>}
        <button className="icon" aria-label="Terminar la lectura" onClick={onClose}><Square /></button></div>
      <p>{error || list[Math.min(i, list.length - 1)]}</p>
    </div>
  )
}
