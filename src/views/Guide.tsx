import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FileText, FolderTree, GalleryHorizontalEnd, Globe, History, PencilLine, ShieldCheck, Sparkles, Waypoints, FileDown, Share2, CircleHelp, type LucideIcon } from 'lucide-react'
import { Empty, Side } from '../ui'
import { normalize } from '../lib/text'

/** Contenido de la guía. En los textos, **…** marca el nombre de un botón o apartado de la aplicación. */
interface Topic { id: string; title: string; icon: LucideIcon; intro: string; go?: [to: string, label: string]; items: [question: string, steps: string[], note?: string][] }
const TOPICS: Topic[] = [
  { id: 'empezar', title: 'Primeros pasos', icon: Sparkles, intro: 'La idea básica: escribes páginas y luego las miras por temas, por conexiones, en el mapa o en el tiempo. Siempre son las mismas páginas.', go: ['/', 'Ir a la portada'], items: [
    ['Crear mi primera página', ['Pulsa **Crear página**, arriba a la derecha.', 'Escribe el título y el texto. Se guarda solo.', 'Pulsa **Leer** para ver cómo queda.']],
    ['Apuntar una idea deprisa', ['Pulsa el icono de la nota, arriba, o la tecla N.', 'Escribe y pulsa **Guardar nota**.', 'Cuando quieras, entra en **Notas rápidas** y conviértela en página o añádela a una.']],
    ['Probar con ejemplos', ['Entra en **Ajustes**, la rueda dentada.', 'Pulsa **Añadir páginas** en «Páginas de todo el mundo».', 'Míralas en **Mapa**, **Nodos** y **Tiempo**.'], 'Desde Ajustes también puedes quitar todos los ejemplos. Se borran incluso los que hayas editado.'],
    ['Encontrar algo', ['Escribe en el buscador de arriba. Busca en títulos, textos, álbumes y lugares.', 'Elige un resultado, o **Ver todas las páginas** para combinar la búsqueda con filtros.'], 'En el teclado, Ctrl+K (⌘K en Mac) o la tecla / te llevan al buscador.'],
    ['Instalarla como aplicación', ['Entra en **Instalar**, en Herramientas.', 'Elige tu dispositivo: Windows, Mac, iPad o Android.', 'Sigue los pasos.'], 'Salvo en Android, la aplicación instalada tiene su propia biblioteca: ahí mismo se explica cómo pasar la tuya.'],
  ] },
  { id: 'paginas', title: 'Páginas', icon: FileText, intro: 'Cada página guarda un tema: texto, imágenes, datos y época.', go: ['/paginas', 'Ir a Páginas'], items: [
    ['Marcar una página como completada', ['Abre la página.', 'Pulsa **Pendiente**, junto a Leer y Editar, y elige **En proceso** o **Completada**.'], 'Todas empiezan pendientes. La portada y cada álbum muestran cuántas llevas.'],
    ['Ponerme un objetivo semanal', ['En la portada, abre **Tu avance por semanas**.', 'Elige cuántas páginas quieres completar cada semana.'], 'Cuenta las que marques como completadas a partir de ahora. El objetivo es de este dispositivo.'],
    ['Usar un tipo: persona, lugar, libro…', ['Pulsa **Editar** y abre **Datos**.', 'Elige el **Tipo de página**. Aparecen sus datos para que los rellenes.'], 'Los que dejes vacíos no se muestran. En **Ajustes** cambias los tipos o creas los tuyos.'],
    ['Comparar páginas en una tabla', ['En **Páginas**, pulsa el icono de la tabla.', 'Pulsa el título de una columna para ordenar.', 'Con **Elegir columnas** decides qué datos salen.']],
    ['Cambiar varias páginas a la vez', ['En **Páginas**, pulsa **Seleccionar** y marca las que quieras.', 'Elige qué hacer: etiquetas, álbum, estado, tipo o eliminar.']],
    ['Enlazar lo que ya nombro en el texto', ['Abre la página en **Leer** y baja hasta **Menciones sin enlazar**.', 'Pulsa **Enlazar** en cada una, o **Enlazar todas**.'], 'La X hace que no vuelva a avisarte de esa. Si no hay menciones, el apartado no sale.'],
    ['Escuchar una página', ['Pulsa **Escuchar**.', 'Puedes pausar, avanzar con la barra y cambiar la velocidad.'], 'Usa las voces de tu dispositivo. Las que dicen «en línea» envían el texto al fabricante del navegador.'],
    ['Cambiar su aspecto', ['Pulsa **Editar** y abre **Presentación**, a la derecha.', 'Elige una plantilla. El contenido no cambia, solo cómo se ve.']],
    ['Añadir datos, etiquetas y época', ['Pulsa **Editar**. Los apartados están a la derecha o, en pantallas pequeñas, encima del título.', 'En **Datos** añades parejas como «Capital: Roma».', 'En **Época** escribe, por ejemplo, «3150 a. C.», «siglo VII» o «1200-1350».']],
    ['Recuperar cómo estaba antes', ['Pulsa el icono del reloj, arriba de la página.', 'Elige una versión y pulsa **Volver a esta versión**.'], 'Se guarda una versión como mucho cada diez minutos.'],
    ['Tenerla siempre a mano', ['Pulsa la estrella de la página.'], 'Los favoritos salen en la portada y, en el ordenador, también en el menú.'],
  ] },
  { id: 'editor', title: 'Escribir y dar formato', icon: PencilLine, intro: 'La barra de herramientas aparece al pulsar Editar. Deja el ratón sobre un botón para ver qué hace.', items: [
    ['Enlazar otra página', ['Teclea [[ y se abre un buscador.', 'Escribe el nombre y elige la página. Si no existe, puedes crearla.'], 'Al leer, pasa el ratón por el enlace para ver un resumen.'],
    ['Imágenes, audio, vídeo y PDF', ['Usa el botón de imagen o el del clip.', 'Pulsa una imagen para cambiar su tamaño o su pie.']],
    ['Columnas, jerarquías y dibujos', ['Busca en la barra **Dividir en columnas**, **Insertar jerarquía** o **Insertar dibujo**.', 'En una jerarquía, Intro añade una caja al lado y Tab, una debajo.', 'En un dibujo, selecciona una forma para cambiar su color y su transparencia.']],
    ['Comentarios', ['Selecciona un texto.', 'Pulsa el botón de comentar y escribe tu nota.'], 'Las notas aparecen al final de la página.'],
    ['Notas al pie y fuentes', ['Coloca el cursor donde va la nota y pulsa **Nota al pie o fuente**.', 'Escribe la nota o elige un libro o una web que ya tengas guardados.'], 'Todas tus fuentes están en Herramientas, en **Fuentes**.'],
  ] },
  { id: 'albumes', title: 'Álbumes', icon: FolderTree, intro: 'Reúnen páginas y otros álbumes. Una página puede estar en varios sin copiarse: si la cambias, cambia en todos.', go: ['/albumes', 'Ir a Álbumes'], items: [
    ['Meter una página en un álbum', ['Abre el álbum y pulsa **Incluir existente**, o **Nueva página** para crearla dentro.'], 'También puedes hacerlo desde la página, en **Editar**, apartado **Álbumes**.'],
    ['Ordenar o quitar elementos', ['Pulsa **Organizar**.', 'Arrastra cada elemento, o usa las flechas.', 'El icono de la cadena rota lo quita del álbum.'], 'Quitar una página de un álbum no la elimina.'],
    ['Ver cuánto me falta', ['La barra de arriba cuenta las páginas completadas, incluidas las de los subálbumes.', 'Pulsa **Ver las que faltan** para abrir la lista.']],
    ['Ver todas sus imágenes', ['Pulsa **Galería**.', 'Pulsa una imagen para verla a pantalla completa y pasa con las flechas o deslizando el dedo.']],
    ['Comparar dos álbumes', ['Pulsa **Comparar** y elige los dos.'], 'Verás qué páginas comparten y cuáles tiene solo cada uno.'],
  ] },
  { id: 'nodos', title: 'Nodos', icon: Waypoints, intro: 'Dibuja las relaciones entre tus páginas. Mover un nodo no cambia la información.', go: ['/nodos', 'Ir a Nodos'], items: [
    ['Conectar dos páginas', ['Pulsa **Conectar páginas**.', 'Pulsa la primera y luego la segunda.', 'Elige el tipo de relación, como «influencia» o «contraste con».']],
    ['Ver solo una parte', ['En el panel, marca los álbumes que quieres ver o pulsa **Solo** en uno.', 'O pulsa un nodo y después **Solo su entorno**.']],
    ['Elegir qué enlaces se dibujan', ['En **Conexiones**, activa o desactiva cada tipo.', 'En **Enlaces del texto**, decide si salen todos, ninguno o solo los que marques.']],
    ['Poner una imagen en el nodo', ['Abre la página, pulsa **Editar** y luego **Añadir imagen**.']],
    ['Crear mis tipos de relación', ['Entra en **Ajustes**, apartado **Categorías de relación**.']],
  ] },
  { id: 'mapa', title: 'Mapa', icon: Globe, intro: 'Sitúa páginas y álbumes en lugares y zonas. Al acercarte aparecen pueblos, regiones y monumentos.', go: ['/mapa', 'Ir al Mapa'], items: [
    ['Añadir un lugar', ['Pulsa **Marcar punto**, **Dibujar zona** o **Elegir países o regiones**.', 'Márcalo en el mapa y ponle nombre.', 'En su ficha, pulsa **Asociar** y elige páginas o álbumes.']],
    ['Cambiar el color y la transparencia', ['Pulsa el lugar en el mapa.', 'En su ficha, pulsa **Contorno**, **Relleno** o **Punto**.'], 'En el móvil, la ficha se abre pulsando el nombre con el lápiz.'],
    ['Elegir qué sale en el carrusel', ['Pulsa una zona y, en la tarjeta, pulsa **Ver**.', 'Elige todo, solo los álbumes, o las páginas de uno o varios álbumes.'], 'El botón solo sale si las páginas de la zona están en algún álbum.'],
    ['Cambiar de vista', ['Abajo a la izquierda, elige **Mapa**, **Satélite**, **Relieve** o **Población**.'], 'Satélite, relieve y calles necesitan conexión.'],
    ['Ver el mapa en una época', ['Pulsa el botón del reloj, abajo a la derecha.', 'Mueve la barra por los años.'], 'Usa la época del lugar o, si no tiene, la de sus páginas.'],
    ['Ver pasar la historia', ['Pulsa el botón del reloj, abajo a la derecha.', 'Pulsa el botón de reproducir. Los años avanzan solos.', 'Elige la velocidad debajo de la barra.'], 'Las épocas vacías pasan más deprisa.'],
    ['Crear una ruta o un viaje', ['En el panel **Lugares**, pulsa **Crear una ruta**.', 'Pulsa **Añadir paradas en el mapa** y márcalas en orden, o elige lugares guardados.', 'Pulsa el nombre de una parada para contar qué pasó allí.', 'Pulsa **Recorrer** para verla paso a paso.']],
    ['Poner un mapa antiguo encima', ['En el panel, pulsa **Añadir un mapa antiguo** y elige la imagen.', 'Arrástrala a su sitio y usa las esquinas para girarla y ampliarla.', 'Ajusta la **Transparencia** y pulsa **Listo**.'], 'Si no encaja, desactiva **Mantener la forma** y mueve cada esquina por separado.'],
    ['Buscar un sitio que no aparece', ['Escribe su nombre en el buscador del mapa y pulsa Intro.'], 'Se consulta en Wikipedia y OpenStreetMap, así que necesita conexión.'],
  ] },
  { id: 'tiempo', title: 'Tiempo', icon: History, intro: 'Coloca en orden todas las páginas que tienen época.', go: ['/tiempo', 'Ir a Tiempo'], items: [
    ['Poner fecha a una página', ['Escríbela en la lista **Sin fecha**, debajo de la línea.', 'O en la página: **Editar**, apartado **Época**.']],
    ['Moverme por la línea', ['Usa **+** y **−** para acercarte o alejarte, y desplázate hacia los lados.', 'Filtra por álbum o etiqueta para ver solo un tema.']],
  ] },
  { id: 'traer', title: 'Traer contenido', icon: FileDown, intro: 'Para no empezar de cero.', go: ['/traer', 'Ir a Traer contenido'], items: [
    ['Un artículo de Wikipedia', ['Escribe el nombre y pulsa **Buscar**.', 'Elige el artículo. Se crea una página con texto, imágenes, datos y procedencia.'], 'Si Wikipedia no responde, espera un minuto y vuelve a intentarlo.'],
    ['Mis documentos', ['Pulsa **Elegir archivos** y selecciona documentos de Word (.docx), Markdown (.md) o texto.'], 'Se crea una página por archivo.'],
  ] },
  { id: 'repaso', title: 'Repaso', icon: GalleryHorizontalEnd, intro: 'Tarjetas de pregunta y respuesta para memorizar.', go: ['/repaso', 'Ir a Repaso'], items: [
    ['Crear tarjetas', ['Pulsa **Crear tarjetas de mis páginas** y se harán a partir de tus datos.', 'O escríbelas al editar una página, en **Tarjetas de repaso**.']],
    ['Repasar', ['Lee la pregunta y pulsa **Ver la respuesta**.', 'Di si te ha costado. Las difíciles vuelven antes.']],
  ] },
  { id: 'compartir', title: 'Presentar, imprimir y compartir', icon: Share2, intro: 'Presentar e imprimir están en cada página y en cada álbum. Compartir, en los álbumes.', items: [
    ['Enviar un álbum a otra persona', ['Abre el álbum y pulsa **Compartir**.', 'Pulsa **Descargar archivo** y envíalo por correo o por mensaje.'], 'Se abre en cualquier navegador, sin instalar nada. Es una copia y no incluye audio, vídeo ni PDF.'],
    ['Presentar a pantalla completa', ['Pulsa **Presentar**.', 'Avanza con las flechas o deslizando el dedo.']],
    ['Guardar en PDF o imprimir', ['Pulsa el icono de la impresora.', 'En la ventana que se abre, elige «Guardar como PDF».'], 'Los álbumes salen con portada e índice.'],
  ] },
  { id: 'copias', title: 'Proteger tus datos', icon: ShieldCheck, intro: 'Tu biblioteca está solo en este navegador. Si borras sus datos, se pierde, así que haz copias.', go: ['/ajustes', 'Ir a Ajustes'], items: [
    ['Hacer una copia', ['En **Ajustes**, pulsa **Descargar copia**.', 'Guarda el archivo en un lugar seguro.'], 'En Chrome y Edge de escritorio, **Copia automática** la guarda sola en una carpeta.'],
    ['Recuperar una copia', ['En **Ajustes**, pulsa **Importar y fusionar** para añadirla a lo que tienes.', 'Usa **Importar y reemplazar todo** solo si quieres sustituirlo por completo.']],
    ['Recuperar algo que eliminé', ['Entra en **Papelera** y recupéralo.'], 'Se conserva 30 días. La papelera no se incluye en las copias.'],
    ['Usarla en el móvil y el ordenador con Google Drive', ['En **Ajustes → Google Drive**, sigue los pasos de «Cómo prepararlo». Solo se hacen una vez.', 'Pulsa **Conectar con Google Drive** y acepta.', 'Repite la conexión en tus otros dispositivos, con la misma cuenta y el mismo identificador.'], 'Es opcional. Google pide confirmar el acceso cada hora: si lo ves, pulsa **Sincronizar ahora**. También puedes usar GitHub.'],
    ['Proteger una copia con contraseña', ['En **Ajustes → Tus datos**, abre **Proteger la copia con contraseña** y escríbela.', 'Pulsa **Descargar copia protegida**.'], 'Si olvidas la contraseña, la copia no se puede abrir.'],
    ['Cambiar los colores', ['En **Ajustes → Apariencia**, elige una de las 11 paletas.'], 'Cada dispositivo recuerda la suya.'],
    ['Revisar que todo esté bien', ['En **Ajustes → Estado de la biblioteca**, pulsa **Revisar y reparar**.'], 'No elimina páginas, álbumes ni lugares.'],
  ] },
  { id: 'problemas', title: 'Si algo no va bien', icon: CircleHelp, intro: 'Lo más habitual tiene arreglo sencillo.', items: [
    ['No veo una función nueva', ['Recarga la página una o dos veces.', 'Si sigue igual, cierra todas las pestañas de la web y vuelve a abrirla.']],
    ['Mi biblioteca sale vacía', ['Comprueba que usas la misma dirección, el mismo navegador y el mismo dispositivo de siempre.', 'Si tienes una copia, impórtala desde **Ajustes**.'], 'En una ventana privada, los datos se borran al cerrarla.'],
    ['El mapa sale sin imágenes', ['Comprueba la conexión.', 'Mientras tanto, elige la vista **Mapa** o **Población**, que funcionan sin ella.']],
  ] },
]

