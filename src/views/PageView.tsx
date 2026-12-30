import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import type { JSONContent } from '@tiptap/core'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarDays, Eye, EyeOff, FolderTree, History as Clock, ImagePlus, Layers, Link2, ListPlus, MapPin, Palette, Pencil, Plus, Presentation, Printer, Tag, Trash2, Volume2, Waypoints, X, type LucideIcon } from 'lucide-react'
import { db, type Page, type Relation, type Template } from '../db'
import { albumTree, locations, useAlbums, useImage, usePageTypes, usePages, usePlaces, usePlacements, useRelationTypes, useTags, useTemplates } from '../hooks'
import { createRelation, deletePage, linkPlace, place, saveContent, setFav, typePages, uid, unplace, updatePage } from '../lib/ops'
import { storeImage } from '../lib/ops'
import { plainText, usedImages } from '../lib/text'
import { Editor } from '../Editor'
import { ago } from './Home'
import { History } from '../History'
import { ReadAloud, canSpeak } from '../ReadAloud'
import { ignoreMention, linkIn, pending, type Named } from '../lib/mentions'
import { PageCards } from './Study'
import { WhenInput } from './Timeline'
import { Colors, Empty, FavButton, Field, ImageInput, LiveText, Modal, Picker, Side, StatePick, TagInput, fail } from '../ui'

export function PageView() {
  const { id = '' } = useParams()
  const data = useLiveQuery(async () => {
    const [page, content] = await Promise.all([db.pages.get(id), db.contents.get(id)])
    return { id, page, content }
  }, [id])
  // Si el contenido cambia por fuera del editor (otra versión, otro dispositivo), se vuelve a abrir.
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    const f = (e: Event) => { if ((e as CustomEvent).detail === id) setTurn((n) => n + 1) }
    addEventListener('pagina-cambiada', f)
    return () => removeEventListener('pagina-cambiada', f)
  }, [id])
  const [fresh, setFresh] = useState<{ turn: number; doc: JSONContent }>()
  useEffect(() => { if (turn) db.contents.get(id).then((c) => c && setFresh({ turn, doc: c.doc })) }, [turn])
  if (!data || data.id !== id) return null
  if (!data.page || !data.content) return <main className="page"><Empty title="Esta página ya no existe"><Link className="btn" to="/paginas">Ver todas las páginas</Link></Empty></main>
  return <Sheet key={`${id}${fresh?.turn ?? 0}`} page={data.page} doc={data.content.doc} first={fresh?.doc} />
}

