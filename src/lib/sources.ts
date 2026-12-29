import type { Source } from '../db'

export const SOURCE_TYPES: Record<Source['type'], string> = { libro: 'Libro', articulo: 'Artículo', web: 'Página web', otro: 'Otro' }
/** Cita legible: Autor (año). Título. Editorial. */
export const citation = (s: Pick<Source, 'title' | 'authors' | 'year' | 'publisher'>) =>
  [[s.authors, s.year && `(${s.year})`].filter(Boolean).join(' '), s.title || 'Fuente sin título', s.publisher].map((x) => x.trim().replace(/\.$/, '')).filter(Boolean).join('. ')
