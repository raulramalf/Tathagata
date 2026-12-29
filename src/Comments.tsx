import { useState } from 'react'
import { Mark, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { useEditorState } from '@tiptap/react'
import { MessageSquare, Pencil, X } from 'lucide-react'
import { uid } from './lib/ops'
import { Field, Modal } from './ui'

/** Nota sobre un fragmento. Viaja dentro del contenido, así que se copia, exporta y deshace con él. */
export const Comment = Mark.create({
  name: 'comment',
  inclusive: false,
  addAttributes: () => ({
    id: { default: null, parseHTML: (el) => el.getAttribute('data-comment'), renderHTML: (a) => ({ 'data-comment': a.id }) },
    text: { default: '', parseHTML: (el) => el.getAttribute('data-note') ?? '', renderHTML: (a) => ({ 'data-note': a.text, title: a.text }) },
    at: { default: 0, parseHTML: (el) => +(el.getAttribute('data-at') ?? 0), renderHTML: (a) => ({ 'data-at': a.at }) },
  }),
  parseHTML: () => [{ tag: 'span[data-comment]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', { ...HTMLAttributes, class: 'comment' }, 0],
})

interface Note { id: string; text: string; at: number; quote: string; ranges: [number, number][] }
function notes(editor: Editor): Note[] {
  const map = new Map<string, Note>()
  editor.state.doc.descendants((n, pos) => {
    const m = n.marks.find((x) => x.type.name === 'comment')
    if (!m) return
    const c: Note = map.get(m.attrs.id) ?? { id: m.attrs.id, text: m.attrs.text, at: m.attrs.at, quote: '', ranges: [] }
    c.quote += n.text ?? ' '
    c.ranges.push([pos, pos + n.nodeSize])
    map.set(c.id, c)
  })
  return [...map.values()]
}

/** Fragmento que se comentará: lo seleccionado o, si no hay selección, el párrafo del cursor. */
export function commentTarget(editor: Editor): [number, number] | null {
  const { from, to, empty, $from } = editor.state.selection
  const range: [number, number] = empty ? [$from.start(), $from.end()] : [from, to]
  return $from.depth && editor.state.doc.textBetween(...range, ' ').trim() ? range : null
}

function put(editor: Editor, ranges: [number, number][], attrs: { id: string; text: string; at: number } | null) {
  const { schema } = editor.state, tr = closeHistory(editor.state.tr)
  for (const [a, b] of ranges) { tr.removeMark(a, b, schema.marks.comment); if (attrs) tr.addMark(a, b, schema.marks.comment.create(attrs)) }
  editor.view.dispatch(tr)
}

export function CommentForm({ editor, range, onClose }: { editor: Editor; range: [number, number]; onClose: () => void }) {
  return <Form quote={editor.state.doc.textBetween(...range, ' ')} text="" onClose={onClose} onSave={(text) => put(editor, [range], { id: uid(), text, at: Date.now() })} />
}

function Form({ quote, text, onSave, onClose }: { quote: string; text: string; onSave: (t: string) => void; onClose: () => void }) {
  const [value, setValue] = useState(text)
  return (
    <Modal title={text ? 'Editar comentario' : 'Nuevo comentario'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (value.trim()) { onSave(value.trim()); onClose() } }}>
        <p className="quote">{quote.length > 160 ? `${quote.slice(0, 160)}…` : quote}</p>
        <Field label="Comentario"><textarea rows={4} value={value} onChange={(e) => setValue(e.target.value)} /></Field>
        <div className="row"><button className="btn primary" disabled={!value.trim()}>Guardar comentario</button></div>
      </form>
    </Modal>
  )
}

export function CommentList({ editor, active }: { editor: Editor; active: string }) {
  const list = useEditorState({ editor, selector: ({ editor: e }) => notes(e) })
  const [editing, setEditing] = useState<Note | null>(null)
  if (!list.length) return null
  const show = (id: string) => {
    const el = editor.view.dom.querySelector(`[data-comment="${id}"]`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el?.animate([{ backgroundColor: 'var(--blue)' }, {}], 900)
  }
  return (
    <section className="comments" aria-label="Comentarios">
      <h2><MessageSquare />Comentarios ({list.length})</h2>
      <ul>{list.map((c) => (
        <li key={c.id} data-note-id={c.id} className={c.id === active ? 'on' : ''}>
          <div className="grow"><button type="button" className="quote" title="Ver en el texto" onClick={() => show(c.id)}>{c.quote.length > 90 ? `${c.quote.slice(0, 90)}…` : c.quote}</button>
            <p>{c.text}</p><small className="muted">{new Date(c.at).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })}</small></div>
          <button type="button" className="icon" aria-label="Editar comentario" title="Editar" onClick={() => setEditing(c)}><Pencil /></button>
          <button type="button" className="icon" aria-label="Eliminar comentario" title="Eliminar" onClick={() => confirm('¿Eliminar este comentario? El texto se conserva.') && put(editor, c.ranges, null)}><X /></button>
        </li>
      ))}</ul>
      {editing && <Form quote={editing.quote} text={editing.text} onClose={() => setEditing(null)} onSave={(text) => {
        const now = notes(editor).find((x) => x.id === editing.id)
        if (now) put(editor, now.ranges, { id: now.id, text, at: now.at })
      }} />}
    </section>
  )
}
