import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'OJ_')
  const target = env.OJ_GATEWAY_URL || 'http://127.0.0.1:8100'
  const apiProxy = { '/api': { target, changeOrigin: true } }
  return {
    plugins: [vue()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: { proxy: apiProxy },
    preview: {
      proxy:
        env.OJ_PREVIEW_OPENAPI === 'true'
          ? { ...apiProxy, '^/v3/api-docs(?:\\?.*)?$': { target, changeOrigin: true } }
          : apiProxy,
    },
    build: {
      target: 'es2022',
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined
            if (/node_modules\/(?:vue|@vue|vue-router|pinia)\//.test(id)) {
              return 'vendor-vue'
            }
            if (
              /node_modules\/(?:naive-ui|vueuc|vooks|seemly|evtd|css-render|@css-render)\//.test(id)
            ) {
              return 'vendor-naive'
            }
            return undefined
          },
        },
      },
    },
    test: { include: ['src/**/*.test.ts'] },
  }
})
