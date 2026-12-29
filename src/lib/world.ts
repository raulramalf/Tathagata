import type { JSONContent } from '@tiptap/core'
import { COLORS, db, type Place } from '../db'
import { createAlbum, createPage, createRelation, linkPlace, savePlace, saveContent } from './ops'
import { normalize } from './text'
import { parseWhen } from './when'

/** Páginas de muestra de todos los continentes y épocas. Se añaden a una biblioteca ya empezada sin tocar lo que contiene. */
const P = 'ejemplo-'
type Topic = 'arquitectura' | 'civilizaciones' | 'ciencia' | 'artes' | 'historia'
interface Sample { id: string; title: string; sub: string; when: string; topic: Topic; region: string; at: Partial<Place>; facts: [string, string][]; text: string[] }
const spot = (lon: number, lat: number, scale: Place['scale'] = 'edificio'): Partial<Place> => ({ point: [lon, lat], scale })

const TOPICS: Record<Topic, [title: string, color: string]> = {
  arquitectura: ['Arquitectura y monumentos', COLORS[3]], civilizaciones: ['Pueblos e imperios', COLORS[1]], ciencia: ['Ciencia y técnica', COLORS[6]],
  artes: ['Pensamiento y artes', COLORS[5]], historia: ['Hechos históricos', COLORS[2]],
}