function Sheet({ page, doc, first }: { page: Page; doc: JSONContent; first?: JSONContent }) {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const editing = params.has('editar')
  const [initial] = useState(first ?? doc)
  const [past, setPast] = useState(false), [voice, setVoice] = useState(false)
  const [bar, setBar] = useState<HTMLDivElement | null>(null)
  const wide = useMedia('(min-width: 1101px)'), roomy = useMedia('(min-width: 701px)')
  const article = useRef<HTMLElement>(null)
  const templates = useTemplates()
  const t = templates.find((x) => x.id === page.templateId) ?? templates[0]
  const cover = useImage(page.coverId)
  const up = (c: Partial<Page>) => updatePage(page.id, c)
  const edit = (on: boolean) => setParams(on ? { editar: '' } : {}, { replace: true })
  useEffect(() => { document.title = `${page.title || 'Sin título'} - Tathagata`; return () => { document.title = 'Tathagata' } }, [page.title])
  const remove = async () => {
    if (!confirm(`¿Eliminar «${page.title || 'Sin título'}» de toda la biblioteca? Podrás recuperarla desde la papelera durante 30 días.`)) return
    await deletePage(page.id)
    nav('/paginas')
  }
  const data = [...(page.when ? [{ name: 'Época', value: page.when.text }] : []), ...page.fields.filter((f) => f.value.trim())]
  const list = data.length > 0 && <dl className="facts">{data.map((f, i) => <div key={i}><dt>{f.name}</dt><dd>{f.value}</dd></div>)}</dl>
  const notes = page.notes?.trim() && <div className="notes">{page.notes.trim().split(/\n\s*\n/).map((x, i) => <p key={i}>{x}</p>)}</div>
  const facts = (list || notes) && <>{list}{notes}</>
  const sideCover = t.cover === 'lateral' && cover, sideFacts = t.fields === 'lateral' && facts
  const headings = headingsOf(doc)
  const goTo = (i: number) => article.current?.querySelectorAll('.prose > :is(h1, h2, h3)')[i]?.scrollIntoView({ behavior: 'smooth' })
  const toc = headings.length > 1 && <ol className="toc">{headings.map((x, i) => <li key={i} className={`l${x.level}`}><button onClick={() => goTo(i)}>{x.text}</button></li>)}</ol>
  const tabs = (
    <div className={editing ? 'tabs' : `tabs w-${t.width}`}>
      <div className="seg" role="group" aria-label="Modo"><button className={editing ? '' : 'on'} aria-pressed={!editing} onClick={() => edit(false)}>Leer</button>
      <button className={editing ? 'on' : ''} aria-pressed={editing} onClick={() => edit(true)}>Editar</button></div>
      <StatePick page={page} />
      {canSpeak() && <button className="btn ghost listen" aria-pressed={voice} title="Escuchar la página" onClick={() => setVoice(!voice)}><Volume2 /><span>Escuchar</span></button>}
      <i />
      <FavButton on={!!page.fav} onChange={(on) => setFav('page', page.id, on)} />
      <Link className="btn ghost" to={`/presentar/pagina/${page.id}`} title="Presentar a pantalla completa" aria-label="Presentar"><Presentation /></Link>
      <Link className="btn ghost" to={`/imprimir/pagina/${page.id}`} title="Imprimir o guardar en PDF" aria-label="Imprimir o guardar en PDF"><Printer /></Link>
      <button className="btn ghost" title="Versiones anteriores" aria-label="Versiones anteriores" onClick={() => setPast(true)}><Clock /></button>
      <Link className="btn ghost" to={`/nodos?foco=${page.id}`} title="Ver sus conexiones"><Waypoints /><span>Conexiones</span></Link>
      <button className="btn ghost" onClick={remove} title="Eliminar página" aria-label="Eliminar página"><Trash2 /></button>
    </div>
  )
  // A la altura del título; en el móvil, debajo de él.
  const box = (sideCover || sideFacts || (editing && t.cover === 'lateral')) && <aside className={t.aside === 'limpia' ? 'infobox clean' : 'infobox'}>{t.aside !== 'limpia' && <h2>{page.title || 'Sin título'}</h2>}{editing && t.cover === 'lateral' ? <CoverInput page={page} url={cover} up={up} /> : sideCover && <img src={sideCover} alt="" />}{sideFacts}</aside>
  return (
    <main className={editing ? 'page desk-on' : 'page'}>
      {toc && <Side><nav aria-label="Contenido"><h2>Contenido</h2><button className="toc-top" onClick={() => article.current?.scrollIntoView({ behavior: 'smooth' })}>Inicio</button>{toc}</nav></Side>}
      <div className="bar" ref={setBar} />
      {tabs}
      {editing && !wide && <Kit page={page} templates={templates} up={up} />}
      <div className={editing && wide ? 'desk' : undefined}>
      <article ref={article} className={`sheet w-${t.width} f-${t.font}`} style={{ '--accent': page.color } as React.CSSProperties}>
        {roomy && box}
        {editing ? <div className="titling">
          <LiveText className="title-in" value={page.title} onSave={(title) => up({ title })} placeholder="Título de la página" aria-label="Título" />
          <LiveText className="sub-in" value={page.subtitle} onSave={(subtitle) => up({ subtitle })} placeholder="Descripción breve (opcional)" aria-label="Descripción breve" />
        </div> : <><h1>{page.title || 'Sin título'}</h1>{page.subtitle && <p className="sub">{page.subtitle}</p>}</>}
        {voice && <ReadAloud title={page.title} doc={doc} onClose={() => setVoice(false)} />}
        {t.cover === 'banda' && (editing ? <CoverInput page={page} url={cover} up={up} className="banner" /> : cover && <img className="banner" src={cover} alt="" />)}
        {!roomy && box}
        {t.fields === 'arriba' && facts}
        {!editing && toc && <details className="toc-inline"><summary>Contenido</summary>{toc}</details>}
        {!editing && !page.excerpt && !usedImages(doc).length && <p className="hint">Esta página todavía no tiene texto. <button className="link" onClick={() => edit(true)}>Empezar a escribir</button></p>}
        <LinkPreview>
          <div className={`body cols-${editing ? 1 : t.columns}`}><Editor doc={initial} editable={editing} bar={bar} onEdit={() => edit(true)} onSave={(d) => saveContent(page.id, d)} /></div>
        </LinkPreview>
        {!editing && <Footer page={page} />}
      </article>
      {editing && wide && <Kit page={page} templates={templates} up={up} side />}
      </div>
      {past && <History page={page} onClose={() => setPast(false)} onRestore={() => { setPast(false); dispatchEvent(new CustomEvent('pagina-cambiada', { detail: page.id })) }} />}
    </main>
  )
}