const rich = (t: string): ReactNode => t.split('**').map((x, i) => (i % 2 ? <strong key={i}>{x}</strong> : x))

export function Guide() {
  const [params] = useSearchParams(), [q, setQ] = useState('')
  const wanted = params.get('tema'), n = normalize(q.trim())
  const shown = useMemo(() => TOPICS.flatMap((t) => {
    if (!n) return [t]
    if (normalize(t.title).includes(n)) return [t]
    const items = t.items.filter((i) => n.split(/\s+/).every((w) => normalize(i.flat().join(' ').replaceAll('**', '')).includes(w)))
    return items.length ? [{ ...t, items }] : []
  }), [n])
  const jump = (id: string) => document.getElementById(`guia-${id}`)?.scrollIntoView({ behavior: 'smooth' })
  return (
    <main className="page narrow guide">
      <Side><nav aria-label="Temas de la guía"><h2>Guía de uso</h2><ol className="toc">{shown.map((t) => <li key={t.id}><button onClick={() => jump(t.id)}>{t.title}</button></li>)}</ol></nav></Side>
      <header className="head"><h1>Guía de uso</h1></header>
      <p className="lead">Elige qué quieres hacer y pulsa para ver los pasos.</p>
      <input type="search" value={q} placeholder="¿Qué quieres hacer?" aria-label="Buscar en la guía" onChange={(e) => setQ(e.target.value)} />
      {!n && <div className="chips guide-topics">{TOPICS.map((t) => <button className="btn" key={t.id} onClick={() => jump(t.id)}>{t.title}</button>)}</div>}
      {shown.map((t) => <section key={t.id} id={`guia-${t.id}`} ref={(e) => { if (e && wanted === t.id && !e.dataset.seen) { e.dataset.seen = '1'; e.scrollIntoView() } }}>
        <h2><t.icon />{t.title}</h2>
        <p>{t.intro}{t.go && <> <Link to={t.go[0]}>{t.go[1]}</Link></>}</p>
        {t.items.map(([title, steps, note]) => <details key={title + !!n} open={!!n}><summary>{title}</summary>
          {steps.length > 1 ? <ol className="steps">{steps.map((s) => <li key={s}>{rich(s)}</li>)}</ol> : <p>{rich(steps[0])}</p>}
          {note && <p className="muted">{rich(note)}</p>}</details>)}
      </section>)}
      {!shown.length && <Empty title="No hay nada con esas palabras"><button className="btn" onClick={() => setQ('')}>Ver toda la guía</button></Empty>}
    </main>
  )
}