/** En `text`, «# » abre un apartado y [[id|texto]] enlaza con otra página. */
const SAMPLES: Sample[] = [
  { id: 'gobekli', title: 'Göbekli Tepe', sub: 'Santuario neolítico en Anatolia', when: '9500 a. C. - 8000 a. C.', topic: 'arquitectura', region: 'Asia', at: spot(38.922, 37.223), facts: [['País actual', 'Turquía'], ['Material', 'Piedra caliza']], text: [
    'Conjunto de recintos de piedra levantado en el sureste de la actual Turquía. Sus pilares en forma de T, algunos de más de cinco metros, están decorados con relieves de animales.',
    '# Por qué importa', 'Es varios milenios anterior a [[stonehenge|Stonehenge]]. Muestra que grupos que aún vivían sobre todo de la caza y la recolección eran capaces de organizar grandes obras colectivas.'] },
  { id: 'stonehenge', title: 'Stonehenge', sub: 'Monumento megalítico del sur de Inglaterra', when: '3000 a. C. - 2000 a. C.', topic: 'arquitectura', region: 'Europa', at: spot(-1.826, 51.179), facts: [['País actual', 'Reino Unido'], ['Material', 'Arenisca y dolerita']], text: [
    'Círculo de grandes piedras construido por fases durante el Neolítico y la Edad del Bronce. Sus piedras menores proceden de Gales, a más de doscientos kilómetros.',
    '# Orientación', 'El eje del monumento se alinea con la salida del sol en el solsticio de verano y su puesta en el de invierno. También fue lugar de enterramiento.'] },
  { id: 'caral', title: 'Caral', sub: 'Una de las ciudades más antiguas de América', when: '3000 a. C. - 1800 a. C.', topic: 'civilizaciones', region: 'América', at: spot(-77.52, -10.893, 'localidad'), facts: [['País actual', 'Perú'], ['Valle', 'Supe']], text: [
    'Ciudad sagrada del valle de Supe, con pirámides escalonadas y plazas circulares hundidas. Fue contemporánea de las primeras dinastías de Egipto.',
    '# Modo de vida', 'Sus habitantes cultivaban algodón, con el que hacían redes de pesca, y lo intercambiaban por pescado de la costa. Se han encontrado flautas de hueso de ave.'] },
  { id: 'mohenjo', title: 'Mohenjo-Daro', sub: 'Gran ciudad de la cultura del valle del Indo', when: '2500 a. C. - 1900 a. C.', topic: 'civilizaciones', region: 'Asia', at: spot(68.138, 27.329, 'localidad'), facts: [['País actual', 'Pakistán'], ['Material', 'Ladrillo cocido']], text: [
    'Ciudad de calles trazadas en cuadrícula, con pozos, desagües cubiertos y un gran baño público. Su escritura sigue sin descifrarse.',
    '# Final', 'Fue abandonada hacia el 1900 a. C. Entre las causas propuestas están los cambios en el clima y en el curso de los ríos.'] },
  { id: 'hammurabi', title: 'Código de Hammurabi', sub: 'Compilación de leyes de Babilonia', when: 'h. 1750 a. C.', topic: 'historia', region: 'Asia', at: spot(44.421, 32.542, 'localidad'), facts: [['Lengua', 'Acadio'], ['Conservado en', 'Museo del Louvre']], text: [
    'Estela de piedra negra con cerca de 280 leyes grabadas en escritura cuneiforme. En lo alto, el rey Hammurabi aparece ante Shamash, dios del sol y de la justicia.',
    '# Contenido', 'Regula el comercio, la familia, la propiedad y los delitos. Las penas cambiaban según la condición social de cada persona.'] },
  { id: 'olmecas', title: 'Cultura olmeca', sub: 'Primera gran cultura de Mesoamérica', when: '1500 a. C. - 400 a. C.', topic: 'civilizaciones', region: 'América', at: { ...spot(-94.04, 18.1, 'localidad') }, facts: [['País actual', 'México'], ['Centros', 'San Lorenzo, La Venta']], text: [
    'Floreció en las tierras húmedas de la costa del golfo de México. Es conocida por sus cabezas colosales de basalto, probables retratos de gobernantes.',
    '# Legado', 'Muchos de sus rasgos, como el juego de pelota o ciertos símbolos religiosos, reaparecen en culturas posteriores como la de [[teotihuacan|Teotihuacan]].'] },
  { id: 'confucio', title: 'Confucio', sub: 'Maestro y pensador chino', when: '551 a. C. - 479 a. C.', topic: 'artes', region: 'Asia', at: spot(116.99, 35.597, 'localidad'), facts: [['Lugar de nacimiento', 'Qufu, estado de Lu'], ['Obra asociada', 'Analectas']], text: [
    'Su enseñanza se centra en la conducta recta, el respeto a la familia y la responsabilidad de quien gobierna. Sus discípulos recogieron sus dichos en las Analectas.',
    '# Influencia', 'Siglos después de su muerte, sus ideas se convirtieron en la base de la formación de los funcionarios chinos y se extendieron por Corea, Japón y Vietnam.'] },
  { id: 'partenon', title: 'Partenón', sub: 'Templo de Atenea en la Acrópolis de Atenas', when: '447 a. C. - 432 a. C.', topic: 'arquitectura', region: 'Europa', at: spot(23.727, 37.971), facts: [['Orden', 'Dórico'], ['Arquitectos', 'Ictino y Calícrates'], ['Material', 'Mármol pentélico']], text: [
    'Construido en tiempos de Pericles, con el escultor Fidias a cargo de la decoración. Albergaba una estatua de Atenea de oro y marfil.',
    '# Otros usos', 'A lo largo de los siglos fue también iglesia y mezquita. En 1687 una explosión de pólvora lo dejó en ruinas.'] },
  { id: 'nazca', title: 'Líneas de Nazca', sub: 'Grandes dibujos trazados en el desierto', when: '500 a. C. - 500 d. C.', topic: 'artes', region: 'América', at: spot(-75.13, -14.739), facts: [['País actual', 'Perú'], ['Técnica', 'Retirada de piedras superficiales']], text: [
    'Cientos de figuras de animales, plantas y formas geométricas, algunas de cientos de metros. Se hicieron apartando las piedras oscuras para dejar a la vista el suelo claro.',
    '# Interpretaciones', 'Se han relacionado con rituales, con el agua y con recorridos ceremoniales. La sequedad del clima ha permitido que se conserven.'] },
  { id: 'terracota', title: 'Guerreros de terracota', sub: 'Ejército funerario del primer emperador de China', when: 'siglo III a. C.', topic: 'artes', region: 'Asia', at: spot(109.273, 34.385), facts: [['Lugar', 'Xi’an'], ['Descubrimiento', '1974']], text: [
    'Miles de figuras de soldados, caballos y carros enterradas junto a la tumba de Qin Shi Huang. Cada rostro presenta rasgos distintos.',
    '# Hallazgo', 'Los encontraron por casualidad unos campesinos que excavaban un pozo. Originalmente estaban pintados de colores vivos.'] },
  { id: 'seda', title: 'Ruta de la Seda', sub: 'Red de caminos entre China y el Mediterráneo', when: '130 a. C. - 1453', topic: 'historia', region: 'Asia', at: { scale: 'territorio', rings: [[[108, 37], [98, 41.5], [88, 45], [76, 44.5], [66, 43], [54, 41], [44, 39], [36, 38], [36, 34], [44, 33], [54, 35], [64, 36], [74, 37], [80, 36], [90, 36], [100, 35], [108, 33]]] }, facts: [['Mercancías', 'Seda, especias, vidrio, papel'], ['Ciudades', 'Samarcanda, Kasgar, Palmira']], text: [
    'Conjunto de rutas terrestres y marítimas por las que circularon mercancías, técnicas y creencias. Por ellas llegó el budismo a China.',
    '# Apogeo', 'Vivió uno de sus mejores momentos bajo el [[mongoles|Imperio mongol]], que hizo más seguros los viajes a través de Asia. La zona dibujada en el mapa es aproximada.'] },
  { id: 'roma', title: 'Imperio romano', sub: 'De Augusto a la caída de Occidente', when: '27 a. C. - 476 d. C.', topic: 'civilizaciones', region: 'Europa', at: spot(12.486, 41.892, 'localidad'), facts: [['Capital', 'Roma'], ['Lengua', 'Latín y griego'], ['Primer emperador', 'Augusto']], text: [
    'En su mayor extensión, a comienzos del siglo II, rodeaba todo el Mediterráneo. Unió sus provincias con calzadas, ciudades y un derecho común.',
    '# Final', 'El último emperador de Occidente fue depuesto en 476. La parte oriental, el Imperio bizantino, continuó hasta 1453.'] },
  { id: 'teotihuacan', title: 'Teotihuacan', sub: 'Metrópoli del centro de México', when: 'siglos I-VII', topic: 'civilizaciones', region: 'América', at: spot(-98.844, 19.692, 'localidad'), facts: [['País actual', 'México'], ['Monumentos', 'Pirámides del Sol y de la Luna']], text: [
    'Llegó a superar los cien mil habitantes. Sus pirámides se ordenan a lo largo de la calzada de los Muertos.',
    '# Nombre', 'Se desconoce cómo la llamaban sus habitantes. El nombre se lo dieron los mexicas siglos después de su abandono.'] },
  { id: 'aksum', title: 'Reino de Aksum', sub: 'Potencia comercial del Cuerno de África', when: '100 - 940', topic: 'civilizaciones', region: 'África', at: spot(38.72, 14.13, 'localidad'), facts: [['Países actuales', 'Etiopía y Eritrea'], ['Escritura', 'Ge’ez']], text: [
    'Controló el comercio del mar Rojo entre el Mediterráneo y la India, y acuñó su propia moneda. En el siglo IV adoptó el cristianismo.',
    '# Estelas', 'Se conservan enormes estelas de piedra que señalaban tumbas. La mayor, hoy caída, medía unos treinta y tres metros.'] },
  { id: 'cordoba', title: 'Mezquita-catedral de Córdoba', sub: 'Obra cumbre del arte andalusí', when: '785 - 988', topic: 'arquitectura', region: 'Europa', at: spot(-4.779, 37.879), facts: [['País actual', 'España'], ['Fundador', 'Abderramán I']], text: [
    'Un bosque de columnas unidas por arcos dobles, rojos y blancos. Se amplió varias veces durante dos siglos.',
    '# Después de 1236', 'Tras la conquista cristiana pasó a ser catedral, y en el siglo XVI se construyó una nave en su interior.'] },
  { id: 'zimbabue', title: 'Gran Zimbabue', sub: 'Capital de piedra del sur de África', when: 'siglos XI-XV', topic: 'arquitectura', region: 'África', at: spot(30.934, -20.267), facts: [['País actual', 'Zimbabue'], ['Pueblo', 'Shona'], ['Técnica', 'Piedra seca, sin argamasa']], text: [
    'Ciudad rodeada de muros curvos de granito que se sostienen sin argamasa. Prosperó con el ganado y el comercio de oro hacia la costa del Índico.',
    '# Contactos lejanos', 'En sus ruinas ha aparecido cerámica china y persa. El país tomó de ella su nombre actual.'] },
  { id: 'angkor', title: 'Angkor Wat', sub: 'Templo del Imperio jemer', when: 'siglo XII', topic: 'arquitectura', region: 'Asia', at: spot(103.867, 13.4125), facts: [['País actual', 'Camboya'], ['Dedicado a', 'Visnú; más tarde, al budismo']], text: [
    'Mandado construir por el rey Suryavarman II. Sus cinco torres representan el monte Meru, centro del universo en la tradición hindú.',
    '# Relieves', 'Sus galerías muestran escenas del Ramayana y del Mahabharata. Su silueta aparece en la bandera de Camboya.'] },
  { id: 'mongoles', title: 'Imperio mongol', sub: 'El mayor imperio de tierras continuas', when: '1206 - 1368', topic: 'civilizaciones', region: 'Asia', at: { scale: 'territorio', countries: ['496'] }, facts: [['Fundador', 'Gengis Kan'], ['Capital', 'Karakórum']], text: [
    'Nació al unificar Gengis Kan las tribus de la estepa. Sus descendientes gobernaron desde China hasta Europa oriental.',
    '# Comunicaciones', 'Un sistema de postas con caballos de relevo permitía enviar mensajes con rapidez. En el mapa solo se señala su núcleo, la actual Mongolia.'] },
  { id: 'maories', title: 'Llegada de los maoríes a Aotearoa', sub: 'Poblamiento polinesio de Nueva Zelanda', when: 'siglo XIII', topic: 'historia', region: 'Oceanía', at: { scale: 'territorio', countries: ['554'] }, facts: [['Origen', 'Polinesia oriental'], ['Embarcación', 'Waka, canoa oceánica']], text: [
    'Navegantes polinesios alcanzaron las islas orientándose por las estrellas, el oleaje y el vuelo de las aves. Fue una de las últimas grandes tierras pobladas por el ser humano.',
    '# Adaptación', 'En un clima más frío que el de sus islas de origen, desarrollaron nuevas formas de cultivo, de vivienda y de talla en madera.'] },
  { id: 'moai', title: 'Moáis de Rapa Nui', sub: 'Estatuas de piedra de la isla de Pascua', when: '1250 - 1500', topic: 'artes', region: 'Oceanía', at: spot(-109.289, -27.122), facts: [['País actual', 'Chile'], ['Material', 'Toba volcánica'], ['Número', 'Cerca de 900']], text: [
    'Representan a antepasados y casi todos miran hacia el interior de la isla, como si protegieran a sus descendientes.',
    '# Cantera', 'La mayoría se tallaron en el volcán Rano Raraku, donde todavía quedan cientos de ellos sin terminar o sin trasladar.'] },
  { id: 'imprenta', title: 'Imprenta de Gutenberg', sub: 'Tipos móviles de metal en Europa', when: 'h. 1450', topic: 'ciencia', region: 'Europa', at: spot(8.274, 49.999, 'localidad'), facts: [['Ciudad', 'Maguncia'], ['Obra célebre', 'Biblia de 42 líneas']], text: [
    'Johannes Gutenberg combinó tipos de metal reutilizables, una tinta adecuada y una prensa. En Asia oriental ya se imprimía desde siglos antes, también con tipos móviles.',
    '# Consecuencias', 'Los libros se abarataron y las ideas circularon mucho más deprisa. Obras como [[quijote|Don Quijote]] llegaron pronto a lectores de muchos países.'] },
  { id: 'machu', title: 'Machu Picchu', sub: 'Ciudadela inca en los Andes', when: 'h. 1450', topic: 'arquitectura', region: 'América', at: spot(-72.545, -13.163), facts: [['País actual', 'Perú'], ['Altitud', 'Unos 2430 m']], text: [
    'Se atribuye al reinado de Pachacútec. Sus muros de piedra encajan con gran precisión y sus terrazas permitían cultivar en la ladera.',
    '# Abandono', 'Quedó deshabitada durante el siglo XVI. Hiram Bingham la dio a conocer internacionalmente en 1911, aunque en la zona no se había olvidado.'] },
  { id: 'gioconda', title: 'La Gioconda', sub: 'Retrato de Leonardo da Vinci', when: '1503 - 1519', topic: 'artes', region: 'Europa', at: spot(11.256, 43.769, 'localidad'), facts: [['Técnica', 'Óleo sobre tabla'], ['Conservada en', 'Museo del Louvre']], text: [
    'Suele identificarse con Lisa Gherardini, vecina de Florencia. Leonardo la conservó consigo y la fue retocando durante años.',
    '# Esfumado', 'Los contornos se difuminan con capas muy finas de pintura, lo que da a la expresión su ambigüedad. El robo de 1911 aumentó su fama.'] },
  { id: 'quijote', title: 'Don Quijote de la Mancha', sub: 'Novela de Miguel de Cervantes', when: '1605 - 1615', topic: 'artes', region: 'Europa', at: spot(-3.2, 39.4, 'territorio'), facts: [['Autor', 'Miguel de Cervantes'], ['Primera parte', '1605'], ['Segunda parte', '1615']], text: [
    'Un hidalgo, trastornado por los libros de caballerías, sale a recorrer el mundo junto a su escudero Sancho Panza.',
    '# Novedad', 'Suele considerarse la primera novela moderna: sus personajes cambian, dialogan y, en la segunda parte, saben que alguien ha escrito sobre ellos.'] },
  { id: 'taj', title: 'Taj Mahal', sub: 'Mausoleo de mármol en Agra', when: '1632 - 1653', topic: 'arquitectura', region: 'Asia', at: spot(78.042, 27.175), facts: [['País actual', 'India'], ['Promotor', 'Sha Jahan'], ['Estilo', 'Mogol']], text: [
    'El emperador Sha Jahan lo mandó construir para su esposa Mumtaz Mahal. Une tradiciones persas, islámicas e indias.',
    '# Decoración', 'El mármol lleva incrustadas piedras semipreciosas que forman flores e inscripciones. Fue contemporáneo del [[potala|Palacio de Potala]].'] },
  { id: 'revolucion', title: 'Revolución francesa', sub: 'Fin del Antiguo Régimen en Francia', when: '1789 - 1799', topic: 'historia', region: 'Europa', at: spot(2.369, 48.853, 'localidad'), facts: [['Inicio', 'Toma de la Bastilla, 14 de julio de 1789'], ['Lema', 'Libertad, igualdad, fraternidad']], text: [
    'La crisis económica y el descontento político llevaron a acabar con los privilegios de la nobleza y el clero.',
    '# Etapas', 'De la monarquía constitucional se pasó a la república, al Terror y al Directorio. Terminó con el golpe de Estado de Napoleón.'] },
  { id: 'curie', title: 'Marie Curie', sub: 'Pionera del estudio de la radiactividad', when: '1867 - 1934', topic: 'ciencia', region: 'Europa', at: spot(21.012, 52.25, 'localidad'), facts: [['Lugar de nacimiento', 'Varsovia'], ['Premios Nobel', 'Física, 1903; Química, 1911']], text: [
    'Descubrió, junto a Pierre Curie, el polonio y el radio. Fue la primera persona en recibir dos premios Nobel.',
    '# Primera Guerra Mundial', 'Organizó unidades móviles de rayos X para atender a los heridos cerca del frente.'] },
  { id: 'panama', title: 'Canal de Panamá', sub: 'Paso entre el Atlántico y el Pacífico', when: '1904 - 1914', topic: 'ciencia', region: 'América', at: spot(-79.68, 9.12), facts: [['Longitud', 'Unos 80 km'], ['Sistema', 'Esclusas']], text: [
    'Las fechas corresponden a la obra dirigida por Estados Unidos, tras un intento francés iniciado en la década de 1880. Las esclusas elevan los barcos hasta el lago Gatún.',
    '# Coste humano', 'Miles de trabajadores murieron por enfermedades y accidentes, muchos de ellos llegados del Caribe. Panamá administra el canal desde el final de 1999.'] },
  { id: 'sidney', title: 'Ópera de Sídney', sub: 'Icono de la arquitectura del siglo XX', when: '1959 - 1973', topic: 'arquitectura', region: 'Oceanía', at: spot(151.215, -33.857), facts: [['País', 'Australia'], ['Arquitecto', 'Jørn Utzon']], text: [
    'Sus cubiertas blancas recuerdan velas o conchas. El arquitecto danés Jørn Utzon ganó el concurso en 1957.',
    '# Construcción', 'La geometría de las cubiertas se resolvió tomando todas ellas de una misma esfera. La obra duró mucho más y costó mucho más de lo previsto.'] },
  { id: 'apolo', title: 'Apolo 11', sub: 'Primer alunizaje tripulado', when: '20 de julio de 1969', topic: 'ciencia', region: 'América', at: spot(-80.604, 28.608), facts: [['Tripulación', 'Armstrong, Aldrin y Collins'], ['Lanzamiento', '16 de julio de 1969']], text: [
    'Neil Armstrong y Buzz Aldrin caminaron sobre la Luna mientras Michael Collins permanecía en órbita.',
    '# Regreso', 'Trajeron más de veinte kilos de muestras lunares. En el mapa se señala el punto de despegue, en Florida.'] },
]
const RELATIONS: [string, string, string, string][] = [
  ['gobekli', 'stonehenge', 'relacionado', 'Grandes recintos de piedra prehistóricos'], ['olmecas', 'teotihuacan', 'influencia', 'Rasgos comunes de Mesoamérica'],
  ['mongoles', 'seda', 'influencia', 'La unidad política favoreció los viajes'], ['roma', 'seda', 'relacionado', 'Roma importaba seda por estas rutas'], ['partenon', 'roma', 'influencia', 'Roma adoptó los órdenes griegos'],
  ['imprenta', 'quijote', 'influencia', 'La imprenta hizo posible su difusión'], ['caral', 'machu', 'relacionado', 'Ciudades andinas separadas por más de tres milenios'], ['maories', 'moai', 'relacionado', 'Pueblos de origen polinesio'],
  ['taj', 'potala', 'relacionado', 'Obras del siglo XVII en Asia'], ['caral', 'antiguoegipto', 'relacionado', 'Civilizaciones contemporáneas'], ['curie', 'apolo', 'relacionado', 'Ciencia del siglo XX'], ['hammurabi', 'revolucion', 'contraste', 'Leyes según el rango frente a igualdad ante la ley'],
]

