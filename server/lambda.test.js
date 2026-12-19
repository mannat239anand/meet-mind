import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { authorized, serveEvent } from './lambda.mjs'

test('tester gate fails closed on the shell, service worker and API before forwarding', async () => {
  for (const rawPath of ['/', '/sw.js', '/api/hosted-analysis']) {
    await serveEvent({ rawPath, headers: {} }, (code, headers) => {
      assert.equal(code, 401)
      assert.match(headers['www-authenticate'], /^Basic /)
    })
  }
  const value = 'tester:fictional-test-password'
  const header = 'Basic ' + Buffer.from(value).toString('base64')
  const hash = createHash('sha256').update(value).digest('hex')
  assert.equal(authorized(header, hash), true)
  assert.equal(authorized(header, ''), false)
  assert.equal(authorized(header, '0'.repeat(64)), false)
})
