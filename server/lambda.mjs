import { createHash, timingSafeEqual } from 'node:crypto'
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
export async function serveEvent(event, send) {
  if (!authorized(event.headers?.authorization, process.env.TESTER_CREDENTIAL_DIGEST)) {
    return send(401, { 'www-authenticate': 'Basic realm="MeetMind testers", charset="UTF-8"', 'cache-control': 'no-store' }, Readable.from(['Tester sign-in required.']))
  }
  const response = await forward(event)
  const headers = { ...response.headers, 'cache-control': 'private, no-cache' }
  for (const name of ['connection','keep-alive','transfer-encoding','date']) delete headers[name]
  return send(response.statusCode, headers, response)
}
export const handler = globalThis.awslambda?.streamifyResponse(async (event, stream) => {
  await serveEvent(event, (statusCode, headers, body) => pipeline(body, globalThis.awslambda.HttpResponseStream.from(stream, { statusCode, headers })))
})