/** Todo lo que acompaña al texto: a la derecha o, si no cabe, encima del título. Se abre un apartado cada vez. */
function Kit({ page, templates, up, side }: { side?: boolean; page: Page; templates: Template[]; up: (c: Partial<Page>) => unknown }) {
  const [open, setOpen] = useState('')
  const placements = usePlacements() ?? []
  const n = useLiveQuery(async () => ({
    rel: await db.relations.where('from').equals(page.id).or('to').equals(page.id).count(),
    places: await db.placeRefs.where('[kind+refId]').equals(['page', page.id]).count(),
    cards: await db.cards.where('pageId').equals(page.id).count(),
  }), [page.id])
  const parts: [string, LucideIcon, number, () => ReactNode][] = [
    ['Álbumes', FolderTree, placements.filter((x) => x.kind === 'page' && x.refId === page.id).length, () => <InAlbums page={page} />],
    ['Etiquetas', Tag, page.tagIds.length, () => <section><h2>Etiquetas</h2><TagInput value={page.tagIds} onChange={(tagIds) => up({ tagIds })} /></section>],
    ['Época', CalendarDays, page.when ? 1 : 0, () => <section><h2>Época</h2><WhenInput value={page.when} onChange={(when) => up({ when })} /></section>],
    ['Datos', ListPlus, page.fields.filter((x) => x.value.trim()).length, () => <Facts page={page} up={up} />],
    ['Relaciones', Waypoints, n?.rel ?? 0, () => <><Relations page={page} /><Links page={page} /></>],
    ['Lugares', MapPin, n?.places ?? 0, () => <Places page={page} />],
    ['Repaso', Layers, n?.cards ?? 0, () => <PageCards page={page} />],
    ['Presentación', Palette, 0, () => <Appearance page={page} templates={templates} up={up} />],
  ]
  const part = parts.find(([name]) => name === open)
  const panel = part && <div className="kit-panel" key={open}>{part[3]()}{!side && <button className="icon close" aria-label={`Cerrar ${open}`} onClick={() => setOpen('')}><X /></button>}</div>
  return (
    <div className={side ? 'kit side' : 'kit'} role="group" aria-label="Datos de la página">
      <div className="kit-tabs">{parts.map(([name, Icon, count]) => <Fragment key={name}>
        <button aria-expanded={open === name} onClick={() => setOpen(open === name ? '' : name)}><Icon />{name}{count > 0 && <b>{count}</b>}</button>
        {side && open === name && panel}</Fragment>)}</div>
      {!side && panel}
    </div>
  )
}

