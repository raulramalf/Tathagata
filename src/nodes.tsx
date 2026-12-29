import { useEffect, useRef } from 'react'
import { Extension, Node, type Editor, type JSONContent } from '@tiptap/core'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { CornerDownRight, Plus, Trash2, X } from 'lucide-react'
import { OrgChart } from './Chart'
import { uid } from './lib/ops'
import type { Branch } from './lib/text'

/* ---------- Columnas ---------- */

export const Column = Node.create({
  name: 'column',
  content: 'block+',
  isolating: true,
  parseHTML: () => [{ tag: 'div[data-column]' }],
  renderHTML: () => ['div', { 'data-column': '', class: 'text-col' }, 0],
})
export const Columns = Node.create({
  name: 'columns',
  group: 'block',
  content: 'column{2,3}',
  isolating: true,
  parseHTML: () => [{ tag: 'div[data-columns]' }],
  renderHTML: () => ['div', { 'data-columns': '', class: 'text-cols' }, 0],
})

/** Reparte en `count` columnas los bloques seleccionados. Con 1, vuelve a texto seguido. */
export function setColumns(editor: Editor, count: 1 | 2 | 3) {
  const { state } = editor, { schema } = state, { $from, $to } = state.selection
  const start = $from.depth ? $from.before(1) : $from.pos, end = $to.depth ? $to.after(1) : $to.pos
  const blocks: PMNode[] = []
  const add = (n: PMNode) => (n.type.name === 'columns' ? n.forEach((c) => c.forEach((b) => blocks.push(b))) : blocks.push(n))
  state.doc.nodesBetween(start, end, (n, _pos, parent) => { if (parent === state.doc) add(n); return false })
  const empty = () => schema.nodes.paragraph.create()
  // Los huecos vacíos que dejó una división anterior no cuentan como contenido.
  const full = blocks.filter((b) => b.type.name !== 'paragraph' || b.content.size), size = Math.ceil(full.length / count)
  const content = count === 1 ? Fragment.from(full.length ? full : [empty()])
    : Fragment.from(schema.nodes.columns.create(null, Array.from({ length: count }, (_, i) => {
      const part = full.slice(i * size, (i + 1) * size)
      return schema.nodes.column.create(null, part.length ? part : [empty()])
    })))
  const tr = closeHistory(state.tr).replaceWith(start, end, content) // «Deshacer» revierte solo la división
  editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(start + 1))).scrollIntoView())
  editor.view.focus()
}

/** Inserta un bloque tras el actual, sin partir el párrafo donde está el cursor. */
export function insertAfter(editor: Editor, content: JSONContent) {
  const { $to } = editor.state.selection
  // Dentro de una columna se queda en ella; en el resto, tras el bloque principal.
  let depth = 1
  for (let d = $to.depth; d > 1; d--) if ($to.node(d - 1).type.name === 'column') { depth = d; break }
  editor.chain().focus().insertContentAt($to.depth ? $to.after(depth) : $to.pos, [content, { type: 'paragraph' }]).run()
}

/* ---------- Sangría, interlineado y color de celda ---------- */

export const BlockStyle = Extension.create({
  name: 'blockStyle',
  addGlobalAttributes: () => [
    {
      types: ['paragraph', 'heading'],
      attributes: {
        indent: { default: 0, parseHTML: (el) => +(el.getAttribute('data-indent') ?? 0), renderHTML: (a) => (a.indent ? { 'data-indent': a.indent, style: `margin-left: ${a.indent * 2}em` } : {}) },
        lineHeight: { default: null, parseHTML: (el) => el.style.lineHeight || null, renderHTML: (a) => (a.lineHeight ? { style: `line-height: ${a.lineHeight}` } : {}) },
      },
    },
    {
      types: ['tableCell', 'tableHeader'],
      attributes: { cellColor: { default: null, parseHTML: (el) => el.getAttribute('data-cell'), renderHTML: (a) => (a.cellColor ? { 'data-cell': a.cellColor, style: `--cell: ${a.cellColor}` } : {}) } },
    },
  ],
})

