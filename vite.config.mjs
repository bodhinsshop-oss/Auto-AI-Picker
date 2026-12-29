import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    license: { fileName: 'THIRD-PARTY.md' },
    target: 'chrome140',
    assetsInlineLimit: 2048,
    chunkSizeWarningLimit: 1200,
  },
})
