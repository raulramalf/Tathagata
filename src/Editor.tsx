import { useEffect, useRef, useState } from 'react'
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, useEditorState, type Editor as TEditor, type NodeViewProps } from '@tiptap/react'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Extension, Mark, Node, mergeAttributes, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Placeholder } from '@tiptap/extensions'
import { TableKit } from '@tiptap/extension-table'
import { Color, TextStyle } from '@tiptap/extension-text-style'
import TextAlign from '@tiptap/extension-text-align'
import Highlight from '@tiptap/extension-highlight'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Code, FileSymlink, Highlighter, ImagePlus, Italic, Link2, List, ListOrdered,
  Minus, Quote, Redo2, Strikethrough, Table2, Underline, Undo2,
} from 'lucide-react'
import { COLORS } from './db'
import { useImage } from './hooks'
import { storeImage } from './lib/ops'
import { Picker, fail } from './ui'

const PageLink = Mark.create({
  name: 'pageLink',
  priority: 1100,
  inclusive: false,
  addAttributes: () => ({
    pageId: { default: null, parseHTML: (el) => el.getAttribute('data-page-id'), renderHTML: (a) => ({ 'data-page-id': a.pageId }) },
  }),
  parseHTML: () => [{ tag: 'a[data-page-id]' }],
  renderHTML({ HTMLAttributes }) {
    return ['a', mergeAttributes(HTMLAttributes, { class: 'page-link', href: `#/paginas/${HTMLAttributes['data-page-id']}` }), 0]
  },
})

const SIZES = { pequena: 'Pequeña', media: 'Media', completa: 'Completa' }
function ImageView({ node, updateAttributes, editor, selected, deleteNode }: NodeViewProps) {
  const url = useImage(node.attrs.imageId)
  return (
    <NodeViewWrapper as="figure" className={`img ${node.attrs.size}${selected ? ' sel' : ''}`} data-drag-handle>
      {url ? <img src={url} alt={node.attrs.alt} /> : <div className="img-missing">Imagen no disponible</div>}
      {editor.isEditable ? (
        <div className="img-tools" contentEditable={false}>
          <input value={node.attrs.alt} placeholder="Pie de imagen" aria-label="Pie de imagen" onChange={(e) => updateAttributes({ alt: e.target.value })} />
          <select value={node.attrs.size} aria-label="Tamaño" onChange={(e) => updateAttributes({ size: e.target.value })}>
            {Object.entries(SIZES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button type="button" className="btn ghost" onClick={() => deleteNode()}>Quitar</button>
        </div>
      ) : node.attrs.alt && <figcaption>{node.attrs.alt}</figcaption>}
    </NodeViewWrapper>
  )
}
const ImageNode = Node.create({
  name: 'storedImage',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ imageId: { default: null }, alt: { default: '' }, size: { default: 'completa' } }),
  parseHTML: () => [{ tag: 'stored-image' }],
  renderHTML: ({ HTMLAttributes }) => ['stored-image', HTMLAttributes],
  addNodeView: () => ReactNodeViewRenderer(ImageView, {
    stopEvent: ({ event }) => !!(event.target as HTMLElement).closest?.('.img-tools'),
  }),
})

/** En lectura, añade «editar» junto a cada encabezado. */
const SectionEdit = Extension.create<{ onEdit: (pos: number) => void }>({
  name: 'sectionEdit',
  addOptions: () => ({ onEdit: () => {} }),
  addProseMirrorPlugins() {
    const { editor, options } = this
    return [new Plugin({
      props: {
        decorations: (state) => {
          if (editor.isEditable) return null
          const list: Decoration[] = []
          state.doc.forEach((node, pos) => {
            if (node.type.name !== 'heading') return
            const end = pos + node.nodeSize - 1
            list.push(Decoration.widget(end, () => {
              const b = Object.assign(document.createElement('button'), { type: 'button', className: 'sec-edit', textContent: 'editar' })
              b.setAttribute('aria-label', `Editar el apartado ${node.textContent}`)
              b.onclick = () => options.onEdit(end)
              return b
            }, { side: 1, key: `${end}${node.textContent}` }))
          })
          return DecorationSet.create(state.doc, list)
        },
      },
    })]
  },
})

