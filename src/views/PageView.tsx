import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Eye, EyeOff, MapPin, Network, Pencil, Plus, Trash2, X } from 'lucide-react'
import { db, type Page, type Relation, type Template } from '../db'
import { albumTree, locations, useAlbums, useImage, usePages, usePlaces, usePlacements, useRelationTypes, useTags, useTemplates } from '../hooks'
import { createRelation, deletePage, linkPlace, place, saveContent, uid, unplace, updatePage } from '../lib/ops'
import { Editor } from '../Editor'
import { Colors, Empty, Field, ImageInput, LiveText, Modal, Picker, TagInput, fail } from '../ui'

export function PageView() {
  const { id = '' } = useParams()
  const data = useLiveQuery(async () => {
    const [page, content] = await Promise.all([db.pages.get(id), db.contents.get(id)])
    return { id, page, content }
  }, [id])
  if (!data || data.id !== id) return null
  if (!data.page || !data.content) return <main className="page"><Empty title="Esta página ya no existe"><Link className="btn" to="/paginas">Ver todas las páginas</Link></Empty></main>
  return <Sheet key={id} page={data.page} doc={data.content.doc} />
}

function Sheet({ page, doc }: { page: Page; doc: import('@tiptap/core').JSONContent }) {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const editing = params.has('editar')
  const [initial] = useState(doc)
  const templates = useTemplates()
  const t = templates.find((x) => x.id === page.templateId) ?? templates[1]
  const cover = useImage(page.coverId)
  const tags = useTags() ?? []
  const up = (c: Partial<Page>) => updatePage(page.id, c)
  const remove = async () => {
    if (!confirm(`¿Eliminar «${page.title || 'Sin título'}» de toda la biblioteca? Se quitará de todos los álbumes, nodos y lugares. No se puede deshacer.`)) return
    await deletePage(page.id)
    nav('/paginas')
  }
  const fields = page.fields.length > 0 && t.fields !== 'oculta' && !editing && (
    <dl className="facts">{page.fields.map((f, i) => <div key={i}><dt>{f.name}</dt><dd>{f.value}</dd></div>)}</dl>
  )
  const side = t.cover === 'lateral' || t.fields === 'lateral'
  return (
    <main className="page sheet-wrap">
      <article className={`sheet w-${t.width} f-${t.font}${side && !editing ? ' has-side' : ''}`} style={{ '--accent': page.color } as React.CSSProperties}>
        <div className="row sheet-actions">
          <button className={editing ? 'btn primary' : 'btn'} onClick={() => setParams(editing ? {} : { editar: '' }, { replace: true })}>{editing ? <><Check />Terminar</> : <><Pencil />Editar</>}</button>
          <Link className="btn" to={`/nodos?foco=${page.id}`}><Network />Ver en nodos</Link>
          <button className="btn ghost danger" onClick={remove}><Trash2 />Eliminar</button>
          {editing && <span className="muted">Los cambios se guardan solos</span>}
        </div>
        {cover && t.cover === 'banda' && <img className="banner" src={cover} alt="" />}
        {editing ? (
          <>
            <LiveText className="title-in" value={page.title} onSave={(title) => up({ title })} placeholder="Título" aria-label="Título" />
            <LiveText className="sub-in" value={page.subtitle} onSave={(subtitle) => up({ subtitle })} placeholder="Subtítulo" aria-label="Subtítulo" />
          </>
        ) : <header><h1>{page.title || 'Sin título'}</h1>{page.subtitle && <p className="sub">{page.subtitle}</p>}</header>}
        {!editing && page.tagIds.length > 0 && <div className="tags">{tags.filter((x) => page.tagIds.includes(x.id)).map((x) => <span key={x.id} className="tag" style={{ '--c': x.color } as React.CSSProperties}>{x.name}</span>)}</div>}
        {side && !editing && <div className="side">{cover && t.cover === 'lateral' && <img src={cover} alt="" />}{t.fields === 'lateral' && fields}</div>}
        {t.fields === 'arriba' && fields}
        <div className={`body cols-${editing ? 1 : t.columns}`}><Editor doc={initial} editable={editing} onSave={(d) => saveContent(page.id, d)} /></div>
      </article>
      <aside className="aside">
        {editing && <Appearance page={page} templates={templates} up={up} />}
        {editing && <section><h2>Etiquetas</h2><TagInput value={page.tagIds} onChange={(tagIds) => up({ tagIds })} /></section>}
        {editing && <Facts page={page} up={up} />}
        <InAlbums page={page} />
        <Relations page={page} />
        <Links page={page} />
        <Places page={page} />
      </aside>
    </main>
  )
}

