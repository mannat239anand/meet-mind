import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { loadServerEnv, hostedSettings } from '../server/env.js'
loadServerEnv()
const { apiKey } = hostedSettings()
async function check(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name)
    if (entry.isDirectory()) await check(path)
    else if (/\.(?:js|html|css|json|map)$/.test(entry.name)) {
      const text = await readFile(path, 'utf8')
      if (apiKey && text.includes(apiKey)) throw new Error('Server credential found in a browser artifact. Do not publish this build.')
      if (/GROQ_API_KEY\s*[:=]\s*['"][^'"]{16,}/.test(text)) throw new Error('Possible server credential assignment found in browser output.')
    }
  }
}
await check(resolve('dist'))
console.log('Browser output contains no configured Groq key.')