/* ---------- Jerarquías ---------- */

const leaf = (text = ''): Branch => ({ id: uid(), text, children: [] })
export const newHierarchy = (): Branch => ({ ...leaf('Principal'), children: [leaf(), leaf()] })
const edit = (n: Branch, id: string, fn: (b: Branch) => Branch[]): Branch[] =>
  (n.id === id ? fn(n) : [{ ...n, children: n.children.flatMap((c) => edit(c, id, fn)) }])

function HierarchyView({ node, updateAttributes, editor, selected, deleteNode }: NodeViewProps) {
  const root = node.attrs.tree as Branch | null
  const wrap = useRef<HTMLDivElement>(null)
  const next = useRef<string>(undefined)
  useEffect(() => {
    if (next.current) wrap.current?.querySelector<HTMLElement>(`[data-id="${next.current}"]`)?.focus()
    next.current = undefined
  })
  if (!root) return <NodeViewWrapper />
  const change = (id: string, fn: (b: Branch) => Branch[]) => updateAttributes({ tree: edit(root, id, fn)[0] })
  const child = (id: string) => { const c = leaf(); next.current = c.id; change(id, (b) => [{ ...b, children: [...b.children, c] }]) }
  const sibling = (id: string) => { if (id === root.id) return child(id); const c = leaf(); next.current = c.id; change(id, (b) => [b, c]) }
  const remove = (id: string) => (id === root.id ? deleteNode() : change(id, () => []))
  const box = (b: Branch) => (editor.isEditable ? (
    <div className="org-box">
      <input data-id={b.id} value={b.text} placeholder="Escribe" aria-label="Texto de la caja" size={Math.max(8, b.text.length + 1)}
        onChange={(e) => { const text = e.target.value; change(b.id, (x) => [{ ...x, text }]) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); sibling(b.id) }
          if (e.key === 'Tab' && !e.shiftKey && b.text) { e.preventDefault(); child(b.id) }
          if (e.key === 'Backspace' && !b.text && !b.children.length && b.id !== root.id) { e.preventDefault(); remove(b.id) }
        }} />
      <span className="org-tools">
        <button type="button" title="Añadir debajo (Tab)" aria-label="Añadir una caja debajo" onClick={() => child(b.id)}><CornerDownRight /></button>
        {b.id !== root.id && <button type="button" title="Añadir al lado (Intro)" aria-label="Añadir una caja al lado" onClick={() => sibling(b.id)}><Plus /></button>}
        {b.id !== root.id && <button type="button" title="Quitar" aria-label="Quitar esta caja y las que dependen de ella" onClick={() => remove(b.id)}><X /></button>}
      </span>
    </div>
  ) : <div className="org-box">{b.text || '…'}</div>)
  return (
    <NodeViewWrapper className={selected ? 'org-wrap sel' : 'org-wrap'} contentEditable={false}>
      <div className="org-scroll" ref={wrap}><OrgChart nodes={[root]} box={box} /></div>
      {editor.isEditable && <p className="org-help">Intro añade una caja al lado y Tab, una debajo.<button type="button" className="btn ghost" onClick={() => deleteNode()}><Trash2 />Quitar jerarquía</button></p>}
    </NodeViewWrapper>
  )
}
export const Hierarchy = Node.create({
  name: 'hierarchy',
  group: 'block',
  atom: true,
  addAttributes: () => ({
    tree: {
      default: null,
      parseHTML: (el) => { try { return JSON.parse(el.getAttribute('data-tree')!) } catch { return null } },
      renderHTML: (a) => ({ 'data-tree': JSON.stringify(a.tree) }),
    },
  }),
  parseHTML: () => [{ tag: 'div[data-tree]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', HTMLAttributes],
  addNodeView: () => ReactNodeViewRenderer(HierarchyView, { stopEvent: ({ event }) => !!(event.target as HTMLElement).closest?.('.org-box, .org-help') }),
})
