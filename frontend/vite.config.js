import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'
import tailwindcore from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcore()],
  worker: {
    format: 'es',
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://backend:5000',
        changeOrigin: true,
        secure: false,
      },
      '/ws': {
        target: 'ws://backend:5000',
        ws: true,
      },
    },
  },
})
