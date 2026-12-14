import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'emit-version-json',
      generateBundle() {
        const src = fs.readFileSync(path.resolve(__dirname, 'utils/appVersion.ts'), 'utf-8')
        const m = src.match(/APP_VERSION\s*=\s*'([^']+)'/)
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: m ? m[1] : '' }) })
      }
    },
    {
      name: 'serve-manifest-json',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url && (req.url === '/manifest.json' || req.url.startsWith('/manifest.json?'))) {
            const manifestPath = path.resolve(__dirname, 'public/manifest.json')
            if (fs.existsSync(manifestPath)) {
              const content = fs.readFileSync(manifestPath, 'utf-8')
              res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8')
              res.setHeader('Access-Control-Allow-Origin', '*')
              res.setHeader('Cache-Control', 'no-cache')
              res.statusCode = 200
              res.end(content)
              return
            }
          }
          next()
        })
      }
    }
  ],
  server: {
    port: 3000,
    host: '0.0.0.0',
  },
})