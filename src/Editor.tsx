import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, useEditorState, type Editor as TEditor, type NodeViewProps } from '@tiptap/react'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Extension, Mark, Node, mergeAttributes, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Placeholder } from '@tiptap/extensions'
import { TableKit } from '@tiptap/extension-table'
import { Color, FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style'
import TextAlign from '@tiptap/extension-text-align'
import Highlight from '@tiptap/extension-highlight'
import {
  MessageSquarePlus, Shapes, Baseline, ChevronDown, Columns2, IndentDecrease, IndentIncrease, ListTree, PaintBucket, Plus, RemoveFormatting, Rows3,
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Code, FileSymlink, Highlighter, ImagePlus, Italic, Link2, List, ListOrdered,
  Minus, Paperclip, Quote, Superscript, Redo2, Strikethrough, Table2, Underline, Undo2,
} from 'lucide-react'
import { COLORS } from './db'
import { Drawing } from './Drawing'
import { Comment, CommentForm, CommentList, commentTarget } from './Comments'
import { useImage } from './hooks'
import { storeImage, storeMedia } from './lib/ops'
import { Footnote, MediaNode, NoteForm, NoteList, useEditable } from './Notes'
import { BlockStyle, Column, Columns, Hierarchy, insertAfter, newHierarchy, setColumns } from './nodes'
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
  const url = useImage(node.attrs.imageId), editable = useEditable(editor)
  return (
    <NodeViewWrapper as="figure" className={`img ${node.attrs.size}${selected ? ' sel' : ''}`} data-drag-handle>
      {url ? <img src={url} alt={node.attrs.alt} /> : <div className="img-missing">Imagen no disponible</div>}
      {editable ? (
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
              const b = Object.assign(document.createElement('button'), { type: 'button', className: 'sec-edit', textContent: 'Editar' })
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

/** Extensiones del contenido: las mismas para escribir, leer, imprimir y presentar. */
const contentExtensions = () => [
  StarterKit.configure({ link: { openOnClick: false, defaultProtocol: 'https' } }),
  PageLink, ImageNode, MediaNode, Footnote, TableKit.configure({ table: { resizable: true } }), TextStyle, Color, FontFamily, FontSize,
  Highlight.configure({ multicolor: true }), BlockStyle, Column, Columns, Hierarchy, Drawing, Comment,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
]

/** Contenido de solo lectura, sin herramientas ni comentarios. */
export function Reader({ doc, notes = true }: { doc: JSONContent; notes?: boolean }) {
  const editor = useEditor({ extensions: contentExtensions(), content: doc, editable: false, editorProps: { attributes: { class: 'prose' } } })
  return <div className="editor-box"><EditorContent editor={editor} />{notes && <NoteList editor={editor} editable={false} />}</div>
}

async function insertMedia(editor: TEditor, files: Iterable<File>) {
  for (const f of files) {
    try {
      const { id, kind, name } = await storeMedia(f)
      insertAfter(editor, { type: 'media', attrs: { imageId: id, kind, name } })
    } catch (e) { fail(e) }
  }
}
async function insertImages(editor: TEditor, files: Iterable<File>) {
  for (const f of files) {
    try {
      const imageId = await storeImage(f)
      editor.chain().focus().insertContent([{ type: 'storedImage', attrs: { imageId } }, { type: 'paragraph' }]).run()
    } catch (e) { fail(e) }
  }
}
const imagesIn = (dt: DataTransfer | null) => [...(dt?.files ?? [])].filter((f) => f.type.startsWith('image/'))
const mediaIn = (dt: DataTransfer | null) => [...(dt?.files ?? [])].filter((f) => /^(audio|video)\/|^application\/pdf$/.test(f.type))

export function Editor({ doc, editable, bar, onSave, onEdit }: { doc: JSONContent; editable: boolean; /** Dónde se pinta la barra de formato. */ bar?: HTMLElement | null; onSave: (doc: JSONContent) => unknown; onEdit: () => void }) {
  const jump = useRef<number>(undefined)
  const edit = useRef(onEdit)
  edit.current = onEdit
  const [picking, setPicking] = useState(false)
  const [commenting, setCommenting] = useState<[number, number] | null>(null)
  const [note, setNote] = useState('')
  const [noting, setNoting] = useState(false)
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
      ...contentExtensions(),
      SectionEdit.configure({ onEdit: (pos) => { jump.current = pos; edit.current() } }),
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
        const files = imagesIn(e.dataTransfer), media = mediaIn(e.dataTransfer)
        if (!(files.length + media.length) || !editorRef.current) return false
        e.preventDefault()
        insertImages(editorRef.current, files)
        insertMedia(editorRef.current, media)
        return true
      },
    },
  })
  editorRef.current = editor
  useEffect(() => { if (!editable) flush(); editor.setEditable(editable, false)
    editor.view.dispatch(editor.state.tr) // las imágenes y archivos cambian de aspecto entre leer y editar
    if (editable && jump.current) { editor.chain().focus(jump.current).scrollIntoView().run(); jump.current = undefined }
  }, [editor, editable])
  useEffect(() => {
    addEventListener('pagehide', flush)
    return () => { removeEventListener('pagehide', flush); flush() }
  }, [])

  return (
    <div className="editor-box">
      {editable && bar && createPortal(<Toolbar editor={editor} onNote={() => setNoting(true)} onLinkPage={() => setPicking(true)} onComment={() => setCommenting(commentTarget(editor))} />, bar)}
      <EditorContent editor={editor} onClick={(e) => {
        const id = (e.target as HTMLElement).closest?.('[data-comment]')?.getAttribute('data-comment') ?? ''
        setNote(id)
        if (id && !editable) document.querySelector(`[data-note-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }} />
      <NoteList editor={editor} editable={editable} />
      <CommentList editor={editor} active={note} />
      {noting && <NoteForm editor={editor} onClose={() => setNoting(false)} />}
      {commenting && <CommentForm editor={editor} range={commenting} onClose={() => setCommenting(null)} />}
      {picking && (
        <Picker title="Enlazar una página" kinds={['page']} onClose={() => setPicking(false)} onPick={(_k, id, title) => {
          const mark = { type: 'pageLink', attrs: { pageId: id } }
          if (editor.state.selection.empty) editor.chain().focus().insertContent([{ type: 'text', text: title || 'Sin título', marks: [mark] }]).run()
          else editor.chain().focus().setMark('pageLink', mark.attrs).run()
        }} />
      )}
    </div>
  )
}

const FONTS = [
  ['', 'Letra de la página'], ['Libertinus Serif', 'Libertinus'], ['Cormorant Garamond', 'Cormorant'], ['Jost Variable', 'Jost'], ['system-ui', 'Moderna'],
  ['Arial', 'Arial'], ['Georgia', 'Georgia'], ['Times New Roman', 'Times'], ['Verdana', 'Verdana'], ['Courier New', 'Courier'],
]
const MARKERS = ['#ffe98a', '#c9ecc4', '#c6dcfb', '#f8cdd8', '#fbd9ae', '#dccff5']
const NAMES = ['Lapislázuli', 'Cinabrio', 'Malaquita', 'Oropimente', 'Índigo', 'Granza', 'Azurita', 'Tierra']

/** Botón que abre un panel flotante. Es fijo para no quedar recortado al desplazar la barra en el móvil. */
function Menu({ label, icon, on, children }: { label: string; icon: React.ReactNode; on?: boolean; children: (close: () => void) => React.ReactNode }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!at) return
    const out = (e: Event) => { if (!ref.current?.contains(e.target as globalThis.Node)) setAt(null) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setAt(null) }
    addEventListener('pointerdown', out); addEventListener('scroll', out, true); addEventListener('keydown', key)
    return () => { removeEventListener('pointerdown', out); removeEventListener('scroll', out, true); removeEventListener('keydown', key) }
  }, [at])
  return (
    <span ref={ref} className="menu">
      <button type="button" className="icon drop" title={label} aria-label={label} aria-pressed={!!on} aria-expanded={!!at} onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(at ? null : { left: Math.max(8, Math.min(r.left, innerWidth - 236)), top: r.bottom + 6 }) }}>{icon}<ChevronDown /></button>
      {at && <div className="menu-in" style={at} onMouseDown={(e) => { if ((e.target as HTMLElement).tagName !== 'INPUT') e.preventDefault() }}>{children(() => setAt(null))}</div>}
    </span>
  )
}

function Swatches({ colors, names, value, clear, onPick }: { colors: string[]; names?: string[]; value: string; clear: string; onPick: (c: string | null) => void }) {
  return (
    <>
      <div className="colors">
        {colors.map((c, i) => <button type="button" key={c} style={{ background: c }} title={names?.[i]} aria-label={names?.[i] ?? `Color ${i + 1}`} aria-pressed={c === value} onClick={() => onPick(c)} />)}
        <input type="color" defaultValue={value || colors[0]} title="Otro color" aria-label="Otro color" onChange={(e) => onPick(e.target.value)} />
      </div>
      <button type="button" className="item" onClick={() => onPick(null)}>{clear}</button>
    </>
  )
}

function Toolbar({ editor, onLinkPage, onComment, onNote }: { editor: TEditor; onNote: () => void; onLinkPage: () => void; onComment: () => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: [1, 2, 3].find((level) => e.isActive('heading', { level })) ?? 0,
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'),
      code: e.isActive('code'), highlight: e.isActive('highlight'), bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'), link: e.isActive('link'), pageLink: e.isActive('pageLink'), table: e.isActive('table'),
      align: ['center', 'right', 'justify'].find((textAlign) => e.isActive({ textAlign })) ?? 'left',
      color: (e.getAttributes('textStyle').color as string) ?? '', marker: (e.getAttributes('highlight').color as string) ?? '',
      font: (e.getAttributes('textStyle').fontFamily as string) ?? '', size: parseInt(e.getAttributes('textStyle').fontSize) || 0,
      comment: e.isActive('comment'), canComment: !!commentTarget(e), columns: e.isActive('columns'), list: e.isActive('listItem'), cell: (e.getAttributes(e.isActive('tableHeader') ? 'tableHeader' : 'tableCell').cellColor as string) ?? '',
      indent: (e.getAttributes(e.isActive('heading') ? 'heading' : 'paragraph').indent as number) ?? 0,
      line: (e.getAttributes(e.isActive('heading') ? 'heading' : 'paragraph').lineHeight as string) ?? '',
      at: e.state.selection.from, undo: e.can().undo(), redo: e.can().redo(),
    }),
  })
  const run = () => editor.chain().focus()
  const B = (label: string, Icon: typeof Bold, fn: () => unknown, on = false, disabled = false) => (
    <button type="button" className="icon" title={label} aria-label={label} aria-pressed={on} disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} onClick={fn}><Icon /></button>
  )
  const setBlock = (attrs: Record<string, unknown>) => run().updateAttributes('paragraph', attrs).updateAttributes('heading', attrs).run()
  const indent = (d: 1 | -1) => {
    if (s.list) { if (d > 0) run().sinkListItem('listItem').run(); else run().liftListItem('listItem').run() }
    else setBlock({ indent: Math.min(8, Math.max(0, s.indent + d)) })
  }
  const clear = () => {
    const c = run()
    for (const m of ['bold', 'italic', 'underline', 'strike', 'code', 'highlight', 'textStyle']) c.unsetMark(m, { extendEmptyMarkRange: true })
    c.updateAttributes('paragraph', { indent: 0, lineHeight: null, textAlign: null }).updateAttributes('heading', { indent: 0, lineHeight: null, textAlign: null }).run()
  }
  // Tamaño real del texto donde está el cursor cuando no se ha elegido uno.
  const natural = () => {
    try { const { node } = editor.view.domAtPos(s.at); return Math.round(parseFloat(getComputedStyle(node instanceof Element ? node : node.parentElement!).fontSize)) } catch { return 17 }
  }
  const size = s.size || natural()
  const resize = (n: number) => { if (n) run().setFontSize(`${Math.min(120, Math.max(8, Math.round(n)))}px`).run() }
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
        <option value={0}>Texto normal</option><option value={1}>Título</option><option value={2}>Subtítulo</option><option value={3}>Título de sección</option>
      </select>
      <select value={s.font} aria-label="Letra" onChange={(e) => (e.target.value ? run().setFontFamily(e.target.value).run() : run().unsetFontFamily().run())}>
        {FONTS.map(([v, l]) => <option key={v} value={v} style={{ fontFamily: v || undefined }}>{l}</option>)}
      </select>
      <span className="size" role="group" aria-label="Tamaño del texto">
        {B('Reducir el texto', Minus, () => resize(size - 1))}
        <input key={size} defaultValue={size} inputMode="numeric" aria-label="Tamaño del texto" onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
          onBlur={(e) => { const n = parseInt(e.target.value); if (n && n !== size) resize(n) }} />
        {B('Ampliar el texto', Plus, () => resize(size + 1))}
      </span>
      <i />
      {B('Negrita', Bold, () => run().toggleBold().run(), s.bold)}
      {B('Cursiva', Italic, () => run().toggleItalic().run(), s.italic)}
      {B('Subrayado', Underline, () => run().toggleUnderline().run(), s.underline)}
      {B('Tachado', Strikethrough, () => run().toggleStrike().run(), s.strike)}
      {B('Código', Code, () => run().toggleCode().run(), s.code)}
      <Menu label="Color del texto" icon={<Baseline color={s.color || undefined} />}>{(close) => <Swatches colors={COLORS} names={NAMES} value={s.color} clear="Color normal"
        onPick={(c) => { if (c) run().setColor(c).run(); else { run().unsetColor().run(); close() } }} />}</Menu>
      <Menu label="Resaltar" icon={<Highlighter />} on={s.highlight}>{(close) => <Swatches colors={MARKERS} names={['Amarillo', 'Verde', 'Azul', 'Rosa', 'Naranja', 'Violeta']} value={s.marker} clear="Quitar resaltado"
        onPick={(c) => { if (c) run().setHighlight({ color: c }).run(); else { run().unsetHighlight().run(); close() } }} />}</Menu>
      {B('Borrar formato', RemoveFormatting, clear)}
      <i />
      {B('Enlazar una página', FileSymlink, () => (s.pageLink ? run().extendMarkRange('pageLink').unsetMark('pageLink').run() : onLinkPage()), s.pageLink)}
      {B('Comentar', MessageSquarePlus, onComment, s.comment, !s.canComment)}
      {B('Nota al pie o fuente', Superscript, onNote)}
      {B('Enlace web', Link2, setLink, s.link)}
      <label className="icon" title="Insertar imagen"><ImagePlus /><input type="file" accept="image/*" multiple hidden aria-label="Insertar imagen"
        onChange={async (e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; await insertImages(editor, f) }} /></label>
      <label className="icon" title="Insertar audio, vídeo o PDF"><Paperclip /><input type="file" accept="audio/*,video/*,application/pdf" multiple hidden aria-label="Insertar audio, vídeo o PDF"
        onChange={async (e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; await insertMedia(editor, f) }} /></label>
      {B('Insertar tabla', Table2, () => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), s.table)}
      <Menu label="Dividir en columnas" icon={<Columns2 />} on={s.columns}>{(close) => ([[2, 'Dos columnas'], [3, 'Tres columnas'], [1, 'Sin columnas']] as const).map(([n, l]) =>
        <button type="button" className="item" key={n} disabled={n === 1 && !s.columns} onClick={() => { setColumns(editor, n); close() }}>{l}</button>)}</Menu>
      {B('Insertar jerarquía', ListTree, () => insertAfter(editor, { type: 'hierarchy', attrs: { tree: newHierarchy() } }))}
      {B('Insertar dibujo con formas y líneas', Shapes, () => insertAfter(editor, { type: 'drawing' }))}
      <i />
      {B('Lista', List, () => run().toggleBulletList().run(), s.bullet)}
      {B('Lista numerada', ListOrdered, () => run().toggleOrderedList().run(), s.ordered)}
      {B('Reducir sangría', IndentDecrease, () => indent(-1), false, !s.list && !s.indent)}
      {B('Aumentar sangría', IndentIncrease, () => indent(1))}
      {B('Cita', Quote, () => run().toggleBlockquote().run(), s.quote)}
      {B('Separador', Minus, () => run().setHorizontalRule().run())}
      <i />
      {B('Alinear a la izquierda', AlignLeft, () => run().setTextAlign('left').run(), s.align === 'left')}
      {B('Centrar', AlignCenter, () => run().setTextAlign('center').run(), s.align === 'center')}
      {B('Alinear a la derecha', AlignRight, () => run().setTextAlign('right').run(), s.align === 'right')}
      {B('Justificar', AlignJustify, () => run().setTextAlign('justify').run(), s.align === 'justify')}
      <Menu label="Interlineado" icon={<Rows3 />} on={!!s.line}>{(close) => [['1.2', 'Sencillo'], ['', 'Normal'], ['2', 'Amplio'], ['2.5', 'Doble']].map(([v, l]) =>
        <button type="button" className="item" key={v} aria-pressed={s.line === v} onClick={() => { setBlock({ lineHeight: v || null }); close() }}>{l}</button>)}</Menu>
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
          <Menu label="Color de la celda" icon={<PaintBucket />} on={!!s.cell}>{(close) => <Swatches colors={COLORS} names={NAMES} value={s.cell} clear="Sin color"
            onPick={(c) => { run().setCellAttribute('cellColor', c).run(); if (!c) close() }} />}</Menu>
          <button type="button" className="btn ghost" onClick={() => run().deleteTable().run()}>Eliminar tabla</button>
        </div>
      )}
    </div>
  )
}