function Appearance({ page, templates, up }: { page: Page; templates: Template[]; up: (c: Partial<Page>) => unknown }) {
  const [draft, setDraft] = useState<Template | null>(null)
  const current = templates.find((t) => t.id === page.templateId)
  const S = <K extends keyof Template>(key: K, label: string, options: [Template[K], string][]) => (
    <Field label={label}><select value={String(draft![key])} onChange={(e) => setDraft({ ...draft!, [key]: options.find(([v]) => String(v) === e.target.value)![0] })}>
      {options.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}</select></Field>
  )
  return (
    <section>
      <h2>Presentación</h2>
      <Field label="Plantilla"><select value={page.templateId} onChange={(e) => up({ templateId: e.target.value })}>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
      <div className="row">
        <button className="btn" onClick={() => setDraft({ ...(current ?? templates[0]), id: uid(), name: '', builtin: undefined })}><Plus />Crear plantilla</button>
        {current && !current.builtin && <button className="btn" onClick={() => setDraft(current)}>Modificar</button>}
      </div>
      <span className="label">Imagen principal</span><ImageInput value={page.coverId} onChange={(coverId) => up({ coverId })} />
      <span className="label">Color</span><Colors value={page.color} onChange={(color) => up({ color })} />
      {draft && (
        <Modal title="Plantilla personalizada" onClose={() => setDraft(null)}>
          <form className="stack" onSubmit={async (e) => { e.preventDefault(); await db.templates.put({ ...draft, name: draft.name.trim() || 'Mi plantilla' }); up({ templateId: draft.id }); setDraft(null) }}>
            <Field label="Nombre"><input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            {S('cover', 'Imagen principal', [['banda', 'Banda superior'], ['lateral', 'En el lateral'], ['ninguna', 'No mostrar']])}
            {S('columns', 'Columnas de texto', [[1, 'Una'], [2, 'Dos'], [3, 'Tres']])}
            {S('font', 'Letra', [['serif', 'Clásica'], ['sans', 'Moderna']])}
            {S('width', 'Anchura', [['estrecha', 'Estrecha'], ['media', 'Media'], ['ancha', 'Ancha']])}
            {S('fields', 'Datos', [['arriba', 'Sobre el texto'], ['lateral', 'En el lateral'], ['oculta', 'No mostrar']])}
            <div className="row"><button className="btn primary">Guardar plantilla</button>
              {current?.id === draft.id && <button type="button" className="btn ghost danger" onClick={async () => { await db.templates.delete(draft.id); up({ templateId: 'portada' }); setDraft(null) }}>Eliminar</button>}</div>
          </form>
        </Modal>
      )}
    </section>
  )
}

function Facts({ page, up }: { page: Page; up: (c: Partial<Page>) => unknown }) {
  const set = (i: number, c: Partial<Page['fields'][0]>) => up({ fields: page.fields.map((f, j) => (i === j ? { ...f, ...c } : f)) })
  return (
    <section><h2>Datos</h2>
      {page.fields.map((f, i) => (
        <div className="row fact" key={i}>
          <LiveText value={f.name} onSave={(name) => set(i, { name })} placeholder="Dato" aria-label="Nombre del dato" />
          <LiveText value={f.value} onSave={(value) => set(i, { value })} placeholder="Valor" aria-label="Valor del dato" />
          <button className="icon" aria-label="Quitar dato" onClick={() => up({ fields: page.fields.filter((_, j) => j !== i) })}><X /></button>
        </div>
      ))}
      <button className="btn" onClick={() => up({ fields: [...page.fields, { name: '', value: '' }] })}><Plus />Añadir dato</button>
    </section>
  )
}

