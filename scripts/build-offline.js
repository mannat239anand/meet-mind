import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Pin this release to the static shell and bundled libraries only.
// Never add runtime requests, recordings or exported documents to the cache.
const output = process.argv[2] || 'dist'
const worker = await readFile('scripts/service-worker.template', 'utf8')
const assets = (await readdir(join(output, 'assets')))
  .sort()
  .filter((file) => /\.(js|css|svg|webp|png|woff2?|wasm)$/.test(file))
const paths = ['index.html', 'favicon.svg', 'meetmind-logo.svg', ...assets.map((name) => 'assets/' + name)]
const hash = createHash('sha256').update(worker)
for (const path of paths) hash.update(path).update(await readFile(join(output, path)))
const release = hash.digest('hex').slice(0, 16)
await writeFile(
  join(output, 'sw.js'),
  worker.replace('__VERSION__', release).replace('__FILES__', JSON.stringify(paths)),
)
console.log('Precache manifest:', paths.length, 'static assets for', release)
