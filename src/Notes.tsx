import { useEffect, useState } from 'react'
import { Node, type Editor } from '@tiptap/core'
import { useLiveQuery } from 'dexie-react-hooks'
import { NodeViewWrapper, ReactNodeViewRenderer, useEditorState, type NodeViewProps } from '@tiptap/react'
import { ExternalLink, FileText, Plus } from 'lucide-react'
import { db, type Source } from './db'
import { compare, useImage } from './hooks'
import { uid } from './lib/ops'
import { safeHref } from './lib/convert'
import { SOURCE_TYPES, citation } from './lib/sources'
import { Field, Modal } from './ui'

/* ---------- Notas al pie y fuentes ---------- */

const open = (pos: number) => dispatchEvent(new CustomEvent('nota', { detail: pos }))
/** Llamada de nota. El número lo pone la hoja de estilos con un contador, así nunca se desordena. */
export const Footnote = Node.create({
  name: 'footnote',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({
    sourceId: { default: null, parseHTML: (el) => el.getAttribute('data-source'), renderHTML: (a) => (a.sourceId ? { 'data-source': a.sourceId } : {}) },
    text: { default: '', parseHTML: (el) => el.getAttribute('data-text') ?? '', renderHTML: (a) => ({ 'data-text': a.text }) },
  }),
  parseHTML: () => [{ tag: 'sup[data-footnote]' }],
  renderHTML: ({ HTMLAttributes }) => ['sup', { ...HTMLAttributes, 'data-footnote': '', class: 'fn', title: 'Ver la nota' }],
  addNodeView() {
    return ({ node, getPos }) => {
      const dom = Object.assign(document.createElement('sup'), { className: 'fn', title: 'Ver la nota' })
      dom.dataset.footnote = ''
      dom.onclick = () => { const at = getPos(); if (at !== undefined) open(at) }
      return { dom, update: (n) => n.type === node.type }
    }
  },
})

interface Item { pos: number; sourceId: string | null; text: string }
const items = (editor: Editor) => { const out: Item[] = []; editor.state.doc.descendants((n, pos) => { if (n.type.name === 'footnote') out.push({ pos, sourceId: n.attrs.sourceId, text: n.attrs.text }) }); return out }

export function SourceLine({ source }: { source: Source }) {
  const href = safeHref(source.url)
  return <>{citation(source)}.{href && <> <a href={href} target="_blank" rel="noreferrer">Abrir <ExternalLink size={13} /></a></>}</>
}

export function NoteList({ editor, editable }: { editor: Editor; editable: boolean }) {
  const list = useEditorState({ editor, selector: ({ editor: e }) => items(e) })
  const sources = useLiveQuery(async () => new Map((await db.sources.toArray()).map((s) => [s.id, s])))
  const [editing, setEditing] = useState<Item | null>(null)
  useEffect(() => {
    const show = (e: Event) => {
      const i = items(editor).findIndex((x) => x.pos === (e as CustomEvent).detail)
      const el = i >= 0 && editor.view.dom.closest('.editor-box')?.querySelectorAll('.footnotes li')[i]
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.animate([{ backgroundColor: 'var(--tint)' }, {}], 1600) }
    }
    addEventListener('nota', show)
    return () => removeEventListener('nota', show)
  }, [editor])
  if (!list.length || !sources) return null
  const back = (i: number) => editor.view.dom.querySelectorAll('sup.fn')[i]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  return (
    <section className="footnotes" aria-label="Notas y fuentes">
      <h2>Notas y fuentes</h2>
      <ol>{list.map((x, i) => {
        const s = x.sourceId ? sources.get(x.sourceId) : undefined
        return <li key={i}><button type="button" className="link" title="Volver al texto" aria-label={`Volver a la nota ${i + 1} en el texto`} onClick={() => back(i)}>↑</button> {s && <SourceLine source={s} />}{x.sourceId && !s && <span className="muted">Fuente eliminada. </span>} {x.text}
          {editable && <> <button type="button" className="link" onClick={() => setEditing(x)}>Editar</button></>}</li>
      })}</ol>
      {editing && <NoteForm editor={editor} item={editing} onClose={() => setEditing(null)} />}
    </section>
  )
}

