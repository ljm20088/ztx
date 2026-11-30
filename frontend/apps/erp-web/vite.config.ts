import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
        configure(proxy) {
          proxy.on('error', (error, request, response) => {
            console.error('[ZTX Vite API proxy] backend unavailable:', request.url, error.message)
            if (response && 'writeHead' in response && !response.headersSent) {
              response.writeHead(503, { 'content-type': 'application/json; charset=utf-8' })
              response.end(JSON.stringify({
                error: {
                  code: 'API_PROXY_UNAVAILABLE',
                  message: 'Vite 无法连接 Vert.x API Server（127.0.0.1:8080）',
                  userMessage: '后端 API 服务未启动或无法连接。请运行 ./ztx dev 启动完整环境。',
                  retryable: true,
                },
              }))
            }
          })
        },
      },
      '/health': { target: 'http://127.0.0.1:8080', changeOrigin: true },
    },
  },
  preview: { port: 4173, strictPort: true },
})
