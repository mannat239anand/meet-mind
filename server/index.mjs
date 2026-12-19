import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat, realpath } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHostedMiddleware } from './groq.js'
import { createOllamaMiddleware } from './ollama.js'
import { loadServerEnv, hostedSettings } from './env.js'

const project = fileURLToPath(new URL('../', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.wasm': 'application/wasm',
  '.woff': 'font/woff', '.woff2': 'font/woff2',
}
export function createPrototypeServer({ distDir = resolve(project, 'dist'), hostedOptions = {}, localAnalysis = false } = {}) {
  const hosted = createHostedMiddleware(hostedOptions)
  const local = localAnalysis ? createOllamaMiddleware() : (_req, _res, next) => next()
  const root = resolve(distDir)
  const reject = (res, status, message) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(message)
  }
  async function serve(req, res) {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
      if (pathname.startsWith('/api/')) return reject(res, 404, 'API route unavailable.')
      if (!['GET', 'HEAD'].includes(req.method)) return reject(res, 405, 'Method not allowed.')
      if (pathname.split('/').some(p => p.startsWith('.'))) return reject(res, 404, 'Not found.')
      let target = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
      if (!target.startsWith(root + sep)) return reject(res, 404, 'Not found.')
      try {
        if (!(await stat(target)).isFile()) throw new Error('Not a file')
      } catch {
        if (extname(pathname)) return reject(res, 404, 'Not found.')
        target = resolve(root, 'index.html')
      }
      const actual = await realpath(target)
      const realRoot = await realpath(root)
      if (!actual.startsWith(realRoot + sep)) return reject(res, 404, 'Not found.')
      const info = await stat(actual)
      res.writeHead(200, {
        'Content-Type': types[extname(actual)] || 'application/octet-stream',
        'Content-Length': info.size,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      })
      if (req.method === 'HEAD') return res.end()
      createReadStream(actual).on('error', () => res.destroy()).pipe(res)
    } catch {
      if (!res.headersSent) reject(res, 404, 'Not found.')
      else res.destroy()
    }
  }
  return createServer((req, res) => {
    Promise.resolve(hosted(req, res, () => local(req, res, () => serve(req, res)))).catch(() => {
      if (!res.headersSent) reject(res, 500, 'Request failed.')
      else res.destroy()
    })
  })
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadServerEnv()
  const port = Number(process.env.PORT || 4173)
  const host = process.env.HOST || '127.0.0.1'
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('Choose a valid server port.')
  const server = createPrototypeServer({
    hostedOptions: hostedSettings(),
    localAnalysis: process.env.LOCAL_OLLAMA_ENABLED === 'true',
  })
  server.listen(port, host, () => console.log('MeetMind backend listening at http://' + host + ':' + port))
  process.on('SIGTERM', () => server.close())
}
