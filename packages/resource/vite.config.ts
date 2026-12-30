import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const root = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  build: {
    target: 'es2020',
    lib: {
      entry: resolve(root, 'src/index.ts'),
      formats: ['es'],
      fileName: () => 'pinia-plugin-repository-store.js',
    },
    rollupOptions: {
      external: ['pinia', 'vue', /^pinia-plugin-subscription(\/.*)?$/],
    },
  },
})