async function insertImages(editor: TEditor, files: Iterable<File>) {
  for (const f of files) {
    try {
      const imageId = await storeImage(f)
      editor.chain().focus().insertContent([{ type: 'storedImage', attrs: { imageId } }, { type: 'paragraph' }]).run()
    } catch (e) { fail(e) }
  }
}
const imagesIn = (dt: DataTransfer | null) => [...(dt?.files ?? [])].filter((f) => f.type.startsWith('image/'))

export function Editor({ doc, editable, onSave, onEdit }: { doc: JSONContent; editable: boolean; onSave: (doc: JSONContent) => unknown; onEdit: () => void }) {
  const jump = useRef<number>(undefined)
  const edit = useRef(onEdit)
  edit.current = onEdit
  const [picking, setPicking] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pending = useRef<JSONContent>(undefined)
  const save = useRef(onSave)
  save.current = onSave
  const flush = () => {
    clearTimeout(timer.current)
    if (pending.current) { const d = pending.current; pending.current = undefined; Promise.resolve(save.current(d)).catch(fail) }
  }
  const editorRef = useRef<TEditor>(null)
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, defaultProtocol: 'https' } }),
      SectionEdit.configure({ onEdit: (pos) => { jump.current = pos; edit.current() } }),
      PageLink, ImageNode, TableKit.configure({ table: { resizable: true } }), TextStyle, Color, Highlight,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Placeholder.configure({ placeholder: 'Escribe aquí. Teclea [[ para enlazar otra página.' }),
    ],
    content: doc,
    editable,
    onUpdate: ({ editor: e }) => {
      pending.current = e.getJSON()
      clearTimeout(timer.current)
      timer.current = setTimeout(flush, 500)
    },
    editorProps: {
      attributes: { class: 'prose', 'aria-label': 'Contenido de la página' },
      handleTextInput: (view, from, _to, text) => {
        if (text !== '[' || view.state.doc.textBetween(Math.max(0, from - 1), from) !== '[') return false
        view.dispatch(view.state.tr.delete(from - 1, from))
        setPicking(true)
        return true
      },
      handlePaste: (_v, e) => {
        const files = imagesIn(e.clipboardData)
        if (!files.length || !editorRef.current) return false
        insertImages(editorRef.current, files)
        return true
      },
      handleDrop: (_v, e) => {
        const files = imagesIn(e.dataTransfer)
        if (!files.length || !editorRef.current) return false
        e.preventDefault()
        insertImages(editorRef.current, files)
        return true
      },
    },
  })
  editorRef.current = editor
  useEffect(() => { if (!editable) flush(); editor.setEditable(editable, false)
    if (editable && jump.current) { editor.chain().focus(jump.current).scrollIntoView().run(); jump.current = undefined }
  }, [editor, editable])
  useEffect(() => {
    addEventListener('pagehide', flush)
    return () => { removeEventListener('pagehide', flush); flush() }
  }, [])

  return (
    <>
      {editable && <Toolbar editor={editor} onLinkPage={() => setPicking(true)} />}
      <EditorContent editor={editor} />
      {picking && (
        <Picker title="Enlazar una página" kinds={['page']} onClose={() => setPicking(false)} onPick={(_k, id, title) => {
          const mark = { type: 'pageLink', attrs: { pageId: id } }
          if (editor.state.selection.empty) editor.chain().focus().insertContent([{ type: 'text', text: title || 'Sin título', marks: [mark] }]).run()
          else editor.chain().focus().setMark('pageLink', mark.attrs).run()
        }} />
      )}
    </>
  )
}

