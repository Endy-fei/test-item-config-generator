import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import AutoImport from 'unplugin-auto-import/vite'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'

export default defineConfig({
  plugins: [
    vue(),
    AutoImport({
      imports: ['vue'],
      resolvers: [ElementPlusResolver()],
      dts: 'src/auto-imports.d.ts'
    }),
    Components({
      resolvers: [ElementPlusResolver()],
      dts: 'src/components.d.ts'
    })
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  define: {
    __VUE_OPTIONS_API__: true,
    __VUE_PROD_DEVTOOLS__: false,
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false
  },
  base: './',
  server: {
    proxy: {
      '/api': 'http://localhost:19000'
    }
  },
  build: {
    outDir: 'server/public',
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        // Vue 和加密库与页面分开。Element Plus 按组件跟随页面，不再打成一整包。
        manualChunks: {
          'vendor-vue': ['vue'],
          'vendor-crypto': ['crypto-js', 'uuid']
        }
      }
    }
  }
})