function InAlbums({ page }: { page: Page }) {
  const [open, setOpen] = useState(false)
  const placements = usePlacements() ?? []
  const where = locations('page', page.id, albumTree(useAlbums() ?? [], placements), placements)
  return (
    <section><h2>Álbumes</h2>
      <ul className="list">{where.map((w) => (
        <li key={w.path.join('/')}><Link className="grow" to={`/albumes/${w.path.join('/')}`}>{w.label}</Link>
          <button className="icon" aria-label={`Quitar de ${w.label}`} title="Quitar de este álbum" onClick={() => unplace(w.albumId, 'page', page.id)}><X /></button></li>
      ))}</ul>
      <button className="btn" onClick={() => setOpen(true)}><Plus />Añadir a un álbum</button>
      {open && <Picker title="Añadir a un álbum" kinds={['album']} exclude={new Set(where.map((w) => w.albumId))} onClose={() => setOpen(false)} onPick={(_k, a) => place(a, 'page', page.id)} />}
    </section>
  )
}

export function RelationForm({ from, to, relation, onClose }: { from: string; to?: string; relation?: Relation; onClose: () => void }) {
  const types = useRelationTypes() ?? []
  const pages = usePages() ?? []
  const [picking, setPicking] = useState(false)
  const [target, setTarget] = useState(relation?.to ?? to ?? '')
  const [source] = useState(relation?.from ?? from)
  const [typeId, setType] = useState(relation?.typeId ?? 'relacionado')
  const [name, setName] = useState('')
  const [directed, setDirected] = useState(true)
  const [color, setColor] = useState('#1f8a70')
  const [description, setDescription] = useState(relation?.description ?? '')
  const title = (id: string) => pages.find((p) => p.id === id)?.title || 'Sin título'
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      if (!target) throw new Error('Elige con qué página se relaciona.')
      let type = typeId
      if (typeId === 'nuevo') {
        if (!name.trim()) throw new Error('Escribe un nombre para la categoría.')
        type = uid()
        await db.relationTypes.add({ id: type, name: name.trim(), directed, color })
      }
      if (relation) await db.relations.update(relation.id, { typeId: type, description })
      else await createRelation({ from: source, to: target, typeId: type, description })
      onClose()
    } catch (err) { fail(err) }
  }
  return (
    <Modal title={relation ? 'Editar relación' : 'Nueva relación'} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <p><strong>{title(source)}</strong></p>
        <Field label="Categoría"><select value={typeId} onChange={(e) => setType(e.target.value)}>
          {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}<option value="nuevo">Crear otra categoría…</option></select></Field>
        {typeId === 'nuevo' && <>
          <Field label="Nombre de la categoría"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <label className="check"><input type="checkbox" checked={directed} onChange={(e) => setDirected(e.target.checked)} />Tiene dirección (se dibuja con flecha)</label>
          <Colors value={color} onChange={setColor} />
        </>}
        <div className="row"><strong className="grow">{target ? title(target) : 'Ninguna página elegida'}</strong>
          {!relation && <button type="button" className="btn" onClick={() => setPicking(true)}>{target ? 'Cambiar' : 'Elegir página'}</button>}</div>
        <Field label="Descripción (opcional)"><textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <div className="row"><button className="btn primary">{relation ? 'Guardar cambios' : 'Crear relación'}</button></div>
      </form>
      {picking && <Picker title="Elegir página" kinds={['page']} exclude={new Set([source])} onClose={() => setPicking(false)} onPick={(_k, id) => setTarget(id)} />}
    </Modal>
  )
}

