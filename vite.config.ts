import { randomUUID } from 'node:crypto'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig(() => {
  const version = randomUUID()
  const versionManifest: Plugin = {
    name: 'onehub-app-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'app-version.json', source: JSON.stringify({ version }) })
    },
  }

  return {
    define: { __ONEHUB_BUILD_VERSION__: JSON.stringify(version) },
    plugins: [react(), versionManifest],
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src'),
      },
    },
  }
})
