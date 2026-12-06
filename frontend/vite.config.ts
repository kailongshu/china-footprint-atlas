import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // Support './' (portable relative path for template repos) or '/<repo>/'
  const rawBase = (env.VITE_BASE_PATH || '/').trim()
  const normalizedBase =
    rawBase === './' || rawBase === '.'
      ? './'
      : rawBase.endsWith('/')
        ? rawBase
        : `${rawBase}/`

  return {
    base: normalizedBase,
    plugins: [react()],
    server: {
      port: 5173,
      host: true,
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            echarts: ['echarts'],
            motion: ['framer-motion'],
          },
        },
      },
    },
  }
})
