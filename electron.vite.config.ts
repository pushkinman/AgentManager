import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
const alias = { '@shared': resolve('src/shared') }
const external = ['electron', 'node-pty']
export default defineConfig({
  main: {
    resolve: { alias },
    build: {
      rollupOptions: {
        external,
        input: { index: resolve('src/main/index.ts'), daemon: resolve('src/daemon/index.ts'), am: resolve('src/cli/am.ts') },
        output: { format: 'cjs', entryFileNames: '[name].js' }
      }
    }
  },
  preload: { resolve: { alias }, build: { rollupOptions: { input: { index: resolve('src/preload/index.ts') }, output: { format: 'cjs', entryFileNames: '[name].js' } } } },
  renderer: {
    root: 'src/renderer', resolve: { alias }, plugins: [react()],
    build: { rollupOptions: { input: resolve('src/renderer/index.html') } }
  }
})
