import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { authorized, serveEvent } from './lambda.mjs'

test('tester gate fails closed on the shell, service worker and API before forwarding', async () => {
  for (const rawPath of ['/', '/sw.js', '/api/hosted-analysis']) {
    await serveEvent({ rawPath, headers: {} }, (code, headers) => {
      assert.equal(code, 401)
      assert.equal(headers['cache-control'], 'no-store')
    })
  }
  const value = 'tester:fictional-test-password'
  const header = 'Basic ' + Buffer.from(value).toString('base64')
  const hash = createHash('sha256').update(value).digest('hex')
  assert.equal(authorized(header, hash), true)
  assert.equal(authorized(header, ''), false)
  assert.equal(authorized(header, '0'.repeat(64)), false)
})

test('password form issues a secure session only for the correct password and origin', async () => {
  const old = process.env.TESTER_CREDENTIAL_DIGEST
  process.env.TESTER_CREDENTIAL_DIGEST = createHash('sha256').update('tester:fixture').digest('hex')
  const event = {rawPath:'/tester-login',requestContext:{http:{method:'POST'},domainName:'example.test'},headers:{origin:'https://example.test'},body:'password=fixture'}
  const reply = (status, headers) => ({status, headers})
  try {
    const accepted = await serveEvent(event, reply)
    assert.equal(accepted.status, 303)
    assert.match(accepted.headers['set-cookie'], /Secure; HttpOnly; SameSite=Strict/)
    assert.equal((await serveEvent({...event, body:'password=wrong'}, reply)).status, 401)
    assert.equal((await serveEvent({...event, headers:{origin:'https://other.example'}}, reply)).status, 403)
    assert.equal((await serveEvent({...event, rawPath:'/api/hosted/status', cookies:['__Host-meetmind=invalid']}, reply)).status, 401)
  } finally {
    if (old === undefined) delete process.env.TESTER_CREDENTIAL_DIGEST
    else process.env.TESTER_CREDENTIAL_DIGEST = old
  }
})


test('public demo mode removes the tester sign-in endpoint', async () => {
  const old = process.env.MEETMIND_PUBLIC_DEMO
  process.env.MEETMIND_PUBLIC_DEMO = 'true'
  try {
    const result = await serveEvent({ rawPath: '/tester-login', headers: {} }, (status, headers) => ({ status, headers }))
    assert.equal(result.status, 404)
  } finally {
    if (old === undefined) delete process.env.MEETMIND_PUBLIC_DEMO
    else process.env.MEETMIND_PUBLIC_DEMO = old
  }
})