function Toolbar({ editor, onLinkPage }: { editor: TEditor; onLinkPage: () => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: [1, 2, 3].find((level) => e.isActive('heading', { level })) ?? 0,
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'),
      code: e.isActive('code'), highlight: e.isActive('highlight'), bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'), link: e.isActive('link'), pageLink: e.isActive('pageLink'), table: e.isActive('table'),
      align: ['center', 'right', 'justify'].find((textAlign) => e.isActive({ textAlign })) ?? 'left',
      color: (e.getAttributes('textStyle').color as string) ?? '', undo: e.can().undo(), redo: e.can().redo(),
    }),
  })
  const run = () => editor.chain().focus()
  const B = (label: string, Icon: typeof Bold, fn: () => unknown, on = false, disabled = false) => (
    <button type="button" className="icon" title={label} aria-label={label} aria-pressed={on} disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} onClick={fn}><Icon /></button>
  )
  const setLink = () => {
    const url = prompt('Dirección web (vacío para quitar el enlace)', editor.getAttributes('link').href ?? 'https://')
    if (url === null) return
    if (!url.trim() || url === 'https://') run().extendMarkRange('link').unsetLink().run()
    else if (editor.state.selection.empty && !s.link) run().insertContent([{ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }]).run()
    else run().extendMarkRange('link').setLink({ href: url }).run()
  }
  return (
    <div className="toolbar" role="toolbar" aria-label="Formato">
      <select value={s.block} aria-label="Tipo de texto" onChange={(e) => {
        const level = +e.target.value as 0 | 1 | 2 | 3
        if (level) run().setHeading({ level }).run()
        else run().setParagraph().run()
      }}>
        <option value={0}>Texto</option><option value={1}>Título</option><option value={2}>Subtítulo</option><option value={3}>Apartado</option>
      </select>
      {B('Negrita', Bold, () => run().toggleBold().run(), s.bold)}
      {B('Cursiva', Italic, () => run().toggleItalic().run(), s.italic)}
      {B('Subrayado', Underline, () => run().toggleUnderline().run(), s.underline)}
      {B('Tachado', Strikethrough, () => run().toggleStrike().run(), s.strike)}
      {B('Resaltado', Highlighter, () => run().toggleHighlight().run(), s.highlight)}
      {B('Código', Code, () => run().toggleCode().run(), s.code)}
      <select value={s.color} aria-label="Color del texto" style={{ color: s.color || undefined }}
        onChange={(e) => (e.target.value ? run().setColor(e.target.value).run() : run().unsetColor().run())}>
        <option value="">Color</option>
        {COLORS.map((c, i) => <option key={c} value={c} style={{ color: c }}>{['Lapislázuli', 'Cinabrio', 'Malaquita', 'Oropimente', 'Índigo', 'Granza', 'Azurita', 'Tierra'][i]}</option>)}
      </select>
      <i />
      {B('Enlazar una página', FileSymlink, () => (s.pageLink ? run().extendMarkRange('pageLink').unsetMark('pageLink').run() : onLinkPage()), s.pageLink)}
      {B('Enlace web', Link2, setLink, s.link)}
      <label className="icon" title="Insertar imagen"><ImagePlus /><input type="file" accept="image/*" multiple hidden aria-label="Insertar imagen"
        onChange={async (e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; await insertImages(editor, f) }} /></label>
      {B('Insertar tabla', Table2, () => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), s.table)}
      <i />
      {B('Lista', List, () => run().toggleBulletList().run(), s.bullet)}
      {B('Lista numerada', ListOrdered, () => run().toggleOrderedList().run(), s.ordered)}
      {B('Cita', Quote, () => run().toggleBlockquote().run(), s.quote)}
      {B('Separador', Minus, () => run().setHorizontalRule().run())}
      <i />
      {B('Alinear a la izquierda', AlignLeft, () => run().setTextAlign('left').run(), s.align === 'left')}
      {B('Centrar', AlignCenter, () => run().setTextAlign('center').run(), s.align === 'center')}
      {B('Alinear a la derecha', AlignRight, () => run().setTextAlign('right').run(), s.align === 'right')}
      {B('Justificar', AlignJustify, () => run().setTextAlign('justify').run(), s.align === 'justify')}
      <i />
      {B('Deshacer', Undo2, () => run().undo().run(), false, !s.undo)}
      {B('Rehacer', Redo2, () => run().redo().run(), false, !s.redo)}
      {s.table && (
        <div className="row table-tools">
          <button type="button" className="btn" onClick={() => run().addRowAfter().run()}>+ Fila</button>
          <button type="button" className="btn" onClick={() => run().addColumnAfter().run()}>+ Columna</button>
          <button type="button" className="btn" onClick={() => run().deleteRow().run()}>− Fila</button>
          <button type="button" className="btn" onClick={() => run().deleteColumn().run()}>− Columna</button>
          <button type="button" className="btn" onClick={() => run().mergeOrSplit().run()}>Unir o dividir</button>
          <button type="button" className="btn ghost" onClick={() => run().deleteTable().run()}>Eliminar tabla</button>
        </div>
      )}
    </div>
  )
}
