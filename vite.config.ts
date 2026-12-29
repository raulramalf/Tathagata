import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Tathagata',
        short_name: 'Tathagata',
        description: 'Biblioteca personal de conocimiento',
        lang: 'es',
        display: 'standalone',
        start_url: '/',
        theme_color: '#ffffff',
        background_color: '#1b3486',
        icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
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
      },
    }),
  ],
  build: { chunkSizeWarningLimit: 900 },
})
