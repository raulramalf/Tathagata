export const PALETTES = [['azul', 'Azul'], ['granate', 'Granate'], ['terracota', 'Terracota'], ['ocre', 'Ocre'], ['bosque', 'Bosque'], ['turquesa', 'Turquesa'],
  ['violeta', 'Violeta'], ['rosa', 'Rosa'], ['grafito', 'Grafito'], ['pergamino', 'Pergamino'], ['contraste', 'Alto contraste']] as const

/** El tema y la paleta son de cada dispositivo. public/tema.js los aplica al arrancar. */
export function setLook(key: 'tema' | 'paleta', value: string) {
  const d = document.documentElement.dataset, name = key === 'tema' ? 'theme' : 'palette'
  if (value) { localStorage.setItem(key, value); d[name] = value } else { localStorage.removeItem(key); delete d[name] }
}
