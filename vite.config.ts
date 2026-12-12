import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' — относительные пути к ассетам, чтобы сборка работала и локально,
// и на GitHub Pages по адресу /ot-larka-do-seti/
export default defineConfig({
  base: './',
  plugins: [react()],
})
