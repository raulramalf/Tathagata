/* Reduce imágenes aparte: una foto de cámara ocupa decenas de megas abierta, y en una tarjeta basta una miniatura. */
addEventListener('message', async ({ data: { id, blob, size, square } }: MessageEvent) => {
  try {
    const full = await createImageBitmap(blob), { width: w, height: h } = full, side = Math.min(w, h)
    const k = square ? size / side : Math.min(1, size / side), W = square ? size : Math.round(w * k), H = square ? size : Math.round(h * k)
    const canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d')!
    g.imageSmoothingQuality = 'high'
    if (square) g.drawImage(full, (w - side) / 2, (h - side) / 2, side, side, 0, 0, W, H); else g.drawImage(full, 0, 0, W, H)
    full.close()
    if (square) { const img = canvas.transferToImageBitmap(); (postMessage as (m: unknown, t: Transferable[]) => void)({ id, img }, [img]) }
    else postMessage({ id, blob: k < 1 ? await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 }) : blob })
  } catch { postMessage({ id }) }
})
