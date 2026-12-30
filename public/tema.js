// Aplica el tema y la paleta antes de pintar, para que no haya un destello.
try {
  const d = document.documentElement.dataset, t = localStorage.getItem('tema'), p = localStorage.getItem('paleta')
  if (t) d.theme = t
  if (p) d.palette = p
} catch { /* sin almacenamiento se usa el aspecto normal */ }