const EMPTY: Omit<Source, 'id' | 'createdAt'> = { type: 'libro', title: '', authors: '', year: '', publisher: '', url: '' }
export function SourceFields({ value, onChange }: { value: typeof EMPTY; onChange: (s: typeof EMPTY) => void }) {
  const F = (k: 'title' | 'authors' | 'year' | 'publisher' | 'url', label: string) => <Field label={label}><input value={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.value })} /></Field>
  return (
    <>
      {F('title', 'Título')}{F('authors', 'Autoría')}
      <div className="two">{F('year', 'Año')}
        <Field label="Tipo"><select value={value.type} onChange={(e) => onChange({ ...value, type: e.target.value as Source['type'] })}>{Object.entries(SOURCE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field></div>
      {F('publisher', 'Editorial, revista o sitio web')}{F('url', 'Dirección web (opcional)')}
    </>
  )
}

export function NoteForm({ editor, item, onClose }: { editor: Editor; item?: Item; onClose: () => void }) {
  const sources = useLiveQuery(async () => (await db.sources.toArray()).sort((a, b) => compare(citation(a), citation(b)))) ?? []
  const [pick, setPick] = useState(item?.sourceId ?? '')
  const [text, setText] = useState(item?.text ?? '')
  const [fresh, setFresh] = useState(EMPTY)
  const ok = pick === 'nueva' ? fresh.title.trim() : pick || text.trim()
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ok) return
    let sourceId: string | null = pick || null
    if (pick === 'nueva') { sourceId = uid(); await db.sources.add({ ...fresh, title: fresh.title.trim(), id: sourceId, createdAt: Date.now() }) }
    const attrs = { sourceId, text: text.trim() }
    if (item) editor.view.dispatch(editor.state.tr.setNodeMarkup(item.pos, undefined, attrs))
    else editor.chain().focus().setTextSelection(editor.state.selection.to).insertContent({ type: 'footnote', attrs }).run()
    onClose()
  }
  return (
    <Modal title={item ? 'Editar nota' : 'Nota o fuente'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <Field label="Fuente"><select value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Ninguna, solo una nota</option><option value="nueva">Añadir una fuente nueva…</option>
          {sources.map((s) => <option key={s.id} value={s.id}>{citation(s).slice(0, 90)}</option>)}</select></Field>
        {pick === 'nueva' && <SourceFields value={fresh} onChange={setFresh} />}
        <Field label={pick ? 'Página o comentario (opcional)' : 'Texto de la nota'}><textarea rows={2} value={text} placeholder={pick ? 'Por ejemplo: pág. 42' : ''} onChange={(e) => setText(e.target.value)} /></Field>
        <div className="row"><button className="btn primary" disabled={!ok}>{item ? 'Guardar nota' : <><Plus />Añadir nota</>}</button>
          {item && <button type="button" className="btn ghost danger" onClick={() => { editor.view.dispatch(editor.state.tr.delete(item.pos, item.pos + 1)); onClose() }}>Quitar nota</button>}</div>
      </form>
    </Modal>
  )
}

/* ---------- Audio, vídeo y PDF ---------- */

export const useEditable = (editor: Editor) => useEditorState({ editor, selector: ({ editor: e }) => e.isEditable })

function MediaView({ node, editor, selected, deleteNode, updateAttributes }: NodeViewProps) {
  const url = useImage(node.attrs.imageId), { kind, name } = node.attrs, editable = useEditable(editor)
  return (
    <NodeViewWrapper as="figure" className={`media ${kind}${selected ? ' sel' : ''}`} data-drag-handle>
      {!url ? <div className="img-missing">Archivo no disponible en este dispositivo</div>
        : kind === 'audio' ? <audio src={url} controls preload="metadata" /> : kind === 'video' ? <video src={url} controls preload="metadata" playsInline />
          : <iframe src={url} title={name || 'Documento PDF'} />}
      <figcaption contentEditable={false}>
        {editable ? <input value={name} aria-label="Nombre del archivo" onChange={(e) => updateAttributes({ name: e.target.value })} /> : <span className="grow">{kind === 'pdf' && <FileText />}{name}</span>}
        {kind === 'pdf' && url && <a className="btn ghost" href={url} target="_blank" rel="noreferrer">Abrir<ExternalLink /></a>}
        {editable && <button type="button" className="btn ghost" onClick={() => deleteNode()}>Quitar</button>}
      </figcaption>
    </NodeViewWrapper>
  )
}
export const MediaNode = Node.create({
  name: 'media',
  group: 'block',
  atom: true,
  draggable: true,
  // `imageId` apunta al mismo almacén de archivos que las imágenes.
  addAttributes: () => ({ imageId: { default: null }, kind: { default: 'audio' }, name: { default: '' } }),
  parseHTML: () => [{ tag: 'stored-media' }],
  renderHTML: ({ HTMLAttributes }) => ['stored-media', HTMLAttributes],
  addNodeView: () => ReactNodeViewRenderer(MediaView, { stopEvent: ({ event }) => !!(event.target as HTMLElement).closest?.('figcaption, audio, video') }),
})
