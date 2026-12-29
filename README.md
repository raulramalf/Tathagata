# Tathagata

Biblioteca personal de conocimiento. Cuatro maneras de consultar los mismos datos: **Páginas**, **Álbumes**, **Nodos** y **Mapa**.

Funciona en el navegador, sin servidor, cuentas ni IA. Tras la primera visita también funciona sin conexión y se puede instalar como aplicación.

## Dónde están los datos

En el navegador (IndexedDB). No se envían a ningún sitio, así que **cada navegador, dispositivo y dirección web tiene su propia biblioteca**. Para trasladarla o protegerla, usa *Ajustes → Descargar copia*: un ZIP con `datos.json` (reimportable), las imágenes originales y cada página en Markdown.

## Desarrollo

Requiere Node 22 o posterior.

```sh
npm install
npm run dev      # servidor de desarrollo
npm test         # pruebas
npm run build    # comprueba tipos y genera dist/
npm run geo      # regenera ciudades y nombres de países
```

## Publicar en Vercel

En vercel.com: *Add New → Project*, importa este repositorio y pulsa *Deploy*. `vercel.json` ya contiene la configuración; no hacen falta variables de entorno.

Usa siempre la dirección principal del proyecto: las direcciones de vista previa cambian y cada una tendría una biblioteca distinta.

## Estructura

| Archivo | Contenido |
| --- | --- |
| `src/db.ts` | Modelo de datos |
| `src/lib/ops.ts` | Operaciones sobre los datos (única vía para crear, enlazar y borrar) |
| `src/lib/backup.ts` | Exportación e importación |
| `src/views/` | La portada, las cuatro secciones y los ajustes |
| `src/Editor.tsx` | Editor de contenido |

Principios del modelo:

- Una página existe una vez. Los álbumes guardan referencias (`placements`), nunca copias.
- Jerarquía (`placements`), hipervínculos (`links`) y relaciones conceptuales (`relations`) son tablas distintas.
- La posición de los nodos (`positions`) es independiente de la información.
- El contenido no incluye la plantilla: esta solo decide cómo se muestra.

## Créditos

Mapas: Natural Earth (dominio público). Ciudades: GeoNames (CC BY 4.0). Letra: Libertinus Serif (OFL).
