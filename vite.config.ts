import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

const json = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'))
// La vista previa usa las mismas cabeceras de seguridad que la web publicada.
const headers = Object.fromEntries(json('./vercel.json').headers.find((h: { source: string }) => h.source === '/(.*)').headers.map((h: { key: string; value: string }) => [h.key, h.value]))

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'Tathagata',
        short_name: 'Tathagata',
        description: 'Biblioteca personal de conocimiento',
        lang: 'es',
        display: 'standalone',
        start_url: '/',
        theme_color: '#ffffff',
        background_color: '#1f3a93',
        icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }, { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        // Todo se guarda en el dispositivo, incluidos los mapas, para funcionar sin conexión.
        globPatterns: ['**/*.{js,css,html,svg,json,woff2}'],
        globIgnores: ['**/*cyrillic*', '**/*greek*', '**/*vietnamese*'],
        // Las teselas ya vistas de satélite, relieve y calles se conservan un mes.
        runtimeCaching: [{
          urlPattern: /^https:\/\/(server\.arcgisonline\.com|s3\.amazonaws\.com\/elevation-tiles-prod|tile\.openstreetmap\.org)\//,
          handler: 'CacheFirst',
          options: { cacheName: 'mapas', expiration: { maxEntries: 1500, maxAgeSeconds: 30 * 24 * 3600, purgeOnQuotaError: true }, cacheableResponse: { statuses: [200] } },
        }],
        maximumFileSizeToCacheInBytes: 6_000_000,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  define: { __VERSION__: JSON.stringify(json('./package.json').version) },
  preview: { headers },
  build: { chunkSizeWarningLimit: 900 },
})