/** Al editar, la imagen ocupa el mismo sitio y tamaño que al leer; al pulsarla se cambia. */
function CoverInput({ page, url, up, className }: { page: Page; url?: string; up: (c: Partial<Page>) => unknown; className?: string }) {
  return (
    <div className={url ? 'cover-in' : 'cover-in none'}>
      <label title={page.coverId ? 'Cambiar la imagen de la página' : 'Añadir la imagen de la página'}>
        {url ? <img className={className} src={url} alt="Imagen de la página" /> : <><ImagePlus /><span>Añadir imagen</span></>}
        <input type="file" accept="image/*" aria-label="Imagen principal" onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) try { up({ coverId: await storeImage(f) }) } catch (err) { fail(err) }
        }} />
        {url && <span className="change"><Pencil />Cambiar</span>}
      </label>
      {page.coverId && <button className="icon" aria-label="Quitar la imagen" title="Quitar la imagen" onClick={() => up({ coverId: undefined })}><X /></button>}
    </div>
  )
}

function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches)
  useEffect(() => { const m = matchMedia(query), f = () => setOn(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [query])
  return on
}

function headingsOf(doc: JSONContent) {
  return (doc.content ?? []).filter((n) => n.type === 'heading').map((n) => ({ level: n.attrs?.level ?? 1, text: plainText(n) || 'Sin título' }))
}

/** Pie de lectura: véase también, lugares, qué enlaza aquí, álbumes y etiquetas. */
function Footer({ page }: { page: Page }) {
  const kind = usePageTypes().find((x) => x.id === page.typeId)
  const types = useRelationTypes() ?? [], tags = useTags() ?? [], places = usePlaces() ?? [], placements = usePlacements() ?? []
  const where = locations('page', page.id, albumTree(useAlbums() ?? [], placements), placements)
  const data = useLiveQuery(async () => {
    const rel = await db.relations.where('from').equals(page.id).or('to').equals(page.id).toArray()
    const back = await db.links.where('to').equals(page.id).toArray()
    const refs = await db.placeRefs.where('[kind+refId]').equals(['page', page.id]).toArray()
    return { rel, others: await db.pages.bulkGet(rel.map((r) => (r.from === page.id ? r.to : r.from))), back: await db.pages.bulkGet(back.map((l) => l.from)), refs }
  }, [page.id])
  if (!data) return null
  const here = places.filter((p) => data.refs.some((r) => r.placeId === p.id)), mine = tags.filter((x) => page.tagIds.includes(x.id))
  const link = (p: Page) => <Link to={`/paginas/${p.id}`}>{p.title || 'Sin título'}</Link>
  const self = page.title || 'Sin título'
  return (
    <footer className="foot">
      <Mentions page={page} />
      {data.rel.length > 0 && <section><h2>Véase también</h2><ul className="bullets">{data.rel.map((r, i) => {
        const o = data.others[i], name = types.find((x) => x.id === r.typeId)?.name
        return o && <li key={r.id}>{link(o)} <span className="muted">({r.from === page.id ? `${self}: ${name}` : `${name} ${self}`})</span>{r.description && `. ${r.description}`}</li>
      })}</ul></section>}
      {here.length > 0 && <section><h2>En el mapa</h2><ul className="bullets">{here.map((p) => <li key={p.id}><Link to={`/mapa?lugar=${p.id}`}>{p.name}</Link></li>)}</ul></section>}
      {data.back.some(Boolean) && <section><h2>Lo que enlaza aquí</h2><p>{data.back.filter((p) => !!p).map((p, i) => <span key={p.id}>{i > 0 && ' · '}{link(p)}</span>)}</p></section>}
      {(where.length > 0 || mine.length > 0 || kind) && <div className="catbox">
        {kind && <p><span>Tipo</span><Link to={`/paginas?tipo=${kind.id}`}>{kind.name}</Link></p>}
        {where.length > 0 && <p><span>Álbumes</span>{where.map((w) => <Link key={w.path.join('/')} to={`/albumes/${w.path.join('/')}`}>{w.label}</Link>)}</p>}
        {mine.length > 0 && <p><span>Etiquetas</span>{mine.map((x) => <Link key={x.id} to={`/paginas?etiqueta=${x.id}`}>{x.name}</Link>)}</p>}
      </div>}
      <p className="muted small">Última edición: {ago(page.updatedAt)}.</p>
    </footer>
  )
}

/** Páginas nombradas en el texto sin enlace, aquí y en las demás. */
function Mentions({ page }: { page: Page }) {
  const [found, setFound] = useState<Awaited<ReturnType<typeof pending>>>(), [busy, setBusy] = useState(false)
  const load = () => pending(page.id).then(setFound)
  useEffect(() => { let live = true; const t = setTimeout(() => pending(page.id).then((r) => live && setFound(r)), 250); return () => { live = false; clearTimeout(t) } }, [page.id, page.title, page.updatedAt])
  if (!found || (!found.here.length && !found.there.length)) return null
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); await load() } catch (e) { fail(e) } finally { setBusy(false) } }
  const self: Named = { id: page.id, title: page.title }
  const rows = (list: Named[], link: (x: Named) => Promise<unknown>, skip: (x: Named) => Promise<unknown>) => <ul className="list">{list.slice(0, 12).map((x) => <li key={x.id}><Link className="grow" to={`/paginas/${x.id}`}>{x.title || 'Sin título'}</Link>
    <button className="btn act" disabled={busy} aria-label={`Enlazar ${x.title}`} onClick={() => run(() => link(x))}><Link2 />Enlazar</button><button className="icon" disabled={busy} aria-label={`No volver a avisar de ${x.title}`} title="No volver a avisar" onClick={() => run(() => skip(x))}><X /></button></li>)}</ul>
  return (
    <section className="mentions"><h2>Menciones sin enlazar</h2>
      {found.here.length > 0 && <><p className="muted">Este texto nombra páginas que ya tienes{found.here.length > 12 ? ` (${found.here.length}; se muestran 12)` : ''}:</p>{rows(found.here, (x) => linkIn(page.id, [x]), (x) => ignoreMention(page.id, x.id))}
        {found.here.length > 1 && <button className="btn" disabled={busy} onClick={() => run(() => linkIn(page.id, found.here))}><Link2 />Enlazar todas ({found.here.length})</button>}</>}
      {found.there.length > 0 && <><p className="muted">Estas páginas nombran «{page.title}» sin enlazarla{found.there.length > 12 ? ` (${found.there.length}; se muestran 12)` : ''}:</p>{rows(found.there, (x) => linkIn(x.id, [self]), (x) => ignoreMention(x.id, page.id))}</>}
    </section>
  )
}

