import { analysisSchema, systemPrompt, validateMeeting } from './analysis-contract.js'
import { normalizeAnalysis, ModelResponseError } from './analysis-output.js'

export const HOSTED_MODEL = 'openai/gpt-oss-120b'
const schema = structuredClone(analysisSchema)
for (const key of ['tasks', 'decisions', 'questions']) schema.properties[key].items.properties.segmentIds.items = { type: 'string' }

function failure(message, status, retryAfter) {
  return Object.assign(new Error(message), { status, ...(retryAfter ? { retryAfter } : {}) })
}
export function createGroq({
  apiKey = '', freePlanConfirmed = false, fetcher = fetch,
  now = Date.now, timeout = 120000, perMinute = 8, perDay = 50,
} = {}) {
  let minute = { start: 0, used: 0 }
  let day = { date: '', used: 0 }
  let cooldownUntil = 0
  let billingBlocked = false
  function requireConfiguration() {
    if (!apiKey) throw failure('Hosted analysis is not configured. The app owner must add the server API key. Visitors do not need a key.', 503)
    if (!freePlanConfirmed) throw failure('Hosted calls are disabled until the app owner confirms the Groq organization is on its Free plan.', 503)
    if (billingBlocked) throw failure('Hosted calls stopped because the provider requested billing. Keep the organization on its Free plan and ask the app owner to review configuration.', 503)
  }
  function reserve() {
    const time = now()
    if (time < cooldownUntil) throw failure('The hosted free quota is temporarily exhausted. Your transcript is retained. Try again later.', 429, Math.max(1, Math.ceil((cooldownUntil - time) / 1000)))
    if (time - minute.start >= 60000) minute = { start: time, used: 0 }
    const today = new Date(time).toISOString().slice(0, 10)
    if (day.date !== today) day = { date: today, used: 0 }
    if (minute.used >= perMinute) throw failure('The shared hosted request limit has been reached. Your transcript is retained.', 429, Math.max(1, Math.ceil((minute.start + 60000 - time) / 1000)))
    if (day.used >= perDay) throw failure('The app daily hosted request allowance has been reached. Your transcript is retained. Try again tomorrow.', 429, 3600)
    minute.used++
    day.used++
  }
  return {
    status() {
      return {
        provider: 'groq', model: HOSTED_MODEL, configured: Boolean(apiKey),
        freePlanConfirmed, ready: Boolean(apiKey) && freePlanConfirmed && !billingBlocked && now() >= cooldownUntil,
        freeOnly: true, sharedQuota: true, remainingDailyAppRequests: Math.max(0, perDay - day.used),
        message: billingBlocked ? 'Hosted calls stopped because the provider requested billing.'
          : !apiKey ? 'The app owner has not configured the hosted provider.'
            : !freePlanConfirmed ? 'Free-plan confirmation is required on the server.'
              : now() < cooldownUntil ? 'The provider quota is temporarily exhausted.' : 'Hosted analysis is configured. Actual provider limits apply to all users together.',
      }
    },
    async analyze(value) {
      if (value?.cloudConsent !== true) throw failure('Confirm that transcript text may be sent to Groq before starting hosted analysis.', 403)
      requireConfiguration()
      const meeting = validateMeeting(value)
      const providerInput = { ...meeting, segments: meeting.segments.map(s => ({ ...s, id: String(s.id) })) }
      const expires = now() + timeout
      for (let attempt = 0; attempt < 2; attempt++) {
        reserve()
        let response
        try {
          response = await fetcher('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: HOSTED_MODEL, stream: false, temperature: 0, reasoning_effort: 'low',
              max_completion_tokens: attempt ? 3500 : 2500,
              response_format: { type: 'json_schema', json_schema: { name: 'meeting_analysis', strict: true, schema } },
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: 'Analyze this meeting. Return actual values conforming to the schema.\n' + JSON.stringify(providerInput) + (attempt ? '\nThe previous response was unreadable or incomplete. Return one complete JSON object.' : '') },
              ],
            }),
            signal: AbortSignal.timeout(Math.max(1, expires - now())),
            redirect: 'error',
          })
        } catch {
          throw failure('The hosted provider could not be reached or timed out. Your transcript is retained for saving or retrying.', 503)
        }
        if (!response.ok) {
          if (response.status === 429) {
            const seconds = Number(response.headers.get('retry-after'))
            const delay = Number.isFinite(seconds) && seconds > 0 ? Math.min(86400, Math.ceil(seconds)) : 60
            cooldownUntil = now() + delay * 1000
            throw failure('The hosted free quota has been reached. No paid provider was used. Save the transcript and try again later.', 429, delay)
          }
          if (response.status === 402) {
            billingBlocked = true
            throw failure('The provider requested billing. Hosted calls have been stopped. The app owner must keep this organization on its Free plan.', 503)
          }
          if ([401, 403].includes(response.status)) throw failure('The hosted credentials or model access are invalid. The app owner must check the server configuration. Visitors do not need an API key.', 503)
          throw failure('The hosted provider rejected this analysis or is unavailable. Your transcript is retained. The app owner can check provider availability and model support.', 503)
        }
        try {
          let body
          try { body = await response.json() } catch { throw new ModelResponseError('Unreadable hosted response.') }
          const choice = body?.choices?.[0]
          if (choice?.finish_reason !== 'stop' || typeof choice.message?.content !== 'string' || choice.message.content.length > 128000) throw new ModelResponseError('Hosted output was incomplete or invalid.')
          let raw
          try { raw = JSON.parse(choice.message.content.trim().replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i, '$1')) } catch { throw new ModelResponseError('Hosted output was not valid JSON.') }
          return { ...normalizeAnalysis(raw, meeting, HOSTED_MODEL), analysisMode: 'hosted', analysisProvider: 'groq' }
        } catch (error) {
          if (!(error instanceof ModelResponseError)) throw error
          if (attempt || now() >= expires) throw failure('Hosted analysis remained unreadable after a retry. Your transcript is retained so you can save it or retry.', 502)
        }
      }
    },
  }
}

