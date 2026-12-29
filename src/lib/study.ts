import { db, type Card, type Page } from '../db'
import { uid } from './ops'

const DAY = 86_400_000
export type Grade = 0 | 1 | 2 | 3
/** Repetición espaciada: cuanto mejor se recuerda, más tarda en volver. */
export function schedule(c: Pick<Card, 'step' | 'ease'>, grade: Grade, now = Date.now()) {
  const ease = Math.min(3, Math.max(1.3, c.ease + [-0.2, -0.15, 0, 0.1][grade]))
  const step = grade === 0 ? 0 : !c.step ? [0, 1, 1, 4][grade] : Math.max(1, Math.round(c.step * [0, 1.2, ease, ease * 1.3][grade]))
  return { ease, step, due: grade === 0 ? now + 60_000 : now + step * DAY }
}
export const inWords = (c: Pick<Card, 'step' | 'ease'>, g: Grade) => { const { step } = schedule(c, g); return !step ? 'ahora' : step === 1 ? '1 día' : step < 60 ? `${step} días` : `${Math.round(step / 30)} meses` }

export async function addCard(pageId: string, q = '', a = '') {
  const id = uid()
  await db.cards.add({ id, pageId, q, a, due: Date.now(), step: 0, ease: 2.5, createdAt: Date.now() })
  return id
}
/** Preguntas que salen solas de lo que ya está escrito en la página: descripción, época, datos y relaciones. */
export async function suggestCards(p: Page) {
  const title = p.title.trim()
  if (!title) return 0
  const rel = await db.relations.where('from').equals(p.id).toArray(), to = await db.pages.bulkGet(rel.map((r) => r.to)), types = new Map((await db.relationTypes.toArray()).map((t) => [t.id, t.name]))
  const list: [string, string][] = [
    ...(p.subtitle.trim() ? [[`¿Qué o quién es «${title}»?`, p.subtitle.trim()] as [string, string]] : []),
    ...(p.when ? [[`¿De qué época es «${title}»?`, p.when.text] as [string, string]] : []),
    ...p.fields.filter((f) => f.name.trim() && f.value.trim()).map((f): [string, string] => [`${title}: ¿${f.name.trim().toLowerCase()}?`, f.value.trim()]),
    ...rel.flatMap((r, i): [string, string][] => (to[i]?.title && types.has(r.typeId) ? [[`«${title}» ${types.get(r.typeId)}…`, to[i]!.title + (r.description ? `. ${r.description}` : '')]] : [])),
  ]
  const have = new Set((await db.cards.where('pageId').equals(p.id).toArray()).map((c) => c.q))
  const fresh = list.filter(([q]) => !have.has(q))
  for (const [q, a] of fresh) await addCard(p.id, q, a)
  return fresh.length
}