export const WORLD = SAMPLES.length
export const worldMissing = async () => (await db.pages.bulkGet(SAMPLES.map((s) => P + s.id))).filter((p) => !p).length

function toDoc(text: string[]): JSONContent {
  const inline = (t: string): JSONContent[] => t.split(/(\[\[[^\]]+\]\])/).filter(Boolean).map((x) => {
    const m = x.match(/^\[\[(.+)\|(.+)\]\]$/)
    return m ? { type: 'text', text: m[2], marks: [{ type: 'pageLink', attrs: { pageId: P + m[1] } }] } : { type: 'text', text: x }
  })
  return { type: 'doc', content: text.map((t) => (t.startsWith('# ') ? { type: 'heading', attrs: { level: 2 }, content: inline(t.slice(2)) } : { type: 'paragraph', content: inline(t) })) }
}

export async function loadWorld() {
  await db.transaction('rw', db.tables, async () => {
    const exist = new Set(await db.pages.where('id').startsWith(P).primaryKeys())
    const fresh = SAMPLES.filter((s) => !exist.has(P + s.id))
    const root = `${P}mundo`
    if (!await db.albums.get(root)) await createAlbum({ id: root, title: 'Vuelta al mundo', color: COLORS[0], description: 'Páginas de muestra de todos los continentes, desde el Neolítico hasta el siglo XX.' })
    for (const [t, [title, color]] of Object.entries(TOPICS)) if (!await db.albums.get(P + t)) await createAlbum({ id: P + t, title, color }, root)
    const tags = new Map((await db.tags.toArray()).map((t) => [normalize(t.name), t.id]))
    for (const [i, name] of [...new Set(fresh.map((s) => s.region))].entries()) if (!tags.has(normalize(name))) {
      const id = `${P}region-${normalize(name)}`
      await db.tags.add({ id, name, color: COLORS[i % COLORS.length] })
      tags.set(normalize(name), id)
    }
    for (const s of fresh) await createPage({ id: P + s.id, title: s.title, subtitle: s.sub, color: TOPICS[s.topic][1], when: parseWhen(s.when)!, tagIds: [tags.get(normalize(s.region))!], fields: s.facts.map(([name, value]) => ({ name, value })) }, P + s.topic)
    const known = new Set(await db.pages.toCollection().primaryKeys())
    for (const s of fresh) {
      const doc = toDoc(s.text)
      for (const b of doc.content!) for (const n of b.content!) if (n.marks && !known.has(n.marks[0].attrs!.pageId)) delete n.marks
      await saveContent(P + s.id, doc, false)
      const id = `${P}lugar-${s.id}`
      if (!await db.places.get(id)) await savePlace({ id, name: s.title, description: '', color: TOPICS[s.topic][1], scale: 'localidad', countries: [], rings: [], ...s.at })
      await linkPlace(id, 'page', P + s.id)
    }
    const added = new Set(fresh.map((s) => s.id))
    for (const [from, to, typeId, description] of RELATIONS) if ((added.has(from) || added.has(to)) && known.has(P + from) && known.has(P + to)) await createRelation({ from: P + from, to: P + to, typeId, description })
  })
}
/** Etiquetas de muestra que ya no usa ninguna página. */
export async function cleanTags() {
  for (const id of await db.tags.where('id').startsWith(`${P}region-`).primaryKeys()) if (!await db.pages.where('tagIds').equals(id).count()) await db.tags.delete(id)
}
