import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const base = process.env.VITE_BASE_PATH || '/kutuphanem/';

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
      // İkonlar includeAssets ile önbelleğe alınır. Manifest ikonlarını tekrar ekleme.
      includeManifestIcons: false,
      manifest: {
        id: '/kutuphanem/',
        name: 'Kütüphanem',
        short_name: 'Kütüphanem',
        description: 'Kişisel etkileşimli kitaplığın',
        lang: 'tr',
        theme_color: '#1b2029',
        background_color: '#f4efe6',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/kutuphanem/',
        scope: '/kutuphanem/',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // İkonlar includeAssets listesinden gelir. Önizleme görseli önbelleğe girmez.
        globIgnores: [
          'pwa-192x192.png',
          'pwa-512x512.png',
          'apple-touch-icon.png',
          'og-preview.png',
        ],
        navigateFallback: '/kutuphanem/index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  preview: {
    allowedHosts: true,
  },
});