/** Vista previa al pasar el ratón por un enlace a otra página. */
function LinkPreview({ children }: { children: React.ReactNode }) {
  const [card, setCard] = useState<{ page: Page; x: number; y: number; up: boolean } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const cover = useImage(card?.page.coverId)
  useEffect(() => () => clearTimeout(timer.current), [])
  const over = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest?.<HTMLElement>('a[data-page-id]')
    clearTimeout(timer.current)
    if (!a || !matchMedia('(hover: hover)').matches) return setCard(null)
    timer.current = setTimeout(async () => {
      const page = await db.pages.get(a.dataset.pageId!)
      if (!page || !a.isConnected) return
      const r = a.getBoundingClientRect(), up = r.bottom > innerHeight - 260
      setCard({ page, up, x: Math.max(8, Math.min(r.left, innerWidth - 356)), y: up ? innerHeight - r.top + 6 : r.bottom + 6 })
    }, 300)
  }
  return (
    <div onMouseOver={over} onMouseLeave={() => { clearTimeout(timer.current); setCard(null) }} onClick={() => { clearTimeout(timer.current); setCard(null) }}>
      {children}
      {card && <div className="preview" style={{ left: card.x, [card.up ? 'bottom' : 'top']: card.y }}><div><strong>{card.page.title || 'Sin título'}</strong><p>{card.page.subtitle || card.page.excerpt || 'Esta página todavía no tiene texto.'}</p></div>{cover && <img src={cover} alt="" />}</div>}
    </div>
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
        <button className="btn" onClick={() => setDraft({ aside: 'caja', ...(current ?? templates[0]), id: uid(), name: '', builtin: undefined })}><Plus />Crear plantilla</button>
        {current && !current.builtin && <button className="btn" onClick={() => setDraft({ aside: 'caja', ...current })}>Modificar</button>}
      </div>
      <span className="label">Imagen principal</span><ImageInput value={page.coverId} onChange={(coverId) => up({ coverId })} />
      <span className="label">Color</span><Colors value={page.color} onChange={(color) => up({ color })} />
      {draft && (
        <Modal title="Plantilla personalizada" onClose={() => setDraft(null)}>
          <form className="stack" onSubmit={async (e) => { e.preventDefault(); await db.templates.put({ ...draft, name: draft.name.trim() || 'Mi plantilla' }); up({ templateId: draft.id }); setDraft(null) }}>
            <Field label="Nombre"><input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            {S('cover', 'Imagen principal', [['banda', 'Banda superior'], ['lateral', 'En el lateral'], ['ninguna', 'No mostrar']])}
            {S('columns', 'Columnas de texto', [[1, 'Una'], [2, 'Dos'], [3, 'Tres']])}
            {S('font', 'Letra', [['serif', 'Clásica'], ['elegante', 'Elegante'], ['sans', 'Moderna']])}
            {S('width', 'Anchura', [['estrecha', 'Estrecha'], ['media', 'Media'], ['ancha', 'Ancha']])}
            {S('fields', 'Datos', [['arriba', 'Sobre el texto'], ['lateral', 'En el lateral'], ['oculta', 'No mostrar']])}
            {S('aside', 'Lateral', [['caja', 'En un recuadro'], ['limpia', 'Sin recuadro']])}
            <div className="row"><button className="btn primary">Guardar plantilla</button>
              {current?.id === draft.id && <button type="button" className="btn ghost danger" onClick={async () => { await db.templates.delete(draft.id); up({ templateId: 'enciclopedia' }); setDraft(null) }}>Eliminar</button>}</div>
          </form>
        </Modal>
      )}
    </section>
  )
}

