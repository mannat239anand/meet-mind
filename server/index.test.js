import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createPrototypeServer } from './index.mjs'

test('standalone backend serves only built public files and hides server configuration', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'meetmind-hosted-'))
  await mkdir(join(dir, 'public'))
  await mkdir(join(dir, 'public', 'assets'))
  await writeFile(join(dir, 'public', 'index.html'), '<h1>Public app</h1>')
  await writeFile(join(dir, 'public', 'assets', 'app.js'), 'console.log("public")')
  await writeFile(join(dir, '.env.server.local'), 'private-canary')
  await symlink(join(dir, '.env.server.local'), join(dir, 'public', 'assets', 'outside.js'))
  const server = createPrototypeServer({ distDir: join(dir, 'public'), hostedOptions: { apiKey: 'server-key-canary', freePlanConfirmed: true } })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port
  try {
    assert.match(await (await fetch(base + '/')).text(), /Public app/)
    const js = await fetch(base + '/assets/app.js', { method: 'HEAD' })
    assert.equal(js.status, 200)
    assert.match(js.headers.get('content-type'), /javascript/)
    assert.equal(await js.text(), '')
    for (const path of ['/.env.server.local', '/server/groq.js', '/assets/outside.js', '/missing.js', '/api/missing']) {
      const response = await fetch(base + path)
      assert.equal(response.status, 404)
      assert.doesNotMatch(await response.text(), /private-canary|server-key-canary/)
    }
    const status = await (await fetch(base + '/api/hosted/status')).text()
    assert.doesNotMatch(status, /server-key-canary/)
    assert.equal(JSON.parse(status).provider, 'groq')
  } finally {
    await new Promise(resolve => server.close(resolve))
    await rm(dir, { recursive: true, force: true })
  }
})
