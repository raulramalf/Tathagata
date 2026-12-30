import { shadeRelief } from './relief'
/* El sombreado del relieve recorre cada píxel: se hace aparte para no frenar el mapa. */
addEventListener('message', async ({ data: { id, blob, z, lat } }: MessageEvent) => {
  try {
    const src = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), n = src.width, g = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true })!
    g.drawImage(src, 0, 0); src.close()
    const data = g.getImageData(0, 0, n, n)
    shadeRelief(data.data, n, z, lat)
    const img = await createImageBitmap(data)
    ;(postMessage as (m: unknown, t: Transferable[]) => void)({ id, img }, [img])
  } catch { postMessage({ id }) }
})
