import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// AI の実行部品（wasm）は 1 ファイル 25MB という Cloudflare の上限を超えるため同梱せず、
// transformers.js の既定どおり版を固定した jsDelivr から読み込む。
const dropWasm: Plugin = {
  name: 'drop-wasm',
  generateBundle(_o, bundle) {
    for (const k of Object.keys(bundle)) if (k.endsWith('.wasm')) delete bundle[k]
  },
}

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es', plugins: () => [dropWasm] },
  // 小さな書体ファイルを data: で埋め込むと CSP に止められるため、すべて別ファイルにする
  build: { target: 'es2022', assetsInlineLimit: 0 },
})