function Facts({ page, up }: { page: Page; up: (c: Partial<Page>) => unknown }) {
  const types = usePageTypes()
  const set = (i: number, c: Partial<Page['fields'][0]>) => up({ fields: page.fields.map((f, j) => (i === j ? { ...f, ...c } : f)) })
  return (
    <section><h2>Datos</h2>
      <Field label="Tipo de página"><select value={page.typeId ?? ''} onChange={(e) => typePages([page.id], e.target.value || undefined, types)}><option value="">Sin tipo</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
      {page.typeId && <p className="muted small">Los datos que dejes vacíos no se muestran. <Link to="/ajustes">Cambiar los tipos</Link></p>}
      {page.fields.map((f, i) => (
        <div className="row fact" key={i}>
          <LiveText value={f.name} onSave={(name) => set(i, { name })} placeholder="Dato" aria-label="Nombre del dato" />
          <LiveText value={f.value} onSave={(value) => set(i, { value })} placeholder="Valor" aria-label="Valor del dato" />
          <button className="icon" aria-label="Quitar dato" onClick={() => up({ fields: page.fields.filter((_, j) => j !== i) })}><X /></button>
        </div>
      ))}
      <button className="btn" onClick={() => up({ fields: [...page.fields, { name: '', value: '' }] })}><Plus />Añadir dato</button>
      <Field label="Notas al margen (una línea en blanco las separa)"><LiveText area value={page.notes ?? ''} onSave={(notes) => up({ notes })} aria-label="Notas al margen" /></Field>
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
