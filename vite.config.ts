import { defineConfig } from 'vite'

const target = `http://127.0.0.1:${process.env.PORT ?? '3000'}`

export default defineConfig({
  build: { outDir: 'dist/web' },
  server: {
    proxy: {
      '/api': { target },
      '/socket.io': { target, ws: true },
    },
  },
})