export function Relations({ page }: { page: Page }) {
  const [form, setForm] = useState<Relation | 'nueva' | null>(null)
  const types = useRelationTypes() ?? []
  const rows = useLiveQuery(async () => {
    const rel = await db.relations.where('from').equals(page.id).or('to').equals(page.id).toArray()
    const others = await db.pages.bulkGet(rel.map((r) => (r.from === page.id ? r.to : r.from)))
    return rel.map((r, i) => ({ r, other: others[i] })).filter((x) => x.other)
  }, [page.id]) ?? []
  return (
    <section><h2>Relaciones</h2>
      <ul className="list">{rows.map(({ r, other }) => {
        const t = types.find((x) => x.id === r.typeId)
        return (
          <li key={r.id}>
            <div className="grow"><small style={{ color: t?.color }}>{t?.directed ? (r.from === page.id ? '→ ' : '← ') : ''}{t?.name}</small>
              <Link to={`/paginas/${other!.id}`}>{other!.title || 'Sin título'}</Link>{r.description && <p className="muted">{r.description}</p>}</div>
            <button className="icon" aria-pressed={r.visible} aria-label={r.visible ? 'Ocultar en nodos' : 'Mostrar en nodos'} title={r.visible ? 'Se muestra en nodos' : 'Oculta en nodos'} onClick={() => db.relations.update(r.id, { visible: !r.visible })}>{r.visible ? <Eye /> : <EyeOff />}</button>
            <button className="icon" aria-label="Editar relación" onClick={() => setForm(r)}><Pencil /></button>
            <button className="icon" aria-label="Eliminar relación" onClick={() => confirm('¿Eliminar esta relación? Las páginas se conservan.') && db.relations.delete(r.id)}><X /></button>
          </li>
        )
      })}</ul>
      <button className="btn" onClick={() => setForm('nueva')}><Plus />Añadir relación</button>
      {form && <RelationForm from={page.id} relation={form === 'nueva' ? undefined : form} onClose={() => setForm(null)} />}
    </section>
  )
}

function Links({ page }: { page: Page }) {
  const data = useLiveQuery(async () => {
    const out = await db.links.where('from').equals(page.id).toArray()
    const back = await db.links.where('to').equals(page.id).toArray()
    return { out, outP: await db.pages.bulkGet(out.map((l) => l.to)), backP: await db.pages.bulkGet(back.map((l) => l.from)) }
  }, [page.id])
  if (!data || (!data.out.length && !data.backP.length)) return null
  return (
    <section>
      {data.out.length > 0 && <><h2>Enlaces en el texto</h2>
        <ul className="list">{data.out.map((l, i) => data.outP[i] && (
          <li key={l.id}><Link className="grow" to={`/paginas/${l.to}`}>{data.outP[i]!.title || 'Sin título'}</Link>
            <button className="icon" aria-pressed={l.visible} aria-label={l.visible ? 'Ocultar en nodos' : 'Mostrar en nodos'} title={l.visible ? 'Se muestra en nodos' : 'Oculto en nodos'} onClick={() => db.links.update(l.id, { visible: !l.visible })}>{l.visible ? <Eye /> : <EyeOff />}</button></li>
        ))}</ul></>}
      {data.backP.length > 0 && <><h2>Enlazada desde</h2>
        <ul className="list">{data.backP.map((p) => p && <li key={p.id}><Link className="grow" to={`/paginas/${p.id}`}>{p.title || 'Sin título'}</Link></li>)}</ul></>}
    </section>
  )
}

function Places({ page }: { page: Page }) {
  const places = usePlaces() ?? []
  const refs = useLiveQuery(() => db.placeRefs.where('[kind+refId]').equals(['page', page.id]).toArray(), [page.id]) ?? []
  const has = new Set(refs.map((r) => r.placeId))
  return (
    <section><h2>Lugares</h2>
      <ul className="list">{places.filter((p) => has.has(p.id)).map((p) => (
        <li key={p.id}><Link className="grow" to={`/mapa?lugar=${p.id}`}><MapPin color={p.color} />{p.name}</Link>
          <button className="icon" aria-label={`Quitar ${p.name}`} onClick={() => db.placeRefs.delete(refs.find((r) => r.placeId === p.id)!.id)}><X /></button></li>
      ))}</ul>
      {places.length > has.size ? (
        <select value="" aria-label="Asociar un lugar" onChange={(e) => e.target.value && linkPlace(e.target.value, 'page', page.id)}>
          <option value="">Asociar un lugar…</option>{places.filter((p) => !has.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      ) : !places.length && <p className="muted">Crea lugares en el <Link to="/mapa">mapa</Link> para asociarlos aquí.</p>}
    </section>
  )
}
