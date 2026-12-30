# Tathagata

Biblioteca personal de conocimiento. Cinco maneras de consultar los mismos datos: **Páginas**, **Álbumes**, **Nodos**, **Mapa** y **Tiempo**.

Funciona en el navegador, sin servidor, cuentas ni IA. Tras la primera visita también funciona sin conexión y se puede instalar como aplicación.

## Dónde están los datos

En el navegador (IndexedDB). No se envían a ningún sitio salvo que actives la sincronización, así que **cada navegador, dispositivo y dirección web tiene su propia biblioteca**. Para trasladarla o protegerla, usa *Ajustes → Descargar copia*: un ZIP con `datos.json` (reimportable), las imágenes originales y cada página en Markdown. En Chrome y Edge de escritorio, *Ajustes → Copia automática* la guarda sola en una carpeta.

**Varios dispositivos (opcional).** *Ajustes → Usar en varios dispositivos* mantiene la biblioteca en un repositorio **privado** de GitHub del propio usuario, con una clave limitada a ese repositorio. La clave se guarda solo en el dispositivo y no entra en las copias. Cada elemento se compara con la última sincronización: editar gana a borrar, entre dos ediciones gana la más reciente y la otra queda en *Versiones anteriores*.

Necesitan conexión, además de la sincronización: las vistas *Satélite* (la que se abre al principio) y *Relieve* del mapa y las calles al acercarse descargan imágenes de Esri, AWS y OpenStreetMap. Los monumentos cercanos se consultan en Wikipedia, y la búsqueda ampliada en Wikipedia y OpenStreetMap solo al pulsarla. *Traer contenido* descarga de Wikipedia y Wikimedia Commons el artículo que elijas. Esos servicios reciben la zona que miras o el texto que buscas, nunca tus páginas ni lugares. Lo ya visto se guarda un mes en el dispositivo; calles y monumentos se desactivan en *Mapa → Capas*.

## Desarrollo

Requiere Node 22 o posterior.

```sh
npm install
npm run dev      # servidor de desarrollo
npm test         # pruebas
npm run build    # comprueba tipos y genera dist/
npm run geo      # regenera ciudades, pueblos, población, regiones, ríos y nombres (descarga Natural Earth)
```

## Publicar en Vercel

En vercel.com: *Add New → Project*, importa este repositorio y pulsa *Deploy*. `vercel.json` ya contiene la configuración; no hacen falta variables de entorno.

Usa siempre la dirección principal del proyecto: las direcciones de vista previa cambian y cada una tendría una biblioteca distinta.

## Programas para cada dispositivo

- **Windows y Mac** (`desktop/`): Electron con la aplicación incluida. Al subir una versión nueva en `desktop/package.json`, GitHub Actions crea los instaladores, comprueba que arrancan y los publica en *Releases*. Cambia también la versión de `package.json`. No llevan firma de pago.
- **Android** (`android/`): abre la web con Chrome (*Trusted Web Activity*) y se actualiza con ella. Se compila con `CLAVE_ANDROID` y `CONTRASENA_ANDROID`; la clave no está en el repositorio y su huella está en `public/.well-known/assetlinks.json`. El resultado se copia en `android/Tathagata-Android.apk`.
- **iPad y iPhone**: desde Safari, *Compartir → Añadir a pantalla de inicio*.

## Estructura

| Archivo | Contenido |
| --- | --- |
| `src/db.ts` | Modelo de datos |
| `src/lib/ops.ts` | Operaciones sobre los datos (única vía para crear, enlazar y borrar) |
| `src/lib/backup.ts`, `folder.ts` | Exportación, importación y copia en carpeta |
| `src/lib/safety.ts` | Papelera y versiones |
| `src/lib/merge.ts`, `sync.ts` | Unión de bibliotecas y sincronización por GitHub |
| `src/lib/when.ts` | Lectura de fechas y épocas, y ritmo de la reproducción |
| `src/lib/mentions.ts` | Menciones sin enlazar |
| `src/lib/overlays.ts`, `src/views/MapExtras.tsx` | Mapas antiguos y rutas |
| `src/lib/share.ts` | Álbum en un único archivo HTML |
| `src/lib/convert.ts`, `wikipedia.ts`, `importers.ts` | Contenido ajeno: HTML, Wikipedia, Word y Markdown |
| `src/views/` | La portada, las secciones, las herramientas y los ajustes |
| `src/views/Guide.tsx` | Guía de uso: actualízala al cambiar botones o funciones |
| `src/Editor.tsx` | Editor de contenido |

Principios del modelo:

- Una página existe una vez. Los álbumes guardan referencias (`placements`), nunca copias.
- Jerarquía (`placements`), hipervínculos (`links`) y relaciones conceptuales (`relations`) son tablas distintas.
- La posición de los nodos (`positions`) es independiente de la información.
- El contenido no incluye la plantilla: esta solo decide cómo se muestra.

## Créditos

Mapas: Natural Earth (dominio público). Ciudades y pueblos: GeoNames (CC BY 4.0). Población por país: Banco Mundial, 2018 (CC BY 4.0). Con conexión, relieve: Terrain Tiles (Mapzen y otras fuentes); satélite: Esri; calles: colaboradores de OpenStreetMap (ODbL). Monumentos y búsqueda: Wikipedia (CC BY-SA 4.0) y Nominatim, de OpenStreetMap. Letras: Jost, Cormorant Garamond y Libertinus Serif (OFL).

## Rendimiento

- El mapa se dibuja con WebGL: los contornos se trocean y triangulan en un proceso aparte (`src/lib/atlas.worker.ts`) y la tarjeta gráfica los proyecta en cada fotograma (`src/lib/globe.ts`). Sin WebGL hay un dibujo sencillo de reserva.
- Si el equipo no llega a 60 fotogramas por segundo, baja la resolución del mapa solo mientras se mueve.
- Los nodos se colocan en `src/lib/layout.worker.ts` y las miniaturas se preparan en `src/lib/pictures.worker.ts`.
- El programa de escritorio guarda más imágenes del mapa que el navegador. Al llegar a 1,5 GB de memoria suelta parte, para no alcanzar los 2 GB.

## Seguridad, copias y mantenimiento

- **Política de contenido:** `vercel.json` y `desktop/main.cjs` llevan la misma (una prueba lo comprueba). Al usar un servicio externo nuevo hay que añadirlo en los dos.
- **Google Drive** (`src/lib/drive.ts`): acceso `drive.file` desde el navegador, sin servidor. Necesita un ID de cliente OAuth de tipo «Aplicación web» con la URI `https://tathagata-seven.vercel.app/drive.html`. El ID es público y está en `drive.ts`; la variable `VITE_GOOGLE_CLIENT` lo sustituye al compilar (vacía, cada usuario escribe el suyo).
- **Archivos protegidos** (`src/lib/crypt.ts`): AES-GCM de 256 bits con clave PBKDF2-SHA-256 de 600.000 vueltas.
- **Versiones:** la web nueva se descarga sola y se aplica cuando el usuario pulsa «Actualizar».
- **Paletas:** se generan con `node scripts/build-palettes.mjs`, que falla si algún texto no tiene contraste suficiente.
