import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { request } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { createPrototypeServer } from './index.mjs'
import { hostedSettings } from './env.js'

const digest = value => createHash('sha256').update(value).digest()
export function authorized(header, expectedDigest) {
  if (!/^[0-9a-f]{64}$/.test(expectedDigest || '') || !header?.startsWith('Basic ')) return false
  const credentials = Buffer.from(header.slice(6), 'base64')
  return timingSafeEqual(digest(credentials), Buffer.from(expectedDigest, 'hex'))
}
let port
async function forward(event) {
  port ??= new Promise((resolve, reject) => {
    const app = createPrototypeServer({ hostedOptions: hostedSettings() })
    app.once('error', reject).listen(0, '127.0.0.1', () => resolve(app.address().port))
  })
  const localPort = await port
  const headers = { host: event.requestContext.domainName }
  for (const key of ['origin', 'content-type']) if (event.headers[key]) headers[key] = event.headers[key]
  return new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port: localPort, method: event.requestContext.http.method, path: event.rawPath, headers }, resolve)
    req.once('error', reject)
    req.end(event.body ? Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8') : undefined)
  })
}
const loginPage = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MeetMind tester sign-in</title><main style="max-width:28rem;margin:12vh auto;padding:1.5rem;font:1.1rem system-ui"><h1>MeetMind</h1><form method="post" action="/tester-login"><label>Tester password <input type="password" name="password" autocomplete="current-password" required autofocus></label> <button>Sign in</button></form></main></html>'
const sessionCookie = '__Host-meetmind'
function sign(expiry, secret) {
  return createHmac('sha256', secret).update('tester-session:' + expiry).digest('hex')
}
function signedIn(event, secret) {
  if (!secret) return false
  const cookies = event.cookies || (event.headers?.cookie || '').split(/;\s*/)
  const token = cookies.find(cookie => cookie.startsWith(sessionCookie + '='))?.slice(sessionCookie.length + 1) || ''
  const [expiry, signature] = token.split('.')
  return /^\d{13}$/.test(expiry) && Number(expiry) > Date.now() && /^[0-9a-f]{64}$/.test(signature || '') && timingSafeEqual(Buffer.from(signature), Buffer.from(sign(expiry, secret)))
}
export async function serveEvent(event, send) {
  const publicDemo = process.env.MEETMIND_PUBLIC_DEMO === 'true'
  const secret = process.env.TESTER_CREDENTIAL_DIGEST
  if (publicDemo && event.rawPath === '/tester-login') return send(404, { 'content-type': 'text/plain; charset=utf-8' }, Readable.from(['Not found.']))
  const privateHeaders = { 'cache-control': 'no-store', 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY' }
  if (event.rawPath === '/tester-login' && event.requestContext?.http.method === 'POST') {
    if (event.headers.origin !== 'https://' + event.requestContext.domainName || (event.body || '').length > 2048) {
      return send(403, privateHeaders, Readable.from(['Sign in from the MeetMind page.']))
    }
    const form = new URLSearchParams(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body)
    const header = 'Basic ' + Buffer.from('tester:' + form.get('password')).toString('base64')
    if (authorized(header, secret)) {
      const expiry = String(Date.now() + 43200000)
      const cookie = sessionCookie + '=' + expiry + '.' + sign(expiry, secret) + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=43200'
      return send(303, { ...privateHeaders, location: '/', 'set-cookie': cookie }, Readable.from(['Signed in.']))
    }
    return send(401, privateHeaders, Readable.from([loginPage.replace('<form', '<p>Incorrect tester password.</p><form')]))
  }
  if (!publicDemo && !signedIn(event, secret) && !authorized(event.headers?.authorization, secret)) {
    if (event.rawPath.startsWith('/api/')) return send(401, { 'content-type': 'application/json', 'cache-control':'no-store' }, Readable.from([JSON.stringify({error:'Sign in to MeetMind and retry.'})]))
    return send(401, privateHeaders, Readable.from([loginPage]))
  }
  const response = await forward(event)
  const headers = { ...response.headers, 'cache-control': publicDemo ? 'public, no-cache' : 'private, no-cache' }
  for (const name of ['connection','keep-alive','transfer-encoding','date']) delete headers[name]
  return send(response.statusCode, headers, response)
}
export const handler = globalThis.awslambda?.streamifyResponse(async (event, stream) => {
  await serveEvent(event, (statusCode, headers, body) => pipeline(body, globalThis.awslambda.HttpResponseStream.from(stream, { statusCode, headers })))
})