export function createHostedMiddleware(options = {}) {
  const provider = createGroq(options)
  let active = false
  return async (req, res, next) => {
    const path = (req.url || '').split('?')[0]
    if (!['/api/hosted-analysis', '/api/hosted/status'].includes(path)) return next()
    const send = (status, body, retryAfter) => {
      res.writeHead(status, {
        'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        ...(retryAfter ? { 'Retry-After': String(retryAfter) } : {}),
      })
      res.end(JSON.stringify(body))
    }
    try {
      if (process.env.MEETMIND_PUBLIC_DEMO === 'true' && path === '/api/hosted-analysis' && !req.headers.origin) return send(403, { error: 'Use analysis from the app address.' })
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return send(403, { error: 'Use analysis from the app address.' })
      if (path === '/api/hosted/status' && req.method === 'GET') return send(200, provider.status())
      if (path !== '/api/hosted-analysis' || req.method !== 'POST') return send(405, { error: 'Method not allowed.' })
      if (!(req.headers['content-type'] || '').startsWith('application/json')) return send(415, { error: 'Use a JSON analysis request.' })
      if (active) return send(429, { error: 'Another meeting is being analyzed. Your transcript is retained.' }, 5)
      let size = 0
      const chunks = []
      for await (const chunk of req) {
        size += chunk.length
        if (size > 128000) return send(413, { error: 'Transcript request is too large.' })
        chunks.push(chunk)
      }
      let input
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return send(400, { error: 'Invalid JSON request.' }) }
      if (active) return send(429, { error: 'Another meeting is being analyzed.' }, 5)
      active = true
      try { send(200, { analysis: await provider.analyze(input) }) } finally { active = false }
    } catch (error) {
      send(error.status || 500, { error: error.status ? error.message : 'Hosted analysis failed. Your transcript is retained.' }, error.retryAfter)
    }
  }
}

export function hostedPlugin(options = {}) {
  const middleware = createHostedMiddleware(options)
  return {
    name: 'meetmind-hosted-analysis',
    configureServer(server) { server.middlewares.use(middleware) },
    configurePreviewServer(server) { server.middlewares.use(middleware) },
  }
}
